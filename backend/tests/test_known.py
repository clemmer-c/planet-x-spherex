"""Known solar-system objects in a picture (app/services/known.py, app/routers/known.py)."""

import json
import tempfile
import unittest

from app.services.known import (
    dms_to_deg,
    hms_to_deg,
    jpl_link,
    kind_of,
    parse_skybot,
    project,
    skybot_params,
    unproject,
)
from tests.test_api import FIX

# The saved answer: SkyBoT around Ceres at the time of a SPHEREx frame (2025-07-06 18:09 UTC).
CERES_ROWS = json.loads((FIX / "skybot_ceres_2025-07-06.json").read_text())
CERES_RA, CERES_DEC, CERES_MJD = 16.320036, -5.386926, 60862.756351181


class ParseTest(unittest.TestCase):
    def test_sexagesimal(self):
        self.assertAlmostEqual(hms_to_deg("01 05 16.7913"), 16.31996, places=4)
        self.assertAlmostEqual(dms_to_deg("-05 23 12.838"), -5.38690, places=4)
        self.assertAlmostEqual(dms_to_deg("-00 30 00.0"), -0.5)
        self.assertAlmostEqual(dms_to_deg("+10 00 00"), 10.0)

    def test_ceres_is_found_where_most_puts_it(self):
        objs = parse_skybot(CERES_ROWS, CERES_RA, CERES_DEC, 0.25)
        first = objs[0]
        self.assertEqual(first["name"], "(1) Ceres")
        self.assertEqual(first["kind"], "Main-belt asteroid")
        self.assertTrue(first["likely_visible"])
        self.assertAlmostEqual(first["x"], 0.5, delta=0.01)
        self.assertAlmostEqual(first["y"], 0.5, delta=0.01)
        self.assertIn("sstr=1", first["link"])
        self.assertGreater(first["rate_arcsec_per_hour"], 20)
        # The direction parts make up the total rate (drawn as a motion arrow on the picture).
        self.assertAlmostEqual(
            (first["rate_ra_arcsec_per_hour"] ** 2 + first["rate_dec_arcsec_per_hour"] ** 2) ** 0.5,
            first["rate_arcsec_per_hour"],
            delta=0.05,
        )

    def test_only_objects_inside_the_picture(self):
        wide = parse_skybot(CERES_ROWS, CERES_RA, CERES_DEC, 0.6)
        narrow = parse_skybot(CERES_ROWS, CERES_RA, CERES_DEC, 0.05)
        self.assertGreater(len(wide), len(narrow))
        self.assertEqual([o["name"] for o in narrow], ["(1) Ceres"])
        for o in wide:
            self.assertTrue(0 <= o["x"] <= 1 and 0 <= o["y"] <= 1)

    def test_brightest_first_and_faint_ones_marked(self):
        objs = parse_skybot(CERES_ROWS, CERES_RA, CERES_DEC, 0.6)
        mags = [o["vmag"] for o in objs]
        self.assertEqual(mags, sorted(mags))
        self.assertTrue(any(not o["likely_visible"] for o in objs))

    def test_bad_rows_and_empty_answers(self):
        self.assertEqual(parse_skybot([], 0, 0, 0.25), [])
        self.assertEqual(parse_skybot(None, 0, 0, 0.25), [])
        self.assertEqual(parse_skybot([{"Name": "x"}], 0, 0, 0.25), [])

    def test_kinds_and_links(self):
        self.assertEqual(kind_of("NEA>Apollo"), "Near-Earth asteroid")
        self.assertEqual(kind_of("Comet"), "Comet")
        self.assertEqual(kind_of("KBO>Classical>Main"), "Kuiper belt object")
        self.assertEqual(kind_of(None), "Solar-system object")
        self.assertIn("sstr=C%2F2025%20N1", jpl_link(None, "C/2025 N1", "Comet"))
        self.assertIn("horizons", jpl_link(None, "Neptune", "Planet"))

    def test_params(self):
        p = skybot_params(16.32, -5.39, 0.18, 2460863.25635)
        self.assertEqual(p["-mime"], "json")
        self.assertEqual(p["-loc"], "500")
        self.assertEqual(p["-ep"], "2460863.25635")


class ProjectionTest(unittest.TestCase):
    def test_round_trip(self):
        for ra0, dec0 in [(10, 0), (359.9, 45), (180, -80)]:
            for x, y in [(0.1, 0.2), (0.5, 0.5), (0.93, 0.71)]:
                ra, dec = unproject(x, y, ra0, dec0, 0.5)
                px, py = project(ra, dec, ra0, dec0, 0.5)
                self.assertAlmostEqual(px, x, places=6)
                self.assertAlmostEqual(py, y, places=6)

    def test_north_up_east_left(self):
        x, y = project(10.0, 0.1, 10.0, 0.0, 1.0)  # north of centre
        self.assertLess(y, 0.5)
        x, y = project(10.1, 0.0, 10.0, 0.0, 1.0)  # east of centre
        self.assertLess(x, 0.5)


try:
    from fastapi.testclient import TestClient

    from app.main import app
    from app.services.cache import DiskCache
except ImportError:  # pragma: no cover
    app = None


class _Resp:
    def __init__(self, status, body=b""):
        self.status_code = status
        self.content = body
        self.text = body.decode()


class FakeSkybot:
    def __init__(self, status=200, body=None):
        self.calls = []
        self.status = status
        self.body = json.dumps(CERES_ROWS).encode() if body is None else body

    async def get(self, url, params=None, timeout=None):
        self.calls.append((url, params))
        return _Resp(self.status, self.body)

    async def aclose(self):
        pass


@unittest.skipIf(app is None, "fastapi not installed")
class KnownApiTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.client = TestClient(app)
        self.client.__enter__()
        self.real_http = app.state.http
        app.state.cache = DiskCache(self.tmp.name)

    def tearDown(self):
        app.state.http = self.real_http
        self.client.__exit__(None, None, None)
        self.tmp.cleanup()

    def test_known_objects_and_cache(self):
        fake = FakeSkybot()
        app.state.http = fake
        params = {"ra": CERES_RA, "dec": CERES_DEC, "mjd": CERES_MJD, "size": 0.25}
        body = self.client.get("/api/known", params=params).json()
        self.assertEqual(body["objects"][0]["name"], "(1) Ceres")
        self.client.get("/api/known", params=params)
        self.assertEqual(len(fake.calls), 1, "answers are cached")

    def test_nothing_there(self):
        from unittest import mock

        fake = FakeSkybot(status=204, body=b"")
        app.state.http = fake
        with mock.patch("app.routers.known.EMPTY_RETRY_DELAY_S", 0):
            body = self.client.get("/api/known", params={"ra": 83.8, "dec": -5.4, "mjd": 60900.0}).json()
        self.assertEqual(body["objects"], [])
        self.assertEqual(len(fake.calls), 2, "an empty answer is double-checked")

    def test_a_spurious_empty_answer_is_retried(self):
        from unittest import mock

        class Flaky(FakeSkybot):
            async def get(self, url, params=None, timeout=None):
                self.calls.append(url)
                return _Resp(204) if len(self.calls) == 1 else _Resp(200, self.body)

        app.state.http = Flaky()
        params = {"ra": CERES_RA, "dec": CERES_DEC, "mjd": CERES_MJD, "size": 0.25}
        with mock.patch("app.routers.known.EMPTY_RETRY_DELAY_S", 0):
            body = self.client.get("/api/known", params=params).json()
        self.assertEqual(body["objects"][0]["name"], "(1) Ceres")

    def test_service_error(self):
        app.state.http = FakeSkybot(status=500, body=b"oops")
        r = self.client.get("/api/known", params={"ra": 83.8, "dec": -5.4, "mjd": 60900.1})
        self.assertEqual(r.status_code, 502)


if __name__ == "__main__":
    unittest.main()
