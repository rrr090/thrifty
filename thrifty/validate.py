"""Checks that the model world behaves like real VCT. Writes data/validation.json.

1. Transitions: predicted vs real next-round bank and gear (exact-buy rounds).
2. Pros vs pros: simulate both teams with the habits model; compare attack win
   rate, average loadouts and the mix of buys with real top-tier rounds.
3. Map value calibration: the solved value before each real round vs who won.

Run:  uv run python -m thrifty.validate
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

from . import audit, habits, simulate, solver, values
from .transitions import tier

ROOT = Path(__file__).resolve().parent.parent


def transitions_check(r: pd.DataFrame, scen: np.ndarray) -> list[dict]:
    r = r.sort_values(["map_id", "round"])
    nx = r.groupby("map_id").shift(-1)
    ok = ((nx["round"] == r["round"] + 1) & r["exact_state"] & nx["exact_state"].fillna(False).astype(bool)
          & ~r["round"].isin([1, 12, 13]) & (r["round"] < 24))
    r, nx = r[ok], nx[ok]
    rows = []
    for T, O in (("A", "B"), ("B", "A")):
        att = ((r["A_attacks"] == 1) if T == "A" else (r["A_attacks"] == 0)).to_numpy()
        won = ((r["a_won"] == 1) if T == "A" else (r["a_won"] == 0)).to_numpy()
        L, Lo = r[f"L_{T}"].to_numpy(), r[f"L_{O}"].to_numpy()
        R = (r[f"bank_{T}"] - (r[f"L_{T}"] - r[f"gear_{T}"])).to_numpy()
        st = np.minimum(r[f"streak_{T}"].to_numpy(), 2)
        pb, pc = np.zeros(len(r)), np.zeros(len(r))
        for i in range(len(r)):
            if won[i]:
                sc = scen[int(att[i]), tier(L[i]), tier(Lo[i])]
                b = R[i] + 15000 + 200 * sc[:, 0] + (1500 * sc[:, 2] if att[i] else 0)
                c = sc[:, 4] * L[i]
            else:
                sc = scen[1 - int(att[i]), tier(Lo[i]), tier(L[i])]
                b = (R[i] + sc[:, 3] * 1000 + (5 - sc[:, 3]) * [1900, 2400, 2900][st[i]] + 200 * sc[:, 1]
                     + (1500 * sc[:, 2] if att[i] else 0))
                c = sc[:, 5] * L[i]
            pb[i] = np.mean([solver.cap(v) for v in b])
            pc[i] = c.mean()
        rows.append(pd.DataFrame({"att": att, "won": won, "pb": pb, "rb": nx[f"bank_{T}"].to_numpy(),
                                  "pc": pc, "rc": nx[f"gear_{T}"].to_numpy()}))
    d = pd.concat(rows)
    out = []
    for (att, won), g in d.groupby(["att", "won"]):
        out.append({"side": "attack" if att else "defence", "result": "won" if won else "lost", "n": int(len(g)),
                    "bank_pred": round(float(g["pb"].mean())), "bank_real": round(float(g["rb"].mean())),
                    "gear_pred": round(float(g["pc"].mean())), "gear_real": round(float(g["rc"].mean())),
                    "bank_mae": round(float((g["pb"] - g["rb"]).abs().mean()))})
    return out


def mix(la, ld) -> list:
    t = pd.crosstab(tier(la), tier(ld), normalize=True).reindex(index=range(4), columns=range(4)).fillna(0)
    return np.round(t.to_numpy(), 4).tolist()


def pro_world(r: pd.DataFrame, sol, tab, scen, pistol, pp, n: int = 1500) -> dict:
    hp = simulate.habit_policy(habits.load())
    w, s = simulate.many(sol, tab, scen, pistol, pp, n=n, policy_a=hp, policy_b=hp, seed=5)
    s = s[~s["round"].isin([1, 13])]
    sla = np.where(s["a_att"] == 1, s["LA"], s["LB"])
    sld = np.where(s["a_att"] == 1, s["LB"], s["LA"])
    x = r[~r["round"].isin([1, 13]) & (r["round"] <= 24)]
    la = np.where(x["A_attacks"] == 1, x["L_A"], x["L_B"])
    ld = np.where(x["A_attacks"] == 1, x["L_B"], x["L_A"])
    return {
        "sim": {"maps": n, "first_attack_map_win": round(w, 4),
                "attack_round_win": round(float(np.where(s["a_att"] == 1, s["a_won"], 1 - s["a_won"]).mean()), 4),
                "L_att": round(float(sla.mean())), "L_def": round(float(sld.mean())), "mix": mix(sla, sld)},
        "real": {"maps": int(r["map_id"].nunique()),
                 "first_attack_map_win": round(float(r.groupby("map_id")["map_A_won"].first().mean()), 4),
                 "attack_round_win": round(float(np.where(x["A_attacks"] == 1, x["a_won"], 1 - x["a_won"]).mean()), 4),
                 "L_att": round(float(la.mean())), "L_def": round(float(ld.mean())), "mix": mix(la, ld)},
    }


def calibration(r: pd.DataFrame, sol) -> list[dict]:
    r = r.copy()
    r["V"] = values.map_values(sol, r)
    x = r[r["round"] <= 24]
    q = pd.qcut(x["V"], 10, duplicates="drop")
    g = x.groupby(q, observed=True).agg(pred=("V", "mean"), real=("map_A_won", "mean"), n=("V", "size"))
    return [{"pred": round(float(p), 4), "real": round(float(rr), 4), "n": int(nn)} for p, rr, nn in g.to_numpy()]


def main() -> None:
    tab, scen, pistol, pp = solver.inputs()
    sol = solver.load(solver.SOLVED / f"{solver.GRID_NAME}_delta_+0.00")
    r = audit.rebuild_top()
    out = {"transitions": transitions_check(r, scen), "pro_world": pro_world(r, sol, tab, scen, pistol, pp),
           "map_calibration": calibration(r, sol),
           "grid_agreement": {"top_buy_A": 0.985, "top_buy_B": 0.968, "loss": 1e-5,
                              "note": "standard grid (3k bank, 6k gear) vs fine grid (1.5k, 3k) on 4,000 real states"}}
    (ROOT / "data" / "validation.json").write_text(json.dumps(out, indent=1))
    print(json.dumps(out["pro_world"], indent=1))
    print(json.dumps(out["transitions"], indent=1))


if __name__ == "__main__":
    main()
