"""Cutout endpoints.

GET /api/cutout.png  a small PNG of one SPHEREx image around a sky position
GET /api/scale       display limits (vmin/vmax) from one cutout, to reuse for a whole sequence
GET /api/frame-info  the wavelength one image actually saw at the spot (see models.FrameInfo)
GET /api/photometry  how bright the target is in one image (see services/photometry.py)
"""

import asyncio

from fastapi import APIRouter, HTTPException, Query, Request, Response

from app.loader import cutout_photometry, cutout_wavelength, load_cutout
from app.models import FrameInfo, Photometry, Scale
from app.services.fits_render import STRETCHES, auto_limits, stretch_to_uint8, to_png

router = APIRouter(prefix="/api", tags=["cutouts"])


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
    data = await load_cutout(request, url, ra, dec, size, subtract_zodi, north_up)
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
    data = await load_cutout(request, url, ra, dec, size, subtract_zodi, north_up)
    try:
        vmin, vmax = auto_limits(data)
    except ValueError as exc:
        raise HTTPException(502, str(exc)) from exc
    return Scale(vmin=vmin, vmax=vmax)


@router.get("/frame-info", response_model=FrameInfo)
async def frame_info(
    request: Request,
    url: str = Query(..., description="access_url of a frame from /api/frames"),
    ra: float = Query(..., ge=0, lt=360),
    dec: float = Query(..., ge=-90, le=90),
    size: float | None = Query(None, gt=0, description="Cutout width, degrees (same as the picture, to share its cache)"),
):
    measured = await cutout_wavelength(request, url, ra, dec, size)
    if measured is None:
        return FrameInfo()
    wave, width = measured
    return FrameInfo(wavelength_um=round(wave, 4), bandwidth_um=round(width, 4))


@router.get("/photometry", response_model=Photometry)
async def photometry(
    request: Request,
    url: str = Query(..., description="access_url of a frame"),
    ra: float = Query(..., ge=0, lt=360, description="Where to measure"),
    dec: float = Query(..., ge=-90, le=90),
    cra: float | None = Query(None, ge=0, lt=360, description="Centre of the picture's cutout (default: ra)"),
    cdec: float | None = Query(None, ge=-90, le=90, description="Centre of the picture's cutout (default: dec)"),
    size: float | None = Query(None, gt=0, description="Width of the picture's cutout, degrees"),
):
    return Photometry(**await cutout_photometry(request, url, ra, dec, size, cra, cdec))
