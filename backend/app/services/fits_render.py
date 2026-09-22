"""Turn SPHEREx FITS data into web images (PNG).

A SPHEREx spectral image file has these extensions: IMAGE, FLAGS, VARIANCE, ZODI, PSF, WCS-WAVE.
The IMAGE is in MJy/sr and still includes zodiacal light (sunlight scattered by interplanetary dust).
Zodiacal light changes with the time of year, so for comparing epochs we subtract the ZODI model.

The stretch functions only need numpy and Pillow. astropy is imported only when reading FITS.
"""

import io

import numpy as np
from PIL import Image

STRETCHES = ("linear", "asinh", "log")


def read_spherex_image(fits_bytes: bytes, subtract_zodi: bool = True):
    """Return (image array, astropy Header) from a SPHEREx spectral image or cutout."""
    from astropy.io import fits  # heavy import, only needed here

    with fits.open(io.BytesIO(fits_bytes)) as hdul:
        data = np.asarray(hdul["IMAGE"].data, dtype=float)
        if subtract_zodi and "ZODI" in hdul:
            data = data - np.asarray(hdul["ZODI"].data, dtype=float)
        header = hdul["IMAGE"].header.copy()
    return data, header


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
) -> np.ndarray:
    """Resample an image onto a grid centered on (ra, dec) with north up and east left.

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

    ys, xs = np.mgrid[0:n, 0:n]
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
    """Encode a 2D uint8 array as PNG. FITS rows start at the bottom, so flip for screen display."""
    buf = io.BytesIO()
    if pixels.ndim != 2 or pixels.dtype != np.uint8:
        raise ValueError("expected a 2D uint8 array")
    Image.fromarray(np.ascontiguousarray(np.flipud(pixels))).save(buf, format="PNG", optimize=True)
    return buf.getvalue()
