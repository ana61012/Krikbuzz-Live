# Architecture

## React client

FastAPI serves a single HTML root and the local React bundle. The application in `frontend/src/main.jsx` owns the active tab and dialogs. The `useLiveMatch` hook in `hooks.js` owns the WebSocket, reconnection timer, visibility listeners and pending snapshot request. Each connection attempt has an ID, so stale callbacks cannot overwrite the next connection. Cleanup closes the socket and cancels pending work.

The pure reducer in `match.mjs` ignores duplicate balls and checks for gaps. A commentary event changes the text for the matching sequence while the score stays fixed. Chat drafts and replay position belong to their own components, so score updates leave them intact. Replay uses the same public score data and the tested functions in `web/recap.js`, bundled at build time. The service worker caches the built bundle and static assets for offline use.

## Route of a delivery

1. The FastAPI lifespan creates a local Store and a Hub per process. Every 100 ms the clock checks the saved timestamp. When 2.5 seconds have elapsed it enters SQLite's immediate write transaction and checks again. Only the winner advances the simulator. Manual admin ticks use the same lock and reset the timer.
2. The reducer in `krikbuzz/game.py` rotates strike and applies the next delivery. The transaction appends the ball, updates the current match snapshot and settles relevant predictions. Sequence numbers are primary keys. One commit makes all of these changes visible together. Closing the app between deliveries leaves the last committed state available on restart.
3. Each hub reads all rows after its own cursor. It serializes a packet once and enqueues it for every connected reader. A socket has a separate writer and a bounded queue of 256 frames. A failing or slow peer cannot hold the other writers up. A full queue triggers disconnection and replay.
4. With Redis enabled, the writing process publishes a tick. Other processes read the same ordered log. Their timer also checks for missing rows, so a dropped tick costs a polling interval in normal conditions. Chat, commentary and leaderboard updates use Redis directly. A lost transient notification is repaired by a later snapshot or reconnect.
5. Commentary starts with a local line. A background task requests constrained AI commentary, stores the replacement and emits a separate event referencing the original sequence. A late model response cannot advance the scoreboard or create a second delivery.

## Reconnect example

A client has applied sequence 417. By the time it reconnects, the database has reached 420. The client opens `/ws?matchId=demo&since=417`. The handler registers a queue before reading the committed high-water mark. It reads 418, 419 and 420 from the log in ascending order, in batches of up to 200. If 421 arrives during replay, its frame waits in that queue. The writer discards any queued sequence already replayed and continues at 421. A cursor ahead of the database closes the socket with code 1008.

The browser caches the last score and cursor together. It fetches a snapshot on reconnect, verifies sequence continuity through the snapshot and renders the recovered score. Each subsequent live ball includes current state. Any gap leads to a fresh connection. Only frames whose type is **ball** advance the cursor. Other frame types are **commentary**, **summary**, **chat** and **leaderboard**. A replayed ball may omit the full live snapshot, but always carries its score. The page shows the current game's history. REST retains previous games under the same monotonic cursor.

## Catch me up

The browser tracks what the fan last saw separately from the latest received ball. The page visibility event captures a per-tab sequence before the tab is hidden. A reconnect compares the previous cursor with the new snapshot. The most recent absence becomes a fixed interval. The recap reads it without touching the simulator or replaying the picks. Later live packets advance the main scoreboard and update a count on the return button.

A link such as `/#replay=130-160` represents deliveries 131 through 160. The browser requests up to 60 committed rows at once from the indexed balls table. Both bounds must be valid. For each completed over, the backend can look up a settled prediction with the authenticated ID and the game, innings and over from that delivery. The URL carries no account, token or points. Replay responses use no-store. The offline view uses the existing public score snapshot and omits personal settlements.

The local recap engine checks continuity and partitions deliveries by game and innings. It subtracts the first delivery's runs, wicket and legal-ball contribution from its post-ball state to recover the starting score. During a chase it recomputes the required rate before and after the window. Results and innings changes come first in highlight selection, followed by wickets, sixes and fours. Ties favour the latest delivery. The three selected moments are then displayed in chronological order. The rule ranks events by type and recency. English and Hindi recap text uses the same recorded values and can be read aloud via browser speech synthesis.

## Cricket and picks

A game has two innings of up to 120 legal balls. Australia bats first. India chases one more than the first total. Ten wickets, 120 legal deliveries or reaching the target ends an innings. The current implementation models a subset of cricket with singles, doubles, triples, boundaries, dots, bowler wickets, one-run wides and no-balls. A no-ball leaves the next legal delivery a free hit. No byes, run-outs, interruptions, super overs or simultaneous extras and bat runs are generated.

Display overs as integer division and remainder, so 59 legal balls is 9.5 overs. Run rate uses 6 × runs / legal balls. Required rate uses 6 × runs needed / remaining balls. Extra deliveries consume sequence numbers and add runs without advancing legal balls. A delivery label may repeat. Only seq identifies a delivery uniquely.

A pick is keyed by user, game, innings and one-based over. Validation runs under the same write lock as the simulator. The first delivery creates the over's runs entry, so even a wide closes predictions. Settling six legal balls, or an early innings finish, assigns 10 points for an exact bucket, 3 for one bucket away, 0 otherwise. An unstarted over cancelled by the innings ending is void. The pending first over of a subsequent game carries its new game ID. The leaderboard aggregates across games in the demo room.

## Identity, chat and AI

Passwords use scrypt and independent random salts. The server stores a digest of each random bearer token, with a seven-day expiry and explicit revocation on logout. Requests resolve roles from the server. Signup cannot set an admin role. Configure the administrative account before exposing the service. Changing its configured password revokes its sessions. Removing environment variables alone does not delete an existing admin from the persistent database.

The browser stores the session on the current origin. An XSS vulnerability could expose it. The app escapes user content, uses a restrictive script policy and serves assets locally. A production version should add a stronger account lifecycle, abuse monitoring and a dedicated session policy. Never log authorization headers or request bodies.

A cheap local filter rejects known abusive patterns before the model runs. A second classifier checks context when configured. Both live chat and the provider check use the same moderation decision with a six-second deadline. The check reports whether the model returned a valid choice separately from the decision itself. A local fallback fails the provider check. A transaction counts accepted messages within the rolling ten seconds before inserting a new message, across workers. The sixth returns 429. A separate attempt limit protects the classifier. Rules can miss abuse and block legitimate messages. A model outage degrades to the rules, so evaluate moderation quality before wider release.

For Q&A the backend calculates facts from a committed score snapshot. The model can select one fact key or refuse. It cannot supply text or numbers to the answer. Unrecognized model output falls back to strict question patterns. Unsupported questions return a refusal. Top scorer spans both innings of the current game. Other unqualified counts use the current innings. A model can still select a wrong fact key, so tests cover question matching as well as number integrity.

Commentary uses a small grammar of verified opening and closing clauses. The model emits a combination key. The summary uses one of several orderings of three verified highlights. The server owns all statistics and names. Fast timeouts, a concurrency bound and cooldown on provider throttling protect live delivery. Local fallbacks are labelled separately.

## Where the design runs out of capacity

The 50-client target is a demo benchmark. At 100,000 sockets a single Python worker will face file descriptor, memory, event-loop and egress pressure. For a hypothetical 3 KB update, 100,000 copies mean about 300 MB per ball before protocol overhead. At one ball every 2.5 seconds that is about 120 MB/s. Reconnect bursts can also overload replay reads. The unbounded REST history query, synchronous SQLite calls, a single writer, per-pick leaderboard aggregation and serial push delivery are deliberate demo limits.

A larger deployment would split simulation from socket gateways, retain one ordered producer per match and shard rooms by match ID. Replace the shared local file with PostgreSQL, index on match and sequence, use durable streaming for replay and cache current snapshots. Broadcast compact deltas, batch leaderboard refreshes, use shared admission limits and offload push notifications to a bounded worker pool. Add reconnect jitter and measure queue depth, sequence lag, p99 delivery delay, reconnect duration, database contention, moderation failures and model cost. Redis pub/sub is a notification channel and cannot recover history by itself.
