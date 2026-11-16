"""Find SPHEREx images covering a sky position, using IRSA's SIA v2 service.

SIA v2 docs: https://irsa.ipac.caltech.edu/ibe/sia.html
We ask for CSV output so the result can be parsed with the standard library.
Column names follow the IVOA ObsCore standard (obs_id, access_url, t_min, em_min, ...).
"""

import csv
import io
import re
from datetime import datetime, timedelta, timezone

# Wavelength range of each SPHEREx band (= detector number), in microns.
# Source: SPHEREx Archive User Guide, "SPHEREx Data Products".
BAND_RANGES_UM: dict[int, tuple[float, float]] = {
    1: (0.75, 1.09),
    2: (1.10, 1.62),
    3: (1.63, 2.41),
    4: (2.42, 3.82),
    5: (3.83, 4.41),
    6: (4.42, 5.00),
}

# level2_2025W17_4B_0001_1D2_spx_l2b-v20-2025-240.fits
#        period     large small detector
_FILENAME_RE = re.compile(
    r"level2_(?P<period>\d{4}W\d{2}_\d[A-Z])_(?P<large>\d{4})_(?P<small>\d)D(?P<detector>[1-6])_"
)

_MJD_EPOCH = datetime(1858, 11, 17, tzinfo=timezone.utc)

# ..._spx_l2b-v27-2026-268.fits: processing version and date (year, day of year)
_VERSION_RE = re.compile(r"_spx_l2b-v(?P<version>\d+)-(?P<year>\d{4})-(?P<day>\d{3})")


def build_sia_params(
    ra: float,
    dec: float,
    radius_deg: float,
    collection: str,
    band: int | None = None,
    max_records: int = 500,
) -> list[tuple[str, str]]:
    """Query parameters for an SIA v2 search. A list of pairs, since SIA allows repeated keys."""
    if not 0 <= ra < 360:
        raise ValueError("ra must be in [0, 360) degrees")
    if not -90 <= dec <= 90:
        raise ValueError("dec must be in [-90, 90] degrees")
    if not 0 < radius_deg <= 1:
        raise ValueError("radius_deg must be in (0, 1]")

    params = [
        ("COLLECTION", collection),
        ("POS", f"CIRCLE {ra} {dec} {radius_deg}"),
        ("RESPONSEFORMAT", "CSV"),
        ("MAXREC", str(max_records)),
    ]
    if band is not None:
        if band not in BAND_RANGES_UM:
            raise ValueError("band must be 1-6")
        lo, hi = BAND_RANGES_UM[band]
        params.append(("BAND", f"{lo * 1e-6:.4e} {hi * 1e-6:.4e}"))  # SIA wants meters
    return params


def parse_filename(url_or_name: str) -> dict:
    """Pull planning period and detector out of a SPHEREx Level-2 filename. Empty dict if no match."""
    match = _FILENAME_RE.search(url_or_name)
    if not match:
        return {}
    return {"planning_period": match["period"], "detector": int(match["detector"])}


def mjd_to_iso(mjd: float) -> str:
    return (_MJD_EPOCH + timedelta(days=mjd)).strftime("%Y-%m-%dT%H:%M:%SZ")


def _float(value: str | None) -> float | None:
    try:
        return float(value) if value not in (None, "") else None
    except ValueError:
        return None


def parse_s_region(text: str | None) -> list[list[float]] | None:
    """Corners of an image's sky footprint from an ObsCore s_region string.

    IRSA returns them as "POLYGON ICRS ra1 dec1 ra2 dec2 ..." (the last corner repeats the
    first). We return [[ra, dec], ...] without the repeat, which is what the sky map draws as
    the outline of each SPHEREx image. Anything that isn't a polygon is ignored.
    """
    if not text:
        return None
    parts = text.replace(",", " ").split()
    numbers = []
    for part in parts:
        try:
            numbers.append(float(part))
        except ValueError:
            continue  # skip the "POLYGON" / "ICRS" words
    if len(numbers) < 6 or len(numbers) % 2:
        return None
    corners = [[numbers[i], numbers[i + 1]] for i in range(0, len(numbers), 2)]
    if len(corners) > 3 and corners[0] == corners[-1]:
        corners.pop()
    return corners if len(corners) >= 3 else None


def parse_sia_csv(text: str, band: int | None = None) -> list[dict]:
    """Turn SIA CSV output into frame dicts, keep only science images, sort oldest first.

    SIA also returns non-image rows for some collections; we keep rows whose access_url
    points at a Level-2 spectral image file.
    """
    frames = []
    for row in csv.DictReader(io.StringIO(text)):
        url = (row.get("access_url") or "").strip()
        if not url or "level2_" not in url:
            continue
        info = parse_filename(url)
        if band is not None and info.get("detector") not in (None, band):
            continue
        t_min, t_max = _float(row.get("t_min")), _float(row.get("t_max"))
        em_min, em_max = _float(row.get("em_min")), _float(row.get("em_max"))
        frames.append(
            {
                "obs_id": (row.get("obs_id") or url.rsplit("/", 1)[-1]).strip(),
                "access_url": url,
                "planning_period": info.get("planning_period"),
                "detector": info.get("detector"),
                "mjd_start": t_min,
                "time_start": mjd_to_iso(t_min) if t_min is not None else None,
                "time_end": mjd_to_iso(t_max) if t_max is not None else None,
                "wavelength_min_um": em_min * 1e6 if em_min is not None else None,
                "wavelength_max_um": em_max * 1e6 if em_max is not None else None,
                "center_ra": _float(row.get("s_ra")),  # image center, used to pick well-centered frames
                "center_dec": _float(row.get("s_dec")),
                "footprint": parse_s_region(row.get("s_region")),  # outline drawn on the sky map
            }
        )
    frames.sort(key=lambda f: (f["mjd_start"] is None, f["mjd_start"] or 0, f["obs_id"]))
    return frames


def exposure_key(url: str) -> str | None:
    """The same exposure has the same planning period, exposure number and detector in every
    release (DR1, QR3, ...); only the processing part of the name differs."""
    m = _FILENAME_RE.search(url)
    return f"{m['period']}_{m['large']}_{m['small']}D{m['detector']}" if m else None


def _processing(url: str) -> tuple[int, int, int]:
    m = _VERSION_RE.search(url)
    return (int(m["version"]), int(m["year"]), int(m["day"])) if m else (0, 0, 0)


def merge_releases(*frame_lists: list[dict]) -> list[dict]:
    """Combine frame lists from several collections, keeping one copy of each exposure: the one
    processed with the newest pipeline version (then the latest processing date). Oldest first."""
    best: dict[str, dict] = {}
    loose: list[dict] = []
    for frames in frame_lists:
        for f in frames:
            key = exposure_key(f["access_url"])
            if key is None:
                loose.append(f)
            elif key not in best or _processing(f["access_url"]) > _processing(best[key]["access_url"]):
                best[key] = f
    merged = list(best.values()) + loose
    merged.sort(key=lambda f: (f["mjd_start"] is None, f["mjd_start"] or 0, f["obs_id"]))
    return merged
