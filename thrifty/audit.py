"""Judge every real buy in top-tier VCT against the solved game.

For each round (2-12, 14-24) and each team:
  * what the team bought, mapped to save / light / force / full,
  * the solved game's equilibrium mix for that exact situation,
  * the map win chance of each buy against how the other team really buys
    (the habits model), and the best one,
  * cost = map win chance given away by the real buy vs the best buy.

Costs assume evenly matched teams (team strength is not in the state).

Run:  uv run python -m thrifty.audit
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from . import habits, solver, states, values
from .winmodel import is_top

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "audit.parquet"
DUMMY = np.zeros((2, 2, 2, 2, 1), dtype=np.float32)


def rebuild_top() -> pd.DataFrame:
    r = pd.read_parquet(ROOT / "data" / "rounds.parquet")
    r = r[is_top(r) == 1]
    o = pd.read_parquet(ROOT / "data" / "outcomes.parquet")
    return states.rebuild(r, o)


def games(sol: solver.Solution, tab, scen, r: pd.DataFrame) -> dict:
    n = len(r)
    Q = np.full((n, 4, 4), np.nan)
    X = np.full((n, 4), np.nan)
    Y = np.full((n, 4), np.nan)
    v = np.full(n, np.nan)
    LA = np.full((n, 4), np.nan)
    LB = np.full((n, 4), np.nan)
    z = values.z_of(r["streak_A"], r["streak_B"])
    pos = np.arange(n)
    for (a, b), idx in r.groupby(["score_A", "score_B"]).indices.items():
        a, b = int(a), int(b)
        if a + b in (0, 12) or a + b >= 24:
            continue
        a_att = 1 if a + b < 12 else 0

        def nxt(aa, bb):
            V, c = sol.node(aa, bb)
            return (DUMMY, float(c), True) if V is None else (V, 0.0, False)

        Vw, cw, uw = nxt(a + 1, b)
        Vl, cl, ul = nxt(a, b + 1)
        sub = r.iloc[idx]
        q, x, y, vv, la, lb = solver.batch_games(
            sub["bank_A"].to_numpy(float), sub["gear_A"].to_numpy(float), sub["bank_B"].to_numpy(float),
            sub["gear_B"].to_numpy(float), z[idx].astype(np.int64), a_att, Vw, cw, uw, Vl, cl, ul, tab, scen,
            sol.delta)
        Q[pos[idx]], X[pos[idx]], Y[pos[idx]], v[pos[idx]], LA[pos[idx]], LB[pos[idx]] = q, x, y, vv, la, lb
    return {"Q": Q, "X": X, "Y": Y, "v": v, "LA": LA, "LB": LB}


def team_frame(r: pd.DataFrame, T: str) -> pd.DataFrame:
    O = "B" if T == "A" else "A"
    att = r["A_attacks"] if T == "A" else 1 - r["A_attacks"]
    return pd.DataFrame({
        "bank": r[f"bank_{T}"], "gear": r[f"gear_{T}"], "opp_bank": r[f"bank_{O}"], "opp_gear": r[f"gear_{O}"],
        "score": r[f"score_{T}"], "opp_score": r[f"score_{O}"], "streak": r[f"streak_{T}"].clip(upper=2),
        "opp_streak": r[f"streak_{O}"].clip(upper=2), "att": att,
        "round_in_half": np.where(r["round"] <= 12, r["round"], r["round"] - 12),
        "half": np.where(r["round"] <= 12, 1, 2)})


def nearest(opts: np.ndarray, L: np.ndarray) -> np.ndarray:
    return np.argmin(np.abs(opts - L[:, None]), axis=1)


def best_index(vals: np.ndarray) -> np.ndarray:
    """Argmax that prefers the cheaper buy when two are within 0.01% (identical loadouts)."""
    top = vals.max(axis=1, keepdims=True)
    return np.argmax(vals >= top - 1e-4, axis=1)


def run(r: pd.DataFrame, sol: solver.Solution, tab, scen, model) -> pd.DataFrame:
    r = r.sort_values(["map_id", "round"]).reset_index(drop=True)
    r["V"] = values.map_values(sol, r)
    g = games(sol, tab, scen, r)
    has = ~np.isnan(g["v"])
    r.loc[has, "V"] = g["v"][has]
    out = r.copy()
    hab = {T: np.full((len(r), 4), np.nan) for T in "AB"}
    for T in "AB":
        tf = team_frame(r[has], T)
        hab[T][has] = habits.predict(model, tf)
    Q = g["Q"]
    # Map win chance of each A buy vs B's real habits, and each B buy vs A's habits (from B's side).
    qa = np.einsum("nij,nj->ni", Q, np.nan_to_num(hab["B"]))
    qb = 1 - np.einsum("ni,nij->nj", np.nan_to_num(hab["A"]), Q)
    for T, q, L, opts, mix_eq, mix_hab in (("A", qa, r["L_A"], g["LA"], g["X"], hab["A"]),
                                           ("B", qb, r["L_B"], g["LB"], g["Y"], hab["B"])):
        ch = np.full(len(r), -1)
        ch[has] = nearest(opts[has], L.to_numpy()[has])
        best = np.full(len(r), -1)
        best[has] = best_index(q[has])
        val_ch = np.where(has, q[np.arange(len(r)), ch.clip(0)], np.nan)
        val_best = np.where(has, q.max(axis=1), np.nan)
        out[f"buy_{T}"] = ch
        out[f"best_{T}"] = best
        out[f"cost_{T}"] = np.where(has, val_best - val_ch, np.nan)
        out[f"eq_{T}"] = list(np.round(mix_eq, 3))
        out[f"pro_{T}"] = list(np.round(mix_hab, 3))
        out[f"opts_{T}"] = list(np.round(opts))
        out[f"q_{T}"] = list(np.round(q, 4))
    # Regret against the equilibrium (the price of a buy if the other team plays perfectly).
    Qy = np.einsum("nij,nj->ni", Q, np.nan_to_num(g["Y"]))
    xQ = np.einsum("ni,nij->nj", np.nan_to_num(g["X"]), Q)
    i = np.arange(len(r))
    out["eqcost_A"] = np.where(has, g["v"] - Qy[i, out["buy_A"].clip(0)], np.nan)
    out["eqcost_B"] = np.where(has, xQ[i, out["buy_B"].clip(0)] - g["v"], np.nan)
    out["audited"] = has
    return out


def main() -> None:
    tab, scen, pistol, pp = solver.inputs()
    sol = solver.load(solver.SOLVED / f"{solver.GRID_NAME}_delta_+0.00")
    r = rebuild_top()
    model = habits.load()
    out = run(r, sol, tab, scen, model)
    out.to_parquet(OUT, index=False)
    a = out[out["audited"]]
    cost = pd.concat([a["cost_A"], a["cost_B"]])
    print(f"{len(a):,} rounds audited ({a['exact_state'].mean():.0%} with exact buys)")
    print(f"mean cost per team-round: {cost.mean() * 100:.3f}%   share of buys that were best: "
          f"{(pd.concat([a['buy_A'] == a['best_A'], a['buy_B'] == a['best_B']])).mean():.1%}")
    per_map = a.groupby("map_id")[["cost_A", "cost_B"]].sum()
    print(f"map win chance given away per team per map: {per_map.stack().mean() * 100:.2f}%")


if __name__ == "__main__":
    main()
