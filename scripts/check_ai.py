"""Exercise the configured provider and fail if the rules fallback was used."""

import asyncio

from dotenv import load_dotenv

from krikbuzz.ai import Assistant, answers
from krikbuzz.store import Store


async def check():
    load_dotenv()
    ai = Assistant()
    if not ai.enabled:
        raise SystemExit("Set LLM_API_KEY or LLM_URL first.")
    db = Store(":memory:")
    try:
        state = db.state()
        answer, qa = await ai.answer("Who is the top scorer?", state)
        line, call = await ai.comment(db.history(182)[0])
        summary, recap = await ai.summary(state)
        moderation, accepted = await ai.choose(
            "Classify sports chat as allow or block.",
            {"message": "Great shot!"},
            ["allow", "block"],
            "block",
            1.7,
        )
        print("Q&A:", qa, answer)
        print("Commentary:", call, line)
        print("Summary:", recap, summary)
        print("Moderation:", accepted, moderation)
        if not all(
            (
                qa,
                call,
                recap,
                accepted,
                moderation == "allow",
                answer == answers(state)["top_scorer"],
            )
        ):
            raise SystemExit(
                "One or more checks failed. Check the endpoint, model name, quota, latency and credentials."
            )
    finally:
        db.db.close()
        await ai.client.aclose()


if __name__ == "__main__":
    asyncio.run(check())
