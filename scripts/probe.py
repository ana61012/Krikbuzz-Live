"""Measure live fan-out and reconnect replay against one URL or a pair of workers."""

import asyncio
import json
import sys
import time

import httpx
import websockets


async def main(urls):
    root = urls[0] + "/api/matches/demo"
    async with httpx.AsyncClient(trust_env=False, timeout=10) as client:
        seq = (await client.get(urls[0] + "/api/matches")).json()["matches"][0]["seq"]

        def endpoint(i, start):
            return (
                urls[i % len(urls)].replace("http", "ws", 1)
                + f"/ws?matchId=demo&since={start}"
            )

        async def receive(socket, start, count):
            seen = []
            async with asyncio.timeout(25):
                while len(seen) < count:
                    e = json.loads(await socket.recv())
                    if e["type"] != "ball":
                        continue
                    assert e["seq"] == start + len(seen) + 1, e["seq"]
                    seen.append((e["seq"], time.time() * 1000, e["timestamp"]))
            return seen

        async def watch(i):
            async with websockets.connect(endpoint(i, seq), proxy=None) as socket:
                return await receive(socket, seq, 5)

        rows = await asyncio.gather(*(watch(i) for i in range(50)))
        spreads = []
        delays = []
        for deliveries in zip(*rows):
            ids, arrivals, stamps = zip(*deliveries)
            assert len(set(ids)) == len(set(stamps)) == 1
            spreads.append(max(arrivals) - min(arrivals))
            delays.extend(t - stamps[0] for t in arrivals)
        print("50 clients × 5 consecutive deliveries: 250/250")
        print(
            f"Max client spread {max(spreads):.1f} ms; max server timestamp to receipt {max(delays):.1f} ms (requires synced clocks)."
        )
        async with websockets.connect(endpoint(0, seq + 2), proxy=None) as socket:
            replay = await receive(socket, seq + 2, 4)
        rest = (await client.get(root + f"/balls?since={seq + 2}")).json()["balls"]
        assert [e["seq"] for e in rest[:4]] == [e[0] for e in replay]
        print("Replay of 3 missed balls and next live ball agrees with REST.")
        assert max(spreads) < 1000 and max(delays) < 1000, "Exceeded latency budget"


if __name__ == "__main__":
    asyncio.run(
        main([url.rstrip("/") for url in sys.argv[1:]] or ["http://127.0.0.1:8000"])
    )
