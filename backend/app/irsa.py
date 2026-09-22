"""Every request to IRSA goes through irsa_get.

IRSA sometimes answers "503 Server busy, retry later" (seen for cutouts in September 2026),
especially when a browser preloads several frames at once. So we:
  - cap how many requests are in flight to IRSA at the same time, and
  - retry busy/temporary errors a few times with growing waits (honoring Retry-After).
"""

import asyncio

import httpx
from fastapi import Request

RETRY_STATUSES = {429, 502, 503, 504}
MAX_ATTEMPTS = 4
BASE_DELAY_S = 1.0
MAX_CONCURRENT = 6


def make_semaphore() -> asyncio.Semaphore:
    return asyncio.Semaphore(MAX_CONCURRENT)


def _retry_delay(resp: httpx.Response | None, attempt: int) -> float:
    if resp is not None:
        try:
            return min(float(resp.headers.get("Retry-After", "")), 30.0)
        except ValueError:
            pass
    return BASE_DELAY_S * 2**attempt  # 1, 2, 4 s


async def irsa_get(request: Request, url: str, params=None, timeout: float | None = None) -> httpx.Response:
    """GET with retries. Returns the last response; raises httpx.HTTPError if every try failed to connect."""
    client: httpx.AsyncClient = request.app.state.http
    semaphore: asyncio.Semaphore = request.app.state.irsa_limit
    kwargs = {"params": params}
    if timeout is not None:
        kwargs["timeout"] = timeout

    for attempt in range(MAX_ATTEMPTS):
        last = attempt == MAX_ATTEMPTS - 1
        try:
            async with semaphore:
                resp = await client.get(url, **kwargs)
        except (httpx.ConnectError, httpx.ReadError, httpx.RemoteProtocolError):
            if last:
                raise
            await asyncio.sleep(_retry_delay(None, attempt))
            continue
        if resp.status_code in RETRY_STATUSES and not last:
            await asyncio.sleep(_retry_delay(resp, attempt))
            continue
        return resp
    raise RuntimeError("unreachable")
