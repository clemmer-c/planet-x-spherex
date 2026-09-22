"""Parser tests against a real SIA response.

Fixture: tests/fixtures/sia_spherex_qr2_band2.csv is IRSA's answer on 2026-09-22 to
COLLECTION=spherex_qr2, POS=CIRCLE 127.69444 -39.1776 0.01, BAND=band 2 range,
trimmed to the columns we use. It includes rows from neighbouring detectors because
SIA's BAND filter matches any overlap in wavelength.
"""

import unittest
from pathlib import Path

from app.services.sia import parse_s_region, build_sia_params, mjd_to_iso, parse_filename, parse_sia_csv

FIXTURE = Path(__file__).parent / "fixtures" / "sia_spherex_qr2_band2.csv"


class BuildParamsTest(unittest.TestCase):
    def test_basic_query(self):
        params = dict(build_sia_params(127.69, -39.17, 0.01, "spherex_qr2"))
        self.assertEqual(params["COLLECTION"], "spherex_qr2")
        self.assertEqual(params["POS"], "CIRCLE 127.69 -39.17 0.01")
        self.assertEqual(params["RESPONSEFORMAT"], "CSV")
        self.assertNotIn("BAND", params)

    def test_band_is_sent_in_meters(self):
        params = dict(build_sia_params(10, 10, 0.01, "spherex_qr2", band=3))
        self.assertEqual(params["BAND"], "1.6300e-06 2.4100e-06")

    def test_rejects_bad_input(self):
        for args in [(360, 0, 0.01), (0, 91, 0.01), (0, 0, 0), (0, 0, 2)]:
            with self.assertRaises(ValueError):
                build_sia_params(*args, "spherex_qr2")
        with self.assertRaises(ValueError):
            build_sia_params(0, 0, 0.01, "spherex_qr2", band=7)


class ParseTest(unittest.TestCase):
    def test_filename(self):
        info = parse_filename("level2_2025W17_4B_0001_1D2_spx_l2b-v20-2025-240.fits")
        self.assertEqual(info, {"planning_period": "2025W17_4B", "detector": 2})
        self.assertEqual(parse_filename("dark_D1_spx.fits"), {})

    def test_mjd(self):
        self.assertEqual(mjd_to_iso(60000.0), "2023-02-25T00:00:00Z")

    def test_real_response(self):
        frames = parse_sia_csv(FIXTURE.read_text(), band=2)
        self.assertEqual(len(frames), 101)
        self.assertEqual({f["detector"] for f in frames}, {2})
        self.assertEqual(len({f["planning_period"] for f in frames}), 12)
        times = [f["mjd_start"] for f in frames]
        self.assertEqual(times, sorted(times))
        first = frames[0]
        self.assertTrue(first["access_url"].startswith("https://irsa.ipac.caltech.edu/ibe/data/spherex/"))
        self.assertIsNotNone(first["center_ra"])
        self.assertGreater(first["wavelength_min_um"], 1.0)

    def test_footprint_is_none_when_the_column_is_missing(self):
        self.assertIsNone(parse_sia_csv(FIXTURE.read_text(), band=2)[0]["footprint"])

    def test_without_band_filter_keeps_neighbouring_detectors(self):
        detectors = {f["detector"] for f in parse_sia_csv(FIXTURE.read_text())}
        self.assertIn(2, detectors)
        self.assertGreater(len(detectors), 1)


class FootprintTest(unittest.TestCase):
    """s_region is how IRSA gives each image's outline; the sky map draws them like IRSA does."""

    REAL = (
        "POLYGON ICRS 86.23114332265416 -8.598626946589727 82.73020049475703 -8.70492193258776 "
        "82.6202343013984 -5.222373860920657 86.12363483602041 -5.1161859153978 "
        "86.23114332265416 -8.598626946589727"
    )

    def test_real_polygon_drops_the_repeated_corner(self):
        corners = parse_s_region(self.REAL)
        self.assertEqual(len(corners), 4)
        self.assertAlmostEqual(corners[0][0], 86.23114332265416)
        self.assertAlmostEqual(corners[3][1], -5.1161859153978)
        self.assertNotEqual(corners[0], corners[-1])

    def test_open_polygon_is_kept_whole(self):
        self.assertEqual(parse_s_region("POLYGON ICRS 1 2 3 4 5 6"), [[1.0, 2.0], [3.0, 4.0], [5.0, 6.0]])

    def test_ignores_anything_that_is_not_a_polygon(self):
        for text in [None, "", "CIRCLE ICRS 10 20 0.5", "POLYGON ICRS 1 2 3 4", "POLYGON ICRS 1 2 3"]:
            with self.subTest(text=text):
                self.assertIsNone(parse_s_region(text))


if __name__ == "__main__":
    unittest.main()
