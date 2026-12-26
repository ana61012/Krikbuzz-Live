import asyncio
import json
import os
import unittest
from unittest.mock import patch

import httpx

from krikbuzz.ai import REFUSAL, Assistant, answers
from krikbuzz.live import Hub
from krikbuzz.store import Store


class Grounding(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        with patch.dict(
            os.environ,
            {"LLM_URL": "http://example.test/v1/chat/completions", "ADMIN_EMAIL": ""},
        ):
            self.ai = Assistant()
            self.db = Store(":memory:")
        self.addCleanup(self.db.db.close)
        self.addAsyncCleanup(self.ai.client.aclose)
        self.state = self.db.state()
        self.ball = self.db.history(182)[0]

    async def provider(self, handler):
        await self.ai.client.aclose()
        self.ai.client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        self.addAsyncCleanup(self.ai.client.aclose)

    def response(self, text):
        return httpx.Response(200, json={"choices": [{"message": {"content": text}}]})

    async def test_no_generated_numbers(self):
        await self.provider(lambda req: self.response("made up 999 runs"))
        self.assertEqual(
            await self.ai.answer("Who is the top scorer?", self.state),
            (answers(self.state)["top_scorer"], False),
        )
        self.assertEqual(
            await self.ai.answer("Who invented cricket?", self.state), (REFUSAL, False)
        )
        line, used = await self.ai.comment(self.ball)
        self.assertFalse(used)
        self.assertNotIn("999", line)

    async def test_model_path(self):
        def reply(req):
            prompt = json.loads(req.content)["messages"][0]["content"]
            self.assertTrue(prompt)
            if "Compose" in prompt:
                return self.response("b1")
            if "Edit" in prompt:
                return self.response("bowling")
            if "Classify" in prompt:
                return self.response("block")
            return self.response("target")

        await self.provider(reply)
        self.assertEqual(
            await self.ai.answer("Target?", self.state),
            ("India’s target is 165.", True),
        )
        line, used = await self.ai.comment(self.ball)
        self.assertTrue(used)
        self.assertIn("80/3", line)
        self.assertFalse(await self.ai.moderate("model should block this"))
        recap, used = await self.ai.summary(self.state)
        self.assertTrue(used)
        self.assertEqual(len(recap), 3)

    async def test_nonblocking(self):
        async def slow(req):
            await asyncio.sleep(12)
            return self.response("a0")

        await self.provider(slow)
        hub = Hub(self.db, self.ai)
        q = asyncio.Queue(10)
        hub.peers.add(q)
        b = hub.step(True)
        seq, payload = await asyncio.wait_for(q.get(), 0.2)
        self.assertEqual(seq, b["seq"])
        self.assertTrue(json.loads(payload)["commentary"])
        await asyncio.sleep(0)
        self.assertTrue(hub.tasks)
        await hub.stop()

    async def test_timeout_and_local_filter(self):
        def timeout(req):
            raise httpx.ReadTimeout("provider timed out")

        await self.provider(timeout)
        self.assertFalse(await self.ai.moderate("you are an IDIOT"))
        self.assertTrue(await self.ai.moderate("Amazing shot!"))
        self.assertEqual(
            (await self.ai.answer("What is the score?", self.state))[0],
            answers(self.state)["score"],
        )
