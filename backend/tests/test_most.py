import unittest
from urllib.parse import parse_qs, urlsplit

from app.services.most import build_most_url


class MostTest(unittest.TestCase):
    def test_name_query(self):
        url = build_most_url("https://irsa.ipac.caltech.edu/cgi-bin/MOST/nph-most", "3I/ATLAS", "2025-07-01")
        q = parse_qs(urlsplit(url).query)
        self.assertEqual(q["catalog"], ["spherex"])
        self.assertEqual(q["obj_name"], ["3I/ATLAS"])
        self.assertEqual(q["obs_begin"], ["2025 07 01"])

    def test_rejects_empty(self):
        with self.assertRaises(ValueError):
            build_most_url("https://x", "   ")


if __name__ == "__main__":
    unittest.main()
