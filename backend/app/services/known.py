"""Which known asteroids, comets and planets were in a SPHEREx image, and where.

We ask SkyBoT (IMCCE, Paris Observatory: https://ssp.imcce.fr/webservices/skybot/), which
computes the position of every known solar-system body (1.4+ million of them) for a given time
and patch of sky. It answers in a few seconds as JSON, one row per object:
    {"Num": 1, "Name": "Ceres", "RA (hms)": "01 05 16.79", "DEC (dms)": "-05 23 12.84",
     "Class": "MB>Middle", "VMag (mag)": 8.9, "Err (arcsec)": 0.016,
     "dRA (arcsec/h)": 27.75, "dDEC (arcsec/h)": 2.93, "dg (ua)": 2.76, ...}
and with HTTP 204 (no body) when nothing is there. Checked September 2026: Ceres came back
0.3 arcsec from where IRSA's MOST puts it in the same SPHEREx frame.

Positions are for an observer at the centre of the Earth. SPHEREx orbits 700 km up, which shifts
nearby objects slightly (about 1 arcsec for a main-belt asteroid, up to ~10 arcsec for a
near-Earth one passing at 0.1 AU), so matches allow a few pixels of slack.

SkyBoT lists objects far too faint for SPHEREx too. Tested September 2026 on two ecliptic fields
(band 1, 0.5 degree): asteroids of V 14 and 16 showed up clearly in difference images and were
matched; ones of V 18-19.5 did not. So V <= 17 is marked "likely visible" (a rough guide, stated
as such in the UI), and only objects of V <= 19 are used to explain leftover spots.
"""

import math
from urllib.parse import quote

SKYBOT_URL = "https://ssp.imcce.fr/webservices/skybot/api/conesearch.php"
LIKELY_VISIBLE_VMAG = 17.0
# Fainter than this, an object is too faint to be what a leftover spot in a difference image is.
MATCHABLE_VMAG = 19.0
MJD_TO_JD = 2400000.5

KIND_BY_CLASS = [
    ("NEA", "Near-Earth asteroid"),
    ("Hungaria", "Hungaria asteroid"),
    ("Mars-Crosser", "Mars-crossing asteroid"),
    ("MB", "Main-belt asteroid"),
    ("Trojan", "Trojan asteroid"),
    ("Centaur", "Centaur"),
    ("KBO", "Kuiper belt object"),
    ("TNO", "Kuiper belt object"),
    ("Comet", "Comet"),
    ("Planet", "Planet"),
    ("Satellite", "Moon"),
    ("Dwarf", "Dwarf planet"),
]


def skybot_params(ra: float, dec: float, radius_deg: float, jd: float) -> dict:
    return {
        "-ep": f"{jd:.5f}",
        "-ra": f"{ra:.6f}",
        "-dec": f"{dec:.6f}",
        "-rd": f"{radius_deg:.4f}",
        "-mime": "json",
        "-output": "all",
        "-loc": "500",  # geocentric; see the module docstring
        "-objFilter": "111",  # asteroids, planets, comets
        "-refsys": "EQJ2000",
        "-from": "SPHEREx-Star-Gazing",
    }


def hms_to_deg(text: str) -> float:
    h, m, s = (float(p) for p in text.split())
    return 15.0 * (h + m / 60 + s / 3600)


def dms_to_deg(text: str) -> float:
    text = text.strip()
    sign = -1.0 if text.startswith("-") else 1.0
    d, m, s = (abs(float(p)) for p in text.lstrip("+-").split())
    return sign * (d + m / 60 + s / 3600)


def kind_of(skybot_class: str | None) -> str:
    text = skybot_class or ""
    for key, label in KIND_BY_CLASS:
        if text.startswith(key) or f">{key}" in text:
            return label
    return text or "Solar-system object"


def jpl_link(number: int | None, name: str, kind: str) -> str:
    """A page about the object at JPL: the Small-Body Database for asteroids and comets."""
    if kind in ("Planet", "Moon"):
        return "https://ssd.jpl.nasa.gov/horizons/app.html#/"
    key = str(number) if number else name
    return f"https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr={quote(key, safe='')}"


def project(ra: float, dec: float, ra0: float, dec0: float, size_deg: float) -> tuple[float, float] | None:
    """Where (ra, dec) lands in a north-up, east-left cutout of width size_deg centred on (ra0, dec0),
    as fractions of the width and height from the top-left corner. Mirrors projectToImage in the
    frontend (lib/tracking.js) and matches how fits_render.reproject_north_up lays out pixels."""
    r, d, r0, d0 = map(math.radians, (ra, dec, ra0, dec0))
    cosc = math.sin(d0) * math.sin(d) + math.cos(d0) * math.cos(d) * math.cos(r - r0)
    if cosc <= 0:
        return None
    xi = math.degrees(math.cos(d) * math.sin(r - r0) / cosc)
    eta = math.degrees((math.cos(d0) * math.sin(d) - math.sin(d0) * math.cos(d) * math.cos(r - r0)) / cosc)
    return 0.5 - xi / size_deg, 0.5 - eta / size_deg


def unproject(x: float, y: float, ra0: float, dec0: float, size_deg: float) -> tuple[float, float]:
    """Inverse of `project`: image fractions back to (ra, dec)."""
    xi = math.radians((0.5 - x) * size_deg)
    eta = math.radians((0.5 - y) * size_deg)
    d0, r0 = math.radians(dec0), math.radians(ra0)
    rho = math.hypot(xi, eta)
    if rho == 0:
        return ra0, dec0
    c = math.atan(rho)
    dec = math.asin(math.cos(c) * math.sin(d0) + eta * math.sin(c) * math.cos(d0) / rho)
    ra = r0 + math.atan2(xi * math.sin(c), rho * math.cos(d0) * math.cos(c) - eta * math.sin(d0) * math.sin(c))
    return math.degrees(ra) % 360.0, math.degrees(dec)


def parse_skybot(rows: list[dict] | None, ra0: float, dec0: float, size_deg: float) -> list[dict]:
    """SkyBoT's rows -> objects inside the cutout, brightest first, with their image positions."""
    objects = []
    for row in rows or []:
        try:
            ra = hms_to_deg(row["RA (hms)"])
            dec = dms_to_deg(row["DEC (dms)"])
        except (KeyError, ValueError, AttributeError):
            continue
        pos = project(ra, dec, ra0, dec0, size_deg)
        if pos is None or not (0 <= pos[0] <= 1 and 0 <= pos[1] <= 1):
            continue
        name = str(row.get("Name", "")).strip()
        number = row.get("Num")
        number = int(number) if isinstance(number, (int, float)) or str(number).isdigit() else None
        kind = kind_of(row.get("Class"))
        vmag = row.get("VMag (mag)")
        vmag = float(vmag) if isinstance(vmag, (int, float)) else None
        rate_ra = row.get("dRA (arcsec/h)")
        rate_dec = row.get("dDEC (arcsec/h)")
        rate = math.hypot(rate_ra, rate_dec) if isinstance(rate_ra, (int, float)) and isinstance(rate_dec, (int, float)) else None
        objects.append(
            {
                "name": f"({number}) {name}" if number else name,
                "number": number,
                "kind": kind,
                "ra": round(ra, 6),
                "dec": round(dec, 6),
                "x": round(pos[0], 5),
                "y": round(pos[1], 5),
                "vmag": vmag,
                "likely_visible": vmag is not None and vmag <= LIKELY_VISIBLE_VMAG,
                "rate_arcsec_per_hour": round(rate, 2) if rate is not None else None,
                # Direction of motion on the sky (SkyBoT's dRA already includes cos(dec)): east and
                # north positive. Drawn as an arrow on the picture.
                "rate_ra_arcsec_per_hour": round(float(rate_ra), 2) if rate is not None else None,
                "rate_dec_arcsec_per_hour": round(float(rate_dec), 2) if rate is not None else None,
                "distance_au": row.get("dg (ua)"),
                "position_error_arcsec": row.get("Err (arcsec)"),
                "link": jpl_link(number, name, kind),
            }
        )
    objects.sort(key=lambda o: (o["vmag"] is None, o["vmag"] if o["vmag"] is not None else 99))
    return objects


def search_radius_deg(size_deg: float) -> float:
    """A circle just big enough to cover the square cutout (half its diagonal, plus a little)."""
    return size_deg * 0.72
