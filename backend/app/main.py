"""FastAPI app. Run with:  uvicorn app.main:app --reload

In production (the Docker image) this one app serves both the API under /api and the built
website at /, so the whole site has a single address and needs no CORS setup.
"""

from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.irsa import make_semaphore
from app.routers import color, cutouts, frames, objects
from app.services.cache import DiskCache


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
    yield
    await app.state.http.aclose()


app = FastAPI(title="SPHEREx Star Gazing API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["GET"],
    allow_headers=["*"],
)
app.add_middleware(GZipMiddleware, minimum_size=1024)  # shrinks the JS/CSS/JSON; PNGs are already compressed

app.include_router(frames.router)
app.include_router(cutouts.router)
app.include_router(objects.router)
app.include_router(color.router)


@app.get("/api/health")
async def health():
    return {"status": "ok"}


# The built website. Mounted last so /api/... routes above always win.
_static = Path(settings.static_dir)
if _static.is_dir() and (_static / "index.html").exists():
    app.mount("/", StaticFiles(directory=_static, html=True), name="site")
