# Verification record

The following checks were performed locally during development. They describe this workspace and do not establish performance on a public host.

| Check | Observed result |
| --- | --- |
| Clean Python 3.12 environment | Dependencies installed and 15 tests passed with unittest |
| Simulator invariants | 12,000 deliveries with consistent totals, bowling figures, wickets, legal delivery limits and game transitions |
| Single server | 50 sockets × 5 deliveries, 250/250 in order. Max observed timestamp-to-receipt 16.5 ms, max client spread 10.8 ms |
| Two server processes with Redis | 25 clients per process, 250/250 deliveries. Max observed timestamp-to-receipt 20.5 ms, max spread 16.2 ms. A chat submitted on the first process arrived on the second |
| Reconnect | Three missed deliveries and the next live delivery matched REST order in both probes |
| Chromium | Signup, prediction, chat, leaderboard, grounded Q&A, offline reload and recovery passed. Layout checked at 320, 375, 390, 700, 822, 980 and 1280 CSS pixels |
| Model adapter | Mocked success, invalid output, timeout, moderation, constrained commentary and a deliberately slow provider |
| Push configuration | Generated a test key pair and verified the public key with the VAPID library |

No real language provider, remote push delivery, microphone capture, Windows GUI, Docker engine, cloud hosting or public URL was exercised. YAML was parsed locally. The included workflow is ready for a GitHub run. The private local tests did not submit anything to a competition.

## Catch me up release

- 18 Python tests passed, including replay range validation, separation of accounts and an innings transition.
- Four Node tests passed for the recap engine, including repeated ball labels, chase rates, match rollover, key moments, points and incomplete history.
- Chromium checks passed for bilingual text, highlight selection, keyboard scrubbing, timed playback, copy link in a second profile, offline replay, exactly matched reconnect windows, paging across a long gap and seven viewport widths from 320 to 1280 pixels.
- The 50-client local probe ran alongside the new replay browser test. All 250 deliveries arrived, with 13.0 ms maximum observed server-to-client delay and 10.1 ms maximum spread. REST agreed with the reconnect probe.
- Text-to-speech depends on a compatible device voice. Audible playback and public deployment were not verified.

## React migration

- 23 Python tests passed locally, including a mock moderation response slower than the old 1.7-second limit. Real provider response times depend on the account and network.
- Nine JavaScript tests passed for match state, recovery and replay.
- Chromium passed both browser suites, including fan interactions, seven viewport widths, offline reload, reconnect, bilingual playback and replay links.
- One local FastAPI server delivered five consecutive balls to each of 50 sockets. All 250 arrived in order. Maximum observed timestamp-to-receipt delay was 49.8 ms and maximum client spread was 23.7 ms. The three missed balls and next live delivery matched REST. These measurements cover localhost only.
