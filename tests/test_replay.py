import os
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from krikbuzz.main import app

BASE = "/api/matches/demo"


class Replay(unittest.TestCase):
    def setUp(self):
        self.enterContext(
            patch.dict(
                os.environ,
                dict(
                    DB_PATH=":memory:",
                    ADMIN_EMAIL="admin@example.org",
                    ADMIN_PASSWORD="temporary-test-pass",
                    LLM_URL="",
                    LLM_API_KEY="",
                    GROQ_API_KEY="",
                    REDIS_URL="",
                ),
            )
        )
        self.c = self.enterContext(TestClient(app))

    def test_fixed_window_crosses_innings(self):
        url = BASE + "/replay?since=120&until=132"
        res = self.c.get(url)
        self.assertEqual(res.headers["cache-control"], "no-store")
        body = res.json()
        self.assertEqual([e["seq"] for e in body["balls"]], list(range(121, 133)))
        self.assertEqual({e["team"] for e in body["balls"]}, {"AUS", "IND"})
        self.assertEqual(body["settled"], [])
        self.assertEqual(body, self.c.get(url).json())

    def test_bounds(self):
        for a, b in [(-1, 5), (14, 14), (15, 10), (0, 61)]:
            self.assertEqual(
                self.c.get(f"{BASE}/replay?since={a}&until={b}").status_code, 422
            )
        self.assertEqual(
            self.c.get(BASE + "/replay?since=900&until=910").status_code, 404
        )
        self.assertEqual(self.c.get(BASE + "/replay?since=1&until=61").status_code, 200)

    def test_only_callers_settled_picks(self):
        def login(path, payload):
            token = self.c.post("/api/auth/" + path, json=payload).json()["token"]
            return {"Authorization": "Bearer " + token}

        admin = login(
            "login", dict(email="admin@example.org", password="temporary-test-pass")
        )
        fan = login(
            "signup",
            dict(
                email="fan@example.org",
                password="temporary-test-pass",
                name="Cricket fan",
            ),
        )
        pick = self.c.get(BASE).json()["nextPrediction"]
        self.assertEqual(
            self.c.post(
                BASE + "/predictions", headers=fan, json={**pick, "bucket": "6-10"}
            ).status_code,
            200,
        )
        for _ in range(40):
            e = self.c.post(BASE + "/simulate", headers=admin).json()
            if e["over"] == pick["over"] and e["overComplete"]:
                break
        seq = e["seq"]
        url = BASE + f"/replay?since={seq - 9}&until={seq}"
        private = self.c.get(url, headers=fan).json()
        self.assertEqual(len(private["settled"]), 1)
        self.assertEqual(private["settled"][0]["actual"], e["overRuns"])
        self.assertEqual(private["settled"][0]["seq"], seq)
        for headers in (admin, {}):
            other = self.c.get(url, headers=headers).json()
            self.assertEqual(other["settled"], [])
            self.assertEqual(other["balls"], private["balls"])
        self.assertEqual(
            self.c.get(
                BASE + f"/replay?since={seq - 9}&until={seq - 1}", headers=fan
            ).json()["settled"],
            [],
        )
