"""Cutout endpoints.

GET /api/cutout.png  a small PNG of one SPHEREx image around a sky position
GET /api/scale       display limits (vmin/vmax) from one cutout, to reuse for a whole sequence
"""

import asyncio

import httpx
from fastapi import APIRouter, HTTPException, Query, Request, Response

from app.config import settings
from app.irsa import irsa_get
from app.models import Scale
from app.services.cutout import CutoutError, build_cutout_url
from app.services.fits_render import (
    STRETCHES,
    auto_limits,
    read_spherex_image,
    reproject_north_up,
    slim_cutout,
    stretch_to_uint8,
    to_png,
)

router = APIRouter(prefix="/api", tags=["cutouts"])


async def _load_cutout(
    request: Request, url: str, ra: float, dec: float, size: float | None, subtract_zodi: bool, north_up: bool
):
    """Fetch (or reuse from cache) a cutout and return its image array, north up unless asked not to."""
    size = size or settings.default_cutout_size_deg
    if size > settings.max_cutout_size_deg:
        raise HTTPException(400, f"size must be at most {settings.max_cutout_size_deg} degrees")
    # A rotated square needs a bigger source square to fill its corners (factor sqrt(2), plus margin).
    fetch_size = round(size * 1.45, 4) if north_up else size
    try:
        cutout_url = build_cutout_url(url, ra, dec, fetch_size, settings.max_cutout_size_deg * 1.45)
    except CutoutError as exc:
        raise HTTPException(400, str(exc)) from exc

    cache = request.app.state.cache
    fits_bytes = cache.get(cutout_url)
    if fits_bytes is None:
        try:
            resp = await irsa_get(request, cutout_url)
            if resp.status_code == 422:
                # IRSA says "Arrays do not overlap": SIA listed this image, but the target is
                # just off its pixels (SIA footprints are approximate). Not a server fault.
                raise HTTPException(404, "This image doesn't actually cover the target")
            resp.raise_for_status()
        except httpx.HTTPError as exc:
            raise HTTPException(502, f"IRSA cutout failed: {exc}") from exc
        fits_bytes = resp.content
        try:
            fits_bytes = await asyncio.to_thread(slim_cutout, fits_bytes)  # 5.8 MB -> ~0.5 MB
        except (OSError, ValueError, TypeError) as exc:
            raise HTTPException(502, f"Could not read the cutout FITS file: {exc}") from exc
        cache.set(cutout_url, fits_bytes)

    def prepare():
        data, header = read_spherex_image(fits_bytes, subtract_zodi)
        return reproject_north_up(data, header, ra, dec, size) if north_up else data

    try:
        return await asyncio.to_thread(prepare)
    except (OSError, KeyError, ValueError, TypeError) as exc:
        raise HTTPException(502, f"Could not read the cutout FITS file: {exc}") from exc


@router.get("/cutout.png", response_class=Response)
async def cutout_png(
    request: Request,
    url: str = Query(..., description="access_url of a frame from /api/frames"),
    ra: float = Query(..., ge=0, lt=360),
    dec: float = Query(..., ge=-90, le=90),
    size: float | None = Query(None, gt=0, description="Cutout width, degrees"),
    stretch: str = Query("asinh", pattern="^(" + "|".join(STRETCHES) + ")$"),
    vmin: float | None = Query(None, description="Fixed lower limit, MJy/sr (from /api/scale)"),
    vmax: float | None = Query(None, description="Fixed upper limit, MJy/sr (from /api/scale)"),
    subtract_zodi: bool = Query(True, description="Remove the zodiacal light model before display"),
    north_up: bool = Query(True, description="Rotate so north is up and east is left (same for every frame)"),
):
    data = await _load_cutout(request, url, ra, dec, size, subtract_zodi, north_up)
    try:
        png = await asyncio.to_thread(lambda: to_png(stretch_to_uint8(data, stretch=stretch, vmin=vmin, vmax=vmax)))
    except ValueError as exc:
        raise HTTPException(502, f"Could not render the cutout: {exc}") from exc
    return Response(png, media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})


@router.get("/scale", response_model=Scale)
async def scale(
    request: Request,
    url: str = Query(..., description="access_url of the reference frame (usually the first one)"),
    ra: float = Query(..., ge=0, lt=360),
    dec: float = Query(..., ge=-90, le=90),
    size: float | None = Query(None, gt=0),
    subtract_zodi: bool = Query(True),
    north_up: bool = Query(True, description="Rotate so north is up and east is left (same for every frame)"),
):
    data = await _load_cutout(request, url, ra, dec, size, subtract_zodi, north_up)
    try:
        vmin, vmax = auto_limits(data)
    except ValueError as exc:
        raise HTTPException(502, str(exc)) from exc
    return Scale(vmin=vmin, vmax=vmax)
