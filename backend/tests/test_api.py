"""Endpoint checks with IRSA replaced by saved responses. Skipped if FastAPI is not installed."""

import tempfile
import unittest
from pathlib import Path

try:
    from fastapi.testclient import TestClient

    from app.main import app
    from app.services.cache import DiskCache
except ImportError:  # pragma: no cover
    app = None

FIX = Path(__file__).parent / "fixtures"


class FakeResponse:
    def __init__(self, status_code: int, text: str):
        self.status_code = status_code
        self.text = text
        self.content = text.encode()

    def raise_for_status(self):
        if self.status_code >= 400:
            raise AssertionError("not expected in these tests")


class FakeIrsa:
    """Answers MOST requests from fixtures and records what was asked."""

    def __init__(self):
        self.calls = []

    async def get(self, url, params=None, timeout=None):
        self.calls.append(url)
        if url.endswith("/SIA"):  # the image list, used by the colour endpoints
            return FakeResponse(200, (FIX / "sia_spherex_qr2_band2.csv").read_text())
        if "obj_naifid=20000001" in url:
            return FakeResponse(200, (FIX / "most_ceres_naif20000001.txt").read_text())
        if "obj_name=Ceres" in url:
            return FakeResponse(400, (FIX / "most_error_ambiguous.txt").read_text())
        if "obj_name=3I" in url:
            return FakeResponse(200, (FIX / "most_3i_atlas.txt").read_text())
        if "obj_name=Io" in url:
            return FakeResponse(
                400,
                "Object Name Error:\n\nIo, Object Type=Satellite, NAIF ID=501, Designation=NO_VALUE\n"
                "85 Io, Object Type=Asteroid, NAIF ID=20000085, Designation=A865 SA\n",
            )
        return FakeResponse(400, (FIX / "most_error_notfound.txt").read_text())

    async def aclose(self):
        pass


@unittest.skipIf(app is None, "fastapi not installed")
class ApiTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.client = TestClient(app)
        self.client.__enter__()  # run lifespan
        self.real_http = app.state.http
        self.irsa = FakeIrsa()
        app.state.http = self.irsa
        app.state.cache = DiskCache(self.tmp.name)

    def tearDown(self):
        app.state.http = self.real_http
        self.client.__exit__(None, None, None)
        self.tmp.cleanup()

    def test_health(self):
        self.assertEqual(self.client.get("/api/health").json(), {"status": "ok"})

    def test_frames_validates_input(self):
        self.assertEqual(self.client.get("/api/frames", params={"ra": 400, "dec": 0}).status_code, 422)
        bad_group = {"ra": 10, "dec": 0, "group": "week"}
        self.assertEqual(self.client.get("/api/frames", params=bad_group).status_code, 422)

    def test_cutout_blocks_foreign_urls(self):
        r = self.client.get("/api/cutout.png", params={"url": "https://example.com/a.fits", "ra": 1, "dec": 1})
        self.assertEqual(r.status_code, 400)

    def test_scale_blocks_foreign_urls(self):
        r = self.client.get("/api/scale", params={"url": "https://example.com/a.fits", "ra": 1, "dec": 1})
        self.assertEqual(r.status_code, 400)

    def test_object_by_name(self):
        r = self.client.get("/api/objects/frames", params={"name": "3I", "group": "all"})
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertEqual(body["object"]["name"], "ATLAS (C/2025 N1)")
        self.assertEqual(body["count"], 24)
        self.assertIsNotNone(body["frames"][0]["object_ra"])

    def test_object_grouping_and_band(self):
        body = self.client.get("/api/objects/frames", params={"name": "3I", "band": 3, "group": "period"}).json()
        self.assertTrue(all(f["detector"] == 3 for f in body["frames"]))
        self.assertLessEqual(body["count"], body["total_frames"])

    def test_single_candidate_is_retried_automatically(self):
        r = self.client.get("/api/objects/frames", params={"name": "Ceres"})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["object"]["naif_id"], 20000001)
        self.assertEqual(r.json()["object"]["name"], "1 Ceres (A801 AA)")

    def test_ambiguous_name_returns_matches(self):
        r = self.client.get("/api/objects/frames", params={"name": "Io"})
        self.assertEqual(r.status_code, 409)
        self.assertEqual([m["naif_id"] for m in r.json()["matches"]], [501, 20000085])

    def test_unknown_name(self):
        r = self.client.get("/api/objects/frames", params={"name": "Zzqxplanetnotreal"})
        self.assertEqual(r.status_code, 404)

    def test_needs_name_or_id(self):
        self.assertEqual(self.client.get("/api/objects/frames").status_code, 400)

    def test_color_rejects_a_bad_band_list(self):
        base = {"ra": 127.694, "dec": -39.178, "mjd": 60811.6}
        for bands in ["1,2", "3,3,1", "0,3,5"]:
            with self.subTest(bands=bands):
                r = self.client.get("/api/color.png", params={**base, "bands": bands})
                self.assertEqual(r.status_code, 400)

    def test_color_rejects_bad_limits(self):
        params = {"ra": 127.694, "dec": -39.178, "mjd": 60811.6, "vmin": "1,2"}
        self.assertEqual(self.client.get("/api/color.png", params=params).status_code, 400)

    def test_color_needs_two_bands_with_images_nearby(self):
        # The saved image list is a band-2 search, so bands 5 and 1 have nothing in it.
        params = {"ra": 127.694, "dec": -39.178, "mjd": 60811.6, "bands": "5,1,6"}
        r = self.client.get("/api/color.png", params=params)
        self.assertEqual(r.status_code, 404)
        self.assertIn("two", r.json()["detail"])

    def test_color_reuses_the_image_list(self):
        params = {"ra": 127.694, "dec": -39.178, "mjd": 60811.6, "bands": "5,1,6"}
        self.client.get("/api/color.png", params=params)
        self.client.get("/api/color.png", params={**params, "mjd": 60812.0})
        from app.config import settings

        sia_calls = [u for u in self.irsa.calls if u.endswith("/SIA")]
        # One search per release (DR1, QR3), then cached.
        self.assertEqual(len(sia_calls), len(settings.sia_collections), "the six-band image list is fetched once and cached")

    def test_most_timeout_is_explained(self):
        import httpx

        class Slow(FakeIrsa):
            async def get(self, url, params=None, timeout=None):
                raise httpx.ReadTimeout("")

        app.state.http = Slow()
        r = self.client.get("/api/objects/frames", params={"name": "Vesta"})
        self.assertEqual(r.status_code, 504)
        self.assertIn("try again", r.json()["detail"])

    def test_results_are_cached(self):
        self.client.get("/api/objects/frames", params={"name": "3I"})
        self.client.get("/api/objects/frames", params={"name": "3I", "band": 2})
        self.assertEqual(len(self.irsa.calls), 1)


if __name__ == "__main__":
    unittest.main()
