"""Cutout endpoints.

GET /api/cutout.png  a small PNG of one SPHEREx image around a sky position
GET /api/scale       display limits (vmin/vmax) from one cutout, to reuse for a whole sequence
GET /api/frame-info  the wavelength one image actually saw at the spot (see models.FrameInfo)
GET /api/photometry  how bright the target is in one image (see services/photometry.py)
GET /api/align       how far one image was nudged to line up with the sequence's first frame
"""

import asyncio

from fastapi import APIRouter, HTTPException, Query, Request, Response

from app.loader import cutout_photometry, cutout_wavelength, load_aligned, load_cutout
from app.models import Alignment, FrameInfo, Photometry, Scale
from app.services.cutout import CutoutError, validate_image_url
from app.services.fits_render import SPHEREX_PIXEL_SCALE_ARCSEC, STRETCHES, auto_limits, stretch_to_uint8, to_png
from app.services.pngcache import PICTURE_CACHE, picture, png_response

router = APIRouter(prefix="/api", tags=["cutouts"])


async def load_picture(request: Request, url, ra, dec, size, subtract_zodi, north_up, align_to):
    """The picture's array, lined up with `align_to` (another image of the same sequence) when
    asked. Returns (array, shift or None)."""
    if not align_to or align_to == url or not north_up:
        return await load_cutout(request, url, ra, dec, size, subtract_zodi, north_up), None
    try:
        validate_image_url(align_to)
    except CutoutError as exc:
        raise HTTPException(400, f"align_to: {exc}") from exc
    try:
        reference = await load_cutout(request, align_to, ra, dec, size, subtract_zodi)
    except HTTPException:
        # The reference couldn't be cut out here: show this frame as it is rather than fail it.
        return await load_cutout(request, url, ra, dec, size, subtract_zodi), None
    return await load_aligned(request, url, ra, dec, size, reference, align_to, subtract_zodi)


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
    align_to: str | None = Query(
        None, description="access_url of the sequence's reference frame: line this one up with it to a fraction of a pixel"
    ),
):
    async def build():
        data, shift = await load_picture(request, url, ra, dec, size, subtract_zodi, north_up, align_to)
        try:
            png = await asyncio.to_thread(lambda: to_png(stretch_to_uint8(data, stretch=stretch, vmin=vmin, vmax=vmax)))
        except ValueError as exc:
            raise HTTPException(502, f"Could not render the cutout: {exc}") from exc
        headers = {}
        if shift is not None:
            headers["X-Align-Shift"] = f"{shift['dx']:.3f},{shift['dy']:.3f},{int(shift['applied'])}"
        return png, headers

    return png_response(request, await picture(request, build), PICTURE_CACHE)


@router.get("/align", response_model=Alignment)
async def align(
    request: Request,
    url: str = Query(..., description="access_url of the frame"),
    align_to: str = Query(..., description="access_url of the reference frame"),
    ra: float = Query(..., ge=0, lt=360),
    dec: float = Query(..., ge=-90, le=90),
    size: float | None = Query(None, gt=0),
):
    """How far this frame was nudged to line up with the reference, measured on the stars.
    Quick once the picture has been shown (the measurement is remembered)."""
    if url == align_to:
        return Alignment(reference=True, ok=True, applied=False)
    _, shift = await load_picture(request, url, ra, dec, size, True, True, align_to)
    if shift is None:
        return Alignment(ok=False, applied=False)
    return Alignment(
        dx_px=shift["dx"],
        dy_px=shift["dy"],
        arcsec=round(float((shift["dx"] ** 2 + shift["dy"] ** 2) ** 0.5) * SPHEREX_PIXEL_SCALE_ARCSEC, 2),
        quality=shift["quality"],
        ok=shift["ok"],
        applied=shift["applied"],
    )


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
