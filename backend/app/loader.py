"""Fetch one SPHEREx cutout from IRSA and turn it into a plain image array.

Shared by the greyscale endpoints (routers/cutouts.py) and the colour composite
(routers/color.py), so both cache and reproject the same way.
"""

import asyncio
import contextlib
from collections import OrderedDict

import httpx
import numpy as np
from fastapi import HTTPException, Request

from app.config import settings
from app.irsa import irsa_get
from app.services.align import measure_shift, worth_applying
from app.services.cutout import CutoutError, build_cutout_url
from app.services.fits_render import read_spherex_image, reproject_north_up, slim_cutout, wavelength_at
from app.services.photometry import measure as measure_photometry

# Bump when slim_cutout keeps different extensions, so older cache entries are ignored.
# v2 (Sep 2026): also keeps WCS-WAVE, for the per-pixel wavelength.
# v3 (Sep 2026): also keeps VARIANCE, for brightness error bars and difference-image noise.
_CACHE_VERSION = "slim-v3"

# At most this many cutouts are decoded / reprojected at once. Each 1 degree cutout briefly needs
# ~30-40 MB of working memory, and a colour sequence asks for three bands per frame plus the
# player's preloads, so without a cap a burst of requests could exceed Render's 512 MB. Measured
# September 2026: nine 1 degree colour cutouts at once peaked at ~590 MB uncapped.
MAX_PARALLEL_DECODES = 2


def make_decode_limit() -> asyncio.Semaphore:
    return asyncio.Semaphore(MAX_PARALLEL_DECODES)


def _release_memory() -> None:
    """Hand freed memory back to the operating system (Linux/glibc only; a no-op elsewhere).

    Decoding a cutout makes many short-lived arrays. glibc keeps the freed memory for reuse
    instead of returning it, so without this the server's footprint only ever grows towards its
    busiest moment. Measured September 2026: ~390 MB held after a burst of 1 degree colour frames.
    """
    try:
        _libc.malloc_trim(0)
    except AttributeError:
        pass


try:
    import ctypes

    _libc = ctypes.CDLL("libc.so.6")
except OSError:  # not Linux/glibc
    _libc = None


def _decode_slot(request: Request):
    limit = getattr(request.app.state, "decode_limit", None)
    return limit if limit is not None else contextlib.nullcontext()


async def fetch_cutout_bytes(
    request: Request, url: str, ra: float, dec: float, size: float | None, north_up: bool = True
) -> tuple[bytes, float]:
    """The slimmed FITS cutout for `url` around (ra, dec), from the cache or IRSA; and the size used."""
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
    key = f"{cutout_url}#{_CACHE_VERSION}"
    fits_bytes = cache.get(key)
    if fits_bytes is None:
        # Many visitors (or one player's preloads) often ask for the same cutout at the same
        # moment. Only the first goes to IRSA; the rest wait for its answer.
        inflight = _inflight(request)
        pending = inflight.get(key)
        if pending is not None:
            return await asyncio.shield(pending), size
        future = asyncio.get_running_loop().create_future()
        inflight[key] = future
        try:
            fits_bytes = await _download_and_slim(request, cutout_url)
        except BaseException as exc:
            if not future.done():
                future.set_exception(exc)
                future.exception()  # mark retrieved, so an unawaited failure isn't logged
            raise
        else:
            cache.set(key, fits_bytes)
            future.set_result(fits_bytes)
        finally:
            inflight.pop(key, None)
    return fits_bytes, size


def _inflight(request: Request) -> dict:
    state = request.app.state
    if not hasattr(state, "inflight"):
        state.inflight = {}
    return state.inflight


async def _download_and_slim(request: Request, cutout_url: str) -> bytes:
    try:
        resp = await irsa_get(request, cutout_url)
        if resp.status_code == 422:
            # IRSA says "Arrays do not overlap": SIA listed this image, but the target is
            # just off its pixels (SIA footprints are approximate). Not a server fault.
            raise HTTPException(404, "This image doesn't actually cover the target")
        resp.raise_for_status()
    except httpx.HTTPError as exc:
        raise HTTPException(502, f"IRSA cutout failed: {exc}") from exc
    raw = resp.content
    del resp
    try:
        async with _decode_slot(request):
            fits_bytes = await asyncio.to_thread(slim_cutout, raw)  # 5.8 MB -> ~0.5 MB
        del raw
        _release_memory()
    except (OSError, ValueError, TypeError) as exc:
        raise HTTPException(502, f"Could not read the cutout FITS file: {exc}") from exc
    return fits_bytes


# Recently prepared pictures (reprojected arrays), kept in memory so a frame shown again (the
# player loops, many visitors watch the same featured object, a frame is also the alignment
# reference for the rest) skips decoding and resampling. float32, capped in total size.
_ARRAY_CACHE_BYTES = 24 * 1024 * 1024
_SHIFT_CACHE_ITEMS = 4000


class _ArrayCache:
    def __init__(self, max_bytes: int):
        self.max_bytes = max_bytes
        self.items: OrderedDict = OrderedDict()
        self.size = 0

    def get(self, key):
        arr = self.items.get(key)
        if arr is None:
            return None
        self.items.move_to_end(key)
        return arr.astype(float)  # a copy: callers may change their array

    def set(self, key, arr) -> None:
        stored = np.asarray(arr, dtype=np.float32)
        if stored.nbytes > self.max_bytes // 4:
            return
        old = self.items.pop(key, None)
        if old is not None:
            self.size -= old.nbytes
        self.items[key] = stored
        self.size += stored.nbytes
        while self.size > self.max_bytes and self.items:
            _, dropped = self.items.popitem(last=False)
            self.size -= dropped.nbytes


def _state_attr(request: Request, name: str, make):
    state = request.app.state
    if not hasattr(state, name):
        setattr(state, name, make())
    return getattr(state, name)


def _shift_key(shift) -> tuple | None:
    return None if shift is None else (round(float(shift[0]), 3), round(float(shift[1]), 3))


async def load_cutout(
    request: Request,
    url: str,
    ra: float,
    dec: float,
    size: float | None,
    subtract_zodi: bool = True,
    north_up: bool = True,
    shift: tuple[float, float] | None = None,
):
    """Return the image array for `url` around (ra, dec), north up unless asked not to.

    shift=(dx, dy) pixels applies a sub-pixel alignment correction (see load_aligned)."""
    fits_bytes, size = await fetch_cutout_bytes(request, url, ra, dec, size, north_up)
    arrays = _state_attr(request, "arrays", lambda: _ArrayCache(_ARRAY_CACHE_BYTES))
    key = (url, round(ra, 7), round(dec, 7), size, subtract_zodi, north_up, _shift_key(shift))
    hit = arrays.get(key)
    if hit is not None:
        return hit

    def prepare():
        data, header = read_spherex_image(fits_bytes, subtract_zodi)
        out = reproject_north_up(data, header, ra, dec, size, shift=shift) if north_up else data
        del data
        _release_memory()
        return out

    try:
        async with _decode_slot(request):
            out = await asyncio.to_thread(prepare)
    except (OSError, KeyError, ValueError, TypeError) as exc:
        raise HTTPException(502, f"Could not read the cutout FITS file: {exc}") from exc
    arrays.set(key, out)
    return out


async def load_aligned(
    request: Request,
    url: str,
    ra: float,
    dec: float,
    size: float | None,
    reference: np.ndarray,
    reference_key: str,
    subtract_zodi: bool = True,
) -> tuple[np.ndarray, dict]:
    """The picture for `url`, lined up to `reference` (same centre and size) to a fraction of a
    pixel (services/align.py). Returns (array, shift) with shift = {dx, dy, quality, ok, applied}.

    The measured offset is remembered per (image, reference), so later requests resample once.
    """
    shifts = _state_attr(request, "shifts", OrderedDict)
    skey = (url, reference_key, round(ra, 7), round(dec, 7), size or settings.default_cutout_size_deg)
    shift = shifts.get(skey)
    if shift is None:
        plain = await load_cutout(request, url, ra, dec, size, subtract_zodi)
        if plain.shape != reference.shape:
            shift = {"dx": 0.0, "dy": 0.0, "quality": 0.0, "ok": False}
        else:
            shift = await asyncio.to_thread(measure_shift, reference, plain)
        shifts[skey] = shift
        while len(shifts) > _SHIFT_CACHE_ITEMS:
            shifts.popitem(last=False)
        if not worth_applying(shift):
            return plain, {**shift, "applied": False}
    else:
        shifts.move_to_end(skey)
    if not worth_applying(shift):
        return await load_cutout(request, url, ra, dec, size, subtract_zodi), {**shift, "applied": False}
    data = await load_cutout(request, url, ra, dec, size, subtract_zodi, shift=(shift["dx"], shift["dy"]))
    return data, {**shift, "applied": True}


async def cutout_wavelength(request: Request, url: str, ra: float, dec: float, size: float | None):
    """(wavelength, bandwidth) in microns seen at (ra, dec) in this image, or None if unknown.

    Uses the same cached cutout as the picture, so asking after the image has loaded costs no
    extra trip to IRSA.
    """
    fits_bytes, _ = await fetch_cutout_bytes(request, url, ra, dec, size, north_up=True)
    try:
        async with _decode_slot(request):
            return await asyncio.to_thread(wavelength_at, fits_bytes, ra, dec)
    except (OSError, ValueError, TypeError):
        return None


async def cutout_photometry(
    request: Request,
    url: str,
    ra: float,
    dec: float,
    size: float | None,
    center_ra: float | None = None,
    center_dec: float | None = None,
) -> dict:
    """Brightness at (ra, dec) in this image. The cutout fetched is the picture's own (centred on
    center_ra/center_dec, default ra/dec), so measuring a frame already on screen is instant."""
    cra = ra if center_ra is None else center_ra
    cdec = dec if center_dec is None else center_dec
    fits_bytes, _ = await fetch_cutout_bytes(request, url, cra, cdec, size, north_up=True)
    try:
        async with _decode_slot(request):
            return await asyncio.to_thread(measure_photometry, fits_bytes, ra, dec)
    except (OSError, KeyError, ValueError, TypeError) as exc:
        raise HTTPException(502, f"Could not measure this image: {exc}") from exc
