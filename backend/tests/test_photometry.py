"""Aperture photometry (app/services/photometry.py)."""

import tempfile
import unittest

import numpy as np

from app.services.photometry import MJYSR_PIXEL_TO_MJY, ab_magnitude, clipped_stats, measure, measure_arrays
from tests.test_wavelength import make_cutout


def star(n=41, x=20.0, y=20.0, total=500.0, sky=2.0, sigma=0.6):
    """A Gaussian star whose pixels add up to `total` (MJy/sr x pixels), on a flat sky. sigma 0.6 px is
    about SPHEREx's PSF once its large pixels are included."""
    yy, xx = np.mgrid[0:n, 0:n]
    g = np.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * sigma**2))
    return sky + total * g / g.sum()


class MeasureArraysTest(unittest.TestCase):
    def test_recovers_a_known_flux(self):
        img = star(total=500.0)
        got = measure_arrays(img, 20.0, 20.0)
        self.assertEqual(got["status"], "ok")
        self.assertAlmostEqual(got["flux_mjy"], 500.0 * MJYSR_PIXEL_TO_MJY, delta=0.02 * 500.0 * MJYSR_PIXEL_TO_MJY)

    def test_star_between_pixels(self):
        got = measure_arrays(star(x=20.5, y=19.5), 20.5, 19.5)
        self.assertAlmostEqual(got["flux_mjy"], 500.0 * MJYSR_PIXEL_TO_MJY, delta=0.03 * 500.0 * MJYSR_PIXEL_TO_MJY)

    def test_neighbour_in_the_sky_ring_is_ignored(self):
        img = star() + star(x=27.0, y=20.0, total=2000.0, sky=0.0)  # bright star 7 px away, in the ring
        got = measure_arrays(img, 20.0, 20.0)
        self.assertAlmostEqual(got["flux_mjy"], 500.0 * MJYSR_PIXEL_TO_MJY, delta=0.05 * 500.0 * MJYSR_PIXEL_TO_MJY)

    def test_saturated_core_is_not_measured(self):
        img = star()
        img[20, 20] = np.nan
        self.assertEqual(measure_arrays(img, 20.0, 20.0)["status"], "saturated")
        overflow = np.zeros_like(img, dtype=bool)
        overflow[21, 20] = True
        self.assertEqual(measure_arrays(star(), 20.0, 20.0, overflow=overflow)["status"], "saturated")

    def test_off_the_image(self):
        self.assertEqual(measure_arrays(star(), 0.5, 20.0)["status"], "off_image")
        img = star()
        img[:, :19] = np.nan  # beyond the detector edge, reaching into the aperture
        self.assertEqual(measure_arrays(img, 20.0, 20.0)["status"], "off_image")

    def test_error_bar_uses_variance(self):
        quiet = measure_arrays(star(), 20.0, 20.0, variance=np.full((41, 41), 0.01))
        noisy = measure_arrays(star(), 20.0, 20.0, variance=np.full((41, 41), 1.0))
        self.assertGreater(noisy["err_mjy"], quiet["err_mjy"])


class HelpersTest(unittest.TestCase):
    def test_ab_magnitude(self):
        self.assertAlmostEqual(ab_magnitude(3631000.0), 0.0)
        self.assertAlmostEqual(ab_magnitude(1.0), 16.4, places=1)  # 1 mJy is AB 16.4
        self.assertIsNone(ab_magnitude(-1.0))

    def test_clipped_stats_ignores_outliers(self):
        values = np.concatenate([np.full(95, 1.0) + np.linspace(-0.01, 0.01, 95), np.full(5, 100.0)])
        med, std, n = clipped_stats(values)
        self.assertAlmostEqual(med, 1.0, places=2)
        self.assertLess(std, 0.1)
        self.assertEqual(n, 95)


class MeasureFitsTest(unittest.TestCase):
    def test_measures_a_fits_cutout_at_a_sky_position(self):
        img = star(n=41, total=800.0, sky=3.0) + 1.0  # + 1.0: make_cutout's ZODI, subtracted again
        got = measure(make_cutout(150.0, 20.0, image=img), 150.0, 20.0)
        self.assertEqual(got["status"], "ok")
        self.assertAlmostEqual(got["flux_mjy"], 800.0 * MJYSR_PIXEL_TO_MJY, delta=0.03 * 800.0 * MJYSR_PIXEL_TO_MJY)
        self.assertIsNotNone(got["ab_mag"])
        self.assertIsNotNone(got["wavelength_um"])

    def test_overflow_flag_means_saturated(self):
        flags = np.zeros((41, 41), dtype=np.int32)
        flags[20, 20] = 1 << 1  # OVERFLOW
        got = measure(make_cutout(150.0, 20.0, image=star(n=41) + 1.0, flags=flags), 150.0, 20.0)
        self.assertEqual(got["status"], "saturated")
        self.assertIsNone(got["flux_mjy"])


try:
    from fastapi.testclient import TestClient

    from app.main import app
    from app.services.cache import DiskCache
except ImportError:  # pragma: no cover
    app = None


@unittest.skipIf(app is None, "fastapi not installed")
class PhotometryApiTest(unittest.TestCase):
    def setUp(self):
        from tests.test_wavelength import FakeIrsa

        self.tmp = tempfile.TemporaryDirectory()
        self.client = TestClient(app)
        self.client.__enter__()
        self.real_http = app.state.http
        self.irsa = FakeIrsa()
        app.state.http = self.irsa
        app.state.cache = DiskCache(self.tmp.name)
        self.url = "https://irsa.ipac.caltech.edu/ibe/data/spherex/qr2/level2/x/l2b/1/level2_x_D1_spx.fits"

    def tearDown(self):
        app.state.http = self.real_http
        self.client.__exit__(None, None, None)
        self.tmp.cleanup()

    def test_endpoint(self):
        r = self.client.get("/api/photometry", params={"url": self.url, "ra": 150.0, "dec": 20.0})
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertEqual(body["status"], "ok")  # flat fake sky: a flux near zero, but measurable
        self.assertLess(abs(body["flux_mjy"]), 0.01)

    def test_measures_inside_the_pictures_cutout(self):
        # Fixed view of a moving object: the picture is centred on the anchor, the object is elsewhere.
        params = {"url": self.url, "ra": 150.0, "dec": 20.0}
        self.client.get("/api/frame-info", params=params)  # the picture's cutout, now cached
        r = self.client.get(
            "/api/photometry", params={"url": self.url, "ra": 150.01, "dec": 20.0, "cra": 150.0, "cdec": 20.0}
        )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len([c for c in self.irsa.calls if "?center=" in c]), 1, "reuses the cached cutout")


if __name__ == "__main__":
    unittest.main()
