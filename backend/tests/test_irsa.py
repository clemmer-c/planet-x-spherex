import asyncio
import unittest
from types import SimpleNamespace
from unittest import mock

import httpx

from app import irsa


class ScriptedClient:
    """Returns the scripted responses (or raises the scripted exceptions) in order."""

    def __init__(self, script):
        self.script = list(script)
        self.calls = 0

    async def get(self, url, **kwargs):
        self.calls += 1
        item = self.script.pop(0)
        if isinstance(item, Exception):
            raise item
        return httpx.Response(item, text="Server busy, retry later." if item == 503 else "ok")


def fake_request(client):
    state = SimpleNamespace(http=client, irsa_limit=asyncio.Semaphore(2))
    return SimpleNamespace(app=SimpleNamespace(state=state))


@mock.patch.object(irsa, "BASE_DELAY_S", 0)
class IrsaGetTest(unittest.TestCase):
    def run_get(self, script):
        client = ScriptedClient(script)
        resp = asyncio.run(irsa.irsa_get(fake_request(client), "https://irsa.ipac.caltech.edu/x"))
        return resp, client.calls

    def test_retries_busy_then_succeeds(self):
        resp, calls = self.run_get([503, 503, 200])
        self.assertEqual((resp.status_code, calls), (200, 3))

    def test_gives_up_after_max_attempts(self):
        resp, calls = self.run_get([503] * irsa.MAX_ATTEMPTS)
        self.assertEqual((resp.status_code, calls), (503, irsa.MAX_ATTEMPTS))

    def test_does_not_retry_client_errors(self):
        resp, calls = self.run_get([422])
        self.assertEqual((resp.status_code, calls), (422, 1))

    def test_retries_connection_errors(self):
        resp, calls = self.run_get([httpx.ConnectError("boom"), 200])
        self.assertEqual((resp.status_code, calls), (200, 2))


if __name__ == "__main__":
    unittest.main()
