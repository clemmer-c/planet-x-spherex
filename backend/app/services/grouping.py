"""Thin out a time-sorted frame list for playback.

SPHEREx looks at a given spot in bursts: several images minutes to days apart during one
sky pass, then nothing for about six months. For the test spot (RA 127.69, Dec -39.18,
band 2) that is 101 images in 12 planning periods across 3 passes.

Modes:
  all     every frame
  period  one frame per planning period (~3.5 days); the default
  pass    one frame per sky pass (a new pass starts after a gap of PASS_GAP_DAYS)

Within a group we keep the frame whose center is closest to the target, so the target sits
well inside the detector and the cutout isn't clipped at an edge.
"""

import math

GROUP_MODES = ("period", "pass", "all")
PASS_GAP_DAYS = 30.0


def angular_distance_deg(ra1: float, dec1: float, ra2: float, dec2: float) -> float:
    """Great-circle distance in degrees (haversine, stable for small angles)."""
    r1, d1, r2, d2 = map(math.radians, (ra1, dec1, ra2, dec2))
    h = math.sin((d2 - d1) / 2) ** 2 + math.cos(d1) * math.cos(d2) * math.sin((r2 - r1) / 2) ** 2
    return math.degrees(2 * math.asin(min(1.0, math.sqrt(h))))


def _pass_labels(frames: list[dict]) -> list[int]:
    labels, current, last_mjd = [], 0, None
    for f in frames:
        mjd = f.get("mjd_start")
        if mjd is not None and last_mjd is not None and mjd - last_mjd > PASS_GAP_DAYS:
            current += 1
        if mjd is not None:
            last_mjd = mjd
        labels.append(current)
    return labels


def _offset(frame: dict, ra: float | None, dec: float | None) -> float:
    """How far the target is from the image center. Moving-object frames carry their own
    offset_deg (the object moves, so there is no single target position)."""
    if frame.get("offset_deg") is not None:
        return frame["offset_deg"]
    if ra is None or dec is None or frame.get("center_ra") is None or frame.get("center_dec") is None:
        return math.inf
    return angular_distance_deg(ra, dec, frame["center_ra"], frame["center_dec"])


def group_frames(frames: list[dict], ra: float | None, dec: float | None, mode: str = "period") -> list[dict]:
    """Return one frame per group, oldest first, each with group_size = frames it stands for.

    `frames` must already be sorted oldest first (parse_sia_csv does this).
    """
    if mode not in GROUP_MODES:
        raise ValueError(f"group must be one of {GROUP_MODES}")
    if mode == "all":
        return [{**f, "group_size": 1} for f in frames]

    if mode == "period":
        keys = [f.get("planning_period") or f["obs_id"] for f in frames]
    else:
        keys = _pass_labels(frames)

    groups: dict = {}
    order = []
    for key, frame in zip(keys, frames):
        if key not in groups:
            groups[key] = []
            order.append(key)
        groups[key].append(frame)

    result = []
    for key in order:
        members = groups[key]
        best = min(members, key=lambda f: _offset(f, ra, dec))
        result.append({**best, "group_size": len(members)})
    result.sort(key=lambda f: (f.get("mjd_start") is None, f.get("mjd_start") or 0))
    return result
