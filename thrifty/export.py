"""Write everything the website needs into web/public/data.

  model.json            grid, buy targets, rules, round win table, outcome scenarios, strengths
  adv/<s>/t<NN>.bin     solved map values (uint16) for every score with NN rounds played
  summary.json          headline numbers, findings, validation, experiments
  teams.json            team report cards
  events.json           tournaments and their maps (index for the match browser)
  maps/<event>.json     round-by-round economy, buys, verdicts and win chance for each map

Run:  uv run python -m thrifty.export
"""
from __future__ import annotations

import json
import re
import shutil
from pathlib import Path

import numpy as np
import pandas as pd

from . import audit, findings, habits, rules, solver, transitions, winmodel

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web" / "public" / "data"
STRENGTHS = [(-0.16, "Underdog", 0.35), (0.0, "Even", 0.5), (0.16, "Favourite", 0.65)]


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def dump(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")


def model_files() -> dict:
    tab, scen, pistol, pp = solver.inputs()
    out = {"grid": {"DB": solver.DB, "DC": solver.DC, "NB": solver.NB, "NC": solver.NC, "NZ": solver.NZ},
           "targets": solver.TARGETS.tolist(), "buys": solver.ACTIONS,
           "pistol": {"L": solver.PISTOL_L, "R": solver.PISTOL_R, "p_att": pp},
           "rules": {"win": rules.WIN, "loss": list(rules.LOSS), "survivor": rules.SURVIVOR, "kill": rules.KILL,
                     "plant": rules.PLANT, "cap": rules.CAP, "soft_start": rules.SOFT_CAP_START,
                     "soft_k": rules.SOFT_CAP_K},
           "tiers": transitions.TIERS.tolist(),
           "win": {"step": winmodel.STEP, "max": winmodel.LMAX, "n": int(tab.shape[0]),
                   "p": np.round(tab, 5).ravel().tolist()},
           "scen": np.round(scen, 4).tolist(), "pistol_scen": np.round(pistol, 4).tolist(), "strengths": []}
    for i, (delta, label, pre) in enumerate(STRENGTHS):
        sol = solver.load(solver.SOLVED / f"{solver.GRID_NAME}_delta_{delta:+.2f}")
        d = WEB / "adv" / str(i)
        d.mkdir(parents=True, exist_ok=True)
        for t in list(range(1, 12)) + list(range(13, 24)):
            parts = []
            for a in range(max(0, t - 12), min(12, t) + 1):
                parts.append(np.round(sol.values[(a, t - a)].astype(np.float64) * 65535).astype("<u2").ravel())
            (d / f"t{t:02d}.bin").write_bytes(np.concatenate(parts).tobytes())
        out["strengths"].append({"delta": delta, "label": label, "pre_map": round(sol.meta["map_value"], 4),
                                 "ot": sol.meta["ot"], "pistols": sol.meta["pistols"]})
    dump(WEB / "model.json", out)
    return out


def team_cards(d: pd.DataFrame, s_rows: pd.DataFrame) -> list[dict]:
    """Report cards for teams with at least 20 audited maps in 2023-2026 top tier."""
    d = d[d["year"] >= 2023]
    per_map = d.groupby(["team", "map_id"]).agg(cost=("cost", "sum"), year=("year", "first"),
                                                won=("won_map", "first"))
    league = per_map["cost"].mean()
    cards = []
    for team, g in d.groupby("team"):
        pm = per_map.loc[team]
        if len(pm) < 20:
            continue
        r2 = g[(g["rih"] == 2) & (g["streak"] == 1)]
        bonus = g[(g["rih"] == 3) & (g["streak"] == 0) & (g["gear"] >= 6000) & g["wealth"].between(20000, 30000)]
        worst = g.sort_values("cost", ascending=False).head(5)
        cards.append({
            "team": team, "slug": slug(team), "maps": int(len(pm)), "rounds": int(len(g)),
            "map_win": round(float(pm["won"].mean()), 4),
            "cost_per_map": round(float(pm["cost"].mean()), 4),
            "vs_league": round(float(pm["cost"].mean() - league), 4),
            "best_rate": round(float((g["buy"] == g["best"]).mean()), 4),
            "by_year": {int(y): round(float(v), 4) for y, v in pm.groupby("year")["cost"].mean().items()},
            "mix": [round(float((g["buy"] == k).mean()), 4) for k in range(4)],
            "round2_force": round(float((r2["buy"] >= 1).mean()), 4) if len(r2) else None,
            "round2_n": int(len(r2)),
            "bonus_rifles": round(float((bonus["buy"] == 3).mean()), 4) if len(bonus) else None,
            "worst": [{"map_id": int(w.map_id), "round": int(w.round), "cost": round(float(w.cost), 4),
                       "buy": int(w.buy), "best": int(w.best), "opp": w.opp} for w in worst.itertuples()],
        })
    cards.sort(key=lambda c: c["cost_per_map"])
    for i, c in enumerate(cards):
        c["rank"] = i + 1
    return cards


def map_files(a: pd.DataFrame, r_all: pd.DataFrame) -> list[dict]:
    """One JSON per event with every audited map, round by round."""
    keep = a.copy()
    keep["event"] = keep["tournament"].map(slug)
    names = pd.read_parquet(ROOT / "data" / "rounds.parquet", columns=["map_id"]).drop_duplicates()
    events = []
    for (year, tour), g in keep.groupby(["year", "tournament"], sort=False):
        maps = []
        for mid, m in g.groupby("map_id", sort=False):
            m = m.sort_values("round")
            f = m.iloc[0]
            rounds = []
            for x in m.itertuples():
                row = {"r": int(x.round), "a": int(x.score_A), "b": int(x.score_B), "att": int(x.A_attacks),
                       "w": int(x.a_won), "how": x.method, "V": round(float(x.V), 4),
                       "LA": int(x.L_A), "LB": int(x.L_B), "bA": int(round(x.bank_A)), "bB": int(round(x.bank_B)),
                       "gA": int(round(x.gear_A)), "gB": int(round(x.gear_B)), "ex": int(bool(x.exact_state))}
                if x.audited:
                    row.update({"buyA": int(x.buy_A), "buyB": int(x.buy_B), "bestA": int(x.best_A),
                                "bestB": int(x.best_B), "cA": round(float(x.cost_A), 4),
                                "cB": round(float(x.cost_B), 4), "qA": [round(float(v), 4) for v in x.q_A],
                                "qB": [round(float(v), 4) for v in x.q_B], "eA": [round(float(v), 2) for v in x.eq_A],
                                "eB": [round(float(v), 2) for v in x.eq_B], "oA": [int(v) for v in x.opts_A],
                                "oB": [int(v) for v in x.opts_B]})
                rounds.append(row)
            fa = int(m["a_won"].sum())
            maps.append({"id": int(mid), "A": f["team_A"], "B": f["team_B"], "map": f["map"], "stage": f["stage"],
                         "match_type": f["match_type"], "match": f["match"], "score": [fa, int(len(m) - fa)],
                         "costA": round(float(m["cost_A"].sum()), 4), "costB": round(float(m["cost_B"].sum()), 4),
                         "rounds": rounds})
        ev = f"{year}-{slug(tour)}"
        dump(WEB / "maps" / f"{ev}.json", {"event": tour, "year": int(year), "maps": maps})
        events.append({"slug": ev, "name": tour, "year": int(year), "maps": len(maps),
                       "list": [{"id": mp["id"], "A": mp["A"], "B": mp["B"], "map": mp["map"],
                                 "score": mp["score"], "stage": mp["stage"], "match_type": mp["match_type"],
                                 "cost": round(mp["costA"] + mp["costB"], 4)} for mp in maps]})
    events.sort(key=lambda e: (-e["year"], e["name"]))
    return events


def strength_shift(r: pd.DataFrame, tab, scen) -> dict:
    """How the recommended buys change for underdogs and favourites, on real states."""
    x = r[r["audited"]].sample(min(20000, int(r["audited"].sum())), random_state=0)
    out = {}
    for delta, label, _ in STRENGTHS:
        sol = solver.load(solver.SOLVED / f"{solver.GRID_NAME}_delta_{delta:+.2f}")
        g = audit.games(sol, tab, scen, x)
        X = g["X"][~np.isnan(g["v"])]
        out[label] = [round(float(v), 4) for v in X.mean(axis=0)]
    return out


def main() -> None:
    if WEB.exists():
        shutil.rmtree(WEB)
    WEB.mkdir(parents=True)
    model_files()
    tab, scen, pistol, pp = solver.inputs()
    a = pd.read_parquet(ROOT / "data" / "audit.parquet")
    d = findings.team_rows(a[a["audited"]])
    cards = team_cards(d, d)
    dump(WEB / "teams.json", cards)
    events = map_files(a, a)
    dump(WEB / "events.json", events)
    summary = json.loads((ROOT / "data" / "findings.json").read_text())
    summary["winmodel"] = json.loads((ROOT / "data" / "winmodel_report.json").read_text())
    summary["scenarios"] = json.loads((ROOT / "data" / "scenarios.json").read_text())
    exp = ROOT / "data" / "experiments.json"
    summary["experiments"] = json.loads(exp.read_text()) if exp.exists() else None
    summary["strength_mix"] = strength_shift(a, tab, scen)
    summary["validation"] = json.loads((ROOT / "data" / "validation.json").read_text()) \
        if (ROOT / "data" / "validation.json").exists() else None
    allr = pd.read_parquet(ROOT / "data" / "rounds.parquet", columns=["map_id", "exact_state"] if False else ["map_id", "year", "S_A", "S_B"])
    late = allr[allr["year"] >= 2023]
    summary["counts"] = {"rounds_all": int(len(allr)), "maps_all": int(allr["map_id"].nunique()),
                         "exact_share_2023": round(float((late["S_A"].notna() & late["S_B"].notna()).mean()), 3),
                         "teams": len(cards), "events": len(events)}
    dump(WEB / "summary.json", summary)
    size = sum(p.stat().st_size for p in WEB.rglob("*") if p.is_file())
    print(f"wrote {WEB} ({size / 1e6:.1f} MB), {len(cards)} teams, {len(events)} events")


if __name__ == "__main__":
    main()
