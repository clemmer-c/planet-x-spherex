"""Turn SPHEREx FITS data into web images (PNG).

A SPHEREx spectral image file has these extensions: IMAGE, FLAGS, VARIANCE, ZODI, PSF, WCS-WAVE.
The IMAGE is in MJy/sr and still includes zodiacal light (sunlight scattered by interplanetary dust).
Zodiacal light changes with the time of year, so for comparing epochs we subtract the ZODI model.

The stretch functions only need numpy and Pillow. astropy is imported only when reading FITS.
"""

import io

import numpy as np

# astropy logs an INFO line about SIP distortion terms for every SPHEREx header it reads
# ("CTYPE is missing a -SIP suffix"). The terms are applied correctly; the message is noise.
try:
    from astropy import log as _astropy_log

    _astropy_log.setLevel("WARNING")
except ImportError:  # pragma: no cover
    pass
from PIL import Image

STRETCHES = ("linear", "asinh", "log")


# VARIANCE is kept for the brightness error bars (services/photometry.py) and the noise level of
# difference images (services/difference.py).
KEEP_EXTENSIONS = ("IMAGE", "FLAGS", "VARIANCE", "ZODI")
# The wavelength lookup table. Tiny (one row, a 9x9 grid), but without it we can't say which
# wavelength a given pixel saw - see wavelength_at().
KEEP_TABLES = ("WCS-WAVE",)


def slim_cutout(fits_bytes: bytes) -> bytes:
    """Keep only the extensions we use (IMAGE, FLAGS, VARIANCE, ZODI, WCS-WAVE), for caching.

    An IRSA cutout is ~5.8 MB, and 83% of that is the PSF cube, which we never use. The slim
    copy is ~0.7 MB with the IMAGE header (and its sky and wavelength coordinates) unchanged.
    """
    from astropy.io import fits

    with fits.open(io.BytesIO(fits_bytes)) as hdul:
        keep = [fits.PrimaryHDU(header=hdul[0].header)]
        for name in KEEP_EXTENSIONS:
            if name in hdul:
                hdu = hdul[name]
                keep.append(fits.ImageHDU(data=hdu.data, header=hdu.header, name=name))
        for name in KEEP_TABLES:
            if name in hdul:
                hdu = hdul[name]
                keep.append(fits.BinTableHDU(data=hdu.data, header=hdu.header, name=name))
        out = io.BytesIO()
        fits.HDUList(keep).writeto(out)
    return out.getvalue()


def wavelength_at(fits_bytes: bytes, ra: float, dec: float) -> tuple[float, float] | None:
    """(wavelength, bandwidth) in microns that the pixel at (ra, dec) actually saw, or None.

    SPHEREx has no ordinary filters. Each detector sits behind a linear variable filter: a strip
    of filter whose colour changes steadily across the detector, like a rainbow. So "band 1" is
    really a range (0.75-1.09 um), and any one pixel sees only a narrow slice of it, about 1/40th
    of the wavelength wide. Which slice depends on where the spot landed on the detector, so the
    same star is seen at a different wavelength in every frame.

    The mapping is stored the standard FITS way (a "WAVE-TAB" lookup table, alternate WCS "W"
    in the IMAGE header, pointing at the WCS-WAVE extension), which astropy reads directly.
    """
    import warnings

    from astropy.io import fits
    from astropy.wcs import WCS

    with fits.open(io.BytesIO(fits_bytes)) as hdul:
        if "WCS-WAVE" not in hdul or "IMAGE" not in hdul:
            return None
        header = hdul["IMAGE"].header
        if "CTYPE1W" not in header:
            return None
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")  # SPHEREx headers carry SIP terms astropy grumbles about
            try:
                x, y = WCS(header).celestial.world_to_pixel_values(ra, dec)
                wave, width = WCS(header, fobj=hdul, key="W").pixel_to_world_values(x, y)
            except Exception:  # noqa: BLE001 - a malformed table just means "unknown"
                return None
    wave, width = float(wave), float(width)
    if not (np.isfinite(wave) and np.isfinite(width)) or wave <= 0:
        return None
    return wave, width


def read_spherex_image(fits_bytes: bytes, subtract_zodi: bool = True, fix_defects: bool = True):
    """Return (image array, astropy Header) from a SPHEREx spectral image or cutout."""
    from astropy.io import fits  # heavy import, only needed here

    with fits.open(io.BytesIO(fits_bytes)) as hdul:
        data = np.asarray(hdul["IMAGE"].data, dtype=float)
        if subtract_zodi and "ZODI" in hdul:
            data = data - np.asarray(hdul["ZODI"].data, dtype=float)
        if fix_defects and "FLAGS" in hdul:
            mask = defect_mask(np.asarray(hdul["FLAGS"].data), hdul["FLAGS"].header)
            data = fill_from_neighbors(data, mask)
        if fix_defects:
            data = fill_blank_pixels(data)
        header = hdul["IMAGE"].header.copy()
    return data, header


# Flag bits (FLAGS extension) for detector defects that never hold real sky signal. Bit numbers
# come from the FLAGS header (MP_* keywords); these defaults match QR2 in September 2026.
#
# We deliberately do NOT use TRANSIENT, OVERFLOW, SUR_ERROR, OUTLIER or PERSIST: checked against
# real frames, they are also set on bright and moving objects (Ceres, Pluto, 3I/ATLAS), so masking
# them would erase the very things this site is for. Cosmic-ray hits can't be told apart from real
# stars in a single frame either: SPHEREx's pixels are so large that a star centered on a pixel is
# 5-8x brighter than its neighbours, just like a cosmic ray. Those stay; the UI explains them.
DEFECT_FLAGS = {"MP_PHANTOM": 4, "MP_NONFUNC": 6, "MP_MISSING_DATA": 9, "MP_HOT": 10, "MP_COLD": 11}


def defect_mask(flags: np.ndarray, header=None) -> np.ndarray:
    bits = 0
    for key, default in DEFECT_FLAGS.items():
        bit = header.get(key, default) if header is not None else default
        bits |= 1 << int(bit)
    return (np.asarray(flags).astype(np.int64) & bits) != 0


def fill_blank_pixels(data: np.ndarray, passes: int = 60, bright_pct: float = 99.0) -> np.ndarray:
    """Fill NaN pixels inside the image so they don't show up as black holes.

    Most NaNs inside a SPHEREx image are saturated pixels (flagged OVERFLOW) in the cores of bright
    stars and nebulae, e.g. the Orion Nebula or Mira. A hole in a bright region is filled with the
    brightest neighbour, so the core looks white; elsewhere with the neighbours' median.

    Only holes enclosed by real sky are filled. A blank area that touches the edge of the cutout
    (the part beyond the detector) is left alone: nothing was photographed there, and it only turns
    black later, when the cutout is reprojected. Each pass fills the hole's rim one pixel deeper, so
    `passes` caps how wide a core can be closed: Mira's is about 16 pixels across.
    """
    holes = ~np.isfinite(data)
    if not holes.any() or holes.all():
        return data
    from numpy.lib.stride_tricks import sliding_window_view
    import warnings

    enclosed = holes & ~touches_border(holes)
    if not enclosed.any():
        return data
    finite = data[~holes]
    bright = np.percentile(finite, bright_pct)
    out = np.where(holes, np.nan, data)
    todo = enclosed.copy()
    for _ in range(passes):
        if not todo.any():
            break
        windows = sliding_window_view(np.pad(out, 1, constant_values=np.nan), (3, 3))
        ys, xs = np.nonzero(todo)
        patch = windows[ys, xs].reshape(len(ys), 9)
        known = np.isfinite(patch).sum(axis=1) >= 1
        if not known.any():
            break
        ys, xs, patch = ys[known], xs[known], patch[known]
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            med = np.nanmedian(patch, axis=1)
            mx = np.nanmax(patch, axis=1)
        out[ys, xs] = np.where(med >= bright, mx, med)
        todo[ys, xs] = False
    return out


def touches_border(mask: np.ndarray) -> np.ndarray:
    """The parts of `mask` connected (4-way) to the edge of the array: a flood fill from the border."""
    if not mask.any():
        return mask.copy()
    outside = np.zeros_like(mask)
    outside[0, :], outside[-1, :] = mask[0, :], mask[-1, :]
    outside[:, 0], outside[:, -1] = mask[:, 0], mask[:, -1]
    while True:
        grown = outside.copy()
        grown[1:, :] |= outside[:-1, :]
        grown[:-1, :] |= outside[1:, :]
        grown[:, 1:] |= outside[:, :-1]
        grown[:, :-1] |= outside[:, 1:]
        grown &= mask
        if grown.sum() == outside.sum():
            return grown
        outside = grown


def fill_from_neighbors(data: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """Replace masked pixels with the median of their unmasked 3x3 neighbours (NaN if none)."""
    if not mask.any():
        return data
    from numpy.lib.stride_tricks import sliding_window_view

    work = np.where(mask, np.nan, data)
    windows = sliding_window_view(np.pad(work, 1, constant_values=np.nan), (3, 3))
    ys, xs = np.nonzero(mask)
    patch = windows[ys, xs].reshape(len(ys), 9)
    with np.errstate(all="ignore"):
        import warnings

        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)  # all-NaN neighbourhoods
            fill = np.nanmedian(patch, axis=1)
    out = work.copy()
    out[ys, xs] = fill
    return out


SPHEREX_PIXEL_SCALE_ARCSEC = 6.15


def _bilinear(data: np.ndarray, x: np.ndarray, y: np.ndarray) -> np.ndarray:
    """Sample `data` at fractional pixel positions (0-based, x = column). NaN outside the image."""
    h, w = data.shape
    x0 = np.floor(x).astype(int)
    y0 = np.floor(y).astype(int)
    fx, fy = x - x0, y - y0
    inside = (x0 >= 0) & (y0 >= 0) & (x0 + 1 < w) & (y0 + 1 < h)
    x0c, y0c = np.clip(x0, 0, w - 2), np.clip(y0, 0, h - 2)
    v00 = data[y0c, x0c]
    v01 = data[y0c, x0c + 1]
    v10 = data[y0c + 1, x0c]
    v11 = data[y0c + 1, x0c + 1]
    out = v00 * (1 - fx) * (1 - fy) + v01 * fx * (1 - fy) + v10 * (1 - fx) * fy + v11 * fx * fy
    return np.where(inside, out, np.nan)


def reproject_north_up(
    data: np.ndarray,
    header,
    ra: float,
    dec: float,
    size_deg: float,
    pixel_scale_arcsec: float = SPHEREX_PIXEL_SCALE_ARCSEC,
    shift: tuple[float, float] | None = None,
) -> np.ndarray:
    """Resample an image onto a grid centered on (ra, dec) with north up and east left.

    shift=(dx, dy), in output pixels, samples at grid + shift instead: the sub-pixel correction
    measured by services/align.py, applied in the same single resampling.

    SPHEREx images come in the detector's own orientation, which changes from one sky pass
    to the next (about 193 degrees between the spring and autumn passes at our test spot).
    Without this, a blink sequence would show the star field rotating.
    Uses the image's own WCS, including its SIP distortion terms.
    """
    import warnings

    from astropy.wcs import WCS, FITSFixedWarning

    n = max(8, int(round(size_deg * 3600 / pixel_scale_arcsec)))
    step = pixel_scale_arcsec / 3600
    target = WCS(naxis=2)
    target.wcs.ctype = ["RA---TAN", "DEC--TAN"]
    target.wcs.crval = [ra, dec]
    target.wcs.crpix = [(n + 1) / 2, (n + 1) / 2]
    target.wcs.cdelt = [-step, step]  # RA grows to the left: east left, north up

    with warnings.catch_warnings():
        warnings.simplefilter("ignore", FITSFixedWarning)
        source = WCS(header).celestial

    ys, xs = np.mgrid[0:n, 0:n].astype(float)
    if shift is not None:
        xs += shift[0]
        ys += shift[1]
    world_ra, world_dec = target.pixel_to_world_values(xs, ys)
    src_x, src_y = source.world_to_pixel_values(world_ra, world_dec)
    return _bilinear(np.asarray(data, dtype=float), np.asarray(src_x), np.asarray(src_y))


def auto_limits(data: np.ndarray, lo_pct: float = 1.0, hi_pct: float = 99.5) -> tuple[float, float]:
    """Percentile display limits, ignoring NaN/inf. Used to set one scale for a whole sequence."""
    arr = np.asarray(data, dtype=float)
    finite = arr[np.isfinite(arr)]
    if finite.size == 0:
        raise ValueError("image has no valid pixels")
    lo, hi = np.percentile(finite, [lo_pct, hi_pct])
    if hi <= lo:
        hi = lo + 1e-12
    return float(lo), float(hi)


def stretch_to_uint8(
    data: np.ndarray,
    stretch: str = "asinh",
    vmin: float | None = None,
    vmax: float | None = None,
    lo_pct: float = 1.0,
    hi_pct: float = 99.5,
) -> np.ndarray:
    """Map image values to 0-255.

    Pass vmin/vmax to use the same scale for every frame in a blink sequence; otherwise
    each frame is scaled by its own percentiles and brightness will flicker between frames.
    NaN and inf pixels become black.
    """
    if stretch not in STRETCHES:
        raise ValueError(f"stretch must be one of {STRETCHES}")
    arr = np.asarray(data, dtype=float)
    finite = np.isfinite(arr)
    if not finite.any():
        return np.zeros(arr.shape, dtype=np.uint8)

    auto_lo, auto_hi = np.percentile(arr[finite], [lo_pct, hi_pct])
    lo = auto_lo if vmin is None else vmin
    hi = auto_hi if vmax is None else vmax
    if hi <= lo:
        hi = lo + 1e-12

    x = np.clip((np.where(finite, arr, lo) - lo) / (hi - lo), 0.0, 1.0)
    if stretch == "asinh":
        soft = 10.0
        x = np.arcsinh(x * soft) / np.arcsinh(soft)
    elif stretch == "log":
        x = np.log1p(x * 1000.0) / np.log1p(1000.0)
    x[~finite] = 0.0
    return np.round(x * 255.0).astype(np.uint8)


def to_png(pixels: np.ndarray) -> bytes:
    """Encode a uint8 array as PNG: 2D for grey, (height, width, 3) for colour.

    FITS rows start at the bottom of the image, so flip before saving for screen display.
    """
    buf = io.BytesIO()
    if pixels.dtype != np.uint8 or pixels.ndim not in (2, 3) or (pixels.ndim == 3 and pixels.shape[2] != 3):
        raise ValueError("expected a 2D uint8 array, or a 3-channel uint8 array")
    Image.fromarray(np.ascontiguousarray(np.flipud(pixels))).save(buf, format="PNG", optimize=True)
    return buf.getvalue()
