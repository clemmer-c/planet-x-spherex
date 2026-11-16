"""The picture pipeline end to end, with IRSA replaced by synthetic SPHEREx cutouts.

Checks: sub-pixel alignment of a frame whose coordinates are slightly off, the in-memory picture
cache and ETags, and that simultaneous requests for one cutout make a single trip to IRSA.
"""

import asyncio
import io
import tempfile
import unittest
from urllib.parse import parse_qs, urlsplit

import numpy as np

try:
    from fastapi.testclient import TestClient

    from app.main import app
    from app.services.cache import DiskCache
except ImportError:  # pragma: no cover
    app = None

BASE = "https://irsa.ipac.caltech.edu/ibe/data/spherex/qr2/level2/2025W19_2B/l2b-v20-2025-247/3/"
REF = BASE + "level2_2025W19_2B_0001_1D3_spx_l2b-v20-2025-247.fits"
OFF = BASE + "level2_2025W19_2B_0002_1D3_spx_l2b-v20-2025-247.fits"
RA, DEC = 150.0, 20.0
STEP = 6.15 / 3600

# Where the fake telescope's coordinates are wrong, in pixels (the stars sit this far from where
# the header says).
ERRORS = {REF: (0.0, 0.0), OFF: (0.6, -0.45)}


def _stars():
    rng = np.random.default_rng(3)
    n = 70
    return (
        RA + rng.uniform(-0.2, 0.2, n) / np.cos(np.radians(DEC)),
        DEC + rng.uniform(-0.2, 0.2, n),
        rng.uniform(1, 30, n),
    )


def fake_cutout(url: str) -> bytes:
    from astropy.io import fits
    from astropy.wcs import WCS

    image_url = url.split("?")[0]
    q = parse_qs(urlsplit(url).query)
    cra, cdec = map(float, q["center"][0].split(","))
    size = float(q["size"][0])
    n = int(round(size / STEP)) | 1
    w = WCS(naxis=2)
    w.wcs.ctype = ["RA---TAN", "DEC--TAN"]
    w.wcs.crval = [cra, cdec]
    w.wcs.crpix = [(n + 1) / 2, (n + 1) / 2]
    w.wcs.cdelt = [-STEP, STEP]
    yy, xx = np.mgrid[0:n, 0:n].astype(float)
    img = np.full((n, n), 0.5)
    ex, ey = ERRORS.get(image_url, (0.0, 0.0))
    ras, decs, fluxes = _stars()
    xs, ys = w.world_to_pixel_values(ras, decs)
    for x, y, f in zip(xs + ex, ys + ey, fluxes):
        img += f * np.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * 0.7**2))
    img += np.random.default_rng(len(image_url)).normal(0, 0.03, img.shape)
    hdus = [
        fits.PrimaryHDU(),
        fits.ImageHDU(img.astype(np.float32), header=w.to_header(), name="IMAGE"),
        fits.ImageHDU(np.zeros((n, n), dtype=np.int32), name="FLAGS"),
        fits.ImageHDU(np.full((n, n), 0.01, dtype=np.float32), name="VARIANCE"),
        fits.ImageHDU(np.zeros((n, n), dtype=np.float32), name="ZODI"),
    ]
    out = io.BytesIO()
    fits.HDUList(hdus).writeto(out)
    return out.getvalue()


class FakeResponse:
    def __init__(self, content: bytes):
        self.status_code = 200
        self.content = content
        self.text = ""

    def raise_for_status(self):
        pass


class FakeIrsa:
    def __init__(self, delay=0.0):
        self.calls = []
        self.delay = delay

    async def get(self, url, params=None, timeout=None):
        self.calls.append(url)
        if self.delay:
            await asyncio.sleep(self.delay)
        return FakeResponse(fake_cutout(url))

    async def aclose(self):
        pass


@unittest.skipIf(app is None, "fastapi not installed")
class PipelineTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.client = TestClient(app)
        self.client.__enter__()
        self.real_http = app.state.http
        self.irsa = FakeIrsa()
        app.state.http = self.irsa
        app.state.cache = DiskCache(self.tmp.name)
        for name in ("pngs", "arrays", "shifts", "inflight"):
            if hasattr(app.state, name):
                delattr(app.state, name)

    def tearDown(self):
        app.state.http = self.real_http
        self.client.__exit__(None, None, None)
        self.tmp.cleanup()

    def params(self, url, **extra):
        return {"url": url, "ra": RA, "dec": DEC, "size": 0.25, **extra}

    def test_alignment_measures_and_applies_the_offset(self):
        r = self.client.get("/api/align", params=self.params(OFF, align_to=REF))
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertTrue(body["ok"])
        self.assertTrue(body["applied"])
        # Within 0.2 px: both pictures are resampled before measuring (see test_align.py).
        self.assertAlmostEqual(body["dx_px"], 0.6, delta=0.2)
        self.assertAlmostEqual(body["dy_px"], -0.45, delta=0.2)
        self.assertGreater(body["arcsec"], 3)

    def test_aligned_picture_lines_up_with_the_reference(self):
        from app.services.align import measure_shift

        async def arrays():
            from app.loader import load_aligned, load_cutout

            class Req:  # just enough of a Request for the loader
                pass

            req = Req()
            req.app = app
            ref = await load_cutout(req, REF, RA, DEC, 0.25)
            raw = await load_cutout(req, OFF, RA, DEC, 0.25)
            fixed, shift = await load_aligned(req, OFF, RA, DEC, 0.25, ref, REF)
            return ref, raw, fixed, shift

        ref, raw, fixed, shift = asyncio.run(arrays())
        self.assertTrue(shift["applied"])
        before = measure_shift(ref, raw)
        after = measure_shift(ref, fixed)
        self.assertGreater(np.hypot(before["dx"], before["dy"]), 0.5)
        self.assertLess(np.hypot(after["dx"], after["dy"]), 0.25)

    def test_reference_frame_is_not_moved(self):
        body = self.client.get("/api/align", params=self.params(REF, align_to=REF)).json()
        self.assertTrue(body["reference"])
        self.assertFalse(body["applied"])

    def test_cutout_reports_the_shift_and_supports_etags(self):
        r = self.client.get("/api/cutout.png", params=self.params(OFF, align_to=REF))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.headers["content-type"], "image/png")
        dx, dy, applied = r.headers["x-align-shift"].split(",")
        self.assertEqual(applied, "1")
        etag = r.headers["etag"]
        self.assertIn("max-age", r.headers["cache-control"])
        again = self.client.get("/api/cutout.png", params=self.params(OFF, align_to=REF), headers={"If-None-Match": etag})
        self.assertEqual(again.status_code, 304)
        self.assertEqual(again.content, b"")

    def test_repeat_pictures_come_from_memory(self):
        calls_before = len(self.irsa.calls)
        first = self.client.get("/api/cutout.png", params=self.params(REF)).content
        after_first = len(self.irsa.calls)
        second = self.client.get("/api/cutout.png", params=self.params(REF)).content
        self.assertEqual(first, second)
        self.assertEqual(after_first - calls_before, 1)
        self.assertEqual(len(self.irsa.calls), after_first)
        self.assertGreaterEqual(app.state.pngs.hits, 1)

    def test_rejects_a_foreign_reference(self):
        r = self.client.get("/api/cutout.png", params=self.params(OFF, align_to="https://example.com/x.fits"))
        self.assertEqual(r.status_code, 400)

    def test_simultaneous_requests_share_one_download(self):
        from app.loader import fetch_cutout_bytes

        self.irsa.delay = 0.05

        class Req:
            pass

        req = Req()
        req.app = app

        async def many():
            return await asyncio.gather(*(fetch_cutout_bytes(req, REF, RA, DEC, 0.5) for _ in range(6)))

        results = asyncio.run(many())
        self.assertEqual(len(self.irsa.calls), 1)
        self.assertTrue(all(r[0] == results[0][0] for r in results))


    def test_many_visitors_at_once_share_the_work(self):
        """30 simultaneous requests for 3 pictures: 3 downloads from IRSA, 3 renders."""
        import httpx

        self.irsa.delay = 0.1
        urls = [REF, OFF, BASE + "level2_2025W19_2B_0003_1D3_spx_l2b-v20-2025-247.fits"]

        async def burst():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as c:
                return await asyncio.gather(
                    *(c.get("/api/cutout.png", params=self.params(urls[i % 3], align_to=REF)) for i in range(30))
                )

        responses = asyncio.run(burst())
        self.assertTrue(all(r.status_code == 200 for r in responses))
        self.assertEqual(len(self.irsa.calls), 3)
        self.assertEqual(len(app.state.pngs.items), 3)
        self.assertEqual(app.state.pngs.builds, 3)


if __name__ == "__main__":
    unittest.main()
