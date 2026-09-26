"""Caching headers for the built website (app/main.py SiteFiles) and gzip for text only."""

import tempfile
import unittest
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.main import CompressText, SiteFiles


class StaticTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        (root / "assets").mkdir()
        (root / "index.html").write_text("<!doctype html><title>x</title>" + " " * 2000)
        (root / "assets" / "index-abc123.js").write_text("console.log(1);" * 200)
        (root / "og.png").write_bytes(b"\x89PNG" + b"0" * 5000)
        app = FastAPI()
        app.add_middleware(CompressText, minimum_size=1000)
        app.mount("/", SiteFiles(directory=root, html=True))
        self.client = TestClient(app)

    def tearDown(self):
        self.tmp.cleanup()

    def test_hashed_assets_are_immutable(self):
        r = self.client.get("/assets/index-abc123.js", headers={"Accept-Encoding": "gzip"})
        self.assertIn("immutable", r.headers["cache-control"])
        self.assertEqual(r.headers.get("content-encoding"), "gzip")

    def test_index_is_revalidated(self):
        r = self.client.get("/")
        self.assertEqual(r.headers["cache-control"], "no-cache")

    def test_png_not_gzipped(self):
        r = self.client.get("/og.png", headers={"Accept-Encoding": "gzip"})
        self.assertIsNone(r.headers.get("content-encoding"))


if __name__ == "__main__":
    unittest.main()
