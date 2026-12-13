"""Build one clean table of every pro Valorant round in the Kaggle VCT dataset.

One row per round of a map. "A" is always the team that attacked in the first
half, "B" the team that defended. For each team the row holds the loadout value
(gear + abilities on the five players when the round starts), the credits left
after the buy, and, where VLR published player loadouts (2023 on, partial), the
credits actually spent this round.

Run:  uv run python -m thrifty.data
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
KAGGLE = ROOT / "data" / "kaggle"
OUT = ROOT / "data" / "rounds.parquet"
YEARS = range(2021, 2027)
MAP_KEY = ["tournament", "stage", "match_type", "match", "map"]

RIFLES = {"Vandal", "Phantom", "Guardian", "Bulldog", "Ares", "Odin"}
SNIPERS = {"Operator", "Outlaw", "Marshal"}
SMGS = {"Stinger", "Spectre", "Bucky", "Judge"}


def _num(s: pd.Series) -> np.ndarray:
    """VLR writes 8.8k in early years and 8800.0 later."""
    s = s.astype(str).str.strip()
    k = s.str.endswith("k")
    v = pd.to_numeric(s.str.rstrip("k"), errors="coerce")
    return np.where(k, v * 1000, v)


def _read(year: int, name: str) -> pd.DataFrame | None:
    path = KAGGLE / f"vct_{year}" / "matches" / f"{name}.csv"
    if not path.exists():
        return None
    df = pd.read_csv(path, low_memory=False)
    df = df.rename(columns={"Tournament": "tournament", "Stage": "stage", "Match Type": "match_type",
                            "Match Name": "match", "Match": "match", "Map": "map",
                            "Round Number": "round", "Round": "round"})
    df["year"] = year
    return df


def load_eco() -> pd.DataFrame:
    frames = [_read(y, "eco_rounds") for y in YEARS]
    e = pd.concat([f for f in frames if f is not None], ignore_index=True)
    e["L"] = _num(e["Loadout Value"])
    e["R"] = _num(e["Remaining Credits"])
    e["win"] = (e["Outcome"] == "Win").astype(int)
    e = e.rename(columns={"Team": "team", "Type": "vlr_type"})
    return e[["year", *MAP_KEY, "round", "team", "L", "R", "win", "vlr_type"]]


def fix_names(r: pd.DataFrame) -> pd.DataFrame:
    """Use the team names from the match title ("NRG vs LOUD").

    The source tables sometimes carry a wrong full name (NRG appears as
    "Mega Minors" in 227 maps). When one team's name is not in the title and
    the other is, the odd one out gets the title's remaining name. Applied to
    the finished table, so joins between source tables are untouched.
    """
    pair = r["match"].str.split(" vs ", n=1, expand=True)
    t1, t2 = pair[0], pair[1]
    in_a = (r["team_A"] == t1) | (r["team_A"] == t2)
    in_b = (r["team_B"] == t1) | (r["team_B"] == t2)
    other_of_b = np.where(r["team_B"] == t1, t2, t1)
    other_of_a = np.where(r["team_A"] == t1, t2, t1)
    r = r.copy()
    r["team_A"] = np.where(~in_a & in_b, other_of_b, r["team_A"])
    r["team_B"] = np.where(~in_b & in_a, other_of_a, r["team_B"])
    return r


def load_methods() -> pd.DataFrame:
    frames = [_read(y, "win_loss_methods_round_number") for y in YEARS]
    w = pd.concat([f for f in frames if f is not None], ignore_index=True)
    w = w[w["Outcome"] == "Win"].rename(columns={"Team": "winner", "Method": "method"})
    # Map onto the four ways a round ends.
    w["method"] = w["method"].map({"Elimination": "elim", "Detonated": "boom", "Defused": "defuse",
                                   "Time Expiry (No Plant)": "time"}).fillna("other")
    w = w.drop_duplicates([*MAP_KEY, "round"], keep=False)
    return w[[*MAP_KEY, "round", "winner", "method"]]


def load_players() -> pd.DataFrame:
    frames = [_read(y, "player_loadouts") for y in YEARS]
    p = pd.concat([f for f in frames if f is not None], ignore_index=True)
    p = p.rename(columns={"Team": "team", "Player": "player", "Side": "side", "Weapon": "weapon",
                          "Armor": "armor", "Credits Spent": "spent", "Credits Remaining": "left"})
    p["rifle"] = p["weapon"].isin(RIFLES).astype(int)
    p["sniper"] = p["weapon"].isin(SNIPERS).astype(int)
    p["smg"] = p["weapon"].isin(SMGS).astype(int)
    p["heavy"] = (p["armor"] == "Heavy armor").astype(int)
    g = p.groupby([*MAP_KEY, "round", "team"], sort=False)
    t = g.agg(S=("spent", "sum"), R_players=("left", "sum"), n=("player", "size"), side=("side", "first"),
              rifles=("rifle", "sum"), snipers=("sniper", "sum"), smgs=("smg", "sum"), heavy=("heavy", "sum"),
              max_left=("left", "max"))
    t = t[t["n"] == 5].drop(columns="n").reset_index()
    return t


def build(verbose: bool = True) -> pd.DataFrame:
    e = load_eco()
    # Keep rounds with exactly two team rows, one winner, and maps with unique keys.
    cnt = e.groupby([*MAP_KEY, "round"])["team"].transform("size")
    e = e[cnt == 2]
    wins = e.groupby([*MAP_KEY, "round"])["win"].transform("sum")
    e = e[wins == 1]
    teams_per_map = e.groupby(MAP_KEY)["team"].transform("nunique")
    e = e[teams_per_map == 2]

    pl = load_players()
    e = e.merge(pl, on=[*MAP_KEY, "round", "team"], how="left")
    meth = load_methods()

    # Which team attacked in the first half?  Vote with every clue we have.
    votes = []
    side = e.dropna(subset=["side"])
    side = side[side["round"] <= 12]
    votes.append(side.assign(att=np.where(side["side"] == "Attack", side["team"], None))
                 .dropna(subset=["att"])[[*MAP_KEY, "att"]].assign(w=10))
    m = meth[meth["round"] <= 12]
    m_att = m[m["method"] == "boom"].assign(att=lambda d: d["winner"])
    votes.append(m_att[[*MAP_KEY, "att"]].assign(w=1))
    # defuse / time: the winner defended, so the other team attacked.
    other = e[["team", *MAP_KEY]].drop_duplicates()
    m_def = m[m["method"].isin(["defuse", "time"])].merge(other, on=MAP_KEY)
    m_def = m_def[m_def["team"] != m_def["winner"]].rename(columns={"team": "att"})
    votes.append(m_def[[*MAP_KEY, "att"]].assign(w=1))
    v = pd.concat(votes).groupby([*MAP_KEY, "att"])["w"].sum().reset_index()
    tot = v.groupby(MAP_KEY)["w"].transform("sum")
    v["share"] = v["w"] / tot
    v = v.sort_values("w", ascending=False).drop_duplicates(MAP_KEY)
    v = v[v["share"] >= 0.8][[*MAP_KEY, "att"]]

    e = e.merge(v, on=MAP_KEY, how="inner")
    e["isA"] = (e["team"] == e["att"]).astype(int)
    a = e[e["isA"] == 1].drop(columns=["isA", "att"])
    b = e[e["isA"] == 0].drop(columns=["isA", "att", "year"])
    cols = ["team", "L", "R", "win", "vlr_type", "S", "R_players", "side", "rifles", "snipers", "smgs",
            "heavy", "max_left"]
    r = a.rename(columns={c: c + "_A" for c in cols}).merge(
        b.rename(columns={c: c + "_B" for c in cols}), on=[*MAP_KEY, "round"])
    r = r.merge(meth.drop(columns="winner"), on=[*MAP_KEY, "round"], how="left")
    r["method"] = r["method"].fillna("unknown")
    r = r.rename(columns={"win_A": "a_won"}).drop(columns="win_B")

    # Keep maps whose rounds run 1..N with no gaps and someone reaches 13.
    r = r.sort_values([*MAP_KEY, "round"]).reset_index(drop=True)
    g = r.groupby(MAP_KEY, sort=False)
    n = g["round"].transform("size")
    mx = g["round"].transform("max")
    mn = g["round"].transform("min")
    r = r[(n == mx) & (mn == 1) & (mx >= 13)].copy()
    g = r.groupby(MAP_KEY, sort=False)
    r["score_A"] = g["a_won"].cumsum() - r["a_won"]
    r["score_B"] = (r["round"] - 1) - r["score_A"]
    fin_a = g["a_won"].transform("sum")
    fin_b = r.groupby(MAP_KEY, sort=False)["round"].transform("max") - fin_a
    ok = (np.maximum(fin_a, fin_b) >= 13) & ((np.abs(fin_a - fin_b) >= 2) | ((fin_a == 13) ^ (fin_b == 13)))
    r = r[ok].copy()
    # No round may start after the map was already decided (some VLR pages list extra rounds).
    sa = r.groupby(MAP_KEY, sort=False)["a_won"].cumsum() - r["a_won"]
    sb = (r["round"] - 1) - sa
    decided = ((r["round"] <= 24) & (np.maximum(sa, sb) >= 13)) | (
        (r["round"] > 24) & (np.maximum(sa, sb) >= 13) & (np.abs(sa - sb) >= 2))
    bad = decided.groupby([r[k] for k in MAP_KEY], sort=False).transform("any")
    r = r[~bad].copy()
    r["map_A_won"] = (r.groupby(MAP_KEY, sort=False)["a_won"].transform("sum") >
                      (r.groupby(MAP_KEY, sort=False)["round"].transform("max") / 2)).astype(int)

    # Half, side of A, and the loss streak each team brings into the round (reset at halves).
    r["half"] = np.where(r["round"] <= 12, 1, np.where(r["round"] <= 24, 2, 3))
    r["A_attacks"] = np.where(r["half"] == 1, 1, np.where(r["half"] == 2, 0, (r["round"] % 2 == 1).astype(int)))
    r["streak_A"] = 0
    r["streak_B"] = 0
    r = r.reset_index(drop=True)
    a_won = r["a_won"].to_numpy()
    rnd = r["round"].to_numpy()
    sa = np.zeros(len(r), dtype=np.int64)
    sb = np.zeros(len(r), dtype=np.int64)
    for i in range(1, len(r)):
        if rnd[i] == 1 or rnd[i] == 13 or rnd[i] >= 25 or rnd[i] != rnd[i - 1] + 1:
            continue
        if a_won[i - 1]:
            sa[i], sb[i] = 0, sb[i - 1] + 1
        else:
            sa[i], sb[i] = sa[i - 1] + 1, 0
    r["streak_A"] = sa
    r["streak_B"] = sb
    r["map_id"] = r.groupby(MAP_KEY, sort=False).ngroup()
    r = fix_names(r)
    if verbose:
        print(f"{r['map_id'].nunique():,} maps, {len(r):,} rounds; "
              f"{r['S_A'].notna().mean():.0%} with player buys")
        print(r.groupby("year").agg(maps=("map_id", "nunique"), rounds=("round", "size")))
    return r


if __name__ == "__main__":
    df = build()
    OUT.parent.mkdir(exist_ok=True)
    df.to_parquet(OUT, index=False)
    print("wrote", OUT, file=sys.stderr)
