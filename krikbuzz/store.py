import hashlib
import hmac
import json
import os
import random
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

from fastapi import HTTPException

from .ai import highlights, lines
from .game import deliver, points, prediction_window, start


def password_hash(pw, salt):
    return hashlib.scrypt(
        pw.encode(), salt=salt, n=2**15, r=8, p=1, maxmem=64 * 1024**2
    ).hex()


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def encode(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False)


def now():
    return int(time.time() * 1000)


class Store:
    def __init__(self, path):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path, isolation_level=None, timeout=5)
        self.db.row_factory = sqlite3.Row
        self.sql = self.db.execute
        self.db.executescript("""
        PRAGMA journal_mode=WAL;
        PRAGMA foreign_keys=ON;
        CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, salt BLOB, hash TEXT, role TEXT CHECK(role IN ('admin','fan')));
        CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,user INTEGER REFERENCES users,expires INTEGER);
        CREATE TABLE IF NOT EXISTS match(id TEXT PRIMARY KEY,seq INTEGER,last INTEGER,state TEXT);
        CREATE TABLE IF NOT EXISTS balls(seq INTEGER PRIMARY KEY,game INTEGER,innings INTEGER,payload TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS deliveries ON balls(game,seq);
        CREATE TABLE IF NOT EXISTS summaries(seq INTEGER PRIMARY KEY,payload TEXT);
        CREATE TABLE IF NOT EXISTS predictions(user INTEGER REFERENCES users,game INTEGER,innings INTEGER,over INTEGER,bucket TEXT,points INTEGER,actual INTEGER,PRIMARY KEY(user,game,innings,over));
        CREATE INDEX IF NOT EXISTS grading ON predictions(game,innings,over);
        CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY,user INTEGER REFERENCES users,stamp INTEGER,body TEXT);
        CREATE INDEX IF NOT EXISTS chat_window ON chat(user,stamp);
        CREATE TABLE IF NOT EXISTS limits(scope TEXT,stamp INTEGER);
        CREATE INDEX IF NOT EXISTS by_scope ON limits(scope,stamp);
        CREATE TABLE IF NOT EXISTS subscriptions(endpoint TEXT PRIMARY KEY, data TEXT);
        """)
        with self.lock():
            if not self.sql("SELECT 1 FROM match").fetchone():
                s = start()
                rng = random.Random(9)
                for i in range(183):
                    s, e = deliver(s, rng)
                    self.record(s, e, now() - (182 - i) * 2500)
                self.sql(
                    "INSERT INTO match VALUES('demo',?,?,?)",
                    (s["seq"], now(), encode(s)),
                )
        email = os.getenv("ADMIN_EMAIL", "").lower().strip()
        pw = os.getenv("ADMIN_PASSWORD", "")
        if email and pw:
            if len(pw) < 12:
                raise RuntimeError("Choose an admin password of at least 12 characters")
            salt = secrets.token_bytes(16)
            hashed = password_hash(pw, salt)
            with self.lock():
                existing = self.account(email)
                if existing and existing["role"] != "admin":
                    raise RuntimeError("Admin email is already a fan")
                if not existing:
                    self.create(email, "Match official", salt, hashed, "admin")
                elif not hmac.compare_digest(
                    existing["hash"], password_hash(pw, existing["salt"])
                ):
                    self.sql(
                        "UPDATE users SET salt=?,hash=? WHERE email=?",
                        (salt, hashed, email),
                    )
                    self.sql("DELETE FROM sessions WHERE user=?", (existing["id"],))

    @contextmanager
    def lock(self):
        self.sql("BEGIN IMMEDIATE")
        try:
            yield
            self.sql("COMMIT")
        except BaseException:
            self.sql("ROLLBACK")
            raise

    def account(self, email):
        return self.sql("SELECT * FROM users WHERE email=?", (email,)).fetchone()

    def create(self, email, name, salt, hashed, role="fan"):
        try:
            self.sql(
                "INSERT INTO users(email,name,salt,hash,role) VALUES (?,?,?,?,?)",
                (email, name, salt, hashed, role),
            )
        except sqlite3.IntegrityError:
            raise HTTPException(409, "Email already registered.")
        return self.account(email)

    def issue(self, row):
        token = secrets.token_urlsafe(36)
        self.sql("DELETE FROM sessions WHERE expires<=?", (now(),))
        self.sql(
            "INSERT INTO sessions VALUES(?,?,?)",
            (digest(token), row["id"], now() + 7 * 86400000),
        )
        return {
            "token": token,
            "user": {k: row[k] for k in ("id", "name", "email", "role")},
        }

    def user(self, token):
        row = self.sql(
            "SELECT users.id,name,email,role FROM users JOIN sessions ON users.id=sessions.user WHERE sessions.id=? AND expires>?",
            (digest(token), now()),
        ).fetchone()
        if not row:
            raise HTTPException(401, "Sign in to continue.")
        return dict(row)

    def limit(self, scope, count, window=10000):
        with self.lock():
            stamp = now()
            self.sql("DELETE FROM limits WHERE stamp<=?", (stamp - 60000,))
            n = self.sql(
                "SELECT count(*) FROM limits WHERE scope=? AND stamp>?",
                (scope, stamp - window),
            ).fetchone()[0]
            if n >= count:
                raise HTTPException(
                    429,
                    "Too many requests. Try again shortly.",
                    headers={"Retry-After": str(window // 1000)},
                )
            self.sql("INSERT INTO limits VALUES (?,?)", (scope, stamp))

    def state(self):
        return json.loads(self.sql("SELECT state FROM match").fetchone()[0])

    def history(self, since, until=2**63 - 1):
        return [
            json.loads(row[0])
            for row in self.sql(
                "SELECT payload FROM balls WHERE seq>? AND seq<=? ORDER BY seq",
                (since, until),
            )
        ]

    def recent(self, s):
        return [
            json.loads(row[0])
            for row in self.sql(
                "SELECT payload FROM balls WHERE game=? AND seq<=? ORDER BY seq",
                (s["game"], s["seq"]),
            )
        ]

    def summary(self):
        row = self.sql(
            "SELECT payload FROM summaries ORDER BY seq DESC LIMIT 1"
        ).fetchone()
        return json.loads(row[0]) if row else None

    def record(self, s, e, stamp):
        e.update(
            timestamp=stamp, commentary=lines(e)["abc"[e["seq"] % 3]], source="local"
        )
        self.sql(
            "INSERT INTO balls VALUES(?,?,?,?)",
            (e["seq"], s["game"], s["innings"], encode(e)),
        )
        if e["ended"]:
            summary = dict(
                type="summary",
                seq=e["seq"],
                game=s["game"],
                team=s["team"],
                highlights=highlights(s)[:3],
                source="local",
            )
            self.sql("INSERT INTO summaries VALUES(?,?)", (e["seq"], encode(summary)))
        if e["overComplete"] or e["ended"]:
            args = (s["game"], s["innings"], e["over"])
            rows = self.sql(
                "SELECT user,bucket FROM predictions WHERE game=? AND innings=? AND over=? AND points IS NULL",
                args,
            ).fetchall()
            self.db.executemany(
                "UPDATE predictions SET points=?, actual=? WHERE user=? AND game=? AND innings=? AND over=?",
                [
                    (
                        points(r["bucket"], e["overRuns"]),
                        e["overRuns"],
                        r["user"],
                        *args,
                    )
                    for r in rows
                ],
            )
            if e["ended"]:
                self.sql(
                    "DELETE FROM predictions WHERE game=? AND innings=? AND points IS NULL",
                    args[:2],
                )

    def advance(self, manual=False):
        if (
            not manual
            and self.sql("SELECT last FROM match").fetchone()[0] > now() - 2500
        ):
            return None
        with self.lock():
            row = self.sql("SELECT last,state FROM match").fetchone()
            if not manual and row["last"] > now() - 2500:
                return None
            s, e = deliver(json.loads(row["state"]), random)
            stamp = now()
            self.record(s, e, stamp)
            self.sql(
                "UPDATE match SET last=?,seq=?,state=?", (stamp, e["seq"], encode(s))
            )
            return s, e

    def predict(self, uid, inn, over, guess, game=None):
        with self.lock():
            s = self.state()
            window = prediction_window(s)
            target_game = window.get("game", s["game"])
            if (game is not None and game != target_game) or (
                window["innings"],
                window["over"],
            ) != (inn, over):
                raise HTTPException(
                    409, "This over is locked. Choose the next open over."
                )
            try:
                self.sql(
                    "INSERT INTO predictions VALUES(?,?,?,?,?,NULL,NULL)",
                    (uid, target_game, inn, over, guess),
                )
            except sqlite3.IntegrityError:
                raise HTTPException(409, "You already predicted this over.")
            return dict(game=target_game, innings=inn, over=over, bucket=guess)

    def picks(self, uid):
        return [
            dict(r)
            for r in self.sql(
                "SELECT game,innings,over,bucket,points,actual FROM predictions WHERE user=? ORDER BY game DESC,innings DESC,over DESC LIMIT 20",
                (uid,),
            )
        ]

    def leaders(self):
        return [
            dict(rank=i + 1, **dict(r))
            for i, r in enumerate(
                self.sql(
                    """SELECT u.id AS userId,u.name,coalesce(sum(p.points),0) AS points, count(p.points) AS played, coalesce(sum(p.points=10),0) AS correct FROM predictions p JOIN users u ON p.user=u.id GROUP BY u.id ORDER BY points DESC,correct DESC,u.id LIMIT 100"""
                )
            )
        ]

    def add_chat(self, user, body):
        with self.lock():
            t = now()
            if (
                self.sql(
                    "SELECT count(*) FROM chat WHERE user=? AND stamp>?",
                    (user["id"], t - 10000),
                ).fetchone()[0]
                >= 5
            ):
                raise HTTPException(
                    429,
                    "Five messages per 10 seconds. Try again shortly.",
                    headers={"Retry-After": "10"},
                )
            i = self.sql(
                "INSERT INTO chat(user,stamp,body) VALUES(?,?,?)", (user["id"], t, body)
            ).lastrowid
            return dict(
                type="chat",
                id=i,
                userId=user["id"],
                name=user["name"],
                text=body,
                timestamp=t,
            )

    def messages(self):
        return [
            dict(type="chat", **dict(r))
            for r in self.sql(
                "SELECT c.id,user AS userId,name,body AS text,stamp AS timestamp FROM chat c JOIN users u ON u.id=c.user ORDER BY c.id DESC LIMIT 60"
            )
        ][::-1]
