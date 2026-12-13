"""What a round leaves behind: kills, plant, survivors and the gear each team keeps.

For rounds where VLR published every player's buy in this round and the next
one (2023-2026), the income rules in rules.py let us read off exactly how many
kills each team got, whether the spike went down, and how many losers survived.
Gear kept into the next round is the next loadout minus what was bought.

The solver does not need every round, only a few typical outcomes for each kind
of round. Rounds are grouped into cells by (winner's side, winner's buy tier,
loser's buy tier) and each cell keeps M outcomes picked at evenly spaced
quantiles, so the cell's spread of kills and saved gear is kept.

Run:  uv run python -m thrifty.transitions
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

from . import rules

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "scenarios.npz"
TIERS = np.array([6000.0, 12000.0, 19000.0])  # eco < 6k <= light < 12k <= force < 19k <= full
TIER_NAMES = ["eco", "light", "force", "full"]
M = 12


def tier(L) -> np.ndarray:
    return np.searchsorted(TIERS, np.asarray(L, dtype=float), side="right")


def outcomes(r: pd.DataFrame) -> pd.DataFrame:
    """One row per round with both teams' buys known now and next round."""
    r = r.sort_values(["map_id", "round"])
    nx = r.groupby("map_id").shift(-1)
    ok = (nx["round"] == r["round"] + 1) & (r["round"] != 12) & (r["round"] < 24)
    for c in ("S_A", "S_B"):
        ok &= r[c].notna() & nx[c].notna()
    r, nx = r[ok], nx[ok]
    rows = []
    for w, l in (("A", "B"), ("B", "A")):
        won = (r["a_won"] == 1) if w == "A" else (r["a_won"] == 0)
        a, b = r[won], nx[won]
        w_att = (a["A_attacks"] == 1) if w == "A" else (a["A_attacks"] == 0)
        inc_w = b[f"S_{w}"] + b[f"R_players_{w}"] - a[f"R_players_{w}"]
        inc_l = b[f"S_{l}"] + b[f"R_players_{l}"] - a[f"R_players_{l}"]
        rows.append(pd.DataFrame({
            "map_id": a["map_id"], "round": a["round"], "year": a["year"],
            "w_att": w_att.astype(int).to_numpy(), "method": a["method"],
            "L_w": a[f"L_{w}"], "L_l": a[f"L_{l}"],
            "inc_w": inc_w, "inc_l": inc_l, "streak_l": a[f"streak_{l}"],
            "C_w": (b[f"L_{w}"] - b[f"S_{w}"]).clip(lower=0), "C_l": (b[f"L_{l}"] - b[f"S_{l}"]).clip(lower=0),
        }))
    d = pd.concat(rows, ignore_index=True)

    # Winner: income = 15000 + 200*kills (+1500 if the winner attacked and planted).
    x = d["inc_w"] - rules.PLAYERS * rules.WIN
    planted_w = (d["w_att"] == 1) & (x % 200 == 100)
    d["k_w"] = (x - 1500 * planted_w) / 200
    # Loser: find the (survivors, kills, plant) that reproduces the income exactly.
    bonus = d["streak_l"].clip(upper=2).map(lambda s: rules.LOSS[s]).to_numpy()
    inc_l = d["inc_l"].to_numpy()
    k_w = d["k_w"].to_numpy()
    can_plant = d["w_att"].to_numpy() == 0
    s_out = np.full(len(d), -1)
    k_out = np.full(len(d), -1)
    p_out = np.zeros(len(d), dtype=int)
    for s in range(6):
        for p in (0, 1):
            rest = inc_l - s * rules.SURVIVOR - (5 - s) * bonus - 1500 * p * can_plant
            k = rest / 200
            good = (k == np.round(k)) & (k >= 0) & (k <= 6) & (s_out < 0) & ((p == 0) | can_plant)
            # Prefer the reading where the loser's deaths match the winner's kills.
            good &= (np.abs((5 - s) - k_w) <= 1) | (s == 0)
            s_out[good], k_out[good], p_out[good] = s, k[good].astype(int), p
    d["s_l"], d["k_l"], d["p_l"] = s_out, k_out, p_out
    d["planted"] = np.where(d["w_att"] == 1, planted_w.astype(int), d["p_l"])
    good = (d["k_w"] == d["k_w"].round()) & d["k_w"].between(0, 6) & (d["s_l"] >= 0)
    d = d[good].copy()
    d["k_w"] = d["k_w"].astype(int)
    d["rho_w"] = (d["C_w"] / d["L_w"].clip(lower=500)).clip(upper=4.0)
    d["rho_l"] = (d["C_l"] / d["L_l"].clip(lower=500)).clip(upper=2.0)
    d["t_w"], d["t_l"] = tier(d["L_w"]), tier(d["L_l"])
    return d


FIELDS = ["k_w", "k_l", "planted", "s_l", "rho_w", "rho_l"]


def pick(g: pd.DataFrame, m: int = M) -> np.ndarray:
    """m typical outcomes: sort the cell's rounds, cut into m equal slices, average each slice.

    Income and kept gear are linear in every field, so slice means keep the
    cell's average next-round bank and gear exactly, while the m slices keep
    its spread (a clean 5-0 win vs a costly trade, a save vs a full wipe).
    """
    g = g.sort_values(["k_l", "s_l", "planted", "rho_w", "rho_l", "k_w"])
    parts = np.array_split(np.arange(len(g)), m)
    vals = g[FIELDS].to_numpy(dtype=np.float64)
    return np.stack([vals[p].mean(axis=0) for p in parts])


def build(d: pd.DataFrame) -> tuple[np.ndarray, np.ndarray, dict]:
    """scen[w_att, t_w, t_l, m, field] for normal rounds; pistol[w_att, m, field]."""
    normal = d[d["round"] != 13]
    pist = d[d["round"].isin([1, 13])]
    normal = d[~d["round"].isin([1, 13])]
    scen = np.zeros((2, 4, 4, M, len(FIELDS)))
    counts = np.zeros((2, 4, 4), dtype=int)
    for wa in (0, 1):
        for tw in range(4):
            for tl in range(4):
                g = normal[(normal["w_att"] == wa) & (normal["t_w"] == tw) & (normal["t_l"] == tl)]
                counts[wa, tw, tl] = len(g)
                if len(g) < 40:  # thin cell: borrow from neighbours of the same winner tier
                    g = normal[(normal["t_w"] == tw) & (np.abs(normal["t_l"] - tl) <= 1)]
                if len(g) < 40:
                    g = normal[normal["t_w"] == tw]
                scen[wa, tw, tl] = pick(g)
    pistol = np.stack([pick(pist[pist["w_att"] == wa]) for wa in (0, 1)])
    info = {"rounds_read": int(len(d)), "cells": counts.tolist(), "pistol_rounds": int(len(pist))}
    return scen, pistol, info


def main() -> None:
    r = pd.read_parquet(ROOT / "data" / "rounds.parquet")
    d = outcomes(r)
    print(f"{len(d):,} rounds decoded")
    print(d.groupby(["t_w", "t_l"])[["k_w", "k_l", "s_l", "rho_w", "rho_l"]].mean().round(2))
    print("planted share by winner side:", d.groupby("w_att")["planted"].mean().round(3).to_dict())
    scen, pistol, info = build(d)
    np.savez_compressed(OUT, scen=scen, pistol=pistol, tiers=TIERS)
    d.to_parquet(ROOT / "data" / "outcomes.parquet", index=False)
    (ROOT / "data" / "scenarios.json").write_text(json.dumps(info))
    print("cells (winner attacks):\n", np.array(info["cells"])[1])
    print("cells (winner defends):\n", np.array(info["cells"])[0])


if __name__ == "__main__":
    main()
