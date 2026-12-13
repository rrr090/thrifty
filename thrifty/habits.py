"""How pros actually buy: a model of P(buy | situation) learned from VCT rounds.

Each real buy is mapped to the nearest of the four solver buys (save, light,
force, full) for that team's bank and gear. A LightGBM classifier then learns
the choice from the situation. The model plays "the pro meta" in simulations,
and the audit uses it as the realistic opponent.
"""
from __future__ import annotations

from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd

from . import solver

ROOT = Path(__file__).resolve().parent.parent
MODEL = ROOT / "data" / "habits.txt"
FEATURES = ["bank", "gear", "opp_bank", "opp_gear", "score", "opp_score", "streak", "opp_streak", "att",
            "round_in_half", "half"]


def options(bank, gear, att):
    """Loadout each of the four buys would give (arrays broadcast)."""
    bank = np.asarray(bank, dtype=float)[..., None]
    gear = np.asarray(gear, dtype=float)[..., None]
    targets = solver.TARGETS[np.asarray(att, dtype=int)]
    return np.maximum(gear, np.minimum(gear + bank, targets))


def chosen(bank, gear, att, L) -> np.ndarray:
    """Index of the buy whose loadout is closest to the real one (ties -> the cheaper buy)."""
    opts = options(bank, gear, att)
    return np.argmin(np.abs(opts - np.asarray(L, dtype=float)[..., None]), axis=-1)


def team_rows(r: pd.DataFrame) -> pd.DataFrame:
    """Two rows per round (one per team) with the situation from that team's side."""
    x = r[~r["round"].isin([1, 13]) & (r["round"] <= 24)]
    out = []
    for T, O in (("A", "B"), ("B", "A")):
        att = x["A_attacks"] if T == "A" else 1 - x["A_attacks"]
        d = pd.DataFrame({
            "map_id": x["map_id"], "round": x["round"], "team": x[f"team_{T}"], "year": x["year"],
            "tournament": x["tournament"], "side": T,
            "bank": x[f"bank_{T}"], "gear": x[f"gear_{T}"], "opp_bank": x[f"bank_{O}"], "opp_gear": x[f"gear_{O}"],
            "score": x[f"score_{T}"], "opp_score": x[f"score_{O}"],
            "streak": x[f"streak_{T}"].clip(upper=2), "opp_streak": x[f"streak_{O}"].clip(upper=2),
            "att": att, "round_in_half": np.where(x["round"] <= 12, x["round"], x["round"] - 12),
            "half": np.where(x["round"] <= 12, 1, 2), "L": x[f"L_{T}"], "exact": x["exact_state"],
        })
        d["action"] = chosen(d["bank"], d["gear"], d["att"], d["L"])
        out.append(d)
    return pd.concat(out, ignore_index=True)


PARAMS = dict(objective="multiclass", num_class=4, learning_rate=0.05, num_leaves=31, min_data_in_leaf=50,
              lambda_l2=5.0, verbose=-1, seed=3)


def fit(rows: pd.DataFrame) -> lgb.Booster:
    return lgb.train(PARAMS, lgb.Dataset(rows[FEATURES].to_numpy(float), rows["action"].to_numpy()), 300)


def predict(model: lgb.Booster, rows: pd.DataFrame) -> np.ndarray:
    """P(each buy), with buys that give the same loadout merged onto the cheapest one."""
    p = model.predict(rows[FEATURES].to_numpy(float))
    opts = options(rows["bank"].to_numpy(), rows["gear"].to_numpy(), rows["att"].to_numpy())
    for k in range(3, 0, -1):
        same = opts[:, k] == opts[:, k - 1]
        p[same, k - 1] += p[same, k]
        p[same, k] = 0.0
    return p / p.sum(axis=1, keepdims=True)


def load() -> lgb.Booster:
    return lgb.Booster(model_file=str(MODEL))


def main() -> None:
    """Fit on 2021-2025, report 2026, then refit on everything and save."""
    from sklearn.metrics import log_loss
    from . import audit
    rows = team_rows(audit.rebuild_top())
    tr, te = rows[rows["year"] <= 2025], rows[rows["year"] == 2026]
    p = predict(fit(tr), te)
    print(f"habits 2026: log loss {log_loss(te['action'], p, labels=[0, 1, 2, 3]):.4f}, "
          f"accuracy {(p.argmax(1) == te['action']).mean():.3f}")
    fit(rows).save_model(str(MODEL))


if __name__ == "__main__":
    main()
