import unittest
from pathlib import Path

from app.services.grouping import angular_distance_deg, group_frames
from app.services.sia import parse_sia_csv

FIXTURE = Path(__file__).parent / "fixtures" / "sia_spherex_qr2_band2.csv"
RA, DEC = 127.69444, -39.1776


def frame(obs, mjd, period, cra=0.0, cdec=0.0):
    return {"obs_id": obs, "mjd_start": mjd, "planning_period": period, "center_ra": cra, "center_dec": cdec}


class DistanceTest(unittest.TestCase):
    def test_known_values(self):
        self.assertAlmostEqual(angular_distance_deg(0, 0, 1, 0), 1.0, places=9)
        self.assertAlmostEqual(angular_distance_deg(10, 89, 190, 89), 2.0, places=9)  # across the pole
        self.assertAlmostEqual(angular_distance_deg(359.5, 0, 0.5, 0), 1.0, places=9)  # across RA 0


class GroupingTest(unittest.TestCase):
    def test_period_keeps_best_centered(self):
        frames = [
            frame("a", 1.0, "P1", 1.0, 0.0),
            frame("b", 1.1, "P1", 0.1, 0.0),  # closest to (0, 0)
            frame("c", 5.0, "P2", 0.5, 0.0),
        ]
        out = group_frames(frames, 0.0, 0.0, "period")
        self.assertEqual([f["obs_id"] for f in out], ["b", "c"])
        self.assertEqual([f["group_size"] for f in out], [2, 1])

    def test_pass_splits_on_long_gaps(self):
        frames = [frame("a", 0, "P1"), frame("b", 10, "P2"), frame("c", 200, "P3"), frame("d", 205, "P4")]
        out = group_frames(frames, 0.0, 0.0, "pass")
        self.assertEqual(len(out), 2)
        self.assertEqual([f["group_size"] for f in out], [2, 2])

    def test_moving_object_uses_its_own_offset(self):
        # Moving-object frames carry offset_deg (object to image center); no fixed target is given.
        frames = [
            {**frame("a", 1.0, "P1"), "offset_deg": 1.5},
            {**frame("b", 1.1, "P1"), "offset_deg": 0.2},
        ]
        out = group_frames(frames, None, None, "period")
        self.assertEqual([f["obs_id"] for f in out], ["b"])

    def test_all_and_bad_mode(self):
        frames = [frame("a", 0, "P1"), frame("b", 1, "P1")]
        self.assertEqual(len(group_frames(frames, 0, 0, "all")), 2)
        with self.assertRaises(ValueError):
            group_frames(frames, 0, 0, "week")

    def test_real_data(self):
        frames = parse_sia_csv(FIXTURE.read_text(), band=2)
        by_period = group_frames(frames, RA, DEC, "period")
        by_pass = group_frames(frames, RA, DEC, "pass")
        self.assertEqual(len(by_period), 12)
        self.assertEqual(len(by_pass), 3)  # Apr-May 2025, Nov-Dec 2025, May 2026
        self.assertEqual(sum(f["group_size"] for f in by_pass), 101)
        times = [f["mjd_start"] for f in by_period]
        self.assertEqual(times, sorted(times))


if __name__ == "__main__":
    unittest.main()
