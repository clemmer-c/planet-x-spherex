import io
import tempfile
import unittest

import numpy as np
from PIL import Image

from app.services.cache import DiskCache
from app.services.fits_render import auto_limits, stretch_to_uint8, to_png


class NorthUpTest(unittest.TestCase):
    def _rotated_image(self, angle_deg):
        """A 101x101 image with one bright pixel 20 px north of the center, in a rotated WCS."""
        from astropy.wcs import WCS

        step = 6.15 / 3600
        a = np.radians(angle_deg)
        w = WCS(naxis=2)
        w.wcs.ctype = ["RA---TAN", "DEC--TAN"]
        w.wcs.crval = [150.0, 20.0]
        w.wcs.crpix = [51, 51]
        w.wcs.cd = step * np.array([[-np.cos(a), np.sin(a)], [np.sin(a), np.cos(a)]])
        x, y = w.world_to_pixel_values(150.0, 20.0 + 20 * step)
        data = np.zeros((101, 101))
        data[int(round(float(y))), int(round(float(x)))] = 100.0
        return data, w.to_header()

    def test_bright_pixel_ends_up_north_for_any_rotation(self):
        from app.services.fits_render import reproject_north_up

        for angle in (0, 90, 193, 270):
            data, header = self._rotated_image(angle)
            out = reproject_north_up(data, header, 150.0, 20.0, size_deg=41 * 6.15 / 3600)
            self.assertEqual(out.shape, (41, 41))
            y, x = np.unravel_index(np.nanargmax(out), out.shape)
            # Top row (north) in FITS order. Within 1 px: at odd angles the source pixel center
            # isn't exactly on the grid, so bilinear sampling spreads it over neighbours.
            self.assertLessEqual(abs(int(y) - 40), 1, f"angle {angle}")
            self.assertLessEqual(abs(int(x) - 20), 1, f"angle {angle}")

    def test_outside_is_nan(self):
        from app.services.fits_render import reproject_north_up

        data, header = self._rotated_image(0)
        out = reproject_north_up(data, header, 150.0, 20.0, size_deg=0.5)  # bigger than the source image
        self.assertTrue(np.isnan(out[0, 0]))


class DefectTest(unittest.TestCase):
    def test_mask_uses_only_defect_bits(self):
        from app.services.fits_render import defect_mask

        flags = np.array([[0, 1 << 6, 1 << 10], [1 << 0, 1 << 19, 1 << 21]])  # nonfunc, hot | transient, outlier, source
        self.assertEqual(defect_mask(flags).tolist(), [[False, True, True], [False, False, False]])

    def test_bit_numbers_come_from_header(self):
        from app.services.fits_render import defect_mask

        header = {"MP_HOT": 3}  # pretend a future release moved the hot-pixel bit
        self.assertTrue(defect_mask(np.array([1 << 3]), header)[0])
        self.assertFalse(defect_mask(np.array([1 << 10]), header)[0])

    def test_fill_from_neighbors(self):
        from app.services.fits_render import fill_from_neighbors

        data = np.full((3, 3), 2.0)
        data[1, 1] = 500.0  # hot pixel
        mask = np.zeros((3, 3), bool)
        mask[1, 1] = True
        out = fill_from_neighbors(data, mask)
        self.assertEqual(out[1, 1], 2.0)
        self.assertEqual(data[1, 1], 500.0)  # input untouched
        lonely = fill_from_neighbors(np.ones((1, 1)), np.ones((1, 1), bool))
        self.assertTrue(np.isnan(lonely[0, 0]))


class BlankPixelTest(unittest.TestCase):
    def test_saturated_core_becomes_bright(self):
        from app.services.fits_render import fill_blank_pixels

        data = np.ones((9, 9))
        data[3:6, 3:6] = 100.0  # bright star
        data[4, 4] = np.nan  # saturated center
        out = fill_blank_pixels(data)
        self.assertEqual(out[4, 4], 100.0)

    def test_faint_hole_gets_median(self):
        from app.services.fits_render import fill_blank_pixels

        data = np.ones((9, 9))
        data[0, 0] = 50.0
        data[5, 5] = np.nan
        self.assertEqual(fill_blank_pixels(data)[5, 5], 1.0)

    def test_big_blank_edge_region_not_filled(self):
        from app.services.fits_render import fill_blank_pixels

        data = np.ones((10, 10))
        data[:, :4] = np.nan  # beyond the detector edge
        out = fill_blank_pixels(data, passes=5)
        self.assertTrue(np.isnan(out[:, :4]).all())

    def test_larger_saturated_blob_filled(self):
        from app.services.fits_render import fill_blank_pixels

        data = np.ones((11, 11))
        data[2:9, 2:9] = 100.0
        data[4:7, 4:7] = np.nan  # 3x3 saturated core
        out = fill_blank_pixels(data)
        self.assertFalse(np.isnan(out).any())
        self.assertEqual(out[5, 5], 100.0)

    def test_wide_round_core_is_filled(self):
        # Like Mira: a saturated core ~16 px across. Its rim pixels have only 3 known neighbours,
        # which the old rule (at least 5) never filled, leaving a black disc.
        from app.services.fits_render import fill_blank_pixels

        yy, xx = np.mgrid[0:40, 0:40]
        r = np.hypot(xx - 20, yy - 20)
        data = np.where(r < 14, 200.0, 1.0)
        data[r < 8] = np.nan
        out = fill_blank_pixels(data)
        self.assertFalse(np.isnan(out).any())
        self.assertEqual(out[20, 20], 200.0)

    def test_hole_touching_the_edge_is_not_filled_even_if_small(self):
        from app.services.fits_render import fill_blank_pixels

        data = np.ones((10, 10))
        data[0:2, 4:6] = np.nan  # runs off the top edge
        out = fill_blank_pixels(data)
        self.assertTrue(np.isnan(out[0:2, 4:6]).all())

    def test_all_nan_left_alone(self):
        from app.services.fits_render import fill_blank_pixels

        self.assertTrue(np.isnan(fill_blank_pixels(np.full((3, 3), np.nan))).all())


class AutoLimitsTest(unittest.TestCase):
    def test_ignores_nan_and_orders_limits(self):
        data = np.arange(100, dtype=float).reshape(10, 10)
        data[0, 0] = np.nan
        lo, hi = auto_limits(data)
        self.assertLess(lo, hi)
        self.assertGreaterEqual(lo, 1)

    def test_empty_image(self):
        with self.assertRaises(ValueError):
            auto_limits(np.full((3, 3), np.nan))


class StretchTest(unittest.TestCase):
    def test_range_and_nan(self):
        data = np.linspace(0, 100, 10000).reshape(100, 100)
        data[0, 0] = np.nan
        out = stretch_to_uint8(data, stretch="linear")
        self.assertEqual(out.dtype, np.uint8)
        self.assertEqual(out[0, 0], 0)
        self.assertEqual(out.max(), 255)

    def test_fixed_limits_make_frames_comparable(self):
        a = np.full((4, 4), 5.0)
        b = np.full((4, 4), 10.0)
        pa = stretch_to_uint8(a, "linear", vmin=0, vmax=10)
        pb = stretch_to_uint8(b, "linear", vmin=0, vmax=10)
        self.assertEqual(int(pa[0, 0]), 128)
        self.assertEqual(int(pb[0, 0]), 255)

    def test_all_nan_and_flat(self):
        self.assertEqual(stretch_to_uint8(np.full((3, 3), np.nan)).max(), 0)
        stretch_to_uint8(np.ones((3, 3)))  # flat image must not divide by zero

    def test_bad_stretch(self):
        with self.assertRaises(ValueError):
            stretch_to_uint8(np.ones((2, 2)), stretch="gamma")


class PngTest(unittest.TestCase):
    def test_png_is_flipped_for_screen(self):
        pixels = np.zeros((2, 3), dtype=np.uint8)
        pixels[0, :] = 255  # FITS row 0 is the bottom of the image
        img = Image.open(io.BytesIO(to_png(pixels)))
        self.assertEqual(img.size, (3, 2))
        self.assertEqual(img.getpixel((0, 1)), 255)  # so it ends up on the bottom row
        self.assertEqual(img.getpixel((0, 0)), 0)


class CacheTest(unittest.TestCase):
    def test_roundtrip(self):
        with tempfile.TemporaryDirectory() as d:
            cache = DiskCache(d)
            self.assertIsNone(cache.get("k"))
            cache.set("k", b"abc")
            self.assertEqual(cache.get("k"), b"abc")

    def test_size_cap_evicts_least_recently_used(self):
        import os
        import time

        with tempfile.TemporaryDirectory() as d:
            cache = DiskCache(d, max_bytes=1000)
            for i, key in enumerate(["a", "b", "c"]):
                cache.set(key, b"x" * 300)
                past = time.time() - 100 + i  # a oldest, c newest
                os.utime(cache._path(key), (past, past))
            cache.get("a")  # using "a" makes it the most recent
            cache.set("d", b"x" * 300)  # 1200 > 1000: evict down to <= 900
            self.assertIsNotNone(cache.get("a"))
            self.assertIsNone(cache.get("b"))
            self.assertLessEqual(cache.size_bytes, 900)

    def test_size_survives_restart(self):
        with tempfile.TemporaryDirectory() as d:
            DiskCache(d).set("k", b"x" * 50)
            self.assertEqual(DiskCache(d).size_bytes, 50)


class SlimTest(unittest.TestCase):
    def test_keeps_only_used_extensions(self):
        from astropy.io import fits

        from app.services.fits_render import read_spherex_image, slim_cutout

        img = np.arange(16, dtype=np.float32).reshape(4, 4)
        hdul = fits.HDUList(
            [
                fits.PrimaryHDU(),
                fits.ImageHDU(img, name="IMAGE"),
                fits.ImageHDU(np.zeros((4, 4), np.int32), name="FLAGS"),
                fits.ImageHDU(np.ones((4, 4), np.float32), name="ZODI"),
                fits.ImageHDU(np.zeros((121, 11, 11), np.float32), name="PSF"),
            ]
        )
        buf = io.BytesIO()
        hdul.writeto(buf)
        slim = slim_cutout(buf.getvalue())
        with fits.open(io.BytesIO(slim)) as out:
            self.assertEqual([h.name for h in out], ["PRIMARY", "IMAGE", "FLAGS", "ZODI"])  # no VARIANCE given
        a, _ = read_spherex_image(buf.getvalue())
        b, _ = read_spherex_image(slim)
        self.assertTrue(np.array_equal(a, b))


class RgbPngTest(unittest.TestCase):
    def test_three_channel_array_becomes_a_colour_png(self):
        pixels = np.zeros((4, 6, 3), dtype=np.uint8)
        pixels[0, 0] = [255, 0, 0]  # bottom-left in FITS order
        img = Image.open(io.BytesIO(to_png(pixels)))
        self.assertEqual(img.mode, "RGB")
        self.assertEqual(img.size, (6, 4))
        self.assertEqual(img.getpixel((0, 3)), (255, 0, 0), "rows are flipped for screen display")

    def test_rejects_other_shapes(self):
        for bad in [np.zeros((4, 4, 4), dtype=np.uint8), np.zeros((4, 4, 3)), np.zeros((2, 2, 2), dtype=np.uint8)]:
            with self.subTest(shape=bad.shape), self.assertRaises(ValueError):
                to_png(bad)


if __name__ == "__main__":
    unittest.main()
