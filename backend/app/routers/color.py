"""Colour images made from three SPHEREx bands.

GET /api/color.png     one colour composite of a spot, at a given date
GET /api/color/scale   per-channel display limits, so a whole sequence keeps the same colours
GET /api/color/info    for one colour frame: each band's date and the wavelength it saw
"""

import asyncio
from datetime import datetime
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, HTTPException, Query, Request, Response

from app.config import settings
from app.irsa import irsa_get
from app.loader import cutout_wavelength, load_cutout
from app.models import ChannelInfo, ChannelScale, ColorInfo, ColorScale
from app.services.color import compose_rgb, parse_bands, parse_limits, pick_band_frames
from app.services.fits_render import STRETCHES, auto_limits, to_png
from app.services.sia import build_sia_params, parse_sia_csv

router = APIRouter(prefix="/api", tags=["color"])

# All six bands for one spot, so the three channels come from a single SIA query.
_SEARCH_RADIUS_DEG = 0.01


async def _frames_all_bands(request: Request, ra: float, dec: float) -> list[dict]:
    """Every SPHEREx image covering (ra, dec), any band. Cached for a day: a colour sequence
    asks for the same list once per frame, and new SPHEREx data arrives weekly."""
    params = build_sia_params(
        ra, dec, _SEARCH_RADIUS_DEG, settings.sia_collection, band=None, max_records=settings.sia_max_records
    )
    cache = request.app.state.cache
    key = f"{settings.sia_endpoint}?{urlencode(params)}"
    cached = cache.get(key, max_age_s=settings.sia_cache_s)
    if cached is not None:
        return parse_sia_csv(cached.decode("utf-8", "replace"))
    try:
        resp = await irsa_get(request, settings.sia_endpoint, params=params)
        resp.raise_for_status()
    except httpx.HTTPError as exc:
        raise HTTPException(502, f"IRSA image search failed: {exc}") from exc
    cache.set(key, resp.content)
    return parse_sia_csv(resp.text)


async def _load_channels(
    request: Request,
    ra: float,
    dec: float,
    mjd: float,
    bands: tuple[int, int, int],
    size: float | None,
    subtract_zodi: bool,
):
    """Image arrays for the three channels (red, green, blue). Missing ones come back as None."""
    frames = await _frames_all_bands(request, ra, dec)
    chosen = pick_band_frames(frames, mjd, bands, max_gap_days=settings.color_max_gap_days, ra=ra, dec=dec)
    if sum(f is not None for f in chosen) < 2:
        raise HTTPException(404, "Fewer than two of these bands have an image of this spot near this date")

    async def one(frame):
        if frame is None:
            return None
        try:
            return await load_cutout(request, frame["access_url"], ra, dec, size, subtract_zodi, north_up=True)
        except HTTPException as exc:
            if exc.status_code == 404:  # image listed but the spot falls just off its pixels
                return None
            raise

    channels = await asyncio.gather(*(one(f) for f in chosen))
    if sum(c is not None for c in channels) < 2:
        raise HTTPException(404, "IRSA couldn't cut out enough of these bands for this spot")
    return list(channels), chosen


def _limits_or_none(data) -> tuple[float, float] | None:
    if data is None:
        return None
    try:
        return auto_limits(data)
    except ValueError:  # the cutout landed entirely off the detector
        return None


def _parsed_bands(bands: str | None) -> tuple[int, int, int]:
    try:
        return parse_bands(bands)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


def _parsed_limits(text: str | None, name: str) -> list[float] | None:
    try:
        return parse_limits(text)
    except ValueError as exc:
        raise HTTPException(400, f"{name}: {exc}") from exc


@router.get("/color.png", response_class=Response)
async def color_png(
    request: Request,
    ra: float = Query(..., ge=0, lt=360),
    dec: float = Query(..., ge=-90, le=90),
    mjd: float = Query(..., description="Date of the frame to match, MJD (from a frame's mjd_start)"),
    size: float | None = Query(None, gt=0, description="Cutout width, degrees"),
    bands: str | None = Query(None, description="Three bands, red first, e.g. 5,3,1"),
    stretch: str = Query("asinh", pattern="^(" + "|".join(STRETCHES) + ")$"),
    vmin: str | None = Query(None, description="Three lower limits, red first (from /api/color/scale)"),
    vmax: str | None = Query(None, description="Three upper limits, red first (from /api/color/scale)"),
    subtract_zodi: bool = Query(True, description="Remove the zodiacal light model before display"),
):
    # Check the request before spending an IRSA round trip on it.
    band_numbers = _parsed_bands(bands)
    lo = _parsed_limits(vmin, "vmin")
    hi = _parsed_limits(vmax, "vmax")
    channels, _ = await _load_channels(request, ra, dec, mjd, band_numbers, size, subtract_zodi)
    try:
        png = await asyncio.to_thread(lambda: to_png(compose_rgb(channels, stretch=stretch, vmin=lo, vmax=hi)))
    except ValueError as exc:
        raise HTTPException(502, f"Could not render the colour image: {exc}") from exc
    return Response(png, media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})


@router.get("/color/scale", response_model=ColorScale)
async def color_scale(
    request: Request,
    ra: float = Query(..., ge=0, lt=360),
    dec: float = Query(..., ge=-90, le=90),
    mjd: float = Query(..., description="Date of the reference frame, MJD"),
    size: float | None = Query(None, gt=0),
    bands: str | None = Query(None, description="Three bands, red first, e.g. 5,3,1"),
    subtract_zodi: bool = Query(True),
):
    band_numbers = _parsed_bands(bands)
    channels, chosen = await _load_channels(request, ra, dec, mjd, band_numbers, size, subtract_zodi)
    # A channel with no image borrows the limits of the others, so it blends in instead of
    # washing the picture with one colour.
    measured = [_limits_or_none(c) for c in channels]
    known = [m for m in measured if m is not None]
    if not known:
        raise HTTPException(502, "None of these bands had usable pixels for this spot")
    fallback = (
        sum(m[0] for m in known) / len(known),
        sum(m[1] for m in known) / len(known),
    )
    return ColorScale(
        channels=[
            ChannelScale(
                band=band,
                vmin=(measured[i] or fallback)[0],
                vmax=(measured[i] or fallback)[1],
                time_start=chosen[i]["time_start"] if chosen[i] else None,
                available=measured[i] is not None,
            )
            for i, band in enumerate(band_numbers)
        ]
    )


def _hours_between(times: list[str]) -> float | None:
    parsed = []
    for t in times:
        try:
            parsed.append(datetime.fromisoformat(t.replace("Z", "+00:00")))
        except (AttributeError, ValueError):
            continue
    if len(parsed) < 2:
        return None
    return round((max(parsed) - min(parsed)).total_seconds() / 3600, 2)


@router.get("/color/info", response_model=ColorInfo)
async def color_info(
    request: Request,
    ra: float = Query(..., ge=0, lt=360),
    dec: float = Query(..., ge=-90, le=90),
    mjd: float = Query(..., description="Date of the frame, MJD (from a frame's mjd_start)"),
    size: float | None = Query(None, gt=0),
    bands: str | None = Query(None, description="Three bands, red first, e.g. 5,3,1"),
):
    """Which image each colour channel came from: its band, when it was taken and the exact
    wavelength it saw here. The three are separate exposures, often a day or more apart."""
    band_numbers = _parsed_bands(bands)
    frames = await _frames_all_bands(request, ra, dec)
    chosen = pick_band_frames(frames, mjd, band_numbers, max_gap_days=settings.color_max_gap_days, ra=ra, dec=dec)

    async def one(frame):
        if frame is None:
            return None
        try:
            return await cutout_wavelength(request, frame["access_url"], ra, dec, size)
        except HTTPException:
            return None

    measured = await asyncio.gather(*(one(f) for f in chosen))
    channels = [
        ChannelInfo(
            band=band,
            time_start=chosen[i]["time_start"] if chosen[i] else None,
            available=chosen[i] is not None,
            wavelength_um=round(measured[i][0], 4) if measured[i] else None,
            bandwidth_um=round(measured[i][1], 4) if measured[i] else None,
        )
        for i, band in enumerate(band_numbers)
    ]
    return ColorInfo(
        channels=channels,
        span_hours=_hours_between([c.time_start for c in channels if c.available and c.time_start]),
    )
