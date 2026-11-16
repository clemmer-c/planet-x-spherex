"""What changed: difference images against a reference, and the leftovers explained.

GET /api/reference   gather (and cache) the frames the "usual sky" of a spot is made from
GET /api/diff.png    one frame minus the usual sky, orange = brighter than usual, blue = fainter
GET /api/changes     for one frame: the leftover bright spots, each matched against known
                     asteroids and comets (SkyBoT), plus the known objects themselves

See services/difference.py for the method.
"""

import asyncio
import hashlib
import json
import math

from fastapi import APIRouter, HTTPException, Query, Request, Response

from app.config import settings
from app.loader import load_aligned, load_cutout
from app.models import ChangeReport, Reference
from app.routers.known import fetch_known
from app.routers.color import frames_all_bands
from app.services.difference import (
    MIN_FRAMES,
    build_stack,
    diff_to_rgb,
    difference,
    find_residuals,
    from_npy,
    pixel_to_fraction,
    reference_for,
    to_npy,
)
from app.services.grouping import group_frames
from app.services.fits_render import SPHEREX_PIXEL_SCALE_ARCSEC, to_png
from app.services.pngcache import picture, png_response
from app.services.known import MATCHABLE_VMAG, unproject

router = APIRouter(prefix="/api", tags=["changes"])

# Frames stacked into one reference. Enough for a clean median; capped lower for wide fields so
# the stack stays small in memory (1 degree = 585 x 585 px per frame).
MAX_REFERENCE_FRAMES = 25
MAX_REFERENCE_FRAMES_WIDE = 15
# How close (in pixels) a leftover must be to a known object's predicted position to be "that object".
MATCH_RADIUS_PX = 3.0
EXPOSURE_MID_DAYS = 57.5 / 86400  # half of SPHEREx's ~115 s exposure


def _size(size: float | None) -> float:
    size = size or settings.default_cutout_size_deg
    if size > settings.max_cutout_size_deg:
        raise HTTPException(400, f"size must be at most {settings.max_cutout_size_deg} degrees")
    return size


def _reference_key(urls: list[str], ra: float, dec: float, size: float) -> str:
    # "v": "a1" = frames lined up with each other to a fraction of a pixel before stacking.
    blob = json.dumps({"u": sorted(set(urls)), "ra": round(ra, 6), "dec": round(dec, 6), "s": size, "v": "a1"})
    return hashlib.sha256(blob.encode()).hexdigest()[:24]


def _spread(items: list, limit: int) -> list:
    """At most `limit` items, evenly spread from first to last."""
    if len(items) <= limit:
        return items
    step = (len(items) - 1) / (limit - 1)
    return [items[round(i * step)] for i in range(limit)]


def choose_reference_frames(frames: list[dict], ra: float, dec: float, band: int, limit: int) -> list[dict]:
    """One frame per planning period (the one holding the spot most centrally), spread evenly over
    every sky pass, so each frame's reference can come from other visits."""
    in_band = [f for f in frames if f.get("detector") == band and f.get("mjd_start") is not None]
    return _spread(group_frames(in_band, ra, dec, mode="period"), limit)


@router.get("/reference", response_model=Reference)
async def reference(
    request: Request,
    ra: float = Query(..., ge=0, lt=360, description="Centre of the pictures"),
    dec: float = Query(..., ge=-90, le=90),
    band: int = Query(..., ge=1, le=6, description="SPHEREx band the pictures are in"),
    size: float | None = Query(None, gt=0),
):
    """Gather the frames the "usual sky" is made from, for this spot, band and field of view.

    The frames come from IRSA's full list for the spot (every sky pass), not just the ones on
    screen, so a frame can always be compared with visits when anything moving had left.
    """
    size = _size(size)
    limit = MAX_REFERENCE_FRAMES_WIDE if size > 0.5 else MAX_REFERENCE_FRAMES
    chosen = choose_reference_frames(await frames_all_bands(request, ra, dec), ra, dec, band, limit)
    if len(chosen) < MIN_FRAMES:
        raise HTTPException(404, f"SPHEREx has fewer than {MIN_FRAMES} visits to this spot in band {band} so far")
    urls = [f["access_url"] for f in chosen]
    ref_id = _reference_key(urls, ra, dec, size)
    cache = request.app.state.cache
    meta_key = f"reference-meta|{ref_id}"
    meta = cache.get(meta_key)
    if meta is not None and cache.get(f"reference|{ref_id}") is not None:
        return Reference(**{k: v for k, v in json.loads(meta).items() if k in Reference.model_fields})

    async def plain(frame):
        try:
            data = await load_cutout(request, frame["access_url"], ra, dec, size, subtract_zodi=True, north_up=True)
            return data, frame
        except HTTPException as exc:
            if exc.status_code == 404:  # listed, but the image just misses this spot
                return None
            raise

    # Line every frame up with the first one that loads, to a fraction of a pixel, so the stars
    # in the stack (and later the difference images) don't leave dark/bright pairs.
    first = None
    rest = list(chosen)
    while rest and first is None:
        first = await plain(rest.pop(0))

    async def one(frame):
        try:
            data, _ = await load_aligned(request, frame["access_url"], ra, dec, size, first[0], first[1]["access_url"])
            return data, frame
        except HTTPException as exc:
            if exc.status_code == 404:
                return None
            raise

    loaded = []
    if first is not None:
        loaded = [first] + [x for x in await asyncio.gather(*(one(f) for f in rest)) if x is not None]
    if len(loaded) < MIN_FRAMES:
        raise HTTPException(404, "Too few SPHEREx images cover this spot to work out the usual sky")
    try:
        stack = await asyncio.to_thread(build_stack, [a for a, _ in loaded])
    except ValueError as exc:
        raise HTTPException(502, str(exc)) from exc
    mjds = [f["mjd_start"] for _, f in loaded]
    passes = len({round(m / 90) for m in mjds})  # visits ~6 months apart; a rough count is enough
    cache.set(f"reference|{ref_id}", to_npy(stack))
    info = {"ref_id": ref_id, "frames_used": len(loaded), "passes": passes, "mjds": mjds}
    cache.set(meta_key, json.dumps(info).encode())
    return Reference(ref_id=ref_id, frames_used=len(loaded), passes=passes)


async def _reference_for(request: Request, ref_id: str, mjd: float):
    cache = request.app.state.cache
    data, meta = cache.get(f"reference|{ref_id}"), cache.get(f"reference-meta|{ref_id}")
    if data is None or meta is None:
        # The cache is wiped on restart and trimmed when full; the page asks for a new one.
        raise HTTPException(404, "That reference image has expired. Build it again with /api/reference.")
    stack, mjds = from_npy(data), json.loads(meta)["mjds"]
    return await asyncio.to_thread(reference_for, stack, mjds, mjd)


@router.get("/diff.png", response_class=Response)
async def diff_png(
    request: Request,
    url: str = Query(..., description="access_url of the frame"),
    ra: float = Query(..., ge=0, lt=360),
    dec: float = Query(..., ge=-90, le=90),
    mjd: float = Query(..., description="Start time of the frame, MJD"),
    ref: str = Query(..., pattern="^[0-9a-f]{24}$", description="ref_id from /api/reference"),
    size: float | None = Query(None, gt=0),
):
    size = _size(size)

    async def build():
        reference_img, kind = await _reference_for(request, ref, mjd)
        frame = await _aligned_frame(request, url, ra, dec, size, reference_img, ref)

        def render():
            diff, noise, _ = difference(frame, reference_img)
            return to_png(diff_to_rgb(diff, noise))

        try:
            png = await asyncio.to_thread(render)
        except ValueError as exc:
            raise HTTPException(502, f"Could not make the difference image: {exc}") from exc
        return png, {"X-Reference-Kind": kind}

    # The reference behind ref_id lives in the server's cache, so keep this one for a day only.
    return png_response(request, await picture(request, build), "public, max-age=86400")


async def _aligned_frame(request: Request, url, ra, dec, size, reference_img, ref):
    """The frame, lined up with the usual sky to a fraction of a pixel (services/align.py)."""
    data, _ = await load_aligned(request, url, ra, dec, size, reference_img, f"ref|{ref}")
    return data


@router.get("/changes", response_model=ChangeReport)
async def changes(
    request: Request,
    url: str = Query(..., description="access_url of the frame"),
    ra: float = Query(..., ge=0, lt=360),
    dec: float = Query(..., ge=-90, le=90),
    mjd: float = Query(..., description="Start time of the frame, MJD"),
    ref: str = Query(..., pattern="^[0-9a-f]{24}$"),
    size: float | None = Query(None, gt=0),
):
    size = _size(size)
    reference_img, kind = await _reference_for(request, ref, mjd)
    frame = await _aligned_frame(request, url, ra, dec, size, reference_img, ref)
    # Known objects at mid-exposure (SPHEREx exposures last about two minutes).
    known_task = asyncio.create_task(fetch_known(request, ra, dec, size, mjd + EXPOSURE_MID_DAYS))

    def analyse():
        diff, noise, _ = difference(frame, reference_img)
        return find_residuals(diff, noise, reference_img), diff.shape[0]

    residuals, n = await asyncio.to_thread(analyse)
    known_error = None
    try:
        known = await known_task
    except HTTPException as exc:
        known, known_error = [], str(exc.detail)

    px_per_frac = n  # one picture width is n pixels
    matchable = [o for o in known if o["vmag"] is None or o["vmag"] <= MATCHABLE_VMAG]
    used = set()
    spots = []
    for r in residuals:  # strongest first, so each known object takes its strongest spot
        x, y = pixel_to_fraction(r["row"], r["col"], n)
        spot_ra, spot_dec = unproject(x, y, ra, dec, size)
        match = None
        best = None
        for obj in matchable:
            if obj["name"] in used:
                continue
            err_px = (obj.get("position_error_arcsec") or 0) / SPHEREX_PIXEL_SCALE_ARCSEC
            dist = math.hypot(obj["x"] - x, obj["y"] - y) * px_per_frac
            if dist <= max(MATCH_RADIUS_PX, 2 * err_px) and (best is None or dist < best):
                match, best = obj["name"], dist
        if match:
            used.add(match)
        spots.append(
            {
                "x": round(x, 5),
                "y": round(y, 5),
                "ra": round(spot_ra, 6),
                "dec": round(spot_dec, 6),
                "snr": r["snr"],
                "on_star": r["on_star"],
                "sharp": r["sharp"],
                "match": match,
                "unexplained": match is None and not r["on_star"],
            }
        )
    return ChangeReport(residuals=spots, known=known, known_error=known_error, reference_kind=kind)
