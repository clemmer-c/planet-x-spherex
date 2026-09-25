"""Warm the cache in the background, so a visitor's first click doesn't wait on IRSA.

The slowest thing on the site is the first search for a moving object: IRSA's Moving Object
Search Tool (MOST) works out the orbit and checks every SPHEREx exposure, which takes 5-25 s and
sometimes up to a minute. After that the answer is cached for a day. Each image cutout also takes
a few seconds from IRSA the first time, then comes from the cache.

So when the server starts, and again every PREWARM_INTERVAL_S (12 h by default, well inside the
one-day MOST cache), we ask our own API for exactly what the page asks for when someone clicks a
featured object: its image list and the cutouts of the frames shown first. The requests go
through the app itself (no network hop), so they fill the same cache entries a browser would.

The featured list below mirrors frontend/src/data/featured.js (tests/test_prewarm.py checks
they agree). The frontend's "fixed patch of sky" logic (lib/tracking.js) is mirrored in
`fixed_sky_frames` so we warm the frames a visitor will actually see.
"""

import asyncio
import logging
import math
import time
from datetime import datetime, timezone

import httpx

from app.config import settings
from app.services.grouping import angular_distance_deg

log = logging.getLogger("prewarm")

# id, MOST query, band, view, focus date. Keep in step with frontend/src/data/featured.js.
FEATURED = [
    {"id": "3i-atlas", "query": {"name": "3I"}, "band": 3, "view": "fixed", "focus": "2025-12-14T17:26:00Z"},
    {"id": "pluto", "query": {"naif_id": 999}, "band": 2, "view": "fixed", "focus": "2026-04-29T23:44:00Z"},
    {"id": "neptune", "query": {"name": "Neptune"}, "band": 3, "view": "fixed", "focus": "2025-06-24T11:06:00Z"},
    {"id": "ceres", "query": {"name": "Ceres"}, "band": 2, "view": "fixed", "focus": "2025-07-03T02:07:00Z"},
    {"id": "eros", "query": {"name": "Eros"}, "band": 2, "view": "follow", "focus": None},
]

# Featured stars (frontend/src/data/featuredSpots.js): id, position, band ("color" or 1-6).
FEATURED_SPOTS = [
    {"id": "barnard", "ra": 269.44628, "dec": 4.7682, "band": 3},
    {"id": "luhman16", "ra": 162.29535, "dec": -53.31689, "band": 5},
    {"id": "mira", "ra": 34.83663, "dec": -2.97764, "band": 3},
]
COLOR_DRIVER_BAND = 3  # colour pictures follow band 3's frames (frontend lib/renderers.js)

# Mirrors of the frontend's constants (lib/tracking.js, api/client.js).
MAX_OFFSET_DEG = 1.65
FIXED_MARGIN = 0.35
FRAMES_TO_WARM = 6  # the first frame shown plus the next few the player preloads
RETRY_AFTER_FAILURE_S = 15 * 60


def _parse_time(iso: str | None) -> float | None:
    if not iso:
        return None
    try:
        return datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def closest_frame_index(frames: list[dict], iso: str | None) -> int:
    """Same as closestFrameIndex in lib/tracking.js."""
    target = _parse_time(iso)
    if target is None or not frames:
        return 0
    best, best_diff = 0, math.inf
    for i, f in enumerate(frames):
        t = _parse_time(f.get("time_start"))
        if t is not None and abs(t - target) < best_diff:
            best, best_diff = i, abs(t - target)
    return best


def pick_anchor(all_frames: list[dict], focus: str | None) -> dict | None:
    """Same anchor ObjectExplorer picks for a featured object in the fixed view."""
    usable = [f for f in all_frames if f.get("offset_deg") is None or f["offset_deg"] < MAX_OFFSET_DEG]
    pool = usable or all_frames
    if not pool:
        return None
    f = pool[closest_frame_index(pool, focus)]
    return {"ra": f["object_ra"], "dec": f["object_dec"], "time": f.get("time_start")}


def fixed_sky_frames(all_frames: list[dict], anchor: dict, size_deg: float) -> list[dict]:
    """Same as fixedSkyFrames in lib/tracking.js."""
    keep = [
        f
        for f in all_frames
        if f.get("object_ra") is not None
        and angular_distance_deg(f["object_ra"], f["object_dec"], anchor["ra"], anchor["dec"]) < FIXED_MARGIN * size_deg
        and (f.get("offset_deg") is None or f["offset_deg"] < MAX_OFFSET_DEG)
    ]
    return sorted(keep, key=lambda f: f.get("mjd_start") or 0)


def frames_to_warm(frames: list[dict], start: int, count: int = FRAMES_TO_WARM) -> list[dict]:
    """The frame shown first and the next few after it (wrapping, like the player's preload)."""
    if not frames:
        return []
    return [frames[(start + k) % len(frames)] for k in range(min(count, len(frames)))]


async def _warm_object(client: httpx.AsyncClient, item: dict, size: float) -> str:
    base = dict(item["query"])
    base["band"] = item["band"]
    # One MOST search serves both groupings (the band and grouping are applied afterwards).
    period = await client.get("/api/objects/frames", params={**base, "group": "period"})
    period.raise_for_status()
    if item["view"] == "follow":
        frames = period.json()["frames"]
        start = closest_frame_index(frames, item["focus"])
        targets = [(f, f["object_ra"], f["object_dec"]) for f in frames_to_warm(frames, start)]
    else:
        every = await client.get("/api/objects/frames", params={**base, "group": "all"})
        every.raise_for_status()
        all_frames = every.json()["frames"]
        anchor = pick_anchor(all_frames, item["focus"])
        if anchor is None:
            return "no frames"
        fixed = fixed_sky_frames(all_frames, anchor, size)
        start = closest_frame_index(fixed, anchor["time"])
        targets = [(f, anchor["ra"], anchor["dec"]) for f in frames_to_warm(fixed, start)]
    for frame, ra, dec in targets:
        # frame-info loads (and caches) the same cutout the picture uses, without rendering it.
        await client.get("/api/frame-info", params={"url": frame["access_url"], "ra": ra, "dec": dec, "size": size})
    return f"ok ({len(targets)} frames)"


async def _warm_spot(client: httpx.AsyncClient, spot: dict, size: float) -> str:
    band = COLOR_DRIVER_BAND if spot["band"] == "color" else spot["band"]
    resp = await client.get("/api/frames", params={"ra": spot["ra"], "dec": spot["dec"], "band": band, "group": "period"})
    resp.raise_for_status()
    frames = frames_to_warm(resp.json()["frames"], 0)
    for frame in frames:
        await client.get(
            "/api/frame-info", params={"url": frame["access_url"], "ra": spot["ra"], "dec": spot["dec"], "size": size}
        )
    return f"ok ({len(frames)} frames)"


async def warm_once(app, status: dict[str, str] | None = None) -> dict:
    """Warm every featured object and star once. Never raises; returns a status per item.

    Pass `status` to watch progress: it is filled in as each item finishes.
    """
    status = {} if status is None else status
    size = settings.default_cutout_size_deg
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://prewarm", timeout=None) as client:
        jobs = [(item, _warm_object) for item in FEATURED] + [(spot, _warm_spot) for spot in FEATURED_SPOTS]
        for item, warm in jobs:
            status[item["id"]] = "working"
            try:
                status[item["id"]] = await warm(client, item, size)
            except httpx.HTTPStatusError as exc:
                try:
                    detail = exc.response.json().get("detail", "")
                except ValueError:
                    detail = ""
                status[item["id"]] = f"failed: {exc.response.status_code} {detail}".strip()
            except Exception as exc:  # noqa: BLE001 - warming is best effort
                status[item["id"]] = f"failed: {type(exc).__name__}: {exc}"
            log.info("prewarm %s: %s", item["id"], status[item["id"]])
    return status


async def warm_forever(app) -> None:
    """Warm now, then again every settings.prewarm_interval_s, recording progress on app.state."""
    while True:
        started = time.time()
        status: dict[str, str] = {}
        app.state.prewarm = {"state": "running", "started": _iso(started), "items": status}
        await warm_once(app, status)
        app.state.prewarm = {
            "state": "done",
            "started": _iso(started),
            "finished": _iso(time.time()),
            "seconds": round(time.time() - started, 1),
            "items": status,
        }
        # If IRSA was busy and something failed, try again soon rather than in 12 hours.
        failed = any(not str(v).startswith("ok") for v in status.values())
        await asyncio.sleep(min(settings.prewarm_interval_s, RETRY_AFTER_FAILURE_S) if failed else settings.prewarm_interval_s)


def _iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
