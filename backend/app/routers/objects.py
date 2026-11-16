"""GET /api/objects/frames: SPHEREx images of a comet, asteroid or planet, oldest first.

Search by `name` (e.g. "Pluto", "C/2025 N1", "3I") or by `naif_id` (JPL's numeric ID, which is
what the frontend sends after someone picks from a list of matches).
"""

import httpx
from fastapi import APIRouter, HTTPException, Query, Request, Response
from fastapi.responses import JSONResponse

from app.config import settings
from app.irsa import irsa_get
from app.models import Frame, ObjectInfo, ObjectTrack
from app.services.grouping import GROUP_MODES, group_frames
from app.services.most import MostError, build_most_url, parse_most_response

router = APIRouter(prefix="/api/objects", tags=["objects"])


async def _fetch_most(request: Request, url: str) -> str:
    cache = request.app.state.cache
    cached = cache.get(url, max_age_s=settings.most_cache_s)
    if cached is not None:
        return cached.decode()
    try:
        resp = await irsa_get(request, url, timeout=settings.most_timeout_s)
    except httpx.TimeoutException as exc:
        # Seen September 2026: MOST sometimes stops answering for a while. Say so plainly.
        minutes = round(settings.most_timeout_s / 60)
        raise HTTPException(
            504,
            f"IRSA's moving-object service didn't answer within {minutes} minutes. It is probably busy; "
            "please try again in a few minutes.",
        ) from exc
    except httpx.HTTPError as exc:
        raise HTTPException(502, f"IRSA moving-object search failed: {exc or type(exc).__name__}") from exc
    if resp.status_code >= 500:
        raise HTTPException(502, f"IRSA moving-object search failed ({resp.status_code})")
    text = resp.text
    if resp.status_code == 200:  # only cache real results; name errors are cheap to repeat
        cache.set(url, text.encode())
    return text


@router.get(
    "/frames",
    response_model=ObjectTrack,
    responses={
        404: {"description": "JPL Horizons doesn't know the name"},
        409: {"description": "Several objects match; body has `matches` to choose from"},
    },
)
async def object_frames(
    request: Request,
    response: Response,
    name: str | None = Query(None, max_length=100, description='Object name or designation, e.g. "Pluto", "3I"'),
    naif_id: int | None = Query(None, description="JPL NAIF ID, e.g. 999 for Pluto"),
    band: int | None = Query(None, ge=1, le=6, description="SPHEREx band / detector 1-6"),
    group: str = Query("period", pattern="^(" + "|".join(GROUP_MODES) + ")$"),
):
    if naif_id is None and not (name and name.strip()):
        raise HTTPException(400, "Give a name or a naif_id")
    query = str(naif_id) if naif_id is not None else name.strip()

    try:
        text = await _fetch_most(request, build_most_url(settings.most_endpoint, name=name, naif_id=naif_id))
        obj, frames = parse_most_response(text, band=band)
    except MostError as err:
        if len(err.matches) == 1 and naif_id is None:
            # Only one real candidate (e.g. "Ceres"): retry with its ID instead of asking.
            naif_id = err.matches[0]["naif_id"]
            try:
                text = await _fetch_most(request, build_most_url(settings.most_endpoint, naif_id=naif_id))
                obj, frames = parse_most_response(text, band=band)
            except MostError as err2:
                raise HTTPException(404, err2.message) from err2
        elif err.ambiguous:
            return JSONResponse(status_code=409, content={"detail": err.message, "matches": err.matches})
        else:
            raise HTTPException(404, err.message) from err
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc

    grouped = group_frames(frames, None, None, mode=group)
    response.headers["Cache-Control"] = "public, max-age=3600"
    return ObjectTrack(
        object=ObjectInfo(name=obj.get("name"), query=query, naif_id=naif_id),
        band=band,
        group=group,
        total_frames=len(frames),
        count=len(grouped),
        frames=[Frame(**f) for f in grouped],
    )
