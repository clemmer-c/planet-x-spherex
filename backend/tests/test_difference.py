"""Difference images (app/services/difference.py, app/routers/changes.py)."""

import tempfile
import unittest
from urllib.parse import parse_qs, urlsplit

import numpy as np

from app.services.difference import (
    build_reference,
    build_stack,
    diff_to_rgb,
    difference,
    find_residuals,
    from_npy,
    match_to,
    pixel_to_fraction,
    reference_for,
    to_npy,
)

RNG = np.random.default_rng(42)


def sky(n=60, stars=((20, 20, 50.0), (40, 35, 200.0), (10, 45, 30.0)), noise=0.2, gain=1.0, offset=0.0, extra=()):
    """A patch of sky: stars as small Gaussians (row, col, height) plus noise."""
    yy, xx = np.mgrid[0:n, 0:n]
    img = np.zeros((n, n))
    for r, c, h in (*stars, *extra):
        img += h * np.exp(-((yy - r) ** 2 + (xx - c) ** 2) / (2 * 0.6**2))
    return gain * img + offset + RNG.normal(0, noise, (n, n))


class MatchTest(unittest.TestCase):
    def test_recovers_gain_and_offset(self):
        ref = sky(noise=0.05)
        frame = 1.3 * ref + 2.0
        gain, offset = match_to(ref, frame)
        self.assertAlmostEqual(gain, 1.3, places=2)
        self.assertAlmostEqual(offset, 2.0, places=1)

    def test_ignores_a_new_bright_source(self):
        ref = sky(noise=0.05)
        frame = 0.9 * ref + 1.0
        frame[5, 5] += 500  # an asteroid
        gain, _ = match_to(ref, frame)
        self.assertAlmostEqual(gain, 0.9, places=2)


class ReferenceTest(unittest.TestCase):
    def test_median_removes_a_mover(self):
        frames = [sky(extra=((30, 5 + 10 * i, 80.0),)) for i in range(5)]  # mover crosses the patch
        ref = build_reference(frames)
        self.assertLess(ref[30, 25], 5.0, "the moving dot isn't in the usual sky")
        self.assertGreater(ref[40, 35], 150.0, "steady stars are")

    def test_other_visits_are_preferred(self):
        stack = build_stack([sky() for _ in range(6)])
        mjds = [100.0, 100.1, 100.2, 280.0, 280.1, 280.2]
        _, kind = reference_for(stack, mjds, 100.05)
        self.assertEqual(kind, "other visits")
        _, kind = reference_for(stack[:3], mjds[:3], 100.05)
        self.assertEqual(kind, "all")  # only this visit, too close in time
        _, kind = reference_for(build_stack([sky() for _ in range(4)]), [100.0, 100.2, 100.4, 100.6], 100.0)
        self.assertEqual(kind, "same visit")

    def test_needs_three_frames(self):
        with self.assertRaises(ValueError):
            build_reference([sky(), sky()])

    def test_npy_round_trip(self):
        a = sky().astype(np.float32)
        self.assertTrue(np.array_equal(from_npy(to_npy(a)), a))


class DifferenceTest(unittest.TestCase):
    def setUp(self):
        self.ref = build_reference([sky() for _ in range(5)])

    def test_a_new_dot_is_found_where_it_is(self):
        frame = sky(gain=1.2, offset=3.0, extra=((12, 30, 20.0),))  # new, on empty sky
        diff, noise, _ = difference(frame, self.ref)
        spots = find_residuals(diff, noise, self.ref)
        self.assertTrue(spots)
        top = spots[0]
        self.assertEqual((top["row"], top["col"]), (12, 30))
        self.assertFalse(top["on_star"])

    def test_steady_sky_leaves_nothing_strong(self):
        diff, noise, _ = difference(sky(gain=0.8, offset=-1.0), self.ref)
        self.assertEqual([s for s in find_residuals(diff, noise, self.ref) if not s["on_star"]], [])

    def test_imperfect_star_is_marked_on_star(self):
        frame = sky()
        frame[40, 35] += 40  # the bright star 20% brighter in one pixel, e.g. a different wavelength
        diff, noise, _ = difference(frame, self.ref)
        near = [s for s in find_residuals(diff, noise, self.ref, threshold=3) if abs(s["row"] - 40) <= 1 and abs(s["col"] - 35) <= 1]
        self.assertTrue(all(s["on_star"] for s in near))

    def test_edges_are_ignored(self):
        frame = sky(extra=((1, 1, 60.0),))
        diff, noise, _ = difference(frame, self.ref)
        self.assertFalse(any(s["row"] < 2 and s["col"] < 2 for s in find_residuals(diff, noise, self.ref)))

    def test_colours(self):
        diff = np.array([[0.0, 100.0, -100.0, np.nan]])
        rgb = diff_to_rgb(diff, 1.0)
        dark, bright, faint, blank = rgb[0]
        self.assertLess(int(dark.max()), 40)
        self.assertGreater(int(bright[0]), int(bright[2]), "brighter is orange")
        self.assertGreater(int(faint[2]), int(faint[0]), "fainter is blue")
        self.assertEqual(blank.tolist(), [0, 0, 0])

    def test_pixel_to_fraction(self):
        self.assertEqual(pixel_to_fraction(0, 0, 10), (0.05, 0.95))  # row 0 is south: bottom of the picture


# ---- Endpoints ----

try:
    from fastapi.testclient import TestClient

    from app.main import app
    from app.services.cache import DiskCache
except ImportError:  # pragma: no cover
    app = None

from tests.test_api import FIX, FakeResponse  # noqa: E402
from tests.test_wavelength import make_cutout  # noqa: E402

SPOT = (127.694, -39.178)


class _Bytes:
    def __init__(self, content):
        self.status_code = 200
        self.content = content
        self.text = ""

    def raise_for_status(self):
        pass


class FakeServices:
    """IRSA (SIA list + cutouts of a starry sky; one chosen image has a new dot) and SkyBoT (nothing)."""

    def __init__(self, new_dot_in=None):
        self.calls = []
        self.new_dot_in = new_dot_in
        yy, xx = np.mgrid[0:80, 0:80]
        self.base = 1.0 + sum(h * np.exp(-((yy - r) ** 2 + (xx - c) ** 2) / 0.8) for r, c, h in [(30, 30, 40), (50, 20, 120), (15, 60, 25)])

    async def get(self, url, params=None, timeout=None):
        self.calls.append(url)
        if url.endswith("/SIA"):
            return FakeResponse(200, (FIX / "sia_spherex_qr2_band2.csv").read_text())
        if "skybot" in url:
            return FakeResponse(204, "")
        if "?center=" in url:
            ra, dec = (float(v) for v in parse_qs(urlsplit(url).query)["center"][0].split(","))
            img = self.base + RNG.normal(0, 0.05, self.base.shape)
            if self.new_dot_in and self.new_dot_in in url:
                img = img.copy()
                img[40:43, 45:48] += 30.0  # something new, away from the stars, inside the 0.05 degree field
            return _Bytes(make_cutout(ra, dec, image=img))
        raise AssertionError(url)

    async def aclose(self):
        pass


@unittest.skipIf(app is None, "fastapi not installed")
class ChangesApiTest(unittest.TestCase):
    def setUp(self):
        from app.services.sia import parse_sia_csv

        self.tmp = tempfile.TemporaryDirectory()
        self.client = TestClient(app)
        self.client.__enter__()
        self.real_http = app.state.http
        frames = [f for f in parse_sia_csv((FIX / "sia_spherex_qr2_band2.csv").read_text()) if f["detector"] == 2]
        self.frame = frames[-1]
        self.fake = FakeServices(new_dot_in=self.frame["access_url"])
        app.state.http = self.fake
        app.state.cache = DiskCache(self.tmp.name)

    def tearDown(self):
        app.state.http = self.real_http
        self.client.__exit__(None, None, None)
        self.tmp.cleanup()

    def params(self, **more):
        return {"ra": SPOT[0], "dec": SPOT[1], "size": 0.05, **more}

    def test_reference_diff_and_changes(self):
        r = self.client.get("/api/reference", params=self.params(band=2))
        self.assertEqual(r.status_code, 200, r.text)
        ref = r.json()
        self.assertGreaterEqual(ref["frames_used"], 3)
        self.assertGreaterEqual(ref["passes"], 2)
        again = self.client.get("/api/reference", params=self.params(band=2)).json()
        self.assertEqual(again["ref_id"], ref["ref_id"], "cached")

        common = self.params(url=self.frame["access_url"], mjd=self.frame["mjd_start"], ref=ref["ref_id"])
        png = self.client.get("/api/diff.png", params=common)
        self.assertEqual(png.status_code, 200)
        self.assertEqual(png.headers["content-type"], "image/png")
        self.assertEqual(png.headers["x-reference-kind"], "other visits")

        body = self.client.get("/api/changes", params=common).json()
        self.assertEqual(body["reference_kind"], "other visits")
        self.assertEqual(body["known"], [])
        unexplained = [s for s in body["residuals"] if s["unexplained"]]
        self.assertTrue(unexplained, body)
        top = unexplained[0]
        # The dot was put at array rows 40-42, columns 45-47 of an 80-px raw cutout centred on the
        # spot; after north-up reprojection it lands right of centre and a little below.
        self.assertGreater(top["x"], 0.5)
        self.assertLess(abs(top["ra"] - SPOT[0]), 0.05)

    def test_expired_reference(self):
        params = self.params(url=self.frame["access_url"], mjd=self.frame["mjd_start"], ref="0" * 24)
        self.assertEqual(self.client.get("/api/diff.png", params=params).status_code, 404)

    def test_band_with_too_few_visits(self):
        self.assertEqual(self.client.get("/api/reference", params=self.params(band=5)).status_code, 404)


if __name__ == "__main__":
    unittest.main()
