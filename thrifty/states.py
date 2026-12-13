"""Rebuild the economic state (bank, carried gear) of both teams before every real round.

Where VLR published every player's buy, the state is exact:
    gear = loadout value - credits spent,  bank = credits spent + credits left.
Elsewhere only the loadout value L and the credits left R are known, so the
team's total worth W = L + R is exact but the split into bank and gear is not:
gear is estimated from what the team carried out of the previous round (the
average share of a loadout that survives, by outcome and buy tiers, from
transitions.py), capped at the current loadout.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from .transitions import tier

ROOT = Path(__file__).resolve().parent.parent


def keep_rates(outcomes: pd.DataFrame) -> dict:
    """Mean share of loadout kept, for winners and losers, by (own tier, other tier)."""
    w = outcomes.groupby(["t_w", "t_l"])["rho_w"].mean().to_dict()
    l_ = outcomes.groupby(["t_l", "t_w"])["rho_l"].mean().to_dict()
    return {"win": w, "lose": l_}


def rebuild(r: pd.DataFrame, outcomes: pd.DataFrame) -> pd.DataFrame:
    r = r.sort_values(["map_id", "round"]).reset_index(drop=True)
    rates = keep_rates(outcomes)
    prev = r.groupby("map_id").shift(1)
    contiguous = (prev["round"] == r["round"] - 1) & ~r["round"].isin([1, 13]) & (r["round"] <= 24)
    for T, O in (("A", "B"), ("B", "A")):
        won_prev = (prev["a_won"] == 1) if T == "A" else (prev["a_won"] == 0)
        t_self, t_other = tier(prev[f"L_{T}"].fillna(0)), tier(prev[f"L_{O}"].fillna(0))
        rho = np.where(won_prev,
                       [rates["win"].get((a, b), 0.5) for a, b in zip(t_self, t_other)],
                       [rates["lose"].get((a, b), 0.1) for a, b in zip(t_self, t_other)])
        est = np.where(contiguous, rho * prev[f"L_{T}"].fillna(0), 0.0)
        L, R, S = r[f"L_{T}"], r[f"R_{T}"], r[f"S_{T}"]
        exact = S.notna()
        gear = np.where(exact, (L - S).clip(lower=0), np.minimum(est, L))
        gear = np.where(r["round"].isin([1, 13]) | (r["round"] > 24), 0.0, gear)
        r[f"gear_{T}"] = gear
        r[f"bank_{T}"] = np.where(exact, S + r[f"R_players_{T}"].fillna(R), L + R - gear)
    r["exact_state"] = r["S_A"].notna() & r["S_B"].notna()
    return r
