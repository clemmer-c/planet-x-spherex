"""Colour images made from three SPHEREx bands.

SPHEREx sees in six infrared bands, none of them visible to the eye. To show colour we take
three of them and put them in the red, green and blue channels of an ordinary image. Longer
wavelength goes to red, so what looks red here really is "redder" (cooler, dustier) than what
looks blue. The default is bands 5, 3 and 1, which spread across SPHEREx's whole range:

    red   = band 5, 3.83-4.41 um
    green = band 3, 1.63-2.41 um
    blue  = band 1, 0.75-1.09 um

The six bands come from six separate detectors, and a given patch of sky passes across them at
different times, typically a day or two apart (measured on the Orion Nebula: median 1-2 days,
worst case under 6). Stars don't move in that time, so a composite of one patch of sky is
honest. A comet or asteroid does move, so it shows up in only one colour - which is itself a
nice way to spot it.
"""

import numpy as np

from app.services.grouping import angular_distance_deg

# Channel order is (red, green, blue): longest wavelength first.
DEFAULT_BANDS: tuple[int, int, int] = (5, 3, 1)

# How far in time a band's image may be from the reference image and still join the composite.
DEFAULT_MAX_GAP_DAYS = 7.0


def parse_bands(text: str | None) -> tuple[int, int, int]:
    """Read a "5,3,1" band list (red, green, blue). Raises ValueError if it isn't three bands 1-6."""
    if not text:
        return DEFAULT_BANDS
    parts = [p.strip() for p in text.split(",") if p.strip()]
    if len(parts) != 3:
        raise ValueError("bands must be three numbers, red first, e.g. 5,3,1")
    try:
        values = tuple(int(p) for p in parts)
    except ValueError as exc:
        raise ValueError("bands must be numbers between 1 and 6") from exc
    if any(not 1 <= v <= 6 for v in values):
        raise ValueError("bands must be between 1 and 6")
    if len(set(values)) != 3:
        raise ValueError("the three bands must be different")
    return values  # type: ignore[return-value]


def parse_limits(text: str | None) -> list[float] | None:
    """Read a "a,b,c" list of three display limits. None if absent; raises ValueError if malformed."""
    if not text:
        return None
    parts = [p.strip() for p in text.split(",") if p.strip()]
    if len(parts) != 3:
        raise ValueError("expected three comma-separated numbers, one per channel")
    try:
        return [float(p) for p in parts]
    except ValueError as exc:
        raise ValueError("expected three numbers") from exc


# A SPHEREx detector is 2040 pixels at 6.15 arcsec, about 3.49 degrees across, so its center is
# 1.74 degrees from each edge. A spot further than this from the center of an image sits close to
# the edge, and a cutout there is half off the detector - which in a colour image shows up as a
# hard seam where one band simply stops. We prefer frames that have the spot well inside.
WELL_INSIDE_DEG = 1.4


def pick_band_frames(
    frames: list[dict],
    mjd: float,
    bands: tuple[int, int, int] = DEFAULT_BANDS,
    max_gap_days: float = DEFAULT_MAX_GAP_DAYS,
    ra: float | None = None,
    dec: float | None = None,
    well_inside_deg: float = WELL_INSIDE_DEG,
) -> list[dict | None]:
    """For each band, the best frame near `mjd`, or None if that band has nothing close enough.

    First choice is the frame closest in time among those holding the spot well inside the
    detector. If that band has none of those within `max_gap_days`, the closest in time overall -
    an edge-on image of the right date beats no colour at all. `frames` is a parsed SIA list
    (every band) for the spot being viewed. Pass ra/dec to enable the edge check.
    """
    chosen: list[dict | None] = []
    for band in bands:
        candidates = [f for f in frames if f.get("detector") == band and f.get("mjd_start") is not None]
        inside = [f for f in candidates if _offset_from_center(f, ra, dec) <= well_inside_deg]
        chosen.append(_nearest_in_time(inside, mjd, max_gap_days) or _nearest_in_time(candidates, mjd, max_gap_days))
    return chosen


def _nearest_in_time(candidates: list[dict], mjd: float, max_gap_days: float) -> dict | None:
    if not candidates:
        return None
    best = min(candidates, key=lambda f: abs(f["mjd_start"] - mjd))
    return best if abs(best["mjd_start"] - mjd) <= max_gap_days else None


def _offset_from_center(frame: dict, ra: float | None, dec: float | None) -> float:
    if ra is None or dec is None or frame.get("center_ra") is None or frame.get("center_dec") is None:
        return 0.0  # nothing to judge by, so don't rule the frame out
    return angular_distance_deg(ra, dec, frame["center_ra"], frame["center_dec"])


# How hard the brightness is squashed, per stretch setting. Higher = faint things brought up more.
# 0 means no squashing at all (linear).
_SOFTENING = {"linear": 0.0, "asinh": 8.0, "log": 60.0}


def compose_rgb(
    channels: list[np.ndarray | None],
    stretch: str = "asinh",
    vmin: list[float] | None = None,
    vmax: list[float] | None = None,
) -> np.ndarray:
    """Stack three image arrays into one (height, width, 3) uint8 picture.

    Two steps, following Lupton et al. (2004), the method behind the familiar SDSS colour images:

    1. Put the bands on a common footing. Each is shifted by its own background level and divided
       by its own bright level (the limits from /api/color/scale, so a whole sequence of frames
       keeps the same colours instead of flickering). SPHEREx's bands differ by more than 10x in
       raw brightness, and without this the picture would be flooded by whichever band is strongest.
    2. Stretch the three together rather than one at a time: work out each pixel's overall
       brightness, squash that with arcsinh, and scale all three channels by the same factor.
       Colour then comes only from the ratio between bands, so a bright star stays white instead
       of turning whatever colour happens to saturate first. Pixels over the top of the range are
       scaled back together, again keeping the hue.

    Three kinds of missing data, handled differently. A band with no image at all near this date
    stands in with its nearest neighbour in wavelength, so the frame still appears and still looks
    like the rest of the sequence rather than turning a startling new colour. A hole burnt in one
    band by a saturated bright core is filled from the nearest band that did hold it, so the
    middle of a bright star or nebula shows as light rather than a black blob. Where a band's
    image simply stops - the three bands are separate pointings, so they never cover exactly the
    same patch - the picture goes black, because nothing was photographed there.
    """
    present = [c for c in channels if c is not None]
    if len(present) < 2:
        raise ValueError("need at least two bands to make a colour image")
    shape = present[0].shape
    if any(c.shape != shape for c in present):
        raise ValueError("the band images are different sizes")
    if stretch not in _SOFTENING:
        raise ValueError(f"stretch must be one of {tuple(_SOFTENING)}")

    normalized: list[np.ndarray | None] = []
    for i, data in enumerate(channels):
        if data is None:
            normalized.append(None)
            continue
        arr = np.asarray(data, dtype=float)
        finite = np.isfinite(arr)
        lo, hi = _channel_limits(arr, finite, vmin[i] if vmin else None, vmax[i] if vmax else None)
        normalized.append(np.where(finite, (arr - lo) / (hi - lo), np.nan))

    arrays = [_stand_in(normalized, i) for i in range(3)]
    unphotographed = np.zeros(shape, dtype=bool)
    for arr in arrays:
        unphotographed |= _outside_the_image(np.isnan(arr))
    arrays = [_patch_holes(arrays, i, unphotographed) for i in range(3)]

    rgb = np.stack(arrays, axis=-1)
    valid = np.isfinite(rgb).all(axis=-1) & ~unphotographed
    rgb = np.clip(np.nan_to_num(rgb, nan=0.0), 0.0, None)

    intensity = rgb.mean(axis=-1)
    q = _SOFTENING[stretch]
    with np.errstate(divide="ignore", invalid="ignore"):
        if q > 0:
            factor = np.arcsinh(q * intensity) / (np.arcsinh(q) * intensity)
        else:
            factor = np.ones_like(intensity)
        factor = np.where(intensity > 0, factor, 0.0)
    rgb *= factor[..., None]

    peak = rgb.max(axis=-1)
    over = peak > 1.0
    if over.any():  # keep the hue: pull all three channels back by the same amount
        rgb[over] /= peak[over][..., None]

    rgb = np.where(valid[..., None], rgb, 0.0)
    return np.round(np.clip(rgb, 0.0, 1.0) * 255.0).astype(np.uint8)


def _stand_in(normalized: list[np.ndarray | None], index: int) -> np.ndarray:
    """One channel's image, or - if that band has none at all - its nearest neighbour's.

    Channels run red, green, blue, which is also longest to shortest wavelength, so the channel
    next door is the closest thing the frame has to the missing one. Standing it in keeps the
    frame looking like the rest of the sequence: one missing its blue band still shows red dust
    where its neighbours show red dust, instead of turning magenta because the hole was filled
    with an average of the two bands that remain.
    """
    if normalized[index] is not None:
        return normalized[index]
    for other in sorted(range(len(normalized)), key=lambda j: (abs(j - index), j)):
        if normalized[other] is not None:
            return normalized[other]
    raise ValueError("no band has an image")  # unreachable: the caller needs two


def _outside_the_image(gaps: np.ndarray) -> np.ndarray:
    """Of the pixels a band has no value for, which ones lie outside the area it photographed.

    Two different things leave a band with no value. A cutout near the edge of a detector runs off
    it, leaving a blank region that reaches the edge of the picture: nothing was photographed
    there. The core of a very bright object saturates, leaving a hole surrounded on all sides by
    real sky: that was photographed, it just overflowed, and the other bands can stand in for it.
    Telling them apart is a flood fill inwards from the border.
    """
    if not gaps.any():
        return gaps
    outside = np.zeros_like(gaps)
    outside[0, :], outside[-1, :] = gaps[0, :], gaps[-1, :]
    outside[:, 0], outside[:, -1] = gaps[:, 0], gaps[:, -1]
    while True:
        grown = outside.copy()
        grown[1:, :] |= outside[:-1, :]
        grown[:-1, :] |= outside[1:, :]
        grown[:, 1:] |= outside[:, :-1]
        grown[:, :-1] |= outside[:, 1:]
        grown &= gaps
        if grown.sum() == outside.sum():
            return grown
        outside = grown


def _patch_holes(arrays: list[np.ndarray], index: int, unphotographed: np.ndarray) -> np.ndarray:
    """Fill one channel's saturated holes from the nearest band that has a value there.

    Only holes inside the photographed area are filled; `unphotographed` pixels are left alone
    for the caller to blacken. Channels run red, green, blue, so the channel next door is the
    closest thing in wavelength this frame has.
    """
    out = arrays[index]
    holes = np.isnan(out) & ~unphotographed
    if not holes.any():
        return out
    for other in sorted(range(len(arrays)), key=lambda j: (abs(j - index), j))[1:]:
        out = np.where(holes & np.isfinite(arrays[other]), arrays[other], out)
        holes = np.isnan(out) & ~unphotographed
        if not holes.any():
            break
    return out


def _channel_limits(arr, finite, vmin, vmax, lo_pct: float = 1.0, hi_pct: float = 99.5):
    """Background and bright level for one band.

    Each band's background drifts between frames: the zodiacal light model leaves a different
    residual every time, and the three bands of a colour image come from three separate
    exposures. A fixed background level would therefore make the colours shift from frame to
    frame. So we always measure the background on the frame in hand, and take only the *span*
    (how much brightness fits between black and white) from the caller's shared limits. The span
    is what sets the colour balance, so colours stay put across a sequence while each frame is
    still levelled against its own sky.
    """
    values = arr[finite]
    measured_lo, measured_hi = np.percentile(values, [lo_pct, hi_pct]) if values.size else (0.0, 1.0)
    lo = float(measured_lo)
    span = (vmax - vmin) if (vmin is not None and vmax is not None) else float(measured_hi - measured_lo)
    return (lo, lo + span) if span > 0 else (lo, lo + 1e-12)
