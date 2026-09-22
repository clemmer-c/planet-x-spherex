"""GET /api/cutout.png: a small PNG of one SPHEREx image around a sky position."""

import asyncio

import httpx
from fastapi import APIRouter, HTTPException, Query, Request, Response

from app.config import settings
from app.services.cutout import CutoutError, build_cutout_url
from app.services.fits_render import STRETCHES, read_spherex_image, stretch_to_uint8, to_png

router = APIRouter(prefix="/api", tags=["cutouts"])


@router.get("/cutout.png", response_class=Response)
async def cutout_png(
    request: Request,
    url: str = Query(..., description="access_url of a frame from /api/frames"),
    ra: float = Query(..., ge=0, lt=360),
    dec: float = Query(..., ge=-90, le=90),
    size: float | None = Query(None, gt=0, description="Cutout width, degrees"),
    stretch: str = Query("asinh", pattern="^(" + "|".join(STRETCHES) + ")$"),
    vmin: float | None = Query(None, description="Fixed lower limit, MJy/sr (keeps frames comparable)"),
    vmax: float | None = Query(None, description="Fixed upper limit, MJy/sr"),
    subtract_zodi: bool = Query(True, description="Remove the zodiacal light model before display"),
):
    try:
        cutout_url = build_cutout_url(
            url, ra, dec, size or settings.default_cutout_size_deg, settings.max_cutout_size_deg
        )
    except CutoutError as exc:
        raise HTTPException(400, str(exc)) from exc

    cache = request.app.state.cache
    fits_bytes = cache.get(cutout_url)
    if fits_bytes is None:
        client: httpx.AsyncClient = request.app.state.http
        try:
            resp = await client.get(cutout_url)
            resp.raise_for_status()
        except httpx.HTTPError as exc:
            raise HTTPException(502, f"IRSA cutout failed: {exc}") from exc
        fits_bytes = resp.content
        cache.set(cutout_url, fits_bytes)

    def render() -> bytes:  # CPU work, keep it off the event loop
        data, _header = read_spherex_image(fits_bytes, subtract_zodi=subtract_zodi)
        return to_png(stretch_to_uint8(data, stretch=stretch, vmin=vmin, vmax=vmax))

    try:
        png = await asyncio.to_thread(render)
    except (OSError, KeyError, ValueError) as exc:
        raise HTTPException(502, f"Could not read the cutout FITS file: {exc}") from exc

    return Response(png, media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})
