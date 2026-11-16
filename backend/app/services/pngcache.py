"""Finished pictures (PNG bytes) kept in memory, and answered with ETags.

The same picture is asked for again and again: the player loops through a sequence, every
visitor on the landing page watches the same comet, and a frame's cutout is also requested by the
download-animation button. Each PNG is small (10-300 kB), so a few dozen MB holds hundreds, and a
repeat costs no decoding, resampling or PNG encoding at all.

Every picture also gets an ETag (a hash of its bytes). A browser that already has it (in its
cache or the site's service worker) and asks "has it changed?" gets a bodiless 304.
"""

from __future__ import annotations

import asyncio
import hashlib
from collections import OrderedDict
from collections.abc import Awaitable, Callable

from fastapi import Request, Response

MAX_BYTES = 32 * 1024 * 1024


class PngCache:
    def __init__(self, max_bytes: int = MAX_BYTES):
        self.max_bytes = max_bytes
        self.pending: dict[str, asyncio.Future] = {}
        self.items: OrderedDict[str, tuple[bytes, str, dict]] = OrderedDict()
        self.size = 0
        self.hits = 0
        self.misses = 0
        self.builds = 0  # pictures actually made (misses that didn't share another request's work)

    def get(self, key: str):
        item = self.items.get(key)
        if item is None:
            self.misses += 1
            return None
        self.items.move_to_end(key)
        self.hits += 1
        return item

    def set(self, key: str, png: bytes, headers: dict | None = None) -> tuple[bytes, str, dict]:
        etag = '"' + hashlib.sha1(png).hexdigest()[:20] + '"'
        item = (png, etag, dict(headers or {}))
        if len(png) > self.max_bytes // 8:
            return item
        old = self.items.pop(key, None)
        if old is not None:
            self.size -= len(old[0])
        self.items[key] = item
        self.size += len(png)
        while self.size > self.max_bytes and self.items:
            _, dropped = self.items.popitem(last=False)
            self.size -= len(dropped[0])
        return item

    def stats(self) -> dict:
        return {"items": len(self.items), "bytes": self.size, "hits": self.hits, "misses": self.misses, "builds": self.builds}


async def picture(request: Request, build: Callable[[], Awaitable[tuple[bytes, dict]]]) -> tuple[bytes, str, dict]:
    """The picture this request asks for: from memory, from an identical request already being
    made (many visitors starting the same sequence at once share one), or by calling build(),
    which returns (png, extra headers)."""
    cache = png_cache(request)
    key = request_key(request)
    item = cache.get(key)
    if item is not None:
        return item
    pending = cache.pending.get(key)
    if pending is not None:
        return await asyncio.shield(pending)
    future = asyncio.get_running_loop().create_future()
    cache.pending[key] = future
    cache.builds += 1
    try:
        png, headers = await build()
        item = cache.set(key, png, headers)
        future.set_result(item)
        return item
    except BaseException as exc:
        if not future.done():
            future.set_exception(exc)
            future.exception()  # retrieved: no "never awaited" warning when nobody else waited
        raise
    finally:
        cache.pending.pop(key, None)


def png_cache(request: Request) -> PngCache:
    state = request.app.state
    if not hasattr(state, "pngs"):
        state.pngs = PngCache()
    return state.pngs


def request_key(request: Request) -> str:
    """The picture's identity: its path and every query parameter, in a fixed order."""
    params = sorted(request.query_params.multi_items())
    return request.url.path + "?" + "&".join(f"{k}={v}" for k, v in params)


def png_response(request: Request, item: tuple[bytes, str, dict], cache_control: str) -> Response:
    png, etag, extra = item
    headers = {"Cache-Control": cache_control, "ETag": etag, **extra}
    if etag in (request.headers.get("if-none-match") or ""):
        return Response(status_code=304, headers=headers)
    return Response(png, media_type="image/png", headers=headers)


# A cutout never changes once published, and the parameters of a picture (including its display
# scale) are all in its address, so browsers may keep it for a week. ETags cover the rest.
PICTURE_CACHE = "public, max-age=604800"
