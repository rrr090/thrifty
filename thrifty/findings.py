"""Turn the audit into findings, each checked against what really happened.

A finding is a situation where pros and the solved game disagree often and
expensively. For each one we report how pros buy, what the game recommends,
the map win chance it costs, and a real-data check: among real teams in that
situation, did the ones that bought like the game recommends go on to win more
maps, after controlling for both teams' strength?
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
import statsmodels.api as sm

ROOT = Path(__file__).resolve().parent.parent
BUYS = ["save", "light", "force", "full"]


def team_rows(a: pd.DataFrame) -> pd.DataFrame:
    """Audit rows seen from each team's side."""
    rows = []
    for T, O in (("A", "B"), ("B", "A")):
        rows.append(pd.DataFrame({
            "map_id": a["map_id"], "round": a["round"], "year": a["year"], "tournament": a["tournament"],
            "team": a[f"team_{T}"], "opp": a[f"team_{O}"], "bank": a[f"bank_{T}"], "gear": a[f"gear_{T}"],
            "obank": a[f"bank_{O}"], "ogear": a[f"gear_{O}"], "score": a[f"score_{T}"], "oscore": a[f"score_{O}"],
            "streak": a[f"streak_{T}"], "ostreak": a[f"streak_{O}"],
            "att": a["A_attacks"] if T == "A" else 1 - a["A_attacks"],
            "buy": a[f"buy_{T}"], "best": a[f"best_{T}"], "cost": a[f"cost_{T}"], "eqcost": a[f"eqcost_{T}"],
            "V": a["V"] if T == "A" else 1 - a["V"],
            "won_round": a["a_won"] if T == "A" else 1 - a["a_won"],
            "won_map": a["map_A_won"] if T == "A" else 1 - a["map_A_won"],
        }))
    d = pd.concat(rows, ignore_index=True)
    d["rih"] = np.where(d["round"] <= 12, d["round"], d["round"] - 12)
    d["wealth"] = d["bank"] + d["gear"]
    d["owealth"] = d["obank"] + d["ogear"]
    return d


def strength(d: pd.DataFrame) -> pd.Series:
    """Each team's map win rate in that year without the map in question (shrunk to 50%)."""
    m = d.drop_duplicates(["map_id", "team"])[["map_id", "year", "team", "won_map"]]
    tot = m.groupby(["year", "team"])["won_map"].agg(["sum", "size"])
    m = m.join(tot, on=["year", "team"])
    s = (m["sum"] - m["won_map"] + 2) / (m["size"] - 1 + 4)
    return pd.Series(s.to_numpy(), index=pd.MultiIndex.from_frame(m[["map_id", "team"]]))


def check(d: pd.DataFrame, follow: pd.Series, s: pd.Series) -> dict:
    """Did teams that followed the advice win more maps?

    Logistic regression of the map result on following the advice, controlling
    for the situation (the model's map value before the buy) and both teams'
    strength that year.
    """
    one = d.assign(follow=follow.astype(float))
    one = one.drop_duplicates(["map_id", "team"])  # one decision per team per map
    one = one.assign(s=s.reindex(list(zip(one["map_id"], one["team"]))).to_numpy(),
                     o=s.reindex(list(zip(one["map_id"], one["opp"]))).to_numpy()).dropna()
    g = one.groupby("follow")["won_map"].agg(["size", "mean"])
    out = {"n_follow": int(g.loc[1.0, "size"]) if 1.0 in g.index else 0,
           "n_other": int(g.loc[0.0, "size"]) if 0.0 in g.index else 0,
           "map_win_follow": round(float(g.loc[1.0, "mean"]), 4) if 1.0 in g.index else None,
           "map_win_other": round(float(g.loc[0.0, "mean"]), 4) if 0.0 in g.index else None,
           "model_V_follow": round(float(one.loc[one["follow"] == 1, "V"].mean()), 4),
           "model_V_other": round(float(one.loc[one["follow"] == 0, "V"].mean()), 4)}
    out["excess_follow"] = round(out["map_win_follow"] - out["model_V_follow"], 4) if out["n_follow"] else None
    out["excess_other"] = round(out["map_win_other"] - out["model_V_other"], 4) if out["n_other"] else None
    if out["n_follow"] >= 30 and out["n_other"] >= 30:
        one["lv"] = np.log(one["V"].clip(0.01, 0.99) / (1 - one["V"].clip(0.01, 0.99)))
        X = sm.add_constant(one[["follow", "lv", "s", "o"]].astype(float))
        res = sm.Logit(one["won_map"].astype(float), X).fit(disp=0)
        out.update(logodds=round(float(res.params["follow"]), 3), se=round(float(res.bse["follow"]), 3),
                   p=round(float(res.pvalues["follow"]), 4))
    return out


def situations(d: pd.DataFrame) -> list[dict]:
    """The four big disagreements, defined by plain situation rules."""
    first = d["round"] <= 12
    defs = [
        dict(key="round2", title="Force round 2 after losing the pistol",
             short="Pros save round 2 after a lost pistol. The game says force.",
             mask=(d["rih"] == 2) & (d["streak"] == 1), good=d["buy"] >= 1, check_mask=first),
        dict(key="allin", title="Go all in instead of half-buying after a lost gun round",
             short="With 16-20k after a lost buy, pros half-buy and keep money back. The game says spend it.",
             mask=(d["rih"] >= 4) & (d["streak"] >= 1) & d["wealth"].between(16000, 20000) & (d["owealth"] >= 25000),
             good=d["buy"] >= 2, check_mask=None),
        dict(key="bonus", title="Buy rifles instead of playing the bonus round",
             short="After winning the first two rounds, pros keep their SMGs. The game says buy rifles.",
             mask=(d["rih"] == 3) & (d["streak"] == 0) & (d["score"] - (np.where(d["round"] > 12, 0, 0)) >= 0)
                  & (d["gear"] >= 6000) & d["wealth"].between(20000, 30000),
             good=d["buy"] == 3, check_mask=None),
        dict(key="antieco", title="Do not overspend against an eco",
             short="Rich teams full-buy against broke opponents. The game says a cheaper buy wins nearly as often.",
             mask=(d["wealth"] >= 30000) & (d["owealth"] <= 16000) & (d["rih"] >= 2),
             good=d["buy"] <= 2, check_mask=None),
    ]
    return defs


def summarize(d: pd.DataFrame, s: pd.Series) -> list[dict]:
    n_maps = d["map_id"].nunique()
    out = []
    for f in situations(d):
        m = f["mask"]
        sub = d[m]
        mix_pro = [round(float((sub["buy"] == k).mean()), 4) for k in range(4)]
        mix_best = [round(float((sub["best"] == k).mean()), 4) for k in range(4)]
        cm = m if f["check_mask"] is None else (m & f["check_mask"])
        val = check(d[cm], f["good"][cm], s)
        out.append({"key": f["key"], "title": f["title"], "short": f["short"], "rounds": int(m.sum()),
                    "pro_mix": mix_pro, "best_mix": mix_best,
                    "follow_rate": round(float(f["good"][m].mean()), 4),
                    "mean_cost": round(float(sub["cost"].mean()), 5),
                    "cost_per_100_maps": round(float(sub["cost"].sum() / n_maps * 100), 3),
                    "check": val})
    return out


def leak_matrix(d: pd.DataFrame) -> dict:
    n_maps = d["map_id"].nunique()
    tab = d.pivot_table(index="buy", columns="best", values="cost", aggfunc="sum").reindex(
        index=range(4), columns=range(4)).fillna(0) / n_maps
    cnt = pd.crosstab(d["buy"], d["best"]).reindex(index=range(4), columns=range(4)).fillna(0)
    return {"cost_per_map": np.round(tab.to_numpy(), 5).tolist(), "count": cnt.astype(int).to_numpy().tolist()}


def cost_validation(d: pd.DataFrame) -> dict:
    """Is the audit's cost visible in real results? Regress (map result - model value) on cost gap."""
    a = d.copy()
    opp = a.set_index(["map_id", "round", "team"])["cost"]
    a["ocost"] = opp.reindex(list(zip(a["map_id"], a["round"], a["opp"]))).to_numpy()
    a = a.dropna(subset=["ocost"])
    a["gap"] = a["cost"] - a["ocost"]
    a["res"] = a["won_map"] - a["V"]
    X = sm.add_constant(a[["gap"]])
    res = sm.OLS(a["res"], X).fit(cov_type="cluster", cov_kwds={"groups": a["map_id"]})
    bins = pd.cut(a["gap"], [-1, -0.02, -0.005, 0.005, 0.02, 1])
    tbl = a.groupby(bins, observed=True).agg(n=("res", "size"), gap=("gap", "mean"), res=("res", "mean"))
    return {"slope": round(float(res.params["gap"]), 3), "se": round(float(res.bse["gap"]), 3),
            "bins": [{"gap": round(float(r.gap), 4), "res": round(float(r.res), 4), "n": int(r.n)}
                     for r in tbl.itertuples()]}


def main() -> None:
    a = pd.read_parquet(ROOT / "data" / "audit.parquet")
    a = a[a["audited"]]
    d = team_rows(a)
    s = strength(d)
    res = {
        "rounds_audited": int(len(a)), "team_decisions": int(len(d)), "maps": int(a["map_id"].nunique()),
        "best_rate": round(float((d["buy"] == d["best"]).mean()), 4),
        "cost_per_team_map": round(float(d.groupby(["map_id", "team"])["cost"].sum().mean()), 4),
        "cost_by_year": {int(k): round(float(v), 4) for k, v in
                         d.groupby(["year", "map_id", "team"])["cost"].sum().groupby("year").mean().items()},
        "pro_mix": [round(float((d["buy"] == k).mean()), 4) for k in range(4)],
        "best_mix": [round(float((d["best"] == k).mean()), 4) for k in range(4)],
        "by_round_in_half": [{"rih": int(k), "cost": round(float(g["cost"].mean()), 5),
                              "pro": [round(float((g["buy"] == j).mean()), 4) for j in range(4)],
                              "best": [round(float((g["best"] == j).mean()), 4) for j in range(4)]}
                             for k, g in d.groupby("rih")],
        "leaks": leak_matrix(d),
        "findings": summarize(d, s),
        "cost_validation": cost_validation(d),
    }
    (ROOT / "data" / "findings.json").write_text(json.dumps(res, indent=1))
    for f in res["findings"]:
        print(f["key"], f["rounds"], "follow", f["follow_rate"], "cost/100maps", f["cost_per_100_maps"], f["check"])
    print("cost validation", res["cost_validation"]["slope"], "+-", res["cost_validation"]["se"])
    print("cost per team-map by year", res["cost_by_year"])


if __name__ == "__main__":
    main()
