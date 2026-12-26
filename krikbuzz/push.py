"""Opt-in remote Web Push. Send only to recognized browser push services."""

import asyncio
import json
import os
import re
from urllib.parse import urlsplit

from fastapi import HTTPException


def public_key():
    return (
        os.getenv("VAPID_PUBLIC_KEY", "")
        if os.getenv("VAPID_PRIVATE_KEY") and os.getenv("VAPID_SUBJECT")
        else ""
    )


def subscribe(db, sub):
    if not public_key():
        raise HTTPException(503, "Remote push is not configured.")
    u = urlsplit(sub["endpoint"])
    if (
        u.scheme != "https"
        or u.netloc
        not in {
            "fcm.googleapis.com",
            "updates.push.services.mozilla.com",
            "web.push.apple.com",
            "push.services.mozilla.com",
        }
        or not u.path.startswith("/")
        or len(sub["endpoint"]) > 2048
    ):
        raise HTTPException(422, "Unsupported push service.")
    if not all(
        re.fullmatch("[A-Za-z0-9_-]{16,160}={0,2}", sub["keys"].get(k, ""))
        for k in ("auth", "p256dh")
    ):
        raise HTTPException(422, "Invalid push keys.")
    db.sql(
        "INSERT OR REPLACE INTO subscriptions VALUES (?,?)",
        (sub["endpoint"], json.dumps(sub)),
    )


async def notify(store, b):
    if not public_key():
        return
    from pywebpush import WebPushException, webpush

    rows = store.sql("SELECT data FROM subscriptions").fetchall()
    payload = json.dumps(
        {
            "body": f"{b['bowler']} removes {b['batter']} · {b['team']} {b['totalRuns']}/{b['wickets']}",
            "seq": b["seq"],
        }
    )
    for row in rows:
        sub = json.loads(row[0])
        try:
            await asyncio.to_thread(
                webpush,
                subscription_info=sub,
                data=payload,
                vapid_private_key=os.environ["VAPID_PRIVATE_KEY"],
                vapid_claims={"sub": os.environ["VAPID_SUBJECT"]},
                ttl=90,
                timeout=5,
            )
        except WebPushException as ex:
            if getattr(ex.response, "status_code", 0) in (404, 410):
                store.sql(
                    "DELETE FROM subscriptions WHERE endpoint=?", (sub["endpoint"],)
                )
        except (ValueError, TypeError, OSError):
            continue
