"""The same reducer runs on simulated deliveries and during score verification."""

from random import Random

TEAMS = {
    "AUS": [
        "Travis Head",
        "Mitchell Marsh",
        "Cameron Green",
        "Glenn Maxwell",
        "Tim David",
        "Josh Inglis",
        "Marcus Stoinis",
        "Pat Cummins",
        "Mitchell Starc",
        "Adam Zampa",
        "Josh Hazlewood",
    ],
    "IND": [
        "Abhishek Sharma",
        "Shubman Gill",
        "Suryakumar Yadav",
        "Tilak Varma",
        "Hardik Pandya",
        "Sanju Samson",
        "Axar Patel",
        "Kuldeep Yadav",
        "Arshdeep Singh",
        "Varun Chakravarthy",
        "Jasprit Bumrah",
    ],
}
BUCKETS = ["0-5", "6-10", "11+"]
OUTCOMES = ["0", "1", "2", "3", "4", "6", "W", "Wd", "Nb"]
WEIGHTS = [27, 33, 11, 1, 14, 6, 5, 2, 1]
# Five bowlers, each with four non-consecutive overs.
SPELL = (10, 8, 10, 7, 8, 6, 9, 7, 9, 6, 7, 9, 6, 7, 9, 6, 10, 8, 10, 8)


def overs(legal):
    return f"{legal // 6}.{legal % 6}"


def bucket(runs):
    return BUCKETS[0 if runs <= 5 else 1 if runs <= 10 else 2]


def points(guess, actual):
    return (10, 3, 0)[abs(BUCKETS.index(guess) - BUCKETS.index(bucket(actual)))]


def start(game=1, first=None, seq=0):
    return dict(
        matchId="demo",
        game=game,
        seq=seq,
        innings=2 if first else 1,
        team="IND" if first else "AUS",
        field="AUS" if first else "IND",
        first=first,
        target=first["runs"] + 1 if first else None,
        runs=0,
        wickets=0,
        legalBalls=0,
        extras=0,
        overs="0.0",
        runRate=0,
        strike=0,
        other=1,
        batting={},
        bowling={},
        overRuns=[],
        recent=[],
        ended=False,
        result="",
        freeHit=False,
    )


def card(s):
    return {
        k: s[k]
        for k in (
            "team",
            "runs",
            "wickets",
            "overs",
            "legalBalls",
            "runRate",
            "extras",
            "batting",
            "bowling",
            "overRuns",
        )
    }


def prediction_window(s):
    # A wide as the first delivery locks an over even with zero legal balls.
    if s["ended"]:
        return None if s["innings"] == 2 else {"innings": 2, "over": 1}
    n = len(s["overRuns"]) + 1
    if n > 20:
        return {"innings": 2, "over": 1} if s["innings"] == 1 else None
    return {"innings": s["innings"], "over": n}


def deliver(s, rng: Random, forced=None):
    if s["ended"]:
        s = (
            start(s["game"], card(s), s["seq"])
            if s["innings"] == 1
            else start(s["game"] + 1, seq=s["seq"])
        )
    over = s["legalBalls"] // 6 + 1
    if len(s["overRuns"]) < over:
        s["overRuns"].append(0)
        s["recent"] = []
    batter = TEAMS[s["team"]][s["strike"]]
    bowler = TEAMS[s["field"]][SPELL[over - 1]]
    outcome = forced or rng.choices(OUTCOMES, WEIGHTS)[0]
    if outcome not in OUTCOMES:
        raise ValueError(outcome)
    if s["freeHit"] and outcome == "W":
        outcome = "0"
    legal = outcome not in ("Wd", "Nb")
    wicket = outcome == "W"
    runs = int(outcome) if outcome.isdigit() else int(not legal)
    ball = s["legalBalls"] % 6 + 1
    s["seq"] += 1
    s["legalBalls"] += int(legal)
    s["overs"] = overs(s["legalBalls"])
    s["extras"] += int(not legal)
    s["runs"] += runs
    s["wickets"] += int(wicket)
    s["runRate"] = round(6 * s["runs"] / s["legalBalls"], 2) if s["legalBalls"] else 0
    s["overRuns"][-1] += runs
    s["recent"].append(outcome)
    bat = s["batting"].setdefault(
        batter, dict(runs=0, balls=0, fours=0, sixes=0, out=False)
    )
    s["batting"].setdefault(
        TEAMS[s["team"]][s["other"]], dict(runs=0, balls=0, fours=0, sixes=0, out=False)
    )
    bat["runs"] += runs if legal else 0
    bat["balls"] += int(outcome != "Wd")
    bat["fours"] += int(outcome == "4")
    bat["sixes"] += int(outcome == "6")
    bat["out"] = wicket
    bowl = s["bowling"].setdefault(bowler, dict(runs=0, balls=0, wickets=0))
    bowl["runs"] += runs
    bowl["balls"] += int(legal)
    bowl["wickets"] += int(wicket)
    free = s["freeHit"]
    if legal:
        s["freeHit"] = False
    if outcome == "Nb":
        s["freeHit"] = True
    if wicket:
        s["strike"] = s["wickets"] + 1
    if legal and runs % 2:
        s["strike"], s["other"] = s["other"], s["strike"]
    complete = legal and ball == 6
    if complete:
        s["strike"], s["other"] = s["other"], s["strike"]
    chase = s["target"] is not None and s["runs"] >= s["target"]
    s["ended"] = chase or s["wickets"] == 10 or s["legalBalls"] == 120
    if s["ended"] and s["innings"] == 2:
        margin = s["target"] - 1 - s["runs"]
        s["result"] = (
            f"India won by {10 - s['wickets']} wicket{'s' if s['wickets'] != 9 else ''}"
            if chase
            else (
                f"Australia won by {margin} run{'s' if margin != 1 else ''}"
                if margin
                else "Match tied"
            )
        )
    e = {
        k: s[k]
        for k in (
            "matchId",
            "game",
            "seq",
            "innings",
            "team",
            "legalBalls",
            "overs",
            "runRate",
            "wickets",
            "target",
            "ended",
            "result",
        )
    }
    e.update(
        type="ball",
        over=over,
        ball=ball,
        label=f"{over - 1}.{ball}",
        batter=batter,
        batsman=batter,
        bowler=bowler,
        runs=runs,
        totalRuns=s["runs"],
        legal=legal,
        isLegal=legal,
        extra=None if legal else outcome,
        wicket=wicket,
        isWicket=wicket,
        freeHit=free,
        outcome=outcome,
        overRuns=s["overRuns"][-1],
        overComplete=complete,
        score={
            "runs": s["runs"],
            "wickets": s["wickets"],
            "overs": s["overs"],
            "runRate": s["runRate"],
        },
    )
    return s, e
