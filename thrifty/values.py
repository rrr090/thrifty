"""Map win probability for every real round, read from the solved game."""
from __future__ import annotations

import numpy as np
import pandas as pd

from . import solver


def z_of(streak_a, streak_b) -> np.ndarray:
    sa = np.minimum(np.asarray(streak_a), 2)
    sb = np.minimum(np.asarray(streak_b), 2)
    return np.where(sa == 1, 0, np.where(sa >= 2, 1, np.where(sb == 1, 2, 3)))


def map_values(sol: solver.Solution, r: pd.DataFrame) -> np.ndarray:
    """P(team A wins the map) at the start of each round, before the buy."""
    out = np.full(len(r), np.nan)
    a = r["score_A"].to_numpy()
    b = r["score_B"].to_numpy()
    rnd = r["round"].to_numpy()
    z = z_of(r["streak_A"], r["streak_B"])
    # Start of a half has no streak; the round after a pistol always has one.
    bank_a, gear_a = r["bank_A"].to_numpy(), r["gear_A"].to_numpy()
    bank_b, gear_b = r["bank_B"].to_numpy(), r["gear_B"].to_numpy()
    for i in range(len(r)):
        if rnd[i] > 24:
            out[i] = sol.meta["ot"]
            continue
        V, c = sol.node(int(a[i]), int(b[i]))
        if V is None:
            out[i] = c
        else:
            out[i] = solver.interp(V, bank_a[i], gear_a[i], bank_b[i], gear_b[i], int(z[i]))
    return out
