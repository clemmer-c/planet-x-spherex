"""MOST parsing, using real responses saved on 2026-09-22 (data rows thinned to 24, spread over time)."""

import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from app.services.most import MostError, build_most_url, parse_error, parse_ipac_table, parse_most_response

FIX = Path(__file__).parent / "fixtures"
ENDPOINT = "https://irsa.ipac.caltech.edu/cgi-bin/MOST/nph-most"


class BuildUrlTest(unittest.TestCase):
    def test_name_query(self):
        q = parse_qs(urlsplit(build_most_url(ENDPOINT, "C/2025 N1", obs_begin="2025-07-01")).query)
        self.assertEqual(q["catalog"], ["spherex"])
        self.assertEqual(q["input_type"], ["name_input"])
        self.assertEqual(q["obj_name"], ["C/2025 N1"])
        self.assertEqual(q["obs_begin"], ["2025 07 01"])

    def test_naif_query(self):
        q = parse_qs(urlsplit(build_most_url(ENDPOINT, naif_id=20000001)).query)
        self.assertEqual(q["input_type"], ["naifid_input"])
        self.assertEqual(q["obj_naifid"], ["20000001"])

    def test_rejects_empty(self):
        with self.assertRaises(ValueError):
            build_most_url(ENDPOINT, "   ")


class ParseTableTest(unittest.TestCase):
    def test_ipac_columns(self):
        text = "\\a = \"1\"\n|  x|    y|\n|int| char|\n  1   abc\n  2  null\n"
        keywords, rows = parse_ipac_table(text)
        self.assertEqual(keywords, {"a": "1"})
        self.assertEqual(rows, [{"x": "1", "y": "abc"}, {"x": "2", "y": None}])


class ParseResponseTest(unittest.TestCase):
    def test_ceres(self):
        obj, frames = parse_most_response((FIX / "most_ceres_naif20000001.txt").read_text())
        self.assertEqual(obj["name"], "1 Ceres (A801 AA)")
        self.assertEqual(len(frames), 24)
        first = frames[0]
        self.assertEqual(first["planning_period"], "2025W26_1A")
        self.assertEqual(first["detector"], 4)
        self.assertAlmostEqual(first["object_ra"], 13.77377)
        self.assertAlmostEqual(first["object_dec"], -5.771515)
        self.assertAlmostEqual(first["predicted_vmag"], 9.25)
        self.assertTrue(first["access_url"].startswith("https://irsa.ipac.caltech.edu/ibe/data/spherex/qr2/level2/"))
        times = [f["mjd_start"] for f in frames]
        self.assertEqual(times, sorted(times))
        # Image corners, in the same order as SIA's s_region. Checked against the live site on
        # 2026-11-16: the wavelength worked out from them matched each image's own wavelength
        # table to within 1.5% for four 3I/ATLAS frames in bands 1, 3 and 4.
        self.assertEqual(len(first["footprint"]), 4)
        self.assertTrue(all(len(c) == 2 for c in first["footprint"]))

    def test_band_filter(self):
        _, frames = parse_most_response((FIX / "most_3i_atlas.txt").read_text(), band=3)
        self.assertTrue(frames)
        self.assertEqual({f["detector"] for f in frames}, {3})

    def test_ambiguous_drops_duplicate_id(self):
        # "Ceres" lists NAIF 2000001 and 20000001; MOST only accepts the second.
        with self.assertRaises(MostError) as ctx:
            parse_most_response((FIX / "most_error_ambiguous.txt").read_text())
        self.assertEqual([m["naif_id"] for m in ctx.exception.matches], [20000001])
        self.assertEqual(ctx.exception.matches[0]["designation"], "A801 AA")

    def test_real_ambiguity_keeps_all(self):
        text = (
            "Object Name Error:\n\n"
            "Io, Object Type=Satellite, NAIF ID=501, Designation=NO_VALUE\n"
            "85 Io, Object Type=Asteroid, NAIF ID=20000085, Designation=A865 SA\n"
        )
        err = parse_error(text)
        self.assertTrue(err.ambiguous)
        self.assertEqual([m["naif_id"] for m in err.matches], [501, 20000085])
        self.assertIsNone(err.matches[0]["designation"])

    def test_barycenters_listed_last(self):
        text = (
            "Object Name Error:\n\n"
            "Pluto Barycenter, Object Type=Barycenter, NAIF ID=9, Designation=NO_VALUE\n"
            "Pluto, Object Type=Planet, NAIF ID=999, Designation=134340\n"
            "134340 Pluto, Object Type=Asteroid, NAIF ID=20134340, Designation=1930 BM\n"
        )
        self.assertEqual([m["naif_id"] for m in parse_error(text).matches], [999, 20134340, 9])

    def test_same_id_listed_twice(self):
        text = (
            "Object Name Error:\n\n"
            "136199 Eris, Object Type=Asteroid, NAIF ID=20136199, Designation=2003 UB313\n"
            "Eris (system barycenter), Object Type=Asteroid, NAIF ID=20136199, Designation=NO_VALUE\n"
            "Dysnomia, Object Type=Satellite, NAIF ID=120136199, Designation=NO_VALUE\n"
        )
        self.assertEqual([m["naif_id"] for m in parse_error(text).matches], [20136199, 120136199])

    def test_not_found(self):
        with self.assertRaises(MostError) as ctx:
            parse_most_response((FIX / "most_error_notfound.txt").read_text())
        self.assertFalse(ctx.exception.ambiguous)
        self.assertIn("recognize", ctx.exception.message)


if __name__ == "__main__":
    unittest.main()
