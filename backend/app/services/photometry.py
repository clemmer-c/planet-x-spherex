"""How bright something is in one SPHEREx image: aperture photometry.

We add up the light inside a small circle around the target (the aperture) and subtract the sky
level measured in a ring around it (the annulus). SPHEREx images are in MJy/sr per pixel, so the
sum is multiplied by one pixel's solid angle to give a flux density in millijanskys.

Choices, checked on real frames in September 2026:
  - aperture radius 2.5 px (15 arcsec). SPHEREx's point-spread function is about 5 arcsec wide
    (PSF_FWHM in the header), under one pixel, so 2.5 px holds nearly all of a star's light even
    when it falls between pixels. No aperture correction is applied: the few percent in the far
    wings is left out, the same way in every frame, so changes over time are what to read.
  - pixels on the aperture's edge count by the share of their area inside the circle.
  - sky annulus 5-9 px, sigma-clipped, so neighbouring stars in the ring don't bias the sky level.
  - the zodiacal light model is subtracted first, as for the pictures.
  - error bars come from the VARIANCE extension plus the uncertainty of the sky level.

Each image is measured at a slightly different wavelength (SPHEREx's filters change colour across
the detector, see fits_render.wavelength_at), so the wavelength is returned with every point:
a star's brightness really does differ between 1.1 and 1.5 um, which is not variability.

Very bright stars overflow the detector (FLAGS bit OVERFLOW, pixel values NaN): their brightness
can't be measured, and we say so instead of returning a number that is too low.
"""

import io
import math
import warnings

import numpy as np

from app.services.fits_render import defect_mask, fill_from_neighbors, touches_border, wavelength_at

PIXEL_SCALE_ARCSEC = 6.15
PIXEL_SR = (PIXEL_SCALE_ARCSEC / 206264.806) ** 2  # one pixel's solid angle, steradians
MJYSR_PIXEL_TO_MJY = PIXEL_SR * 1e9  # (MJy/sr) x (sr) -> MJy, then x 1e9 -> mJy
AB_ZERO_POINT_JY = 3631.0

APERTURE_PX = 2.5
ANNULUS_PX = (5.0, 9.0)
OVERFLOW_BIT_DEFAULT = 1


def ab_magnitude(flux_mjy: float) -> float | None:
    if flux_mjy is None or flux_mjy <= 0:
        return None
    return -2.5 * math.log10(flux_mjy / 1000.0 / AB_ZERO_POINT_JY)


def clipped_stats(values: np.ndarray, sigma: float = 3.0, iterations: int = 3) -> tuple[float, float, int]:
    """Median and standard deviation after removing outliers (e.g. stars in the sky ring)."""
    v = values[np.isfinite(values)]
    for _ in range(iterations):
        if v.size < 5:
            break
        med = np.median(v)
        std = 1.4826 * np.median(np.abs(v - med))
        if std <= 0:
            break
        keep = np.abs(v - med) <= sigma * std
        if keep.all():
            break
        v = v[keep]
    if v.size == 0:
        return float("nan"), float("nan"), 0
    return float(np.median(v)), float(np.std(v)), int(v.size)


def aperture_weights(r: np.ndarray, dx: np.ndarray, dy: np.ndarray, r_ap: float, sub: int = 7) -> np.ndarray:
    """Fraction of each pixel's area inside a circle of radius r_ap, by sampling sub x sub points.

    SPHEREx's pixels are big compared with a star, so counting whole pixels in or out would
    change the answer by several percent depending on where the star falls.
    """
    weight = (r <= r_ap - 0.75).astype(float)
    edge = (r > r_ap - 0.75) & (r < r_ap + 0.75)
    if edge.any():
        offsets = (np.arange(sub) + 0.5) / sub - 0.5
        ox, oy = np.meshgrid(offsets, offsets)
        ex, ey = dx[edge][:, None, None] + ox, dy[edge][:, None, None] + oy
        weight[edge] = (np.hypot(ex, ey) <= r_ap).mean(axis=(1, 2))
    return weight


def measure_arrays(
    image: np.ndarray,
    x: float,
    y: float,
    variance: np.ndarray | None = None,
    overflow: np.ndarray | None = None,
    r_ap: float = APERTURE_PX,
    annulus: tuple[float, float] = ANNULUS_PX,
) -> dict:
    """Photometry at 0-based pixel (x, y) of an image already cleaned of zodiacal light and defects.

    Returns {"status", "flux_mjy", "err_mjy"}; status is "ok", "saturated" or "off_image".
    """
    h, w = image.shape
    if not (r_ap <= x <= w - 1 - r_ap and r_ap <= y <= h - 1 - r_ap):
        return {"status": "off_image", "flux_mjy": None, "err_mjy": None}
    yy, xx = np.mgrid[0:h, 0:w]
    r = np.hypot(xx - x, yy - y)
    weight = aperture_weights(r, xx - x, yy - y, r_ap)  # share of each pixel inside the circle
    ap = weight > 0
    ring = (r >= annulus[0]) & (r <= annulus[1])

    blank = ~np.isfinite(image)
    off_detector = touches_border(blank)
    if (ap & off_detector).any():
        return {"status": "off_image", "flux_mjy": None, "err_mjy": None}
    if (ap & blank).any() or (overflow is not None and (ap & overflow).any()):
        return {"status": "saturated", "flux_mjy": None, "err_mjy": None}

    sky, sky_std, n_sky = clipped_stats(image[ring])
    if not np.isfinite(sky):
        return {"status": "off_image", "flux_mjy": None, "err_mjy": None}
    n_ap = float(weight.sum())
    total = float(np.sum(weight[ap] * (image[ap] - sky)))
    if variance is not None:
        var_sum = float(np.nansum(weight[ap] ** 2 * variance[ap]))
    else:
        var_sum = float(np.sum(weight[ap] ** 2) * sky_std**2)
    var_sky = (n_ap**2) * (sky_std**2) / max(n_sky, 1)
    return {
        "status": "ok",
        "flux_mjy": total * MJYSR_PIXEL_TO_MJY,
        "err_mjy": math.sqrt(max(var_sum + var_sky, 0.0)) * MJYSR_PIXEL_TO_MJY,
    }


def measure(fits_bytes: bytes, ra: float, dec: float) -> dict:
    """Brightness of whatever is at (ra, dec) in a SPHEREx cutout, plus the wavelength it was seen at.

    Returns {"status", "flux_mjy", "err_mjy", "ab_mag", "wavelength_um", "bandwidth_um"}.
    """
    from astropy.io import fits
    from astropy.wcs import WCS

    with fits.open(io.BytesIO(fits_bytes)) as hdul:
        image = np.asarray(hdul["IMAGE"].data, dtype=float)
        if "ZODI" in hdul:
            image = image - np.asarray(hdul["ZODI"].data, dtype=float)
        variance = np.asarray(hdul["VARIANCE"].data, dtype=float) if "VARIANCE" in hdul else None
        overflow = None
        if "FLAGS" in hdul:
            flags = np.asarray(hdul["FLAGS"].data).astype(np.int64)
            bit = int(hdul["FLAGS"].header.get("MP_OVERFLOW", OVERFLOW_BIT_DEFAULT))
            overflow = (flags >> bit) & 1 == 1
            image = fill_from_neighbors(image, defect_mask(flags, hdul["FLAGS"].header))
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            x, y = WCS(hdul["IMAGE"].header).celestial.world_to_pixel_values(ra, dec)
    result = measure_arrays(image, float(x), float(y), variance, overflow)
    result["ab_mag"] = ab_magnitude(result["flux_mjy"]) if result["status"] == "ok" else None
    wave = wavelength_at(fits_bytes, ra, dec)
    result["wavelength_um"] = round(wave[0], 4) if wave else None
    result["bandwidth_um"] = round(wave[1], 4) if wave else None
    for key in ("flux_mjy", "err_mjy"):
        if result[key] is not None:
            result[key] = round(result[key], 4)
    if result["ab_mag"] is not None:
        result["ab_mag"] = round(result["ab_mag"], 3)
    return result
