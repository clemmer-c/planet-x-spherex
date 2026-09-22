"""FastAPI app. Run with:  uvicorn app.main:app --reload"""

from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.irsa import make_semaphore
from app.routers import cutouts, frames, objects
from app.services.cache import DiskCache


@asynccontextmanager
async def lifespan(app: FastAPI):
    # One shared HTTP client for all IRSA calls (connection reuse).
    app.state.http = httpx.AsyncClient(
        timeout=settings.http_timeout_s,
        follow_redirects=True,
        headers={"User-Agent": "planet-x-spherex (NASA Space Apps 2026)"},
    )
    app.state.cache = DiskCache(settings.cache_dir)
    app.state.irsa_limit = make_semaphore()
    yield
    await app.state.http.aclose()


app = FastAPI(title="planet-x-spherex API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["GET"],
    allow_headers=["*"],
)

app.include_router(frames.router)
app.include_router(cutouts.router)
app.include_router(objects.router)


@app.get("/api/health")
async def health():
    return {"status": "ok"}
