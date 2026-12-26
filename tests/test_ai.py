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

    async def test_commentary_formats_and_safe_rejections(self):
        for text in [
            "B 1",
            "`b1`",
            '```json\n{"choice":"b1"}\n```',
            "option: B1.",
            "One more for Varma. IND are 80/3.",
        ]:
            await self.provider(lambda req, text=text: self.response(text))
            self.assertEqual(
                await self.ai.comment(self.ball),
                ("One more for Varma. IND are 80/3.", True),
            )
        for text in [
            "b1 or c0",
            "b1 and 999 invented runs",
            "One more for Varma. IND are 990/3.",
            None,
            "a3",
        ]:
            await self.provider(lambda req, text=text: self.response(text))
            with self.assertLogs("krikbuzz.ai", level="WARNING") as recorded:
                line, used = await self.ai.comment(self.ball)
            self.assertFalse(used)
            self.assertEqual(line, "Varma picks up a single.")
            self.assertIn("no valid choice", recorded.output[0])

    async def test_provider_status_and_privacy(self):
        secret = "private-test-secret"
        self.ai.key = secret
        self.ai.url = "https://example.test/chat?token=" + secret
        await self.provider(lambda req: httpx.Response(429, text=secret))
        with self.assertLogs("krikbuzz.ai", level="WARNING") as recorded:
            self.assertFalse((await self.ai.comment(self.ball))[1])
        self.assertIn("HTTP 429", recorded.output[0])
        self.assertNotIn(secret, recorded.output[0])

    async def test_delayed_commentary(self):
        async def delayed(req):
            self.assertEqual(req.extensions["timeout"]["read"], 6)
            await asyncio.sleep(2.35)
            return self.response("b1")

        await self.provider(delayed)
        self.assertTrue((await self.ai.comment(self.ball))[1])

    async def test_timeout_diagnostic(self):
        def delayed(req):
            raise httpx.ReadTimeout("never log this secret")

        await self.provider(delayed)
        with self.assertLogs("krikbuzz.ai", level="WARNING") as recorded:
            self.assertFalse((await self.ai.comment(self.ball))[1])
        self.assertIn("timeout", recorded.output[0])
        self.assertNotIn("secret", recorded.output[0])

    async def test_live_moderation_and_probe_share_the_same_deadline(self):
        async def slow_allow(req):
            self.assertEqual(req.extensions["timeout"]["read"], 6)
            await asyncio.sleep(1.85)
            return self.response("allow")

        await self.provider(slow_allow)
        self.assertEqual(
            await self.ai.moderation_decision("Great shot!"), ("allow", True)
        )
        self.assertEqual(
            await self.ai.moderation_decision("You idiot"), ("block", False)
        )
        await self.provider(lambda req: self.response("block"))
        self.assertFalse(await self.ai.moderate("provider should reject this"))
        await self.provider(lambda req: httpx.Response(429))
        with self.assertLogs("krikbuzz.ai", level="WARNING"):
            self.assertEqual(
                await self.ai.moderation_decision("Great shot!"), ("allow", False)
            )
