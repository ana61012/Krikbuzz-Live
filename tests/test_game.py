import random
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import HTTPException

from krikbuzz.game import bucket, deliver, points, prediction_window, start
from krikbuzz.store import Store


class Cricket(unittest.TestCase):
    def test_extras_lock_and_free_hit(self):
        s = start()
        self.assertEqual(prediction_window(s), dict(innings=1, over=1))
        for kind in ("Nb", "Wd"):
            s, e = deliver(s, random, kind)
            self.assertEqual(
                (s["overs"], s["recent"][-1], e["isLegal"]), ("0.0", kind, False)
            )
            self.assertEqual(prediction_window(s)["over"], 2)
        s, e = deliver(s, random, "W")
        self.assertEqual(s["wickets"], 0)
        for kind in ("4", "2", "1", "0", "W"):
            s, e = deliver(s, random, kind)
        self.assertTrue(e["overComplete"])
        self.assertEqual(
            (s["runs"], s["extras"], s["wickets"], s["overs"], s["runRate"]),
            (9, 2, 1, "1.0", 9),
        )
        self.assertEqual(prediction_window(s)["over"], 2)

    def test_chase_finished_early_and_reset(self):
        s = start()
        for _ in range(10):
            s, e = deliver(s, random, "W")
        self.assertTrue(s["ended"])
        s, e = deliver(s, random, "Wd")
        self.assertEqual(
            (s["innings"], s["target"], s["runs"], s["ended"]), (2, 1, 1, True)
        )
        self.assertEqual(prediction_window(s), dict(game=2, innings=1, over=1))
        s, e = deliver(s, random, "1")
        self.assertEqual((s["innings"], s["game"], s["seq"]), (1, 2, 12))

    def test_long_run(self):
        s = start()
        rng = random.Random(763)
        for seq in range(1, 12001):
            s, e = deliver(s, rng)
            self.assertEqual(seq, e["seq"])
            self.assertEqual(sum(s["overRuns"]), s["runs"])
            self.assertEqual(
                sum(v["runs"] for v in s["batting"].values()) + s["extras"], s["runs"]
            )
            self.assertEqual(
                sum(b["balls"] for b in s["bowling"].values()), s["legalBalls"]
            )
            self.assertEqual(sum(b["out"] for b in s["batting"].values()), s["wickets"])
            self.assertLessEqual(max(b["balls"] for b in s["bowling"].values()), 24)
            self.assertLessEqual(s["legalBalls"], 120)
        self.assertGreater(s["game"], 48)

    def test_boundaries(self):
        self.assertEqual(
            [bucket(r) for r in (0, 5, 6, 10, 11, 24)],
            ["0-5", "0-5", "6-10", "6-10", "11+", "11+"],
        )
        for i, b in enumerate(("0-5", "6-10", "11+")):
            self.assertEqual(
                [points(b, r) for r in (0, 6, 11)],
                [[10, 3, 0], [3, 10, 3], [0, 3, 10]][i],
            )

    def test_restart_and_once_only(self):
        with TemporaryDirectory() as root:
            path = Path(root) / "live.db"
            db = Store(path)
            u = db.create("fan@example.org", "Fan", bytes(16), "unused")
            n = prediction_window(db.state())
            db.predict(u["id"], n["innings"], n["over"], "6-10")
            with self.assertRaises(HTTPException):
                db.predict(u["id"], n["innings"], n["over"], "11+")
            for _ in range(16):
                s, e = db.advance(True)
                if e["over"] == n["over"] and e["overComplete"]:
                    break
            self.assertTrue(e["overComplete"])
            self.assertEqual(db.leaders()[0]["points"], points("6-10", e["overRuns"]))
            db.db.close()
            db = Store(path)
            self.assertEqual(db.state(), s)
            db.advance(True)
            self.assertEqual(db.leaders()[0]["played"], 1)
            db.db.close()

    def test_next_match_first_over(self):
        db = Store(":memory:")
        self.addCleanup(db.db.close)
        uid = db.create("reader@example.org", "Reader", bytes(16), "unused")["id"]
        for _ in range(300):
            s, e = db.advance(True)
            if e["ended"]:
                break
        self.assertEqual(s["innings"], 2)
        p = db.predict(uid, 1, 1, "11+")
        self.assertEqual(p["game"], 2)
        db.advance(True)
        with self.assertRaises(HTTPException):
            db.predict(uid, 1, 1, "0-5")
        for _ in range(100):
            s, e = db.advance(True)
            if e["overComplete"]:
                break
        self.assertEqual(db.picks(uid)[0]["points"], points("11+", e["overRuns"]))
