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


def read_spherex_image(fits_bytes: bytes, subtract_zodi: bool = True) -> tuple[np.ndarray, dict]:
    """Return (image array, header dict) from a SPHEREx spectral image or cutout."""
    from astropy.io import fits  # heavy import, only needed here

    with fits.open(io.BytesIO(fits_bytes)) as hdul:
        data = np.asarray(hdul["IMAGE"].data, dtype=float)
        if subtract_zodi and "ZODI" in hdul:
            data = data - np.asarray(hdul["ZODI"].data, dtype=float)
        header = dict(hdul["IMAGE"].header)
    return data, header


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
