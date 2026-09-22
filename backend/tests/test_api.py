"""Endpoint checks that need no network. Skipped if FastAPI is not installed."""

import unittest

try:
    from fastapi.testclient import TestClient

    from app.main import app
except ImportError:  # pragma: no cover
    app = None


@unittest.skipIf(app is None, "fastapi not installed")
class ApiTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.client.__enter__()  # run lifespan (http client + cache)

    def tearDown(self):
        self.client.__exit__(None, None, None)

    def test_health(self):
        self.assertEqual(self.client.get("/api/health").json(), {"status": "ok"})

    def test_frames_validates_input(self):
        self.assertEqual(self.client.get("/api/frames", params={"ra": 400, "dec": 0}).status_code, 422)
        bad_group = {"ra": 10, "dec": 0, "group": "week"}
        self.assertEqual(self.client.get("/api/frames", params=bad_group).status_code, 422)

    def test_scale_blocks_foreign_urls(self):
        r = self.client.get("/api/scale", params={"url": "https://example.com/a.fits", "ra": 1, "dec": 1})
        self.assertEqual(r.status_code, 400)

    def test_cutout_blocks_foreign_urls(self):
        r = self.client.get(
            "/api/cutout.png", params={"url": "https://example.com/a.fits", "ra": 1, "dec": 1}
        )
        self.assertEqual(r.status_code, 400)

    def test_objects_not_built_yet(self):
        self.assertEqual(self.client.get("/api/objects/Ceres/frames").status_code, 501)


if __name__ == "__main__":
    unittest.main()
