"""Head-to-head simulations: solved buying vs pro habits, plus robustness checks.

Run:  uv run python -m thrifty.experiments   (about 30 minutes; writes data/experiments.json)
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from . import habits, simulate, solver

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "experiments.json"


def duel(sol, tab, scen, pistol, pp, pol_x, pol_y, n, seed, **kw):
    """Map win rate of policy x against policy y, each playing both sides half the time."""
    w1, _ = simulate.many(sol, tab, scen, pistol, pp, n=n, policy_a=pol_x, policy_b=pol_y, seed=seed, **kw)
    w2, _ = simulate.many(sol, tab, scen, pistol, pp, n=n, policy_a=pol_y, policy_b=pol_x, seed=seed + 1, **kw)
    p = (w1 + 1 - w2) / 2
    return {"win": round(p, 4), "ci95": round(1.96 * np.sqrt(p * (1 - p) / (2 * n)), 4), "maps": 2 * n}


def main(n: int = 2000) -> None:
    tab, scen, pistol, pp = solver.inputs()
    sol = solver.load(solver.SOLVED / f"{solver.GRID_NAME}_delta_+0.00")
    hm = habits.load()
    pro, br = simulate.habit_policy(hm), simulate.best_reply_policy(hm)
    res = {}
    res["pro_vs_pro"] = duel(sol, tab, scen, pistol, pp, pro, pro, n, 100)
    res["eq_vs_pro"] = duel(sol, tab, scen, pistol, pp, "eq", pro, n, 200)
    res["br_vs_pro"] = duel(sol, tab, scen, pistol, pp, br, pro, n, 300)
    for k in (0.9, 0.8):
        res[f"eq_vs_pro_weak{int(k * 100)}"] = duel(sol, tab, scen, pistol, pp, "eq", pro, n, 400 + int(k * 100),
                                                     weak_buy_odds=k)
    OUT.write_text(json.dumps(res, indent=1))
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
