import io
import tempfile
import unittest

import numpy as np
from PIL import Image

from app.services.cache import DiskCache
from app.services.fits_render import stretch_to_uint8, to_png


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


if __name__ == "__main__":
    unittest.main()
