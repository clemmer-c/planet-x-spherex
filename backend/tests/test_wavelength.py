"""The wavelength each pixel actually saw (SPHEREx's linear variable filters).

Uses a synthetic cutout laid out like a real one: an IMAGE with an ordinary sky WCS plus the
alternate "W" WCS (WAVE-TAB) that points at a 9x9 WCS-WAVE lookup table, the way IRSA's
cutouts store it (checked against a real band-1 cutout of M42 in September 2026).
"""

import io
import re
import tempfile
import unittest
from urllib.parse import parse_qs, urlsplit

import numpy as np

from app.services.fits_render import read_spherex_image, slim_cutout, wavelength_at

GRID = np.array([1, 256, 511, 766, 1021, 1275, 1530, 1785, 2040])
# Pretend detector: wavelength rises steadily along detector Y, from 0.75 to 1.09 um (band 1).
W_MIN, W_MAX = 0.75, 1.09


def expected_wavelength(det_y: float) -> float:
    return W_MIN + (W_MAX - W_MIN) * (det_y - 1) / 2039


def make_cutout(
    ra: float,
    dec: float,
    n: int = 40,
    crpix_w=(-1000.0, -500.0),
    with_table: bool = True,
    image: np.ndarray | None = None,
    variance: np.ndarray | None = None,
    flags: np.ndarray | None = None,
) -> bytes:
    """FITS bytes shaped like an IRSA SPHEREx cutout centred on (ra, dec).

    `image` (MJy/sr, before the ZODI of 1.0 is subtracted), `variance` and `flags` default to a
    flat sky. Shared by other tests (photometry, difference images).
    """
    if image is not None:
        n = image.shape[0]
    from astropy.io import fits
    from astropy.wcs import WCS

    w = WCS(naxis=2)
    w.wcs.ctype = ["RA---TAN", "DEC--TAN"]
    w.wcs.crval = [ra, dec]
    w.wcs.crpix = [(n + 1) / 2, (n + 1) / 2]
    w.wcs.cdelt = [-6.15 / 3600, 6.15 / 3600]
    header = w.to_header()
    for key, value in {
        "WCSAXESW": 2,
        "WCSNAMEW": "Approximated per-pixel wavelength and bandwidth",
        "CTYPE1W": "WAVE-TAB",
        "CTYPE2W": "WAVE-TAB",
        "CUNIT1W": "um",
        "CUNIT2W": "um",
        "CRPIX1W": crpix_w[0],
        "CRPIX2W": crpix_w[1],
        "CRVAL1W": 1,
        "CRVAL2W": 1,
        "CDELT1W": 1,
        "CDELT2W": 1,
        "PV1_3W": 1,
        "PV2_3W": 2,
        "PS1_0W": "WCS-WAVE",
        "PS2_0W": "WCS-WAVE",
        "PS1_1W": "VALUES",
        "PS2_1W": "VALUES",
        "PS1_2W": "X",
        "PS2_2W": "Y",
    }.items():
        header[key] = value

    hdus = [
        fits.PrimaryHDU(),
        fits.ImageHDU(
            (np.full((n, n), 5.0) if image is None else image).astype(np.float32), header=header, name="IMAGE"
        ),
        fits.ImageHDU((np.zeros((n, n)) if flags is None else flags).astype(np.int32), name="FLAGS"),
        fits.ImageHDU((np.full((n, n), 0.01) if variance is None else variance).astype(np.float32), name="VARIANCE"),
        fits.ImageHDU(np.ones((n, n), np.float32), name="ZODI"),
        fits.ImageHDU(np.zeros((4, 5, 5), np.float32), name="PSF"),
    ]
    if with_table:
        values = np.zeros((9, 9, 2), np.float32)  # [y][x][wavelength, bandwidth], as in real files
        for iy, y in enumerate(GRID):
            wave = expected_wavelength(y)
            values[iy, :, 0] = wave
            values[iy, :, 1] = wave / 39  # SPHEREx band 1 has resolving power R ~ 39
        cols = fits.ColDefs(
            [
                fits.Column(name="X", format="9J", dim="(9)", array=GRID[None, :]),
                fits.Column(name="Y", format="9J", dim="(9)", array=GRID[None, :]),
                fits.Column(name="VALUES", format="162E", dim="(2,9,9)", array=values[None]),
            ]
        )
        hdus.append(fits.BinTableHDU.from_columns(cols, name="WCS-WAVE"))
    buf = io.BytesIO()
    fits.HDUList(hdus).writeto(buf)
    return buf.getvalue()


class WavelengthAtTest(unittest.TestCase):
    def test_reads_the_lookup_table_at_the_target(self):
        n, crpix_y = 40, -500.0
        got = wavelength_at(make_cutout(83.82, -5.39, n=n, crpix_w=(-1000.0, crpix_y)), 83.82, -5.39)
        self.assertIsNotNone(got)
        wave, width = got
        # Target sits at the cutout centre, FITS pixel (n+1)/2, i.e. detector row about 520.
        det_y = (n + 1) / 2 - crpix_y
        self.assertAlmostEqual(wave, expected_wavelength(det_y), delta=0.002)
        self.assertAlmostEqual(width, wave / 39, delta=0.001)
        self.assertTrue(W_MIN < wave < W_MAX)

    def test_different_spot_on_detector_gives_different_wavelength(self):
        low = wavelength_at(make_cutout(10.0, 20.0, crpix_w=(-1000.0, -100.0)), 10.0, 20.0)[0]
        high = wavelength_at(make_cutout(10.0, 20.0, crpix_w=(-1000.0, -1800.0)), 10.0, 20.0)[0]
        self.assertGreater(high - low, 0.1, "the same band sees very different wavelengths across the detector")

    def test_missing_table_means_unknown(self):
        self.assertIsNone(wavelength_at(make_cutout(10.0, 20.0, with_table=False), 10.0, 20.0))

    def test_slim_copy_keeps_the_table(self):
        from astropy.io import fits

        raw = make_cutout(83.82, -5.39)
        slim = slim_cutout(raw)
        with fits.open(io.BytesIO(slim)) as out:
            self.assertEqual([h.name for h in out], ["PRIMARY", "IMAGE", "FLAGS", "VARIANCE", "ZODI", "WCS-WAVE"])
        self.assertEqual(wavelength_at(raw, 83.82, -5.39), wavelength_at(slim, 83.82, -5.39))
        a, _ = read_spherex_image(raw)
        b, _ = read_spherex_image(slim)
        self.assertTrue(np.array_equal(a, b))


# ---- Endpoints ----

try:
    from fastapi.testclient import TestClient

    from app.main import app
    from app.services.cache import DiskCache
except ImportError:  # pragma: no cover
    app = None

from tests.test_api import FIX, FakeResponse  # noqa: E402


class _Bytes:
    def __init__(self, content: bytes):
        self.status_code = 200
        self.content = content
        self.text = ""

    def raise_for_status(self):
        pass


class FakeIrsa:
    def __init__(self):
        self.calls = []

    async def get(self, url, params=None, timeout=None):
        self.calls.append(url)
        if url.endswith("/SIA"):
            return FakeResponse(200, (FIX / "sia_spherex_qr2_band2.csv").read_text())
        if "?center=" in url:
            center = parse_qs(urlsplit(url).query)["center"][0]
            ra, dec = (float(v) for v in center.split(","))
            return _Bytes(make_cutout(ra, dec))
        raise AssertionError(f"unexpected request {url}")

    async def aclose(self):
        pass


@unittest.skipIf(app is None, "fastapi not installed")
class WavelengthApiTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.client = TestClient(app)
        self.client.__enter__()
        self.real_http = app.state.http
        self.irsa = FakeIrsa()
        app.state.http = self.irsa
        app.state.cache = DiskCache(self.tmp.name)
        text = (FIX / "sia_spherex_qr2_band2.csv").read_text()
        self.image_url = re.search(r"https://irsa\.ipac\.caltech\.edu/ibe/data/spherex/\S+?\.fits", text).group(0)

    def tearDown(self):
        app.state.http = self.real_http
        self.client.__exit__(None, None, None)
        self.tmp.cleanup()

    def test_frame_info(self):
        params = {"url": self.image_url, "ra": 127.694, "dec": -39.178}
        body = self.client.get("/api/frame-info", params=params).json()
        self.assertTrue(W_MIN < body["wavelength_um"] < W_MAX)
        self.assertGreater(body["bandwidth_um"], 0)

    def test_frame_info_shares_the_picture_cache(self):
        params = {"url": self.image_url, "ra": 127.694, "dec": -39.178}
        self.client.get("/api/frame-info", params=params)
        self.client.get("/api/frame-info", params=params)
        self.client.get("/api/scale", params=params)
        self.assertEqual(len([c for c in self.irsa.calls if "?center=" in c]), 1)

    def test_frame_info_blocks_foreign_urls(self):
        params = {"url": "https://example.com/x.fits", "ra": 1, "dec": 1}
        self.assertEqual(self.client.get("/api/frame-info", params=params).status_code, 400)

    def test_bigger_fields_are_allowed_up_to_one_degree(self):
        ok = {"url": self.image_url, "ra": 127.694, "dec": -39.178, "size": 1.0}
        self.assertEqual(self.client.get("/api/frame-info", params=ok).status_code, 200)
        too_big = {**ok, "size": 1.5}
        self.assertEqual(self.client.get("/api/frame-info", params=too_big).status_code, 400)

    def test_color_info_reports_each_band(self):
        # The saved image list has bands 1 and 2 only, so the band 5 channel can't be found.
        params = {"ra": 127.694, "dec": -39.178, "mjd": 60811.6, "bands": "5,2,1"}
        body = self.client.get("/api/color/info", params=params).json()
        red, green, blue = body["channels"]
        self.assertEqual([c["band"] for c in body["channels"]], [5, 2, 1])
        self.assertFalse(red["available"])
        self.assertIsNone(red["wavelength_um"])
        for channel in (green, blue):
            self.assertTrue(channel["available"])
            self.assertIsNotNone(channel["time_start"])
            self.assertTrue(W_MIN < channel["wavelength_um"] < W_MAX)
        self.assertIsNotNone(body["span_hours"])
        self.assertGreaterEqual(body["span_hours"], 0)


class HoursBetweenTest(unittest.TestCase):
    def test_span(self):
        from app.routers.color import _hours_between

        self.assertEqual(_hours_between(["2025-09-13T12:00:00Z", "2025-09-14T18:00:00Z", "2025-09-13T00:00:00Z"]), 42.0)
        self.assertIsNone(_hours_between(["2025-09-13T12:00:00Z"]))


if __name__ == "__main__":
    unittest.main()
