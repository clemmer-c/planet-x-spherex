"""GET /api/objects/{name}/frames: SPHEREx images of a named comet or asteroid (milestone 2)."""

from fastapi import APIRouter, HTTPException

from app.config import settings
from app.services.most import build_most_url

router = APIRouter(prefix="/api/objects", tags=["objects"])


@router.get("/{name}/frames")
async def object_frames(name: str):
    try:
        most_url = build_most_url(settings.most_endpoint, name)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    # TODO(milestone 2): fetch most_url, parse with services.most.parse_most_response,
    # and return frames with the object's predicted position for each one.
    raise HTTPException(501, {"message": "Object tracking is not built yet", "most_query": most_url})
