"""GET /api/known: known asteroids, comets and planets in one SPHEREx image (services/known.py)."""

import asyncio
import json

import httpx
from fastapi import APIRouter, HTTPException, Query, Request

from app.config import settings
from app.irsa import irsa_get
from app.models import KnownObjects
from app.services.known import MJD_TO_JD, SKYBOT_URL, parse_skybot, search_radius_deg, skybot_params

router = APIRouter(prefix="/api", tags=["known"])

# Ephemerides for a past moment barely change (orbits are refined now and then), so a month is fine.
KNOWN_CACHE_S = 30 * 86400
# SkyBoT also answers "nothing here" (HTTP 204) now and then for a field that does hold objects,
# seen in September 2026 when several frames were asked about at once. So an empty answer is
# asked again once, and only remembered for an hour.
EMPTY_CACHE_S = 3600
EMPTY_RETRY_DELAY_S = 1.5


async def fetch_known(request: Request, ra: float, dec: float, size: float, mjd: float) -> list[dict]:
    """Known solar-system objects inside the size x size cutout centred on (ra, dec) at time `mjd`."""
    params = skybot_params(ra, dec, search_radius_deg(size), mjd + MJD_TO_JD)
    cache = request.app.state.cache
    key = "skybot|" + json.dumps(params, sort_keys=True)
    cached = cache.get(key, max_age_s=KNOWN_CACHE_S) or cache.get(key + "|empty", max_age_s=EMPTY_CACHE_S)
    if cached is None:
        for attempt in range(2):
            try:
                resp = await irsa_get(request, SKYBOT_URL, params=params, timeout=settings.skybot_timeout_s)
            except httpx.HTTPError as exc:
                raise HTTPException(502, f"SkyBoT (IMCCE) didn't answer: {exc or type(exc).__name__}") from exc
            if resp.status_code == 200 and resp.content.strip():
                cached = resp.content
                cache.set(key, cached)
                break
            if resp.status_code not in (200, 204):
                raise HTTPException(502, f"SkyBoT (IMCCE) answered {resp.status_code}")
            if attempt == 0:
                await asyncio.sleep(EMPTY_RETRY_DELAY_S)
        else:
            cached = b"[]"  # nothing known there (asked twice)
            cache.set(key + "|empty", cached)
    try:
        rows = json.loads(cached)
    except ValueError as exc:
        raise HTTPException(502, "SkyBoT (IMCCE) sent something that isn't JSON") from exc
    return parse_skybot(rows if isinstance(rows, list) else [], ra, dec, size)


@router.get("/known", response_model=KnownObjects)
async def known(
    request: Request,
    ra: float = Query(..., ge=0, lt=360, description="Centre of the picture"),
    dec: float = Query(..., ge=-90, le=90),
    mjd: float = Query(..., description="Time of the image (middle of the exposure), MJD"),
    size: float | None = Query(None, gt=0, description="Width of the picture, degrees"),
):
    size = size or settings.default_cutout_size_deg
    if size > settings.max_cutout_size_deg:
        raise HTTPException(400, f"size must be at most {settings.max_cutout_size_deg} degrees")
    objects = await fetch_known(request, ra, dec, size, mjd)
    return KnownObjects(objects=objects, source="SkyBoT (IMCCE, Paris Observatory)")
