import unittest

from app.services.cutout import CutoutError, build_cutout_url, validate_image_url

GOOD = (
    "https://irsa.ipac.caltech.edu/ibe/data/spherex/qr2/level2/2025W19_2B/l2b-v20-2025-247/3/"
    "level2_2025W19_2B_0073_2D3_spx_l2b-v20-2025-247.fits"
)


class CutoutTest(unittest.TestCase):
    def test_builds_documented_format(self):
        url = build_cutout_url(GOOD, 156.09328159, -41.64466331, 0.1, max_size_deg=0.5)
        self.assertEqual(url, GOOD + "?center=156.09328159%2C-41.64466331&size=0.1")

    def test_strips_existing_query(self):
        self.assertEqual(validate_image_url(GOOD + "?center=1,2&size=9#x"), GOOD)

    def test_blocks_other_hosts_and_paths(self):
        bad = [
            "http://irsa.ipac.caltech.edu/ibe/data/spherex/a.fits",  # not https
            "https://evil.example.com/ibe/data/spherex/a.fits",
            "https://irsa.ipac.caltech.edu.evil.com/ibe/data/spherex/a.fits",
            "https://irsa.ipac.caltech.edu:8080/ibe/data/spherex/a.fits",
            "https://irsa.ipac.caltech.edu/ibe/data/wise/a.fits",
            "https://irsa.ipac.caltech.edu/ibe/data/spherex/../wise/a.fits",
            "https://irsa.ipac.caltech.edu/ibe/data/spherex/a.txt",
            "file:///etc/passwd",
        ]
        for url in bad:
            with self.assertRaises(CutoutError, msg=url):
                validate_image_url(url)

    def test_size_and_position_limits(self):
        with self.assertRaises(CutoutError):
            build_cutout_url(GOOD, 10, 10, 1.0, max_size_deg=0.5)
        with self.assertRaises(CutoutError):
            build_cutout_url(GOOD, 400, 10, 0.1, max_size_deg=0.5)


if __name__ == "__main__":
    unittest.main()
