"""Colour composites: band picking, parsing, and how three arrays become one picture."""

import unittest

import numpy as np

from app.services.color import DEFAULT_BANDS, compose_rgb, parse_bands, parse_limits, pick_band_frames


def frame(detector, mjd):
    return {"detector": detector, "mjd_start": mjd, "access_url": f"level2_D{detector}_{mjd}.fits"}


class ParseBandsTest(unittest.TestCase):
    def test_default_is_red_first(self):
        self.assertEqual(parse_bands(None), DEFAULT_BANDS)
        self.assertEqual(DEFAULT_BANDS[0], 5, "red must be the longest wavelength")
        self.assertEqual(parse_bands("2,4,6"), (2, 4, 6))
        self.assertEqual(parse_bands(" 6 , 3 , 1 "), (6, 3, 1))

    def test_rejects_bad_input(self):
        for text in ["1,2", "1,2,3,4", "0,3,5", "1,7,5", "3,3,1", "a,b,c"]:
            with self.subTest(text=text), self.assertRaises(ValueError):
                parse_bands(text)

    def test_limits(self):
        self.assertIsNone(parse_limits(None))
        self.assertEqual(parse_limits("1,2.5,-3"), [1.0, 2.5, -3.0])
        with self.assertRaises(ValueError):
            parse_limits("1,2")


class PickBandFramesTest(unittest.TestCase):
    def setUp(self):
        self.frames = [
            frame(5, 100.0),
            frame(5, 110.0),
            frame(3, 101.5),
            frame(1, 99.0),
            frame(2, 100.2),
        ]

    def test_picks_the_closest_in_time_per_band(self):
        chosen = pick_band_frames(self.frames, 100.0, (5, 3, 1))
        self.assertEqual([f["mjd_start"] for f in chosen], [100.0, 101.5, 99.0])

    def test_drops_bands_that_are_too_far_away(self):
        chosen = pick_band_frames(self.frames, 100.0, (5, 3, 1), max_gap_days=1.0)
        self.assertEqual(chosen[0]["mjd_start"], 100.0)
        self.assertIsNone(chosen[1], "band 3 is 1.5 days away, past the limit")
        self.assertEqual(chosen[2]["mjd_start"], 99.0, "band 1 is exactly 1 day away, still allowed")
        self.assertIsNone(pick_band_frames(self.frames, 100.0, (5, 3, 1), max_gap_days=0.5)[2])

    def test_missing_band_is_none(self):
        chosen = pick_band_frames(self.frames, 100.0, (5, 4, 1))
        self.assertIsNone(chosen[1], "no band 4 image at all")

    def test_ignores_frames_without_a_time(self):
        frames = [*self.frames, {"detector": 3, "mjd_start": None}]
        chosen = pick_band_frames(frames, 100.0, (5, 3, 1))
        self.assertEqual(chosen[1]["mjd_start"], 101.5)


class ComposeRgbTest(unittest.TestCase):
    def setUp(self):
        # A faint patch of sky with one bright dot, the same in every band. The background is not
        # perfectly flat, because compose_rgb measures each frame's background as a low percentile
        # and a dead-flat image would put every background pixel at exactly black.
        rng = np.random.default_rng(7)
        self.base = 1.0 + rng.random((8, 8))
        self.base[4, 4] = 100.0
        self.limits = ([0.0, 0.0, 0.0], [100.0, 100.0, 100.0])

    def test_equal_bands_make_a_grey_picture(self):
        rgb = compose_rgb([self.base, self.base, self.base], vmin=self.limits[0], vmax=self.limits[1])
        self.assertEqual(rgb.shape, (8, 8, 3))
        self.assertEqual(rgb.dtype, np.uint8)
        r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
        np.testing.assert_array_equal(r, g)
        np.testing.assert_array_equal(g, b)

    def test_a_brighter_band_tints_the_picture(self):
        red = self.base * 3.0
        rgb = compose_rgb([red, self.base, self.base], vmin=self.limits[0], vmax=self.limits[1])
        self.assertGreater(int(rgb[2, 2, 0]), int(rgb[2, 2, 1]), "the strong band should show as red")

    def test_a_bright_pixel_keeps_its_hue_instead_of_clipping(self):
        # One band is 3x the others. The brightest pixel goes over the top of the range, and the
        # whole pixel is scaled back together rather than each channel being clipped on its own,
        # so the 3:1:1 ratio survives. Clipping per channel would have given 255:255:255 - a
        # white dot that hides which band the light came from.
        red = self.base * 3.0
        rgb = compose_rgb([red, self.base, self.base], vmin=self.limits[0], vmax=self.limits[1])
        peak = [int(v) for v in rgb[4, 4]]
        self.assertEqual(peak[0], 255)
        self.assertEqual(peak[1], peak[2])
        self.assertAlmostEqual(peak[1] / peak[0], 1 / 3, delta=0.02)

    def test_a_band_with_no_image_stands_in_with_its_nearest_neighbour(self):
        # Green is missing, so red (the next band along in wavelength) stands in. The frame still
        # appears, and keeps the colour cast of the frames around it.
        rgb = compose_rgb([self.base * 3, None, self.base], vmin=self.limits[0], vmax=self.limits[1])
        np.testing.assert_array_equal(rgb[..., 1], rgb[..., 0])
        self.assertGreater(int(rgb[2, 2, 0]), int(rgb[2, 2, 2]))

    def test_pixels_a_band_did_not_reach_are_black(self):
        # The three bands are separate pointings, so one can stop short of the others. Nothing was
        # photographed in that strip, so it is black rather than a coloured or grey fringe.
        holey = self.base.copy()
        holey[:, :3] = np.nan
        rgb = compose_rgb([holey, self.base, self.base], vmin=self.limits[0], vmax=self.limits[1])
        np.testing.assert_array_equal(rgb[:, :3], np.zeros((8, 3, 3), dtype=np.uint8))
        self.assertTrue((rgb[:, 3:] > 0).any(), "the rest of the picture is unaffected")

    def test_a_saturated_core_is_filled_from_another_band(self):
        # A hole in the middle of the picture is a bright core that overflowed, not missing sky.
        # Filling it from a neighbouring band keeps a nebula's middle bright instead of black.
        burnt = self.base.copy()
        burnt[3:6, 3:6] = np.nan
        rgb = compose_rgb([burnt, self.base, self.base], vmin=self.limits[0], vmax=self.limits[1])
        self.assertGreater(int(rgb[4, 4, 0]), 200, "the core keeps the brightness of the other bands")
        np.testing.assert_array_equal(rgb[4, 4, 0], rgb[4, 4, 1])

    def test_a_hole_touching_the_edge_counts_as_outside_the_image(self):
        holey = self.base.copy()
        holey[0, 0:2] = np.nan  # runs off the corner: nothing was photographed there
        rgb = compose_rgb([holey, self.base, self.base], vmin=self.limits[0], vmax=self.limits[1])
        np.testing.assert_array_equal(rgb[0, 0], [0, 0, 0])
        np.testing.assert_array_equal(rgb[0, 1], [0, 0, 0])

    def test_pixels_no_band_covers_are_black(self):
        a, b = self.base.copy(), self.base.copy()
        a[0, 0] = b[0, 0] = np.nan
        rgb = compose_rgb([a, b, None], vmin=self.limits[0], vmax=self.limits[1])
        np.testing.assert_array_equal(rgb[0, 0], [0, 0, 0])

    def test_needs_two_bands(self):
        with self.assertRaises(ValueError):
            compose_rgb([self.base, None, None])

    def test_rejects_mismatched_sizes(self):
        with self.assertRaises(ValueError):
            compose_rgb([self.base, np.zeros((4, 4)), self.base])

    def test_a_drifting_background_does_not_change_the_colours(self):
        # The zodiacal-light model leaves a different residual on every exposure, so a band's
        # background level wanders between frames. The background is measured per frame and only
        # the span of the shared limits is used, so the same sky comes out the same colour.
        lifted = [self.base + 5.0, self.base * 1.0, self.base * 1.0]
        first = compose_rgb([self.base] * 3, vmin=self.limits[0], vmax=self.limits[1])
        second = compose_rgb(lifted, vmin=self.limits[0], vmax=self.limits[1])
        np.testing.assert_array_equal(first, second)

    def test_the_span_of_the_shared_limits_still_sets_the_colour_balance(self):
        # Halving one band's span doubles its contribution, which is how a sequence keeps one
        # colour balance instead of re-deciding it frame by frame.
        wide = compose_rgb([self.base] * 3, vmin=[0, 0, 0], vmax=[100, 100, 100])
        narrow = compose_rgb([self.base] * 3, vmin=[0, 0, 0], vmax=[50, 100, 100])
        self.assertGreater(int(narrow[4, 4, 0]) - int(narrow[4, 4, 2]), int(wide[4, 4, 0]) - int(wide[4, 4, 2]))

    def test_linear_stretch_does_not_lift_the_background(self):
        soft = compose_rgb([self.base] * 3, stretch="asinh", vmin=self.limits[0], vmax=self.limits[1])
        hard = compose_rgb([self.base] * 3, stretch="linear", vmin=self.limits[0], vmax=self.limits[1])
        self.assertGreater(int(soft[0, 0, 0]), int(hard[0, 0, 0]))

    def test_rejects_unknown_stretch(self):
        with self.assertRaises(ValueError):
            compose_rgb([self.base] * 3, stretch="sqrt")


if __name__ == "__main__":
    unittest.main()
