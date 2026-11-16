import unittest

import numpy as np

from app.services.align import measure_shift, worth_applying


def star_field(n=146, shift=(0.0, 0.0), seed=1, stars=60, noise=0.02, nan_corner=False):
    """Gaussian stars (FWHM ~1.5 px, like SPHEREx) on a sloped sky, shifted by (dx, dy) pixels."""
    rng = np.random.default_rng(seed)
    xs = rng.uniform(5, n - 5, stars)
    ys = rng.uniform(5, n - 5, stars)
    flux = rng.uniform(0.5, 20, stars)
    yy, xx = np.mgrid[0:n, 0:n].astype(float)
    img = 0.3 + 0.002 * xx + 0.001 * yy
    s = 0.65
    for x, y, f in zip(xs + shift[0], ys + shift[1], flux):
        img += f * np.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * s * s))
    img += np.random.default_rng(seed + 100).normal(0, noise, img.shape)
    if nan_corner:
        img[:10, :10] = np.nan
    return img


class MeasureShiftTest(unittest.TestCase):
    def test_finds_sub_pixel_offsets(self):
        ref = star_field()
        for dx, dy in [(0.3, -0.2), (-1.1, 0.7), (0.0, 0.0), (1.6, 1.4), (-0.45, -1.8)]:
            got = measure_shift(ref, star_field(shift=(dx, dy)))
            self.assertTrue(got["ok"], (dx, dy, got))
            self.assertAlmostEqual(got["dx"], dx, delta=0.1)
            self.assertAlmostEqual(got["dy"], dy, delta=0.1)

    def test_handles_missing_pixels_and_different_brightness(self):
        ref = star_field()
        img = 2.5 * star_field(shift=(0.5, -0.4), nan_corner=True) + 3.0
        got = measure_shift(ref, img)
        self.assertTrue(got["ok"])
        self.assertAlmostEqual(got["dx"], 0.5, delta=0.12)
        self.assertAlmostEqual(got["dy"], -0.4, delta=0.12)

    def test_refuses_blank_or_unrelated_pictures(self):
        ref = star_field()
        self.assertFalse(measure_shift(ref, np.full_like(ref, 1.0))["ok"])
        self.assertFalse(measure_shift(ref, star_field(seed=7))["ok"])
        self.assertFalse(measure_shift(ref, np.full_like(ref, np.nan))["ok"])

    def test_refuses_large_offsets(self):
        ref = star_field()
        self.assertFalse(measure_shift(ref, star_field(shift=(6.0, 0.0)))["ok"])

    def test_worth_applying(self):
        self.assertFalse(worth_applying(None))
        self.assertFalse(worth_applying({"ok": True, "dx": 0.01, "dy": 0.02}))
        self.assertTrue(worth_applying({"ok": True, "dx": 0.3, "dy": 0.0}))
        self.assertFalse(worth_applying({"ok": False, "dx": 0.3, "dy": 0.0}))


class ShiftedReprojectionTest(unittest.TestCase):
    def test_shift_moves_the_sampling_grid(self):
        from astropy.wcs import WCS

        from app.services.fits_render import reproject_north_up

        step = 6.15 / 3600
        w = WCS(naxis=2)
        w.wcs.ctype = ["RA---TAN", "DEC--TAN"]
        w.wcs.crval = [150.0, 20.0]
        w.wcs.crpix = [61, 61]
        w.wcs.cdelt = [-step, step]
        data = star_field(n=121)
        size = 61 * step
        plain = reproject_north_up(data, w.to_header(), 150.0, 20.0, size)
        moved = reproject_north_up(data, w.to_header(), 150.0, 20.0, size, shift=(0.4, -0.3))
        # Sampling at grid + shift means the picture's content moves by -shift. (Within 0.25 px:
        # bilinear resampling of SPHEREx's undersampled stars pulls them slightly toward pixel
        # centres, so a shift seen through two different resamplings is only roughly the same.)
        got = measure_shift(plain, moved)
        self.assertTrue(got["ok"])
        self.assertAlmostEqual(got["dx"], -0.4, delta=0.25)
        self.assertAlmostEqual(got["dy"], 0.3, delta=0.25)


if __name__ == "__main__":
    unittest.main()
