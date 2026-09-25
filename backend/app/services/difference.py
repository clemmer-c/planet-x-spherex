"""Difference images: what changed in one frame compared with the usual sky.

The classic way to find things that move or change (used by every modern survey, and in spirit by
Clyde Tombaugh's blink comparator) is to subtract a picture of the "usual" sky from each new one.
Stars that stay put cancel out; anything that moved, appeared, faded or brightened is left over.

1. Reference: the median of several frames of the same patch (all reprojected north up with the
   zodiacal light removed), taken from *other* visits whenever possible: SPHEREx comes back to
   every spot each ~6 months, so an asteroid crossing it in one pass is gone in the others. The
   median also removes one-off cosmic-ray hits. (reference_for picks the frames per frame.)
2. Matching: before subtracting, each frame is scaled to the reference with a robust straight-line
   fit (frame = gain x reference + offset). SPHEREx sees each spot at a slightly different
   wavelength in every frame (its filters change colour across the detector), and the sky level
   drifts, so without this every star would leave a ghost. Stars with unusual colours can still
   leave faint leftovers, which the UI explains.
3. The difference is shown in two colours: orange where the frame is brighter than usual (something
   is there now), blue where it is fainter (something was there, or dimmed). A moving object leaves
   an orange spot at its new position.
4. Leftover bright spots stronger than 5x the noise are listed. Spots on top of a bright star are
   marked as likely star leftovers; the rest are "unexplained changes" worth a closer look.
"""

import io
import warnings

import numpy as np

MIN_FRAMES = 3
# A leftover on top of a star weaker than this share of the star's height is taken as the star not
# cancelling perfectly (SPHEREx sees each frame at a slightly different wavelength).
STAR_LEFTOVER_FRACTION = 0.6
DEFAULT_STAR_SHARE = 0.08


def _mad_sigma(values: np.ndarray) -> float:
    v = values[np.isfinite(values)]
    if v.size == 0:
        return float("nan")
    return float(1.4826 * np.median(np.abs(v - np.median(v))))


def match_to(reference: np.ndarray, frame: np.ndarray, iterations: int = 4) -> tuple[float, float]:
    """Gain and offset so that gain x reference + offset best matches `frame`, ignoring outliers.

    The gain is set by the stars (the sky between them only fixes the offset), so the first guess
    comes from the stars' brightness ratio, and later fits drop pixels that miss by more than
    3x the expected scatter (sky noise, plus a share of the star's brightness for the unavoidable
    star-to-star mismatch). A new bright dot on empty sky (a mover, a cosmic ray) is dropped that
    way, while stars are kept. The brightest 0.5% of the reference (saturated cores, which don't
    scale) are never used.
    """
    ok = np.isfinite(reference) & np.isfinite(frame)
    if ok.sum() < 20:
        return 1.0, 0.0
    ref, img = reference[ok].astype(float), frame[ok].astype(float)
    ref_level = float(np.median(ref))
    ref_sigma = _mad_sigma(ref) or 1e-12
    usable = ref <= np.percentile(ref, 99.5)
    offset = float(np.median(img - ref))
    stars = usable & (ref > ref_level + 10 * ref_sigma)
    if stars.sum() >= 5:
        img_level = float(np.median(img))
        gain = float(np.median((img[stars] - img_level) / (ref[stars] - ref_level)))
        offset = img_level - gain * ref_level
    else:
        gain = 1.0
    if not np.isfinite(gain) or gain <= 0:
        gain = 1.0
    height = np.clip(ref - ref_level, 0, None)
    for _ in range(iterations):
        resid = img - (gain * ref + offset)
        sky_sigma = _mad_sigma(resid[usable & ~stars]) if (usable & ~stars).sum() > 10 else _mad_sigma(resid)
        if not np.isfinite(sky_sigma) or sky_sigma == 0:
            break
        tolerance = 3 * np.sqrt(sky_sigma**2 + (0.15 * gain * height) ** 2)
        keep = usable & (np.abs(resid) <= tolerance)
        if keep.sum() < 10:
            break
        a = np.vstack([ref[keep], np.ones(keep.sum())]).T
        (new_gain, new_offset), *_ = np.linalg.lstsq(a, img[keep], rcond=None)
        if not np.isfinite(new_gain) or new_gain <= 0:
            break
        gain, offset = float(new_gain), float(new_offset)
    return float(gain), float(offset)


def build_stack(arrays: list[np.ndarray]) -> np.ndarray:
    """Stack the frames (float32, frames x height x width) after scaling each to a first-guess
    median, so they can be combined into a reference in any subset later."""
    if len(arrays) < MIN_FRAMES:
        raise ValueError(f"need at least {MIN_FRAMES} frames for a reference, got {len(arrays)}")
    shape = arrays[0].shape
    if any(a.shape != shape for a in arrays):
        raise ValueError("frames are different sizes")
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        stack = np.stack([np.asarray(a, dtype=np.float32) for a in arrays])
        first = np.nanmedian(stack, axis=0)
        for i in range(len(stack)):
            gain, offset = match_to(first, stack[i])
            stack[i] = (stack[i] - offset) / gain
    return stack


# A reference for a frame is built from frames taken at least this long before or after it.
# SPHEREx sees a spot in bursts, one per ~6-month sky pass, so this normally means "the other
# passes": anything that was moving through during this frame's pass is long gone from those.
OTHER_VISIT_DAYS = 10.0
# If there aren't enough of those, fall back to frames at least this far apart in time.
SAME_VISIT_HOURS = 2.0


def reference_for(stack: np.ndarray, mjds: list[float], mjd: float) -> tuple[np.ndarray, str]:
    """The usual sky to compare a frame taken at `mjd` against, and which kind was used.

    kind "other visits": median of frames from other sky passes (best: a slow mover in this pass
    can't leave a trace). "same visit": frames from the same pass but hours apart (a moving object
    may leave a faint blue ghost where it sat in several of them). "all": every frame.
    """
    times = np.asarray(mjds, dtype=float)
    for kind, far in (("other visits", OTHER_VISIT_DAYS), ("same visit", SAME_VISIT_HOURS / 24)):
        pick = np.abs(times - mjd) > far
        if pick.sum() >= MIN_FRAMES:
            break
    else:
        kind, pick = "all", np.ones(len(times), dtype=bool)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        subset = stack[pick]
        ref = np.nanmedian(subset, axis=0)
        count = np.isfinite(subset).sum(axis=0)
    ref[count < max(MIN_FRAMES, int(0.3 * len(subset)))] = np.nan
    return ref.astype(np.float32), kind


def build_reference(arrays: list[np.ndarray]) -> np.ndarray:
    """Median of all the frames after scaling (see build_stack). float32, NaN where too few frames
    had data (e.g. near a detector edge)."""
    stack = build_stack(arrays)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        ref = np.nanmedian(stack, axis=0)
        count = np.isfinite(stack).sum(axis=0)
    ref[count < max(MIN_FRAMES, int(0.3 * len(arrays)))] = np.nan
    return ref.astype(np.float32)


def difference(frame: np.ndarray, reference: np.ndarray) -> tuple[np.ndarray, np.ndarray, float]:
    """(frame minus the matched reference, expected noise per pixel, gain used).

    The expected noise has two parts. The sky's own noise, measured on the difference. And, on
    top of every star, a share of that star's brightness: SPHEREx's pixels are large compared with
    a star, and each frame sees it at a slightly different wavelength and sub-pixel position, so
    even a perfectly steady star leaves a leftover that grows with its brightness. That share is
    measured on the frame itself (typically 5-15%). Dividing by this noise is what makes a new
    faint dot on empty sky stand out while a bright star's small leftovers don't.
    """
    if frame.shape != reference.shape:
        raise ValueError("frame and reference are different sizes")
    gain, offset = match_to(reference, frame)
    model = gain * reference.astype(float) + offset
    diff = np.asarray(frame, dtype=float) - model
    sigma = _mad_sigma(diff)
    if not np.isfinite(sigma) or sigma <= 0:
        sigma = 1e-12
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        stars = np.clip(model - np.nanmedian(model), 0, None)
        bright = np.isfinite(diff) & (stars > 10 * sigma)
        if bright.sum() >= 10:
            share = float(1.4826 * np.median(np.abs(diff[bright]) / stars[bright]))
        else:
            share = DEFAULT_STAR_SHARE
    share = float(np.clip(share, 0.02, 0.5))
    noise = np.sqrt(sigma**2 + (share * np.nan_to_num(stars)) ** 2)
    return diff, noise, gain


# Colour-blind-safe diverging pair: orange for "brighter than usual", blue for "fainter".
BRIGHTER_RGB = np.array([255, 158, 44], dtype=float)
FAINTER_RGB = np.array([64, 156, 255], dtype=float)
NEUTRAL_RGB = np.array([14, 18, 22], dtype=float)


def diff_to_rgb(diff: np.ndarray, noise, limit_sigma: float = 12.0, floor_sigma: float = 2.0) -> np.ndarray:
    """(height, width, 3) uint8: orange where brighter than usual, blue where fainter, dark where
    unchanged. `noise` is a number or a per-pixel map (see `difference`).

    Changes within `floor_sigma` of the noise stay dark, so ordinary noise doesn't speckle the
    picture; colour then grows (with a gentle curve, so 5 sigma is already clearly tinted) until
    it is full at `limit_sigma`. No-data pixels are black."""
    finite = np.isfinite(diff)
    with np.errstate(divide="ignore", invalid="ignore"):
        snr = np.where(finite, diff, 0.0) / noise
    snr = np.nan_to_num(snr)
    t = np.clip((np.abs(snr) - floor_sigma) / (limit_sigma - floor_sigma), 0, 1) ** 0.6
    target = np.where((snr >= 0)[..., None], BRIGHTER_RGB, FAINTER_RGB)
    rgb = NEUTRAL_RGB + t[..., None] * (target - NEUTRAL_RGB)
    rgb[~finite] = 0.0
    return np.round(np.clip(rgb, 0, 255)).astype(np.uint8)


def _local_maxima(values: np.ndarray) -> np.ndarray:
    from numpy.lib.stride_tricks import sliding_window_view

    padded = np.pad(np.where(np.isfinite(values), values, -np.inf), 1, constant_values=-np.inf)
    windows = sliding_window_view(padded, (3, 3))
    return np.isfinite(values) & (values >= windows.max(axis=(2, 3)))


def _near_missing_data(diff: np.ndarray, reach: int = 2) -> np.ndarray:
    """Pixels within `reach` of the picture's border or of pixels with no data. Leftovers there are
    mostly edge effects (a detector edge, a frame that only partly covers the patch)."""
    from numpy.lib.stride_tricks import sliding_window_view

    blank = ~np.isfinite(diff)
    padded = np.pad(blank, reach, constant_values=True)
    k = 2 * reach + 1
    return sliding_window_view(padded, (k, k)).any(axis=(2, 3))


def find_residuals(
    diff: np.ndarray,
    noise,
    reference: np.ndarray,
    threshold: float = 7.0,
    max_count: int = 25,
    separation_px: float = 3.0,
    star_sigma: float = 30.0,
) -> list[dict]:
    """Bright leftovers in a difference image, strongest first, at least `separation_px` apart.

    The default threshold, 7 times the expected noise, keeps chance noise peaks out: a 0.5 degree
    picture has ~86,000 pixels, so even 5-sigma noise would turn up a few times per frame.

    Each is {"row", "col", "snr", "on_star", "sharp"} in array indices (row 0 = south):
      on_star  the reference has a bright star within 1 px, and the leftover is weaker than that
               star, so it is probably the star not cancelling perfectly (colour, pointing or
               saturation). Something brighter than the star beneath it counts as new.
      sharp    nearly all the light is in one pixel, the typical look of a cosmic-ray hit; real
               stars on SPHEREx's big pixels can look like this too, so it's a hint, not a verdict
    """
    snr = diff / noise
    peaks = _local_maxima(snr) & (snr > threshold) & ~_near_missing_data(diff)
    rows, cols = np.nonzero(peaks)
    if rows.size == 0:
        return []
    order = np.argsort(-snr[rows, cols])
    ref_sigma = _mad_sigma(reference)
    ref_level = float(np.nanmedian(reference))
    h, w = diff.shape
    out = []
    for i in order:
        r, c = int(rows[i]), int(cols[i])
        # One spot per blob: a bright leftover often has a few separate peaks.
        if any(abs(o["row"] - r) <= separation_px and abs(o["col"] - c) <= separation_px for o in out):
            continue
        if len(out) >= max_count:
            break
        r0, r1, c0, c1 = max(r - 1, 0), min(r + 2, h), max(c - 1, 0), min(c + 2, w)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            ref_peak = float(np.nanmax(reference[r0:r1, c0:c1])) if np.isfinite(reference[r0:r1, c0:c1]).any() else np.nan
        star_height = ref_peak - ref_level if np.isfinite(ref_peak) else 0.0
        on_star = bool(
            ref_sigma > 0 and star_height > star_sigma * ref_sigma and diff[r, c] < STAR_LEFTOVER_FRACTION * star_height
        )
        around = diff[r0:r1, c0:c1].copy()
        around[r - r0, c - c0] = np.nan
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            neighbour = float(np.nanmax(around)) if np.isfinite(around).any() else 0.0
        sharp = bool(neighbour < 0.2 * diff[r, c])
        out.append({"row": r, "col": c, "snr": round(float(snr[r, c]), 1), "on_star": on_star, "sharp": sharp})
    return out


def pixel_to_fraction(row: int, col: int, n: int) -> tuple[float, float]:
    """Array indices of a north-up cutout -> (x, y) fractions of the picture from its top-left."""
    return (col + 0.5) / n, 1.0 - (row + 0.5) / n


def to_npy(array: np.ndarray) -> bytes:
    buf = io.BytesIO()
    np.save(buf, np.asarray(array, dtype=np.float32), allow_pickle=False)
    return buf.getvalue()


def from_npy(data: bytes) -> np.ndarray:
    return np.load(io.BytesIO(data), allow_pickle=False)
