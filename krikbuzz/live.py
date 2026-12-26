import asyncio
import json
import logging
import os
from contextlib import suppress

from anyio import CancelScope
from fastapi import WebSocketDisconnect

from .game import prediction_window
from .push import notify
from .store import encode

log = logging.getLogger("uvicorn.error")


class Hub:
    def __init__(self, store, ai):
        self.store = store
        self.ai = ai
        self.peers = set()
        self.tasks = set()

        # AI quota optimization
        self.templates = {}
        self.next_comment = self.next_summary = 0
        self.backoff = 30

        self.last = store.state()["seq"]
        self.redis = None
        self.channel = os.getenv("REDIS_CHANNEL", "krikbuzz:demo")

    def spawn(self, coro):
        task = asyncio.create_task(coro)
        self.tasks.add(task)
        task.add_done_callback(self.tasks.discard)
        return task

    async def start(self):
        if os.getenv("REDIS_URL"):
            from redis.asyncio import from_url

            self.redis = from_url(
                os.environ["REDIS_URL"],
                socket_connect_timeout=1,
                decode_responses=True,
            )
            self.spawn(self.listen())

        self.spawn(self.clock())

    async def stop(self):
        tasks = list(self.tasks)

        for task in tasks:
            task.cancel()

        await asyncio.gather(*tasks, return_exceptions=True)

        if self.redis:
            await self.redis.aclose()

        await self.ai.client.aclose()

    def send(self, payload):
        packet = (
            payload.get("seq") if payload["type"] == "ball" else None,
            encode(payload),
        )

        for q in list(self.peers):
            if q.full():
                # Slow clients reconnect using their last sequence.
                self.peers.remove(q)
                q.get_nowait()
                q.put_nowait(None)
            else:
                q.put_nowait(packet)

    def publish(self, event):
        if self.redis:
            self.spawn(self.relay(event))
        else:
            self.send(event)

    async def relay(self, event):
        try:
            await self.redis.publish(
                self.channel,
                encode(event),
            )

        except Exception:
            log.warning("Redis publish failed. Using local delivery.")

            if event["type"] != "tick":
                self.send(event)

    async def listen(self):
        while True:
            try:
                async with self.redis.pubsub() as sub:
                    await sub.subscribe(self.channel)

                    async for item in sub.listen():
                        if item["type"] != "message":
                            continue

                        event = json.loads(item["data"])

                        if event["type"] == "tick":
                            self.catch_up()
                        else:
                            self.send(event)

            except Exception:
                log.warning("Redis unavailable. Retrying subscription.")
                await asyncio.sleep(1)

    def catch_up(self):
        # Recover missed deliveries from persistent storage.
        if self.store.sql(
            "SELECT seq FROM match"
        ).fetchone()[0] <= self.last:
            return

        s = self.store.state()

        for b in self.store.history(self.last, s["seq"]):
            if b["seq"] == s["seq"]:
                b.update(
                    state=s,
                    nextPrediction=prediction_window(s),
                )

            self.send(b)
            self.last = b["seq"]

            if b["overComplete"] or b["ended"]:
                self.send(
                    dict(
                        type="leaderboard",
                        leaderboard=self.store.leaders(),
                    )
                )

            if b["ended"]:
                self.send(self.store.summary())

    def step(self, manual=False):
        result = self.store.advance(manual)

        self.catch_up()

        if result:
            s, b = result

            if self.redis:
                self.publish(dict(type="tick"))

            if self.ai.enabled:
                # Commentary runs in the background.
                self.spawn(self.comment(b))

                # Avoid unnecessary AI summary requests.
                if b["ended"] and self.has_audience():
                    now = asyncio.get_running_loop().time()

                    if now >= self.next_summary:
                        self.next_summary = now + 1800
                        self.spawn(self.recap(s))

            if b["wicket"]:
                self.spawn(notify(self.store, b))

            return b

    async def clock(self):
        while True:
            try:
                self.step()

            except Exception:
                log.exception("Tick failed. Retrying.")

            await asyncio.sleep(0.1)

    def has_audience(self):
        # Another Redis worker may have connected viewers.
        return bool(self.peers) or self.redis is not None

    async def comment(self, b):
        # Group similar cricket events together.
        kind = (
            b["outcome"],
            b["overComplete"],
            b["ended"],
            bool(b["result"]),
        )

        template = self.templates.get(kind)
        source = "model_cache"

        if template is None:
            clock = asyncio.get_running_loop().time

            # Skip unnecessary API calls when nobody is watching
            # or when the cooldown is active.
            if not self.has_audience() or clock() < self.next_comment:
                return

            # Allow at most one new commentary request every 15 seconds.
            self.next_comment = clock() + 15

            # Use placeholders so cached commentary always contains
            # the current player's name and current match statistics.
            fields = (
                "batter",
                "bowler",
                "team",
                "totalRuns",
                "wickets",
                "overRuns",
            )

            sample = {
                **b,
                **{k: "{" + k + "}" for k in fields},
            }

            sample["result"] = (
                "{result}" if b["result"] else None
            )

            template, used = await self.ai.comment(sample)

            if not used:
                # Exponential backoff prevents repeated API failures.
                self.next_comment = clock() + self.backoff
                self.backoff = min(self.backoff * 2, 900)
                return

            # Reset backoff after a successful response.
            self.backoff = 30

            # Cache only validated commentary templates.
            self.templates[kind] = template
            source = "model"

        # Insert the actual statistics from the current delivery.
        line = template.format_map(b)

        b = {
            **b,
            "commentary": line,
            "source": source,
        }

        # Persist the updated commentary.
        self.store.sql(
            "UPDATE balls SET payload=? WHERE seq=?",
            (encode(b), b["seq"]),
        )

        # Broadcast commentary to connected clients.
        self.publish(
            dict(
                type="commentary",
                seq=b["seq"],
                commentary=line,
                source=source,
            )
        )

    async def recap(self, s):
        lines, used = await self.ai.summary(s)

        if used:
            packet = dict(
                type="summary",
                seq=s["seq"],
                game=s["game"],
                team=s["team"],
                highlights=lines,
                source="model",
            )

            self.store.sql(
                "UPDATE summaries SET payload=? WHERE seq=?",
                (encode(packet), s["seq"]),
            )

            self.publish(packet)

    async def stream(self, ws, since):
        await ws.accept()

        # Subscribe before reading the latest sequence.
        q = asyncio.Queue(256)
        self.peers.add(q)

        high = self.store.sql(
            "SELECT seq FROM match"
        ).fetchone()[0]

        cursor = high if since is None else since

        async def writer():
            nonlocal cursor

            if cursor > high:
                await ws.close(code=1008)
                return

            # Replay every missed delivery in order.
            while cursor < high:
                for ball in self.store.history(
                    cursor,
                    min(high, cursor + 200),
                ):
                    await ws.send_text(encode(ball))
                    cursor = ball["seq"]

                await asyncio.sleep(0)

            # Continue with real-time updates.
            while True:
                frame = await q.get()

                if frame is None:
                    await ws.close(code=1013)
                    return

                seq, frame = frame

                if seq is not None:
                    if seq <= cursor:
                        continue

                    cursor = seq

                await ws.send_text(frame)

        async def reader():
            while True:
                if (await ws.receive())["type"] == "websocket.disconnect":
                    return

        tasks = [
            asyncio.create_task(f())
            for f in (writer, reader)
        ]

        try:
            done, _ = await asyncio.wait(
                tasks,
                return_when=asyncio.FIRST_COMPLETED,
            )

            for task in done:
                with suppress(
                    WebSocketDisconnect,
                    RuntimeError,
                    OSError,
                ):
                    task.result()

        finally:
            self.peers.discard(q)

            # Clean up both tasks even during disconnection.
            with CancelScope(shield=True):
                for task in tasks:
                    task.cancel()

                await asyncio.gather(
                    *tasks,
                    return_exceptions=True,
                )
