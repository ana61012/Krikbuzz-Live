# Demonstration and interview guide

## Open with a 30-second demo

“Imagine the metro goes underground with India chasing. When the connection comes back, the first thing I want to know is what changed.”

1. Leave the match tab for 15 seconds while showing the architecture or the second browser window. Return and tap **You missed … deliveries**.
2. Show the before-and-after score and chase equation. Tap the most interesting delivery. Switch the recap into Hindi. Use Listen if the device has a suitable voice.
3. Point out the new live-ball count while playback is paused. Copy the replay link into a separate browser profile. It opens the same moment without sharing a login or prediction history.

If the brief absence produces a quiet passage, choose **Last 60** for a wider sample. Explain that highlight selection and recap numbers are deterministic. Only the match commentary may be model-assisted.

## Five-minute demo

| Time | Action | Explain |
| --- | --- | --- |
| 0:00–0:45 | Open two browser profiles at the root. Watch the same delivery on both. | The demo advances on the server and each delivery has an increasing sequence. |
| 0:45–1:25 | Sign in and predict an over. Try submitting the same payload again in the API docs. | The server checks the active window and uniqueness inside a transaction. A second pick returns 409. |
| 1:25–2:00 | Open the leaderboard after six legal deliveries. Show a boundary and a wide in the feed. | The total includes extras. Only legal balls count toward six. Show the 10, 3 and 0 point buckets. |
| 2:00–2:45 | In one tab switch network offline, reload the scorecard and leave the other tab online. Reconnect. | The service worker caches the shell, local storage retains the snapshot and the socket replays everything after the cursor. |
| 2:45–3:35 | Ask for the top scorer, then the weather. Open Stats and compare the numbers with Scorecard. | Show the answer source. The model can choose only from calculated facts. Unavailable facts should be refused. |
| 3:35–4:15 | Send a chat from one profile. Try a blocked insult and six rapid allowed posts on a disposable instance. | Moderation precedes publication. Point out 422 versus 429. |
| 4:15–5:00 | Show the probe results and the architecture document. | Describe the high-water mark, queues, Redis and the limits of a local database. |

## Questions worth rehearsing

**What if a delivery arrives during replay?** The server already subscribed that connection and recorded a high-water mark. The writer drains history to that mark, then drains queued frames above it. A stale queued duplicate is discarded.

**What if the model says a player scored 999?** Generated text cannot reach the scorecard or Q&A response. The model's output must be an allowed key. The server supplies the corresponding recorded value. Bad output triggers a restricted local fallback.

**How does the scoring race resolve?** The simulator and prediction write share the database's immediate write transaction. Whichever commits first determines the window. A composite key catches concurrent duplicate picks.

**What breaks at 100,000 fans?** Start with the number of sockets per process and bandwidth per ball. Then cover replay bursts, the SQLite writer and the leaderboard query. Explain what would change before making any scale claim.

**How do I prove this is using a model?** Run the provider check with real credentials. Show a live commentary event with source set to model and an answer tagged AI + scorecard. Explain local operation separately.

## Short project description

Krikbuzz Live streams a looping T20 match through FastAPI and WebSockets. Stored delivery sequences let fans recover missed balls. Transactional predictions lock on the first delivery and update a live leaderboard. Fans can chat, ask questions grounded in the scorecard and reopen it offline. Optional Redis connects two workers. AI commentary runs outside the scoring path, with a rules fallback when a model is unavailable.

Review and adapt the project before presenting it. The build was AI-assisted. Check the event rules and make only declarations that truthfully describe your own work.
