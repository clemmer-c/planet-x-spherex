"""Visitors' flags ("Flag something that moved") and the public Discovery log.

POST /api/flags                 submit positions of one thing in several frames; checked and stored
GET  /api/flags                 the public Discovery log (newest first) and counts per status
GET  /api/flags/{id}            one flag
GET  /api/flags/admin/all       everything, including unapproved names and notes (X-Admin-Token)
POST /api/flags/{id}/moderate   approve notes, hide, or mark confirmed/rejected (X-Admin-Token)

See services/flags.py for how a flag is judged.
"""

import asyncio
import hmac
import json
import math
from collections import Counter
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Header, HTTPException, Query, Request
from pydantic import BaseModel, Field, field_validator

from app.config import settings
from app.routers.known import fetch_known
from app.services.cutout import CutoutError, validate_image_url
from app.services.flags import (
    FRAMES_NEEDED,
    PIXEL_ARCSEC,
    STATUS_TEXT,
    assess,
    hash_ip,
    new_id,
    now_iso,
    public_view,
)
from app.services.known import MATCHABLE_VMAG

router = APIRouter(prefix="/api/flags", tags=["flags"])

MAX_DETECTIONS = 20
KNOWN_CHECK_FIELD_DEG = 0.06  # a small patch around each marked position
KNOWN_MATCH_ARCSEC = 3 * PIXEL_ARCSEC
MAX_KNOWN_CHECKS = 5
EXPOSURE_MID_DAYS = 57.5 / 86400


class Detection(BaseModel):
    access_url: str = Field(..., max_length=400)
    obs_id: str | None = Field(None, max_length=80)
    time: str = Field(..., max_length=40, description="Start of the exposure, ISO 8601 UTC")
    mjd: float
    ra: float = Field(..., ge=0, lt=360)
    dec: float = Field(..., ge=-90, le=90)

    @field_validator("access_url")
    @classmethod
    def spherex_only(cls, v: str) -> str:
        try:
            validate_image_url(v)
        except CutoutError as exc:
            raise ValueError(str(exc)) from exc
        return v

    @field_validator("time")
    @classmethod
    def iso_time(cls, v: str) -> str:
        datetime.fromisoformat(v.replace("Z", "+00:00"))
        return v


def _clean_text(v: str | None) -> str | None:
    if v is None:
        return None
    v = "".join(ch for ch in v if ch.isprintable() or ch in "\n").strip()
    return v or None


class FlagSubmission(BaseModel):
    mode: str = Field("spot", pattern="^(spot|object)$")
    band: int | None = Field(None, ge=1, le=6)
    target_label: str | None = Field(None, max_length=80)
    center_ra: float = Field(..., ge=0, lt=360)
    center_dec: float = Field(..., ge=-90, le=90)
    detections: list[Detection] = Field(..., min_length=1, max_length=MAX_DETECTIONS)
    name: str | None = Field(None, max_length=40)
    note: str | None = Field(None, max_length=500)
    website: str | None = Field(None, max_length=200, description="Leave empty (a trap for spam bots)")

    _clean = field_validator("name", "note", "target_label")(lambda cls, v: _clean_text(v))


class Moderation(BaseModel):
    approve_notes: bool | None = None
    hidden: bool | None = None
    status: str | None = Field(None, pattern="^(confirmed|rejected|clear)$")


def _store(request: Request):
    return request.app.state.flags


def _require_admin(token: str | None):
    if not settings.admin_token:
        raise HTTPException(503, "Moderation isn't set up: set ADMIN_TOKEN on the server")
    if not token or not hmac.compare_digest(token, settings.admin_token):
        raise HTTPException(403, "Wrong admin token")


async def _known_match(request: Request, detections: list[dict]) -> tuple[str | None, bool]:
    """(name of a known object at these positions, or None; whether the check could run)."""
    step = max(1, len(detections) // MAX_KNOWN_CHECKS)
    sample = detections[::step][:MAX_KNOWN_CHECKS]

    async def one(d):
        objs = await fetch_known(request, d["ra"], d["dec"], KNOWN_CHECK_FIELD_DEG, d["mjd"] + EXPOSURE_MID_DAYS)
        near = []
        for o in objs:
            if o["vmag"] is not None and o["vmag"] > MATCHABLE_VMAG:
                continue
            # Small patch, so a flat approximation of the distance is fine.
            dx = (o["ra"] - d["ra"] + 180) % 360 - 180
            dist = math.hypot(dx * math.cos(math.radians(d["dec"])), o["dec"] - d["dec"]) * 3600
            if dist <= max(KNOWN_MATCH_ARCSEC, 2 * (o.get("position_error_arcsec") or 0)):
                near.append(o["name"])
        return near

    try:
        results = await asyncio.gather(*(one(d) for d in sample))
    except HTTPException:
        return None, False
    tally = Counter(name for names in results for name in set(names))
    if not tally:
        return None, True
    name, hits = tally.most_common(1)[0]
    return (name if hits >= min(2, len(sample)) else None), True


@router.post("")
async def submit(request: Request, flag: FlagSubmission):
    if flag.website:  # filled in by a bot
        raise HTTPException(400, "Could not save this flag")
    store = _store(request)
    ip = request.client.host if request.client else "unknown"
    ip_hash = hash_ip(ip, settings.flag_salt)
    since = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat(timespec="seconds").replace("+00:00", "Z")
    if await asyncio.to_thread(store.count_since, ip_hash, since) >= settings.flags_per_hour:
        raise HTTPException(429, "That's a lot of flags in one hour - please wait a little and try again")

    detections = sorted((d.model_dump() for d in flag.detections), key=lambda d: d["time"])
    known_name, checked = await _known_match(request, detections)
    verdict = assess(detections, known_name)
    detail = verdict["detail"]
    if not checked and verdict["status"] in ("candidate", "needs-more-frames"):
        detail += " (The known-object service couldn't be reached, so this hasn't been checked against known asteroids yet.)"
    record = {
        "id": new_id(),
        "created_at": now_iso(),
        "status": verdict["status"],
        "status_detail": detail,
        "known_name": known_name,
        "mode": flag.mode,
        "band": flag.band,
        "target_label": flag.target_label,
        "center_ra": flag.center_ra,
        "center_dec": flag.center_dec,
        "n_frames": verdict["n_frames"],
        "first_time": detections[0]["time"],
        "last_time": detections[-1]["time"],
        "rate_arcsec_per_hour": verdict["rate_arcsec_per_hour"],
        "motion_arcsec": verdict["motion_arcsec"],
        "detections": json.dumps(detections),
        "name": flag.name,
        "note": flag.note,
        "notes_approved": 0,
        "hidden": 0,
        "reviewed_status": None,
        "ip_hash": ip_hash,
    }
    await asyncio.to_thread(store.add, record)
    return {**public_view(record), "frames_needed": FRAMES_NEEDED}


@router.get("")
async def discovery_log(request: Request, limit: int = Query(50, ge=1, le=200)):
    store = _store(request)
    rows, counts = await asyncio.gather(asyncio.to_thread(store.recent, limit), asyncio.to_thread(store.counts))
    return {
        "flags": [public_view(r) for r in rows],
        "counts": counts,
        "status_labels": STATUS_TEXT,
        "frames_needed": FRAMES_NEEDED,
        "permanent": store.postgres,  # False: a local SQLite file (wiped on Render's free plan)
    }


@router.get("/admin/all")
async def admin_all(
    request: Request, limit: int = Query(200, ge=1, le=500), x_admin_token: str | None = Header(None)
):
    _require_admin(x_admin_token)
    rows = await asyncio.to_thread(_store(request).recent, limit, True)
    out = []
    for r in rows:
        view = public_view(r)
        view.update(name=r.get("name"), note=r.get("note"), notes_approved=bool(r.get("notes_approved")),
                    hidden=bool(r.get("hidden")), automatic_status=r["status"])
        out.append(view)
    return {"flags": out}


@router.get("/{flag_id}")
async def one_flag(request: Request, flag_id: str):
    row = await asyncio.to_thread(_store(request).get, flag_id)
    if row is None or row.get("hidden"):
        raise HTTPException(404, "No such flag")
    return public_view(row)


@router.post("/{flag_id}/moderate")
async def moderate(request: Request, flag_id: str, change: Moderation, x_admin_token: str | None = Header(None)):
    _require_admin(x_admin_token)
    status = None if change.status in (None, "clear") else change.status
    row = await asyncio.to_thread(
        _store(request).moderate,
        flag_id,
        change.approve_notes,
        change.hidden,
        status,
        change.status == "clear",
    )
    if row is None:
        raise HTTPException(404, "No such flag")
    return public_view(row)
