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


@app.get("/api/stats")
async def stats(request: Request):
    """How the server's caches are doing (for checking performance after a deploy)."""
    state = request.app.state
    pngs = state.pngs.stats() if hasattr(state, "pngs") else {}
    arrays = getattr(state, "arrays", None)
    return {
        "pictures_in_memory": pngs,
        "arrays_in_memory": {"items": len(arrays.items), "bytes": arrays.size} if arrays else {},
        "downloads_in_flight": len(getattr(state, "inflight", {})),
        "disk_cache_bytes": state.cache.size_bytes,
    }


@app.get("/api/prewarm")
async def prewarm_status(request: Request):
    """Whether the featured objects are cached yet (see services/prewarm.py). For checking a deploy."""
    return request.app.state.prewarm


class SiteFiles(StaticFiles):
    """The built website, with caching that suits it.

    Vite puts a content hash in every file name under assets/, so those never change and browsers
    may keep them for a year. index.html (and anything else) is checked each visit, so a new
    deploy shows up at once.
    """

    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            immutable = path.startswith("assets/")
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable" if immutable else "no-cache"
        return response


class CompressText(GZipMiddleware):
    """gzip for text (the site's JavaScript, CSS and JSON answers), not for PNGs, which are already
    compressed: on the free server's small CPU that would only slow them down."""

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope.get("path", "").endswith((".png", ".woff2", ".woff")):
            await self.app(scope, receive, send)
            return
        await super().__call__(scope, receive, send)


app.add_middleware(CompressText, minimum_size=1000, compresslevel=6)

# The built website. Mounted last so /api/... routes above always win.
_static = Path(settings.static_dir)
if _static.is_dir() and (_static / "index.html").exists():
    app.mount("/", SiteFiles(directory=_static, html=True), name="site")
