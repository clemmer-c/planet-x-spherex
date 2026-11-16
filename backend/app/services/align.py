"""Sub-pixel alignment between two pictures of the same patch of sky.

Every cutout is already resampled north up onto the same grid using the image's own sky
coordinates (fits_render.reproject_north_up). Those coordinates are good to about a second of arc,
a fraction of SPHEREx's 6.15″ pixels, but over a blink sequence that fraction still shows as stars
"breathing" a little from frame to frame, and in a difference image as a dark/bright pair on every
star. So we measure what is left over directly from the stars and resample once more with the
correction (loader.load_cutout(shift=...)), from the original pixels: one resampling, not two.

How: cross-correlation. Both pictures are cleaned (missing pixels filled with the sky level, the
smooth background removed, the brightest cores clipped so one saturated star can't dominate), a
window is applied, and the peak of their (gently whitened) cross-correlation gives the whole-pixel
offset. A Gaussian through the peak and its neighbours gives the fraction. Tested on synthetic
star fields to better than 0.05 px (tests/test_align.py).

The correction is only applied when the peak is clearly above the noise of the correlation
surface and the offset is small (at most MAX_SHIFT_PX). A large offset means something is wrong
with one image (or the field is mostly nebula), and we would rather show it as it is.
"""

from __future__ import annotations

import numpy as np

MAX_SHIFT_PX = 2.0
# The peak must beat the next-best match anywhere else by this factor, or we don't trust it.
MIN_QUALITY = 2.0
# Smallest offset worth resampling for, pixels.
MIN_APPLY_PX = 0.05


def _box_blur(a: np.ndarray, r: int) -> np.ndarray:
    """Mean over a (2r+1)^2 box, edges handled by clamping. Cheap background estimate."""
    k = 2 * r + 1
    p = np.pad(a, r, mode="edge")
    c = p.cumsum(0).cumsum(1)
    c = np.pad(c, ((1, 0), (1, 0)))
    s = c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]
    return s / (k * k)


def _prepare(img: np.ndarray) -> np.ndarray:
    a = np.asarray(img, dtype=float)
    finite = np.isfinite(a)
    if finite.sum() < 0.5 * a.size:
        raise ValueError("too few valid pixels")
    sky = float(np.median(a[finite]))
    a = np.where(finite, a, sky)
    r = max(3, min(a.shape) // 16)
    a = a - _box_blur(a, r)
    mad = float(np.median(np.abs(a - np.median(a)))) * 1.4826 or 1e-12
    # Keep stars, flatten noise, and cap cores so saturated or very bright objects don't decide.
    a = np.clip(a, 0, 50 * mad)
    a[a < 2 * mad] = 0
    wy = np.hanning(a.shape[0])
    wx = np.hanning(a.shape[1])
    return a * np.outer(wy, wx)


def _gauss_peak(m1: float, c0: float, p1: float) -> float:
    """Fractional position of a peak from three samples, fitting a Gaussian (a parabola through
    their logarithms; falls back to a plain parabola if a neighbour isn't positive)."""
    if m1 > 0 and p1 > 0 and c0 > 0:
        lm, lc, lp = np.log(m1), np.log(c0), np.log(p1)
        d = lm - 2 * lc + lp
        if d < 0:
            return float(np.clip(0.5 * (lm - lp) / d, -0.5, 0.5))
    d = m1 - 2 * c0 + p1
    if d >= 0:
        return 0.0
    return float(np.clip(0.5 * (m1 - p1) / d, -0.5, 0.5))


def measure_shift(reference: np.ndarray, image: np.ndarray, max_shift: float = MAX_SHIFT_PX) -> dict:
    """How far `image` is offset from `reference`, in pixels (dx = columns, dy = rows).

    A star at (col, row) in the reference sits at (col + dx, row + dy) in the image, so sampling
    the image at grid + (dx, dy) lines it up. Returns {dx, dy, quality, ok}; ok is False when the
    answer isn't trustworthy (dx/dy are then 0).
    """
    if reference.shape != image.shape:
        raise ValueError("pictures must be the same size")
    try:
        a = _prepare(reference)
        b = _prepare(image)
    except ValueError:
        return {"dx": 0.0, "dy": 0.0, "quality": 0.0, "ok": False}
    if not a.any() or not b.any():
        return {"dx": 0.0, "dy": 0.0, "quality": 0.0, "ok": False}
    fa = np.fft.fft2(a)
    fb = np.fft.fft2(b)
    # Plain cross-correlation, gently whitened: the peak keeps the smooth shape of the stars'
    # profile, so a fit through its top gives the fraction of a pixel without "pixel locking".
    cross = fb * np.conj(fa)
    cross /= np.sqrt(np.abs(cross)) + 1e-12
    corr = np.fft.fftshift(np.fft.ifft2(cross).real)
    h, w = corr.shape
    cy, cx = h // 2, w // 2
    reach = int(np.ceil(max_shift)) + 1
    win = corr[cy - reach : cy + reach + 1, cx - reach : cx + reach + 1]
    iy, ix = np.unravel_index(int(np.argmax(win)), win.shape)
    py, px = cy - reach + iy, cx - reach + ix
    peak = float(corr[py, px])
    # Quality: the peak against the strongest correlation anywhere else (3 px away or more).
    # Two pictures of the same stars give one clear peak; unrelated pictures give many similar ones.
    yy, xx = np.ogrid[:h, :w]
    elsewhere = corr[(yy - py) ** 2 + (xx - px) ** 2 > 9]
    rival = float(elsewhere.max()) if elsewhere.size else 0.0
    quality = peak / rival if rival > 0 else 0.0
    if peak <= 0 or not (0 < py < h - 1 and 0 < px < w - 1):
        return {"dx": 0.0, "dy": 0.0, "quality": round(quality, 2), "ok": False}
    fy = _gauss_peak(corr[py - 1, px], peak, corr[py + 1, px])
    fx = _gauss_peak(corr[py, px - 1], peak, corr[py, px + 1])
    dy = (py - cy) + fy
    dx = (px - cx) + fx
    ok = quality >= MIN_QUALITY and abs(dx) <= max_shift and abs(dy) <= max_shift
    if not ok:
        return {"dx": 0.0, "dy": 0.0, "quality": round(quality, 2), "ok": False}
    return {"dx": round(float(dx), 3), "dy": round(float(dy), 3), "quality": round(quality, 2), "ok": True}


def worth_applying(shift: dict | None) -> bool:
    return bool(shift and shift.get("ok") and np.hypot(shift["dx"], shift["dy"]) >= MIN_APPLY_PX)
