"""Round win model: chance the attackers win a round, given both teams' loadout values.

The solver needs one smooth function P(attack wins | L_att, L_def). It is learned
from every non-pistol round (2021-2026) with LightGBM under monotone constraints
(more attacker gear never lowers the attack chance, more defender gear never
raises it), then frozen into a lookup table on a 250-credit grid that the solver
and the website both read with bilinear interpolation.

Run:  uv run python -m thrifty.winmodel        (fit, test on 2026, write the table)
"""
from __future__ import annotations

import json
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, log_loss

ROOT = Path(__file__).resolve().parent.parent
TABLE = ROOT / "data" / "winmodel.npz"
STEP = 250.0
LMAX = 32000.0
GRID = np.arange(0.0, LMAX + STEP, STEP)

PARAMS = dict(objective="binary", learning_rate=0.05, num_leaves=15, min_data_in_leaf=400,
              monotone_constraints=[1, -1, 0], monotone_constraints_method="advanced",
              lambda_l2=10.0, verbose=-1, seed=7)
ROUNDS = 400


def is_top(r: pd.DataFrame) -> np.ndarray:
    """Top tier: franchised VCT (2023 on), Masters, Champions and Last Chance events.

    2021-22 rows are mostly Challengers, where ecos convert less often than in
    top-tier play, so the model learns a tier offset and the solver uses top tier.
    """
    t = r["tournament"]
    return ((r["year"] >= 2023) | t.str.contains("Masters") | t.str.startswith("Valorant Champions")
            | t.str.contains("Last Chance")).to_numpy().astype(int)


def frame(r: pd.DataFrame) -> pd.DataFrame:
    """Rounds 2-12 and 14-24 from the attackers' point of view."""
    x = r[~r["round"].isin([1, 13]) & (r["round"] <= 24)]
    att = x["A_attacks"].to_numpy() == 1
    return pd.DataFrame({
        "year": x["year"].to_numpy(),
        "top": is_top(x),
        "L_att": np.where(att, x["L_A"], x["L_B"]).clip(0, LMAX),
        "L_def": np.where(att, x["L_B"], x["L_A"]).clip(0, LMAX),
        "y": np.where(att, x["a_won"], 1 - x["a_won"]),
    })


def fit(d: pd.DataFrame) -> lgb.Booster:
    ds = lgb.Dataset(d[["L_att", "L_def", "top"]].to_numpy(), d["y"].to_numpy())
    return lgb.train(PARAMS, ds, ROUNDS)


def table(model: lgb.Booster, top: int = 1) -> np.ndarray:
    a, b = np.meshgrid(GRID, GRID, indexing="ij")
    p = model.predict(np.column_stack([a.ravel(), b.ravel(), np.full(a.size, top)])).reshape(a.shape)
    return p.astype(np.float32)


def lookup(tab: np.ndarray, l_att, l_def):
    """Bilinear read of the table; works on scalars and arrays."""
    fa = np.clip(np.asarray(l_att, dtype=float), 0, LMAX) / STEP
    fd = np.clip(np.asarray(l_def, dtype=float), 0, LMAX) / STEP
    i = np.minimum(fa.astype(int), len(GRID) - 2)
    j = np.minimum(fd.astype(int), len(GRID) - 2)
    u, v = fa - i, fd - j
    return ((1 - u) * (1 - v) * tab[i, j] + u * (1 - v) * tab[i + 1, j]
            + (1 - u) * v * tab[i, j + 1] + u * v * tab[i + 1, j + 1])


def load() -> np.ndarray:
    return np.load(TABLE)["p"]


def evaluate(r: pd.DataFrame) -> dict:
    d = frame(r)
    train, test = d[d["year"] <= 2025], d[d["year"] == 2026]
    m = fit(train)
    tab = table(m)
    out = {"train_rounds": int(len(train)), "test_rounds": int(len(test))}
    y = test["y"].to_numpy()
    preds = {
        "base_rate": np.full(len(test), train["y"].mean()),
        "logistic": LogisticRegression().fit(train[["L_att", "L_def"]] / 1000, train["y"])
                                        .predict_proba(test[["L_att", "L_def"]] / 1000)[:, 1],
        "thrifty": m.predict(test[["L_att", "L_def", "top"]].to_numpy()),
    }
    for k, p in preds.items():
        out[k] = {"log_loss": round(float(log_loss(y, p)), 4), "brier": round(float(brier_score_loss(y, p)), 4),
                  "accuracy": round(float(((p > 0.5) == y).mean()), 4)}
    # Calibration on the held-out year: ten equal-count bins.
    p = preds["thrifty"]
    q = pd.qcut(p, 10, duplicates="drop")
    cal = pd.DataFrame({"p": p, "y": y}).groupby(q, observed=True).agg(pred=("p", "mean"), real=("y", "mean"),
                                                                       n=("y", "size"))
    out["calibration"] = [{k: round(float(v), 4) for k, v in row.items()} for _, row in cal.iterrows()]
    return out


def main() -> None:
    r = pd.read_parquet(ROOT / "data" / "rounds.parquet")
    report = evaluate(r)
    print(json.dumps({k: v for k, v in report.items() if k != "calibration"}, indent=1))
    for c in report["calibration"]:
        print(f"  predicted {c['pred']:.3f}  real {c['real']:.3f}  n={int(c['n'])}")
    m = fit(frame(r))
    tab = table(m)
    np.savez_compressed(TABLE, p=tab, p_low=table(m, 0), step=STEP, lmax=LMAX)
    (ROOT / "data" / "winmodel_report.json").write_text(json.dumps(report, indent=1))
    pist = r[r["round"].isin([1, 13])]
    pist = pist[is_top(pist) == 1]
    att_won = np.where(pist["A_attacks"] == 1, pist["a_won"], 1 - pist["a_won"])
    (ROOT / "data" / "pistol.json").write_text(json.dumps({"p_att": float(att_won.mean()), "n": int(len(pist))}))
    print("pistol attack win rate (top tier):", round(float(att_won.mean()), 4), "n =", len(pist))
    print("table", tab.shape, "full v full:", round(float(lookup(tab, 22500, 22500)), 3),
          "eco att v full def:", round(float(lookup(tab, 3000, 22500)), 3))


if __name__ == "__main__":
    main()
