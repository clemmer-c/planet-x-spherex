"""The fixture CSV is made up to match IRSA's documented columns. Replace it with a real
SIA response once someone runs a live query (see docs/roadmap.md)."""

import unittest
from pathlib import Path

from app.services.sia import build_sia_params, mjd_to_iso, parse_filename, parse_sia_csv

FIXTURE = Path(__file__).parent / "fixtures" / "sia_sample_synthetic.csv"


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

    def test_csv_sorted_and_filtered(self):
        frames = parse_sia_csv(FIXTURE.read_text())
        self.assertEqual(len(frames), 3)  # calibration row dropped
        self.assertEqual([f["planning_period"] for f in frames], ["2025W17_4B", "2025W17_4B", "2025W19_2B"])
        self.assertAlmostEqual(frames[0]["wavelength_min_um"], 1.10)

    def test_csv_band_filter(self):
        frames = parse_sia_csv(FIXTURE.read_text(), band=3)
        self.assertEqual({f["detector"] for f in frames}, {3})
        self.assertEqual(len(frames), 2)


if __name__ == "__main__":
    unittest.main()
