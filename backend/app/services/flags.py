"""Visitors' flags: "I think this moved", and whether the site agrees it's a candidate.

A flag is a set of positions of one thing in several SPHEREx frames, marked by a visitor. The site
then checks it the way an astronomer would before getting excited:

  1. Enough frames. One frame can't tell a moving object from a cosmic-ray hit, and any two
     points make a straight line, so at least FRAMES_NEEDED (3) are required.
  2. Steady motion. Asteroids and comets move in a (nearly) straight line at a steady speed over
     hours to days. The positions are fitted with one; if they scatter by more than
     MAX_SCATTER_PX pixels, they are probably unrelated spots.
  3. Actually moving. If it stays within one pixel, it isn't a moving object (it might be a
     variable star, a flare, or a detector artefact) - interesting, but a different thing.
  4. Not already known. Each position is checked against every known asteroid and comet
     (SkyBoT, see known.py). A match means the visitor re-found a known object: nice work, but
     not a discovery. (That check happens in routers/flags.py, which has the network access.)

Only what passes all four is a "candidate". People can review candidates; the site admin can mark
them confirmed or rejected.

Storage is a SQL database: Postgres in production (DATABASE_URL, e.g. a free Neon database), or a
local SQLite file when DATABASE_URL isn't set (development and tests). Render's free server
wipes its disk on every deploy, so SQLite there would lose every flag.
"""

import hashlib
import json
import math
import secrets
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path

FRAMES_NEEDED = 3
PIXEL_ARCSEC = 6.15
MAX_SCATTER_PX = 2.0  # rms distance from the best straight-line path
MIN_MOTION_PX = 1.0  # less than this over the whole span counts as "didn't move"

STATUS_TEXT = {
    "needs-more-frames": "Needs more frames",
    "inconsistent": "Positions don't line up",
    "stationary": "Didn't move",
    "known": "Known object",
    "candidate": "Candidate",
    "confirmed": "Confirmed",
    "rejected": "Rejected",
}


def _parse_time(text: str) -> datetime:
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


def fit_motion(detections: list[dict]) -> dict:
    """Straight-line, steady-speed fit to positions over time.

    detections: [{"ra", "dec", "time" (ISO)}] with distinct times. Works in arcseconds on a flat
    patch of sky centred on the mean position (fine over the few degrees an object crosses).
    Returns {"span_hours", "motion_arcsec", "rate_arcsec_per_hour", "direction_deg", "rms_arcsec"}.
    """
    ras = [d["ra"] for d in detections]
    decs = [d["dec"] for d in detections]
    ra0 = math.degrees(math.atan2(sum(math.sin(math.radians(r)) for r in ras), sum(math.cos(math.radians(r)) for r in ras)))
    dec0 = sum(decs) / len(decs)
    cosd = math.cos(math.radians(dec0))
    times = [_parse_time(d["time"]) for d in detections]
    t0 = min(times)
    t = [(x - t0).total_seconds() / 3600 for x in times]
    x = [((r - ra0 + 180) % 360 - 180) * cosd * 3600 for r in ras]  # east positive, arcsec
    y = [(dd - dec0) * 3600 for dd in decs]
    n = len(t)
    mt = sum(t) / n
    var_t = sum((ti - mt) ** 2 for ti in t)
    if var_t == 0:
        return {"span_hours": 0.0, "motion_arcsec": 0.0, "rate_arcsec_per_hour": None, "direction_deg": None, "rms_arcsec": None}

    def line(v):
        mv = sum(v) / n
        slope = sum((ti - mt) * (vi - mv) for ti, vi in zip(t, v)) / var_t
        return slope, mv - slope * mt

    sx, bx = line(x)
    sy, by = line(y)
    resid = [math.hypot(xi - (sx * ti + bx), yi - (sy * ti + by)) for ti, xi, yi in zip(t, x, y)]
    span = max(t) - min(t)
    rate = math.hypot(sx, sy)
    return {
        "span_hours": round(span, 3),
        "motion_arcsec": round(rate * span, 2),
        "rate_arcsec_per_hour": round(rate, 3),
        "direction_deg": round(math.degrees(math.atan2(sx, sy)) % 360, 1),  # from north through east
        "rms_arcsec": round(math.sqrt(sum(r * r for r in resid) / n), 2),
    }


def assess(detections: list[dict], known_name: str | None = None) -> dict:
    """Status of a flag from its positions: see the module docstring. Returns
    {"status", "detail", "n_frames", **fit_motion(...)}."""
    unique = {}
    for d in detections:
        unique.setdefault(d["time"], d)
    dets = sorted(unique.values(), key=lambda d: d["time"])
    n = len(dets)
    result = {"n_frames": n, "span_hours": None, "motion_arcsec": None, "rate_arcsec_per_hour": None,
              "direction_deg": None, "rms_arcsec": None}
    if n >= 2:
        result.update(fit_motion(dets))
    if known_name:
        result.update(status="known", detail=f"This is {known_name}, a known object. Well spotted - it's already catalogued.")
        return result
    if n < FRAMES_NEEDED:
        more = FRAMES_NEEDED - n
        result.update(
            status="needs-more-frames",
            detail=f"Marked in {n} frame{'s' if n != 1 else ''}. Mark the same thing in {more} more frame"
            f"{'s' if more != 1 else ''} so the site can check that it moves steadily.",
        )
        return result
    if (result["motion_arcsec"] or 0) < MIN_MOTION_PX * PIXEL_ARCSEC:
        result.update(
            status="stationary",
            detail="It stayed in the same place, so it isn't a moving object. It could be a star that "
            "changes brightness, a flare, or a detector glitch.",
        )
        return result
    if (result["rms_arcsec"] or 0) > MAX_SCATTER_PX * PIXEL_ARCSEC:
        result.update(
            status="inconsistent",
            detail="The positions don't line up along one steady path, so they are probably different "
            "things (often cosmic-ray hits).",
        )
        return result
    result.update(
        status="candidate",
        detail=f"Moves steadily across {n} frames and matches no known asteroid or comet. A candidate "
        "worth a closer look.",
    )
    return result


# ---- Storage ----

SCHEMA = """
CREATE TABLE IF NOT EXISTS flags (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    status TEXT NOT NULL,
    status_detail TEXT,
    known_name TEXT,
    mode TEXT,
    band INTEGER,
    target_label TEXT,
    center_ra DOUBLE PRECISION,
    center_dec DOUBLE PRECISION,
    n_frames INTEGER,
    first_time TEXT,
    last_time TEXT,
    rate_arcsec_per_hour DOUBLE PRECISION,
    motion_arcsec DOUBLE PRECISION,
    detections TEXT NOT NULL,
    name TEXT,
    note TEXT,
    notes_approved INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0,
    reviewed_status TEXT,
    ip_hash TEXT
)
"""
INDEX = "CREATE INDEX IF NOT EXISTS flags_created ON flags (created_at)"

COLUMNS = [
    "id", "created_at", "status", "status_detail", "known_name", "mode", "band", "target_label",
    "center_ra", "center_dec", "n_frames", "first_time", "last_time", "rate_arcsec_per_hour",
    "motion_arcsec", "detections", "name", "note", "notes_approved", "hidden", "reviewed_status", "ip_hash",
]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def new_id() -> str:
    return secrets.token_hex(5)


def hash_ip(ip: str, salt: str) -> str:
    return hashlib.sha256(f"{salt}|{ip}".encode()).hexdigest()[:20]


class FlagStore:
    """A small table of flags in Postgres (database_url set) or SQLite (a file path)."""

    def __init__(self, database_url: str | None = None, sqlite_path: str | Path = ".data/flags.sqlite3"):
        self.postgres = bool(database_url) and database_url.startswith(("postgres://", "postgresql://"))
        self.database_url = database_url
        self.sqlite_path = Path(sqlite_path)
        self._lock = threading.Lock()
        self._ready = False

    @property
    def kind(self) -> str:
        return "postgres" if self.postgres else "sqlite"

    def _connect(self):
        if self.postgres:
            import psycopg

            return psycopg.connect(self.database_url, autocommit=True, connect_timeout=15)
        self.sqlite_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(self.sqlite_path, timeout=10)
        conn.isolation_level = None  # autocommit
        return conn

    def _sql(self, query: str) -> str:
        return query.replace("?", "%s") if self.postgres else query

    def _run(self, query: str, params: tuple = (), fetch: bool = False):
        with self._lock:
            conn = self._connect()
            try:
                if not self._ready:
                    conn.execute(SCHEMA)
                    conn.execute(INDEX)
                    self._ready = True
                cur = conn.execute(self._sql(query), params)
                return cur.fetchall() if fetch else None
            finally:
                conn.close()

    def _rows(self, query: str, params: tuple = ()) -> list[dict]:
        return [dict(zip(COLUMNS, row)) for row in self._run(query, params, fetch=True)]

    def add(self, record: dict) -> dict:
        values = tuple(record.get(c) for c in COLUMNS)
        placeholders = ", ".join("?" for _ in COLUMNS)
        self._run(f"INSERT INTO flags ({', '.join(COLUMNS)}) VALUES ({placeholders})", values)
        return record

    def get(self, flag_id: str) -> dict | None:
        rows = self._rows(f"SELECT {', '.join(COLUMNS)} FROM flags WHERE id = ?", (flag_id,))
        return rows[0] if rows else None

    def recent(self, limit: int = 50, include_hidden: bool = False) -> list[dict]:
        where = "" if include_hidden else "WHERE hidden = 0"
        return self._rows(f"SELECT {', '.join(COLUMNS)} FROM flags {where} ORDER BY created_at DESC LIMIT ?", (limit,))

    def count_since(self, ip_hash: str, since_iso: str) -> int:
        rows = self._run("SELECT COUNT(*) FROM flags WHERE ip_hash = ? AND created_at >= ?", (ip_hash, since_iso), fetch=True)
        return int(rows[0][0])

    def counts(self) -> dict:
        rows = self._run(
            "SELECT COALESCE(reviewed_status, status), COUNT(*) FROM flags WHERE hidden = 0 GROUP BY COALESCE(reviewed_status, status)",
            fetch=True,
        )
        return {status: int(n) for status, n in rows}

    def moderate(self, flag_id: str, approve_notes=None, hidden=None, reviewed_status=None, clear_review=False) -> dict | None:
        sets, params = [], []
        if approve_notes is not None:
            sets.append("notes_approved = ?")
            params.append(1 if approve_notes else 0)
        if hidden is not None:
            sets.append("hidden = ?")
            params.append(1 if hidden else 0)
        if reviewed_status is not None or clear_review:
            sets.append("reviewed_status = ?")
            params.append(reviewed_status)
        if sets:
            self._run(f"UPDATE flags SET {', '.join(sets)} WHERE id = ?", (*params, flag_id))
        return self.get(flag_id)


def public_view(row: dict) -> dict:
    """What anyone may see: positions, dates and status always; the visitor's name and note only
    once approved (notes are free text, so they wait for a person to check them)."""
    detections = json.loads(row["detections"]) if isinstance(row["detections"], str) else row["detections"]
    status = row.get("reviewed_status") or row["status"]
    approved = bool(row.get("notes_approved"))
    return {
        "id": row["id"],
        "created_at": row["created_at"],
        "status": status,
        "status_label": STATUS_TEXT.get(status, status),
        "status_detail": row.get("status_detail"),
        "reviewed": bool(row.get("reviewed_status")),
        "known_name": row.get("known_name"),
        "mode": row.get("mode"),
        "band": row.get("band"),
        "target_label": row.get("target_label"),
        "center_ra": row.get("center_ra"),
        "center_dec": row.get("center_dec"),
        "n_frames": row.get("n_frames"),
        "first_time": row.get("first_time"),
        "last_time": row.get("last_time"),
        "rate_arcsec_per_hour": row.get("rate_arcsec_per_hour"),
        "motion_arcsec": row.get("motion_arcsec"),
        "detections": [
            {k: d.get(k) for k in ("time", "ra", "dec", "obs_id", "access_url", "mjd")} for d in detections
        ],
        "name": row.get("name") if approved else None,
        "note": row.get("note") if approved else None,
        "note_pending": bool((row.get("note") or row.get("name")) and not approved),
    }
