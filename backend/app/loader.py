"""Fetch one SPHEREx cutout from IRSA and turn it into a plain image array.

Shared by the greyscale endpoints (routers/cutouts.py) and the colour composite
(routers/color.py), so both cache and reproject the same way.
"""

import asyncio

import httpx
from fastapi import HTTPException, Request

from app.config import settings
from app.irsa import irsa_get
from app.services.cutout import CutoutError, build_cutout_url
from app.services.fits_render import read_spherex_image, reproject_north_up, slim_cutout


async def load_cutout(
    request: Request,
    url: str,
    ra: float,
    dec: float,
    size: float | None,
    subtract_zodi: bool = True,
    north_up: bool = True,
):
    """Return the image array for `url` around (ra, dec), north up unless asked not to."""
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
