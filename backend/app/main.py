"""FastAPI app. Run with:  uvicorn app.main:app --reload

In production (the Docker image) this one app serves both the API under /api and the built
website at /, so the whole site has a single address and needs no CORS setup.
"""

import asyncio
import contextlib
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.irsa import make_semaphore
from app.loader import make_decode_limit
from app.routers import changes, color, cutouts, flags, frames, known, objects
from app.services.cache import DiskCache
from app.services.flags import FlagStore
from app.services.prewarm import warm_forever


@asynccontextmanager
async def lifespan(app: FastAPI):
    # One shared HTTP client for all IRSA calls (connection reuse).
    app.state.http = httpx.AsyncClient(
        timeout=settings.http_timeout_s,
        follow_redirects=True,
        headers={"User-Agent": "planet-x-spherex (NASA Space Apps 2026)"},
    )
    app.state.cache = DiskCache(settings.cache_dir, max_bytes=settings.cache_max_mb * 1024 * 1024)
    app.state.irsa_limit = make_semaphore()
    app.state.decode_limit = make_decode_limit()
    app.state.flags = FlagStore(settings.database_url, settings.flags_sqlite_path)
    app.state.prewarm = {"state": "off" if not settings.prewarm else "starting"}
    warmer = asyncio.create_task(warm_forever(app)) if settings.prewarm else None
    yield
    if warmer:
        warmer.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await warmer
    await app.state.http.aclose()


app = FastAPI(title="SPHEREx Star Gazing API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)
app.add_middleware(GZipMiddleware, minimum_size=1024)  # shrinks the JS/CSS/JSON; PNGs are already compressed

app.include_router(frames.router)
app.include_router(cutouts.router)
app.include_router(objects.router)
app.include_router(color.router)
app.include_router(known.router)
app.include_router(changes.router)
app.include_router(flags.router)


@app.get("/api/health")
async def health():
    return {"status": "ok"}


@app.get("/api/prewarm")
async def prewarm_status(request: Request):
    """Whether the featured objects are cached yet (see services/prewarm.py). For checking a deploy."""
    return request.app.state.prewarm


# The built website. Mounted last so /api/... routes above always win.
_static = Path(settings.static_dir)
if _static.is_dir() and (_static / "index.html").exists():
    app.mount("/", StaticFiles(directory=_static, html=True), name="site")
