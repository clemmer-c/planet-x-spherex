"""GET /api/frames: every SPHEREx image covering a sky position, oldest first."""

import httpx
from fastapi import APIRouter, HTTPException, Query, Request

from app.config import settings
from app.models import Frame, FrameList
from app.services.sia import build_sia_params, parse_sia_csv

router = APIRouter(prefix="/api", tags=["frames"])


@router.get("/frames", response_model=FrameList)
async def list_frames(
    request: Request,
    ra: float = Query(..., ge=0, lt=360, description="Right ascension, degrees"),
    dec: float = Query(..., ge=-90, le=90, description="Declination, degrees"),
    radius: float = Query(0.01, gt=0, le=1, description="Search radius, degrees"),
    band: int | None = Query(None, ge=1, le=6, description="SPHEREx band / detector 1-6"),
):
    params = build_sia_params(
        ra, dec, radius, settings.sia_collection, band=band, max_records=settings.sia_max_records
    )
    client: httpx.AsyncClient = request.app.state.http
    try:
        resp = await client.get(settings.sia_endpoint, params=params)
        resp.raise_for_status()
    except httpx.HTTPError as exc:
        raise HTTPException(502, f"IRSA image search failed: {exc}") from exc

    frames = [Frame(**f) for f in parse_sia_csv(resp.text, band=band)]
    return FrameList(ra=ra, dec=dec, radius_deg=radius, band=band, count=len(frames), frames=frames)
