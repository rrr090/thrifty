"""Pick real pro rounds for the "Save or force?" game. Writes web/public/data/quiz.json.

Each question is one team's buy decision from VCT 2024-2026 with exact buys:
the situation from that team's side, the buys that were possible, the solver's
map win chance for each (against how the other team really buys), what the pro
team did, and what happened next. Roughly half are rounds where the pros got
it wrong, half where they got it right, so following the pros is not a cheat code.

Run:  uv run python -m thrifty.quiz
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "public" / "data" / "quiz.json"
NAMES = ["Save", "Light buy", "Force buy", "Full buy"]


def options(opts, q):
    """Distinct buys: merge buys that give the same loadout (the top one of a tie is 'All in')."""
    out = []
    i = 0
    while i < 4:
        j = i
        while j < 3 and opts[j + 1] == opts[i]:
            j += 1
        name = "All in" if (i > 0 and j == 3 and j > i) else NAMES[i]
        out.append({"buy": i, "name": name, "L": int(opts[i]), "q": round(float(q[i]), 4)})
        i = j + 1
    return out


def main(n_wrong: int = 45, n_right: int = 35, seed: int = 4) -> None:
    a = pd.read_parquet(ROOT / "data" / "audit.parquet")
    a = a[a["audited"] & a["exact_state"] & (a["year"] >= 2024)]
    rows = []
    for T, O in (("A", "B"), ("B", "A")):
        for r in a.itertuples():
            opts = np.asarray(getattr(r, f"opts_{T}"))
            q = np.asarray(getattr(r, f"q_{T}"))
            ops = options(opts, q)
            if len(ops) < 2:
                continue
            qs = sorted({o["q"] for o in ops}, reverse=True)
            if len(qs) < 2:
                continue
            gap = qs[0] - qs[1]
            buy, best = int(getattr(r, f"buy_{T}")), int(getattr(r, f"best_{T}"))
            # map each buy to its option group
            group = {}
            for o in ops:
                for k in range(o["buy"], 4):
                    if opts[k] == o["L"] and k not in group:
                        group[k] = o["buy"]
            att = r.A_attacks if T == "A" else 1 - r.A_attacks
            won_round = r.a_won if T == "A" else 1 - r.a_won
            rows.append({
                "map_id": int(r.map_id), "round": int(r.round), "event": r.tournament, "stage": r.stage,
                "map": r.map, "year": int(r.year), "team": getattr(r, f"team_{T}"), "opp": getattr(r, f"team_{O}"),
                "score": [int(getattr(r, f"score_{T}")), int(getattr(r, f"score_{O}"))],
                "side": "attack" if att else "defense",
                "bank": int(round(getattr(r, f"bank_{T}"))), "gear": int(round(getattr(r, f"gear_{T}"))),
                "obank": int(round(getattr(r, f"bank_{O}"))), "ogear": int(round(getattr(r, f"gear_{O}"))),
                "streak": int(getattr(r, f"streak_{T}")), "ostreak": int(getattr(r, f"streak_{O}")),
                "options": ops, "pro": group.get(buy, buy), "best": group.get(best, best),
                "won_round": int(won_round),
                "won_map": int(r.map_A_won if T == "A" else 1 - r.map_A_won), "gap": gap,
                "cost": float(getattr(r, f"cost_{T}")), "ev": f"{r.year}-{r.tournament}",
            })
    d = pd.DataFrame(rows)
    d = d[d["gap"] >= 0.01]
    wrong = d[(d["pro"] != d["best"]) & (d["cost"] >= 0.012)]
    right = d[(d["pro"] == d["best"])]
    rng = np.random.default_rng(seed)

    def pick(x, n):
        x = x.sample(frac=1, random_state=int(rng.integers(1 << 30)))
        x = x.drop_duplicates("map_id")
        # Spread over rounds in the half so it isn't all round 2.
        x["rih"] = np.where(x["round"] <= 12, x["round"], x["round"] - 12)
        x["bucket"] = pd.cut(x["rih"], [0, 2, 3, 6, 9, 12], labels=False)
        per = int(np.ceil(n / 5))
        return x.groupby("bucket", group_keys=False).head(per).head(n)

    q = pd.concat([pick(wrong, n_wrong), pick(right, n_right)]).sample(frac=1, random_state=seed)
    out = q.drop(columns=["gap", "cost", "rih", "bucket"]).to_dict("records")
    OUT.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(len(out), "questions;", (q["pro"] != q["best"]).sum(), "where the pros were wrong")
    print(q.groupby("bucket").size().to_dict())


if __name__ == "__main__":
    main()
