"""Visitors' flags: judging them (services/flags.py) and the API (routers/flags.py).

The Postgres tests run only when TEST_DATABASE_URL points at a scratch database, e.g.
    TEST_DATABASE_URL=postgresql://postgres@localhost:5432/test python -m pytest tests/test_flags.py
"""

import json
import os
from dataclasses import replace
import tempfile
import unittest
from unittest import mock

from app.config import settings
from app.services.flags import FlagStore, assess, fit_motion, public_view

URL = "https://irsa.ipac.caltech.edu/ibe/data/spherex/qr2/level2/2025W27_1A/l2b-v20-2025-240/2/level2_2025W27_1A_0001_1D2_spx_l2b-v20-2025-240.fits"


def track(n=3, rate_arcsec_h=30.0, hours=0.5, jitter=None, start="2025-07-03T02:00:00Z", ra=16.3, dec=-5.4):
    """n positions of something moving east at a steady rate."""
    from datetime import datetime, timedelta

    t0 = datetime.fromisoformat(start.replace("Z", "+00:00"))
    out = []
    for i in range(n):
        t = t0 + timedelta(hours=hours * i)
        dx = rate_arcsec_h * hours * i / 3600
        extra = (jitter[i] if jitter else 0) / 3600
        out.append(
            {
                "access_url": URL,
                "time": t.isoformat().replace("+00:00", "Z"),
                "mjd": 60859.0 + hours * i / 24,
                "ra": ra + dx,
                "dec": dec + extra,
            }
        )
    return out


class AssessTest(unittest.TestCase):
    def test_steady_motion_is_measured(self):
        fit = fit_motion(track(n=4, rate_arcsec_h=30.0, hours=1.0))
        self.assertAlmostEqual(fit["rate_arcsec_per_hour"], 30.0 * 0.99558, delta=0.5)  # x cos(dec)
        self.assertLess(fit["rms_arcsec"], 0.1)
        self.assertAlmostEqual(fit["direction_deg"], 90.0, delta=1)  # due east
        self.assertAlmostEqual(fit["span_hours"], 3.0)

    def test_statuses(self):
        self.assertEqual(assess(track(n=1))["status"], "needs-more-frames")
        self.assertEqual(assess(track(n=2))["status"], "needs-more-frames")
        self.assertEqual(assess(track(n=3))["status"], "candidate")
        self.assertEqual(assess(track(n=3, rate_arcsec_h=0.5))["status"], "stationary")
        self.assertEqual(assess(track(n=4, jitter=[0, 60, -60, 0]))["status"], "inconsistent")
        self.assertEqual(assess(track(n=3), known_name="(1) Ceres")["status"], "known")

    def test_the_same_frame_twice_counts_once(self):
        dets = track(n=2)
        self.assertEqual(assess(dets + [dets[0]])["n_frames"], 2)

    def test_needs_more_says_how_many(self):
        self.assertIn("2 more frames", assess(track(n=1))["detail"])
        self.assertIn("1 more frame ", assess(track(n=2))["detail"] + " ")


def _record(store_id="abc1234567", **over):
    rec = {
        "id": store_id,
        "created_at": "2026-09-25T10:00:00Z",
        "status": "candidate",
        "status_detail": "x",
        "known_name": None,
        "mode": "spot",
        "band": 2,
        "target_label": "Test",
        "center_ra": 16.3,
        "center_dec": -5.4,
        "n_frames": 3,
        "first_time": "2025-07-03T02:00:00Z",
        "last_time": "2025-07-03T03:00:00Z",
        "rate_arcsec_per_hour": 30.0,
        "motion_arcsec": 30.0,
        "detections": json.dumps(track()),
        "name": "Ada",
        "note": "Look here",
        "notes_approved": 0,
        "hidden": 0,
        "reviewed_status": None,
        "ip_hash": "h1",
    }
    rec.update(over)
    return rec


class StoreContract:
    """Same checks for SQLite and Postgres."""

    def make_store(self) -> FlagStore:
        raise NotImplementedError

    def test_add_get_recent_and_moderate(self):
        s = self.make_store()
        s.add(_record("a1", created_at="2026-09-25T10:00:00Z"))
        s.add(_record("a2", created_at="2026-09-25T11:00:00Z", status="stationary"))
        self.assertEqual([r["id"] for r in s.recent()], ["a2", "a1"])
        self.assertEqual(s.get("a1")["name"], "Ada")
        self.assertIsNone(s.get("nope"))
        self.assertEqual(s.counts(), {"candidate": 1, "stationary": 1})

        s.moderate("a1", hidden=True)
        self.assertEqual([r["id"] for r in s.recent()], ["a2"])
        self.assertEqual(len(s.recent(include_hidden=True)), 2)

        row = s.moderate("a2", approve_notes=True, reviewed_status="confirmed")
        self.assertEqual(row["reviewed_status"], "confirmed")
        self.assertEqual(s.counts(), {"confirmed": 1})
        self.assertIsNone(s.moderate("a2", clear_review=True)["reviewed_status"])

    def test_count_since(self):
        s = self.make_store()
        s.add(_record("b1", created_at="2026-09-25T10:00:00Z", ip_hash="x"))
        s.add(_record("b2", created_at="2026-09-25T12:00:00Z", ip_hash="x"))
        s.add(_record("b3", created_at="2026-09-25T12:30:00Z", ip_hash="y"))
        self.assertEqual(s.count_since("x", "2026-09-25T11:00:00Z"), 1)


class SqliteStoreTest(StoreContract, unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.tmp.cleanup()

    def make_store(self):
        return FlagStore(None, os.path.join(self.tmp.name, "flags.sqlite3"))


@unittest.skipUnless(os.getenv("TEST_DATABASE_URL"), "set TEST_DATABASE_URL to test Postgres")
class PostgresStoreTest(StoreContract, unittest.TestCase):
    def make_store(self):
        s = FlagStore(os.environ["TEST_DATABASE_URL"])
        s._run("DROP TABLE IF EXISTS flags")
        s._ready = False
        return s


class PublicViewTest(unittest.TestCase):
    def test_notes_wait_for_approval(self):
        view = public_view(_record())
        self.assertIsNone(view["name"])
        self.assertIsNone(view["note"])
        self.assertTrue(view["note_pending"])
        self.assertEqual(len(view["detections"]), 3)
        self.assertNotIn("ip_hash", view)
        approved = public_view(_record(notes_approved=1))
        self.assertEqual((approved["name"], approved["note"]), ("Ada", "Look here"))
        self.assertFalse(approved["note_pending"])

    def test_review_overrides_the_automatic_status(self):
        view = public_view(_record(reviewed_status="rejected"))
        self.assertEqual(view["status"], "rejected")
        self.assertTrue(view["reviewed"])


try:
    from fastapi.testclient import TestClient

    from app.main import app
    from app.services.cache import DiskCache
except ImportError:  # pragma: no cover
    app = None


@unittest.skipIf(app is None, "fastapi not installed")
class FlagApiTest(unittest.TestCase):
    def setUp(self):
        from tests.test_known import FakeSkybot

        self.tmp = tempfile.TemporaryDirectory()
        self.client = TestClient(app)
        self.client.__enter__()
        self.real_http = app.state.http
        app.state.http = FakeSkybot(status=204, body=b"")  # nothing known anywhere
        app.state.cache = DiskCache(os.path.join(self.tmp.name, "cache"))
        app.state.flags = FlagStore(None, os.path.join(self.tmp.name, "flags.sqlite3"))
        self.patches = [
            mock.patch("app.routers.known.EMPTY_RETRY_DELAY_S", 0),
            mock.patch("app.routers.flags.settings", replace(settings, admin_token="secret-token")),
        ]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        app.state.http = self.real_http
        self.client.__exit__(None, None, None)
        self.tmp.cleanup()

    def body(self, **over):
        b = {
            "mode": "spot",
            "band": 2,
            "target_label": "Test field",
            "center_ra": 16.3,
            "center_dec": -5.4,
            "detections": track(n=3),
            "name": "Ada",
            "note": "Moving dot, bottom left",
        }
        b.update(over)
        return b

    def test_submit_and_log(self):
        r = self.client.post("/api/flags", json=self.body())
        self.assertEqual(r.status_code, 200, r.text)
        flag = r.json()
        self.assertEqual(flag["status"], "candidate")
        self.assertIsNone(flag["note"], "notes wait for approval")
        self.assertTrue(flag["note_pending"])
        log = self.client.get("/api/flags").json()
        self.assertEqual([f["id"] for f in log["flags"]], [flag["id"]])
        self.assertEqual(log["counts"], {"candidate": 1})
        self.assertFalse(log["permanent"])
        self.assertEqual(self.client.get(f"/api/flags/{flag['id']}").json()["n_frames"], 3)

    def test_one_frame_needs_more(self):
        flag = self.client.post("/api/flags", json=self.body(detections=track(n=1))).json()
        self.assertEqual(flag["status"], "needs-more-frames")

    def test_known_object_is_recognised(self):
        from tests.test_known import CERES_DEC, CERES_MJD, CERES_RA, FakeSkybot

        app.state.http = FakeSkybot()  # SkyBoT answers with Ceres wherever we ask
        dets = [
            {"access_url": URL, "time": f"2025-07-06T18:{m:02d}:00Z", "mjd": CERES_MJD + m / 1440, "ra": CERES_RA, "dec": CERES_DEC}
            for m in (9, 11, 13)
        ]
        flag = self.client.post("/api/flags", json=self.body(detections=dets)).json()
        self.assertEqual(flag["status"], "known")
        self.assertEqual(flag["known_name"], "(1) Ceres")

    def test_validation(self):
        bad_url = track(n=1)
        bad_url[0]["access_url"] = "https://example.com/x.fits"
        self.assertEqual(self.client.post("/api/flags", json=self.body(detections=bad_url)).status_code, 422)
        self.assertEqual(self.client.post("/api/flags", json=self.body(detections=[])).status_code, 422)
        self.assertEqual(self.client.post("/api/flags", json=self.body(note="x" * 501)).status_code, 422)
        self.assertEqual(self.client.post("/api/flags", json=self.body(website="http://spam")).status_code, 400)

    def test_rate_limit(self):
        with mock.patch("app.routers.flags.settings", replace(settings, admin_token="secret-token", flags_per_hour=2)):
            codes = [self.client.post("/api/flags", json=self.body()).status_code for _ in range(3)]
        self.assertEqual(codes, [200, 200, 429])

    def test_moderation(self):
        flag = self.client.post("/api/flags", json=self.body()).json()
        url = f"/api/flags/{flag['id']}/moderate"
        self.assertEqual(self.client.post(url, json={"approve_notes": True}).status_code, 403)
        self.assertEqual(
            self.client.post(url, json={"approve_notes": True}, headers={"X-Admin-Token": "nope"}).status_code, 403
        )
        ok = self.client.post(url, json={"approve_notes": True, "status": "confirmed"}, headers={"X-Admin-Token": "secret-token"})
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.json()["note"], "Moving dot, bottom left")
        self.assertEqual(ok.json()["status"], "confirmed")
        admin = self.client.get("/api/flags/admin/all", headers={"X-Admin-Token": "secret-token"}).json()
        self.assertEqual(admin["flags"][0]["automatic_status"], "candidate")
        self.client.post(url, json={"hidden": True}, headers={"X-Admin-Token": "secret-token"})
        self.assertEqual(self.client.get("/api/flags").json()["flags"], [])
        self.assertEqual(self.client.get(f"/api/flags/{flag['id']}").status_code, 404)

    def test_moderation_off_without_a_token(self):
        with mock.patch("app.routers.flags.settings", replace(settings, admin_token=None)):
            r = self.client.get("/api/flags/admin/all", headers={"X-Admin-Token": "x"})
        self.assertEqual(r.status_code, 503)


if __name__ == "__main__":
    unittest.main()
