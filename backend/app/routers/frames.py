"""GET /api/frames: SPHEREx images covering a sky position, oldest first."""

import httpx
from fastapi import APIRouter, HTTPException, Query, Request, Response

from app.config import settings
from app.irsa import irsa_get
from app.models import Frame, FrameList
from app.routers.color import frames_all_bands
from app.services.grouping import GROUP_MODES, group_frames
from app.services.sia import build_sia_params, merge_releases, parse_sia_csv

router = APIRouter(prefix="/api", tags=["frames"])

DEFAULT_RADIUS_DEG = 0.01


@router.get("/frames", response_model=FrameList)
async def list_frames(
    request: Request,
    response: Response,
    ra: float = Query(..., ge=0, lt=360, description="Right ascension, degrees"),
    dec: float = Query(..., ge=-90, le=90, description="Declination, degrees"),
    radius: float = Query(DEFAULT_RADIUS_DEG, gt=0, le=1, description="Search radius, degrees"),
    band: int | None = Query(None, ge=1, le=6, description="SPHEREx band / detector 1-6"),
    group: str = Query(
        "period",
        pattern="^(" + "|".join(GROUP_MODES) + ")$",
        description="period = one per planning period, pass = one per sky pass, all = every frame",
    ),
):
    if radius == DEFAULT_RADIUS_DEG:
        # The usual case: reuse the day-cached six-band list the colour pictures and difference
        # images use too, so a spot is only searched at IRSA once a day.
        every = await frames_all_bands(request, ra, dec)
        all_frames = [f for f in every if band is None or f.get("detector") in (None, band)]
    else:
        lists = []
        for collection in settings.sia_collections:
            params = build_sia_params(ra, dec, radius, collection, band=band, max_records=settings.sia_max_records)
            try:
                resp = await irsa_get(request, settings.sia_endpoint, params=params)
                resp.raise_for_status()
            except httpx.HTTPError:
                continue
            lists.append(parse_sia_csv(resp.text, band=band))
        if not lists:
            raise HTTPException(502, "IRSA image search failed")
        all_frames = merge_releases(*lists)
    grouped = group_frames(all_frames, ra, dec, mode=group)
    # New SPHEREx data arrives weekly: an hour-old list is fine, and repeat visits are instant.
    response.headers["Cache-Control"] = "public, max-age=3600"
    return FrameList(
        ra=ra,
        dec=dec,
        radius_deg=radius,
        band=band,
        group=group,
        total_frames=len(all_frames),
        count=len(grouped),
        frames=[Frame(**f) for f in grouped],
    )
