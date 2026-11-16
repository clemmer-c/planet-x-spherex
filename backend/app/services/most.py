"""Moving Object Search Tool (MOST): find SPHEREx images of a comet, asteroid or planet.

MOST API docs: https://irsa.ipac.caltech.edu/applications/MOST/MOSTProgramInterface.html

MOST asks JPL Horizons for the object's orbit, works out where the object was at each SPHEREx
exposure, and returns the images that covered it, one row per image (all six detectors), with
the object's predicted position in that image.

Response shapes seen from the live service (September 2026):
  success   HTTP 200, an IPAC table ("\\key = value" header lines, then "|col|col|" rows)
  ambiguous HTTP 400, "Object Name Error:" plus one line per match:
            "1 Ceres, Object Type=Asteroid, NAIF ID=20000001, Designation=A801 AA"
  not found HTTP 400, "Object Name Error:" ... "HORIZONS name lookup failed"
Names that work: "3I" or "C/2025 N1" (not "3I/ATLAS"), "Ceres" is ambiguous, NAIF IDs always work.
"""

import re
from urllib.parse import urlencode

from app.services.sia import mjd_to_iso, parse_filename

IRSA_BASE = "https://irsa.ipac.caltech.edu"

_MATCH_RE = re.compile(
    r"^(?P<name>.+?), Object Type=(?P<type>[^,]+), NAIF ID=(?P<naif>-?\d+), Designation=(?P<des>.*)$"
)


class MostError(Exception):
    """MOST couldn't resolve the object. `matches` lists candidates when the name was ambiguous."""

    def __init__(self, message: str, matches: list[dict] | None = None):
        super().__init__(message)
        self.message = message
        self.matches = matches or []

    @property
    def ambiguous(self) -> bool:
        return bool(self.matches)


def build_most_url(
    endpoint: str,
    name: str | None = None,
    naif_id: int | None = None,
    obs_begin: str | None = None,
    obs_end: str | None = None,
) -> str:
    """URL for a MOST search by name or NAIF ID. Dates are 'YYYY-MM-DD' (UT)."""
    params = {"catalog": "spherex", "output_mode": "Brief"}
    if naif_id is not None:
        params.update(input_type="naifid_input", obj_naifid=str(int(naif_id)))
    else:
        name = (name or "").strip()
        if not name or len(name) > 100:
            raise ValueError("object name must be 1-100 characters")
        params.update(input_type="name_input", obj_name=name)
    if obs_begin:
        params["obs_begin"] = obs_begin.replace("-", " ")
    if obs_end:
        params["obs_end"] = obs_end.replace("-", " ")
    return f"{endpoint}?{urlencode(params)}"


def parse_ipac_table(text: str) -> tuple[dict, list[dict]]:
    """Parse an IPAC ASCII table. Returns (header keywords, rows as dicts of strings or None).

    Column boundaries come from the '|' positions in the first header line; values sit
    between those positions on each data line. "null" becomes None.
    """
    keywords: dict[str, str] = {}
    header_lines: list[str] = []
    rows: list[dict] = []
    bounds: list[int] = []
    names: list[str] = []

    for line in text.splitlines():
        if not line.strip():
            continue
        if line.startswith("\\"):
            key, sep, value = line[1:].partition("=")
            if sep:
                keywords[key.strip()] = value.strip().strip('"').strip()
            continue
        if line.startswith("|"):
            header_lines.append(line)
            if len(header_lines) == 1:
                bounds = [i for i, ch in enumerate(line) if ch == "|"]
                names = [line[a + 1 : b].strip() for a, b in zip(bounds, bounds[1:])]
            continue
        if not bounds:
            continue
        row = {}
        for name, a, b in zip(names, bounds, bounds[1:]):
            value = line[a:b].strip()
            row[name] = None if value in ("", "null") else value
        rows.append(row)
    return keywords, rows


def _drop_duplicate_asteroid_ids(matches: list[dict]) -> list[dict]:
    """Horizons lists numbered asteroids under two IDs: 2000000+n and 20000000+n ("Ceres" gives
    2000001 and 20000001). MOST only accepts the second, so drop the first when both appear."""
    ids = {m["naif_id"] for m in matches}
    kept, seen = [], set()
    for m in matches:
        if 2_000_000 < m["naif_id"] < 3_000_000 and m["naif_id"] - 2_000_000 + 20_000_000 in ids:
            continue
        if m["naif_id"] in seen:  # "Eris" lists 20136199 twice under different names
            continue
        seen.add(m["naif_id"])
        kept.append(m)
    return kept


def parse_error(text: str) -> MostError:
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    matches = []
    for ln in lines:
        m = _MATCH_RE.match(ln)
        if m:
            des = m["des"].strip()
            matches.append(
                {
                    "name": m["name"].strip(),
                    "type": m["type"].strip(),
                    "naif_id": int(m["naif"]),
                    "designation": None if des in ("", "NO_VALUE") else des,
                }
            )
    # Barycenters (e.g. "Pluto Barycenter") are rarely what people mean; list them last.
    matches = sorted(_drop_duplicate_asteroid_ids(matches), key=lambda m: m["type"] == "Barycenter")
    if len(matches) == 1:
        # Only one real candidate left: tell the caller which ID to retry with.
        return MostError("That name needs a catalog number to be exact.", matches)
    if matches:
        return MostError("That name matches more than one object. Pick one.", matches)
    if any("lookup failed" in ln or "No matching" in ln for ln in lines):
        return MostError("JPL Horizons doesn't recognize that name.")
    detail = next((ln for ln in lines if not ln.startswith(("Object Name Error", "Workspace URL", "User Input"))), "")
    return MostError(f"The moving-object search failed. {detail}".strip())


def _f(value: str | None) -> float | None:
    try:
        return float(value) if value is not None else None
    except ValueError:
        return None


def _vmag(value: str | None) -> float | None:
    """MOST reports 99.0 when it has no brightness model (e.g. for planets)."""
    mag = _f(value)
    return None if mag is None or mag >= 90 else mag


def _corners(row: dict) -> list[list[float]] | None:
    corners = [[_f(row.get(f"ra{i}")), _f(row.get(f"dec{i}"))] for i in range(1, 5)]
    return corners if all(c[0] is not None and c[1] is not None for c in corners) else None


def parse_most_response(text: str, band: int | None = None) -> tuple[dict, list[dict]]:
    """Turn a MOST response into (object info, frames). Raises MostError for error responses.

    Frames use the same keys as services/sia.py, plus the object's predicted position
    (object_ra/object_dec) and its circumstances at that time.
    """
    if "|" not in text or "Object Name Error" in text[:200]:
        raise parse_error(text)
    keywords, rows = parse_ipac_table(text)

    obj = {
        "name": keywords.get("object_name"),
        "search_start": keywords.get("user_input_begin_time"),
        "search_end": keywords.get("user_input_end_time"),
    }

    frames = []
    for row in rows:
        uri = row.get("uri")
        if not uri or "level2_" not in uri:
            continue
        info = parse_filename(uri)
        if band is not None and info.get("detector") != band:
            continue
        mjd = _f(row.get("mjd_start"))
        mjd_end = _f(row.get("mjd_end"))
        frames.append(
            {
                "obs_id": row.get("observationid") or uri.rsplit("/", 1)[-1],
                "access_url": f"{IRSA_BASE}/{uri.lstrip('/')}",
                "planning_period": info.get("planning_period"),
                "detector": info.get("detector"),
                "mjd_start": mjd,
                "time_start": mjd_to_iso(mjd) if mjd is not None else None,
                "time_end": mjd_to_iso(mjd_end) if mjd_end is not None else None,
                "center_ra": _f(row.get("ra")),
                "center_dec": _f(row.get("dec")),
                "object_ra": _f(row.get("ra_obj")),
                "object_dec": _f(row.get("dec_obj")),
                "offset_deg": _f(row.get("dist_ctr")),  # object's distance from the image center
                "sun_distance_au": _f(row.get("sun_dist")),
                "earth_distance_au": _f(row.get("geo_dist")),
                "phase_angle_deg": _f(row.get("phase")),
                "predicted_vmag": _vmag(row.get("vmag")),
                # The image's four corners, like SIA's footprint (services/sia.py): the frontend
                # uses them to work out which wavelength the object fell on (lib/spectrum.js).
                "footprint": _corners(row),
            }
        )
    frames.sort(key=lambda f: (f["mjd_start"] is None, f["mjd_start"] or 0, f["obs_id"]))
    return obj, frames
