import asyncio
import hmac
import os
import secrets
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Query, Request, WebSocket
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

from .ai import Assistant, abusive
from .game import prediction_window
from .live import Hub
from .push import public_key, subscribe
from .store import Store, digest, password_hash

load_dotenv()


@asynccontextmanager
async def lifespan(app):
    global db, hub, ai, hashers
    db = Store(os.getenv("DB_PATH", "data/live.db"))
    ai = Assistant()
    hub = Hub(db, ai)
    hashers = asyncio.Semaphore(3)
    await hub.start()
    try:
        yield
    finally:
        await hub.stop()
        db.db.close()


app = FastAPI(title="Krikbuzz Live", version="1.0", lifespan=lifespan)


class Body(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)


class Login(BaseModel):
    email: str = Field(
        min_length=3, max_length=254, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$"
    )
    password: str = Field(min_length=6, max_length=160)


class Signup(Login):
    name: str = Field(min_length=1, max_length=40)


class Pick(Body):
    innings: Literal[1, 2]
    over: int = Field(ge=1, le=20, strict=True)
    bucket: Literal["0-5", "6-10", "11+"]
    game: int | None = None


class Chat(Body):
    text: str = Field(min_length=1, max_length=300)


class Ask(Body):
    question: str = Field(min_length=1, max_length=320)


class Subscription(Body):
    endpoint: str
    keys: dict[str, str]


bearer = HTTPBearer(auto_error=False)


def token(auth):
    if not auth:
        raise HTTPException(401, "Sign in to continue.")
    return auth.credentials


async def fan(auth: HTTPAuthorizationCredentials | None = Depends(bearer)):
    return db.user(token(auth))


User = Annotated[dict, Depends(fan)]
Since = Annotated[int, Query(ge=0, le=2**63 - 1)]
base = "/api/matches/demo"


@app.middleware("http")
async def headers(request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "same-origin"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    elif not request.url.path.startswith(("/docs", "/redoc")):
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; connect-src 'self' ws: wss:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'"
        )
    return response


@app.get("/api/health")
async def health():
    return {"status": "ok"}


@app.post("/api/auth/signup")
async def signup(body: Signup, request: Request):
    db.limit("signup:" + request.client.host, 30, 60000)
    name = body.name.strip()
    if not name or abusive(name):
        raise HTTPException(422, "Choose a different display name.")
    salt = secrets.token_bytes(16)
    async with hashers:
        hashed = await asyncio.to_thread(password_hash, body.password, salt)
    return db.issue(db.create(body.email.lower(), name, salt, hashed))


@app.post("/api/auth/login")
async def login(body: Login, request: Request):
    db.limit("login:" + request.client.host, 40, 60000)
    row = db.account(body.email.lower())
    async with hashers:
        hashed = await asyncio.to_thread(
            password_hash, body.password, row["salt"] if row else bytes(16)
        )
    if not row or not hmac.compare_digest(row["hash"], hashed):
        raise HTTPException(401, "Incorrect email or password.")
    return db.issue(row)


@app.get("/api/auth/me")
async def me(user: User):
    return user


@app.post("/api/auth/logout")
async def logout(auth: HTTPAuthorizationCredentials | None = Depends(bearer)):
    db.sql("DELETE FROM sessions WHERE id=?", (digest(token(auth)),))
    return {"ok": True}


def match(s):
    return dict(
        id="demo",
        name="India vs Australia",
        format="T20",
        status="live",
        seq=s["seq"],
        innings=s["innings"],
        over=len(s["overRuns"]),
        nextPrediction=prediction_window(s),
        score=s,
    )


@app.get("/api/matches")
async def matches():
    return {"matches": [match(db.state())]}


@app.get(base)
async def snapshot():
    s = db.state()
    return {
        **match(s),
        "balls": db.recent(s),
        "chat": db.messages(),
        "leaderboard": db.leaders(),
        "summary": db.summary(),
        "ai": ai.status,
        "pushKey": public_key(),
    }


@app.get(base + "/balls")
async def balls(since: Since = 0):
    return {"balls": db.history(since)}


@app.get(base + "/replay")
async def replay(
    since: Since,
    until: Since,
    auth: HTTPAuthorizationCredentials | None = Depends(bearer),
):
    """One bounded page of exact deliveries. Personal picks use the caller's token only."""
    if not 1 <= until - since <= 60:
        raise HTTPException(422, "Select between 1 and 60 deliveries.")
    rows = db.history(since, until)
    if len(rows) != until - since:
        raise HTTPException(404, "This replay is unavailable on this server.")
    settled = []
    if auth:
        uid = db.user(token(auth))["id"]
        for e in rows:
            if not (e["overComplete"] or e["ended"]):
                continue
            pick = db.sql(
                "SELECT bucket,actual,points FROM predictions WHERE user=? AND game=? AND innings=? AND over=? AND points IS NOT NULL",
                (uid, e["game"], e["innings"], e["over"]),
            ).fetchone()
            if pick:
                settled.append(
                    dict(seq=e["seq"], team=e["team"], over=e["over"], **dict(pick))
                )
    return {"since": since, "until": until, "balls": rows, "settled": settled}


@app.websocket("/ws")
async def websocket(ws: WebSocket, matchId: str = "demo", since: Since | None = None):
    if matchId != "demo" or (since is not None and since < 0):
        await ws.close(code=1008)
        return
    await hub.stream(ws, since)


@app.post(base + "/predictions")
async def predict(body: Pick, user: User):
    pick = db.predict(user["id"], body.innings, body.over, body.bucket, body.game)
    hub.publish(dict(type="leaderboard", leaderboard=db.leaders()))
    return {"prediction": pick, **pick}


@app.get(base + "/predictions")
async def predictions(user: User):
    return {"predictions": db.picks(user["id"])}


@app.get(base + "/leaderboard")
async def leaders():
    return {"leaderboard": db.leaders()}


@app.get(base + "/chat")
async def messages():
    return {"messages": db.messages()}


@app.post(base + "/chat")
async def send(body: Chat, user: User):
    db.limit("moderate:" + str(user["id"]), 12)
    if not await ai.moderate(body.text):
        raise HTTPException(422, "Keep it friendly. This message was blocked.")
    event = db.add_chat(user, body.text)
    hub.publish(event)
    return event


@app.post(base + "/ask")
async def ask(body: Ask, request: Request):
    db.limit("ask:" + request.client.host, 25)
    s = db.state()
    answer, used = await ai.answer(body.question, s)
    return dict(answer=answer, seq=s["seq"], source="model" if used else "local")


@app.post(base + "/simulate")
async def simulate(user: User):
    if user["role"] != "admin":
        raise HTTPException(403, "Admin access required.")
    return hub.step(manual=True)


@app.post(base + "/subscribe")
async def subscription(body: Subscription, request: Request):
    db.limit("push:" + request.client.host, 10, 60000)
    subscribe(db, body.model_dump())
    return {"ok": True}


app.mount(
    "/", StaticFiles(directory=Path(__file__).resolve().parents[1] / "web", html=True)
)
