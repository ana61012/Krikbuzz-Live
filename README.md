# Krikbuzz Live

Follow a simulated India vs Australia T20, call the next over, and compare picks with other fans. React 19 renders the match centre. FastAPI serves the built UI and the API from one origin. The backend runs on Python with native WebSockets and SQLite. You can run the included production build without installing Node.js.

## Try Catch me up

Click **Catch me up** below the score. Select the last 12, 30 or 60 deliveries. The recap shows the score change, required run rate during a chase, three key moments when available and any of your predictions that settled during the window. Tap a moment to inspect its exact ball, drag the timeline or press play. The feed keeps running behind the replay. **Back to live** shows the number of new deliveries since opening.

Switch away for 15–20 seconds, then return. A banner offers a recap of the deliveries you missed. A disconnect or reload also works. Long gaps can be browsed in pages of 60. **हिन्दी / English** switches the written summary. **Listen** uses available browser voices. On a device without a suitable voice, use the text. Replay and summaries require no model key.

**Copy replay link** shares that delivery range on the same server. Each viewer sees their own points. Localhost links only work on the machine running the app. Offline replays require the entire requested window to be present in the cached game and omit private points. The replay is a reconstruction from scoring data. It contains no broadcast footage.

## Run on Windows

Extract the entire ZIP. With Python 3.12 installed, double-click **Start-Windows.cmd**. It creates a virtual environment, installs dependencies and starts the app at [localhost](http://127.0.0.1:8000). Keep that terminal open. Press Ctrl+C to stop. The first install needs internet access.

The manual PowerShell equivalent from the extracted folder is

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn krikbuzz.main:app --port 8000
```

On macOS or Linux, use

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn krikbuzz.main:app --port 8000
```

Open two tabs. No account is needed for the score, leaderboard, stats or questions. Use **Sign in → Create an account** to post and predict. On narrow screens, use **Fan zone** for the chat and prediction controls. The site starts mid-chase with 183 reproducible example deliveries, then generates a delivery roughly every 2.5 seconds. It loops across games and retains history in `data/live.db`. The teams and events are simulated.

## AI and admin setup

On first setup, copy `.env.example` to `.env` beside the README. If you already have a configured `.env`, keep it. Restart the server after every change. Keep the file private. Never put secrets in frontend files, Git or screenshots.

| Setting | Purpose |
| --- | --- |
| ADMIN_EMAIL and ADMIN_PASSWORD | Create a server-side admin on startup. Use a fresh email before registration opens, and a unique password of at least 12 characters. Sign in and select the account to simulate an extra delivery. No default admin exists. |
| LLM_API_KEY | Groq API key or key for another compatible chat endpoint. GROQ_API_KEY is also accepted. |
| LLM_MODEL | Set an available chat model ID from the provider. The sample is configurable. |
| LLM_URL | Optional complete OpenAI-compatible chat completions URL. The default goes to Groq. |
| DB_PATH | Writable local database on a persistent filesystem. |
| REDIS_URL | Optional cross-worker pub/sub. Use a unique REDIS_CHANNEL per deployment. |

**Run a provider check** with `python -m scripts.check_ai` inside the virtual environment. The command checks four model tasks and exits with an error if any use a fallback. For the friendly chat sample, expect `Moderation: True allow`. A timeout means the provider failed to answer in time. The app can continue using local rules. For Windows without activating the environment, substitute `.\.venv\Scripts\python.exe` for `python`. Check the latest ball's `source` and the snapshot's `ai` field while the server runs.

Without credentials, the app runs with local commentary templates, limited question patterns and a basic abuse filter. The same fallback covers timeouts, bad responses and provider quota errors. Set up a working model for the challenge's AI requirement. A running simulator can make about 24 model calls per minute plus questions, summaries and chat. Check quotas and cost before leaving it running. User questions and chat text go to the configured provider. Passwords, tokens and email addresses are excluded from prompts.

## Docker options

Use a recent Docker Compose v2 with optional env-file support. Run only one setup at a time on port 8000.

- `docker compose up --build` runs two workers, Redis and one persistent local volume.
- `docker compose -f compose.yaml -f compose.local-ai.yaml up --build` adds Ollama and a one-time Qwen model download. This option needs adequate disk, RAM and CPU. The scoreboard runs while the download finishes. Warm the model and run `docker compose exec app python -m scripts.check_ai` to check response time and compatibility. A slow model can exceed the timeouts.
- `docker compose down` stops the default setup and preserves the data volume. Use the same two file flags to stop the local AI setup.

## Browser features

- After one online load on localhost or HTTPS, refresh offline to see the last saved scorecard. Only the shell and score snapshot are cached for offline use. Predictions and chat require connectivity.
- In **Ask the match**, try “Who is the top scorer?”, “How many sixes?” or “What is the required run rate?”. The microphone appears when browser speech recognition is available. The browser may send speech to its recognition service.
- The bell opts into wickets. Without push credentials this works while the app is open. For background Web Push run `python scripts/configure_push.py you@example.org` once with your contact address. Set the three generated VAPID variables on the server and keep them stable. Restart and enable the bell on the HTTPS origin. Remote delivery depends on notification permission and supported browser push endpoints.

## Editing the React UI

The source lives in `frontend/src/`. Start at `main.jsx`. Edit match views in `Match.jsx`, fan features in `Fans.jsx` and the recap dialog in `Replay.jsx`. The CSS, fonts and images live in `web/`. The browser loads a local production bundle generated by esbuild. Keep API keys in the server environment.

For development, use Node.js 22 or newer. From the project root run

```sh
npm --prefix frontend ci
npm --prefix frontend test
npm --prefix frontend run build
```

For automatic rebuilds during development, run `npm --prefix frontend run dev` in a second terminal while FastAPI is running. Refresh the browser after edits. Stop the watcher before rebuilding for production. Commit the JSX, lockfile and regenerated `web/app.js` together. The Python server and Docker image serve this committed bundle.

## Tests and diagnostics

Run from the project root with the virtual environment active.

```sh
python -m unittest discover -v
python scripts/probe.py http://127.0.0.1:8000
```

The first command uses isolated databases and mock providers. The second needs a running app. It opens 50 clients, checks 250 deliveries and compares reconnect replay with REST. Pass a second base URL to distribute clients between two server processes using the same SQLite file and Redis channel. Wall-clock latency requires synchronized clocks.

For the optional Chromium test, install Playwright using `python -m pip install playwright` and `python -m playwright install chromium`. Run `python scripts/browser_check.py` on a fresh disposable local server. It creates an account, posts and predicts. Run `python scripts/replay_check.py` to exercise the replay UI. For public verification, use the read-only probe with the actual HTTPS address.

See [Verification](VERIFICATION.md), [Architecture](ARCHITECTURE.md) and [Walkthrough](WALKTHROUGH.md).

## HTTP and WebSocket contract

Interactive docs are at [/docs](http://127.0.0.1:8000/docs). Use JSON bodies. The match ID is always `demo`. In this table, `M` stands for `/api/matches/demo`.

| Method and path | Input and result |
| --- | --- |
| GET /api/health | Exact JSON `{"status":"ok"}` |
| POST /api/auth/signup | email, password, name → token and user. Public signup always creates a fan. |
| POST /api/auth/login | email, password → token and user |
| GET /api/auth/me or POST /api/auth/logout | Read user or revoke current session |
| GET /api/matches | matches array including the sequence and nextPrediction |
| GET M | Snapshot with score, current game's deliveries, chat, leaderboard, summary and AI status |
| GET M/balls?since=183 | balls array, ascending, strictly after the cursor |
| GET M/replay?since=130&until=160 | Up to 60 deliveries in (since, until] and the authenticated viewer’s settled picks, if any |
| WS /ws?matchId=demo&since=183 | Replay followed by live events. Omit since for live events only. |
| POST M/predictions | Authenticated. Send innings, over, bucket. Optionally include game to reject stale submissions. |
| GET M/predictions | Authenticated personal picks and points |
| GET M/leaderboard | Top 100 by points, exact picks and user ID |
| GET M/chat or POST M/chat | Recent messages or authenticated JSON with text |
| POST M/ask | question → answer, source and sequence |
| POST M/simulate | Admin only. Adds one server-generated delivery. |
| POST M/subscribe | Browser PushSubscription including endpoint and keys, when configured |

Use `Authorization: Bearer <token>` on authenticated routes. Duplicate or locked picks return 409, invalid bodies or blocked messages 422, rate limits 429, missing or expired authentication 401 and insufficient role 403. Valid prediction buckets are `0-5`, `6-10` and `11+`. Use the latest nextPrediction directly, since an innings switch can change both fields.

## Publish for evaluation

1. Review the code and the competition's AI and authorship rules. The included history identifies this as an AI-assisted build. Do not make an inaccurate self-authorship declaration.
2. Create a new empty public GitHub repository when ready. From the extracted project root run `git status` and review tracked files. Keep secrets out. Connect your repository with `git remote add origin https://github.com/YOUR-ACCOUNT/YOUR-REPO.git`, then `git push -u origin main`. If an extractor omitted the hidden Git folder, re-extract with hidden files preserved.
3. Use the included Render Blueprint or a persistent Docker host that supports WebSocket upgrades. The Blueprint requests a paid web service and disk. Review charges before creating resources. Supply the admin and model settings privately. Keep one web instance per local SQLite disk. Do not use a static hosting service.
4. Check the public root and `/api/health` without a login. Check two independent browser sessions and `python scripts/probe.py https://YOUR-HOST`. Verify AI responses using a real provider and confirm a record survives restart.
5. Check the repository and live URL in a signed-out browser before entering either in the competition form. The supplied brief says links lock on submission.

## Assets

The stadium backdrop is AI-generated. The ball mark is custom SVG. Local copies of Inter, Barlow Condensed, flag-icons and Lucide assets have license files under `licenses/`. The default app needs no external CDN.
