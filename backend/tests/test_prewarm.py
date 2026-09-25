"""Background cache warming (app/services/prewarm.py)."""

import asyncio
import json
import re
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from app.services import prewarm

FEATURED_JS = Path(__file__).resolve().parents[2] / "frontend" / "src" / "data" / "featured.js"


class FeaturedListTest(unittest.TestCase):
    @unittest.skipUnless(FEATURED_JS.exists(), "frontend source not present")
    def test_matches_the_frontend_list(self):
        text = FEATURED_JS.read_text()
        body = text[text.index("const featured") :]  # skip the comment block above the list
        frontend = []
        for block in re.split(r"\n  \{", body)[1:]:
            field = lambda name: re.search(rf"\b{name}:\s*([^,\n]+(?:\}}|))", block).group(1).strip()
            query = re.search(r"query:\s*(\{[^}]*\})", block).group(1)
            focus = field("focus")
            frontend.append(
                {
                    "id": field("id").strip('"'),
                    "query": json.loads(re.sub(r"(\w+):", r'"\1":', query)),
                    "band": int(field("band")),
                    "view": field("view").strip('"'),
                    "focus": None if focus == "null" else focus.strip('"'),
                }
            )
        self.assertEqual(frontend, prewarm.FEATURED)


SPOTS_JS = FEATURED_JS.parent / "featuredSpots.js"


class FeaturedSpotsTest(unittest.TestCase):
    @unittest.skipUnless(SPOTS_JS.exists(), "frontend source not present")
    def test_matches_the_frontend_list(self):
        text = SPOTS_JS.read_text()
        body = text[text.index("const featuredSpots") :]
        frontend = []
        for block in re.split(r"\n  \{", body)[1:]:
            target = re.search(r"target:\s*\{\s*ra:\s*([-\d.]+),\s*dec:\s*([-\d.]+)", block)
            band = re.search(r"\bband:\s*(\"color\"|\d)", block).group(1).strip('"')
            frontend.append(
                {
                    "id": re.search(r'id:\s*"([^"]+)"', block).group(1),
                    "ra": float(target.group(1)),
                    "dec": float(target.group(2)),
                    "band": band if band == "color" else int(band),
                }
            )
        self.assertEqual(frontend, prewarm.FEATURED_SPOTS)


class GeometryTest(unittest.TestCase):
    def setUp(self):
        self.frames = [
            {"time_start": "2025-01-01T00:00:00Z", "mjd_start": 1, "object_ra": 10.00, "object_dec": 0, "offset_deg": 0.5},
            {"time_start": "2025-01-01T02:00:00Z", "mjd_start": 2, "object_ra": 10.01, "object_dec": 0, "offset_deg": 3.0},
            {"time_start": "2025-01-01T04:00:00Z", "mjd_start": 3, "object_ra": 10.02, "object_dec": 0, "offset_deg": 0.5},
            {"time_start": "2025-01-05T00:00:00Z", "mjd_start": 4, "object_ra": 11.00, "object_dec": 0, "offset_deg": 0.5},
        ]

    def test_closest_frame(self):
        self.assertEqual(prewarm.closest_frame_index(self.frames, "2025-01-01T03:10:00Z"), 2)
        self.assertEqual(prewarm.closest_frame_index(self.frames, None), 0)

    def test_anchor_skips_frames_near_the_detector_edge(self):
        anchor = prewarm.pick_anchor(self.frames, "2025-01-01T02:00:00Z")
        self.assertNotEqual(anchor["ra"], 10.01)

    def test_fixed_frames_stay_in_the_patch(self):
        anchor = {"ra": 10.0, "dec": 0.0}
        kept = prewarm.fixed_sky_frames(self.frames, anchor, 0.25)
        self.assertEqual([f["mjd_start"] for f in kept], [1, 3])  # frame 2 is at the edge, frame 4 far away

    def test_frames_to_warm_wraps(self):
        self.assertEqual([f["mjd_start"] for f in prewarm.frames_to_warm(self.frames, 3, count=2)], [4, 1])
        self.assertEqual(prewarm.frames_to_warm([], 0), [])


try:
    from app.main import app
    from app.services.cache import DiskCache
except ImportError:  # pragma: no cover
    app = None


@unittest.skipIf(app is None, "fastapi not installed")
class WarmOnceTest(unittest.TestCase):
    def test_warms_the_track_and_first_frames(self):
        from tests.test_wavelength import FakeIrsa as CutoutIrsa
        from tests.test_api import FIX, FakeResponse

        class Fake(CutoutIrsa):
            async def get(self, url, params=None, timeout=None):
                if "MOST" in url:
                    self.calls.append(url)
                    return FakeResponse(200, (FIX / "most_3i_atlas.txt").read_text())
                return await super().get(url, params, timeout)

        with tempfile.TemporaryDirectory() as tmp:
            from app.irsa import make_semaphore

            fake = Fake()
            app.state.http = fake
            app.state.cache = DiskCache(tmp)
            app.state.irsa_limit = make_semaphore()
            one = [dict(prewarm.FEATURED[0])]  # 3I/ATLAS, fixed view
            with mock.patch.object(prewarm, "FEATURED", one), mock.patch.object(prewarm, "FEATURED_SPOTS", []):
                status = asyncio.run(prewarm.warm_once(app))
            self.assertTrue(status["3i-atlas"].startswith("ok"), status)
            most_calls = [c for c in fake.calls if "MOST" in c]
            cutout_calls = [c for c in fake.calls if "?center=" in c]
            self.assertEqual(len(most_calls), 1, "both groupings are served from one MOST search")
            self.assertGreater(len(cutout_calls), 0)

    def test_failures_are_reported_not_raised(self):
        class Broken:
            async def get(self, *a, **k):
                raise OSError("network down")

        with tempfile.TemporaryDirectory() as tmp:
            from app.irsa import make_semaphore

            app.state.http = Broken()
            app.state.cache = DiskCache(tmp)
            app.state.irsa_limit = make_semaphore()
            with mock.patch.object(prewarm, "FEATURED", [dict(prewarm.FEATURED[1])]), mock.patch.object(prewarm, "FEATURED_SPOTS", prewarm.FEATURED_SPOTS[:1]):
                status = asyncio.run(prewarm.warm_once(app))
            self.assertTrue(status["pluto"].startswith("failed"), status)
            self.assertTrue(status["barnard"].startswith("failed"), status)


if __name__ == "__main__":
    unittest.main()
