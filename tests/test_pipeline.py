"""Checks on the built data. Skipped when data/ has not been built (it is git-ignored)."""
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from thrifty import transitions
from thrifty.data import fix_names

ROOT = Path(__file__).resolve().parent.parent
ROUNDS = ROOT / "data" / "rounds.parquet"
needs_data = pytest.mark.skipif(not ROUNDS.exists(), reason="run `python -m thrifty.data` first")


@needs_data
def test_scores_add_up_and_someone_reaches_13():
    r = pd.read_parquet(ROUNDS)
    assert (r["score_A"] + r["score_B"] == r["round"] - 1).all()
    last = r.sort_values("round").groupby("map_id").tail(1)
    final_a = last["score_A"] + last["a_won"]
    final_b = last["score_B"] + (1 - last["a_won"])
    assert (np.maximum(final_a, final_b) >= 13).all()
    assert ((final_a > final_b) == (last["map_A_won"] == 1)).all()
    # Nobody has 13 before the last round in regulation, and overtime stops at a 2-round lead.
    early = r[(r["round"] <= 24) & (np.maximum(r["score_A"], r["score_B"]) >= 13)]
    assert early.empty
    ot = r[(r["round"] > 24) & ((r["score_A"] - r["score_B"]).abs() >= 2)]
    assert ot.empty


@needs_data
def test_team_names_match_the_match_title():
    r = pd.read_parquet(ROUNDS).drop_duplicates("map_id")
    pair = r["match"].str.split(" vs ", n=1, expand=True)
    ok = ((r["team_A"] == pair[0]) | (r["team_A"] == pair[1])) & ((r["team_B"] == pair[0]) | (r["team_B"] == pair[1]))
    assert ok.mean() > 0.999


@needs_data
def test_side_matches_published_player_sides():
    r = pd.read_parquet(ROUNDS)
    known = r.dropna(subset=["side_A"])
    assert ((known["side_A"] == "Attack") == (known["A_attacks"] == 1)).mean() > 0.999


def test_fix_names_swaps_only_the_wrong_name():
    r = pd.DataFrame({"match": ["NRG vs LOUD", "NRG vs LOUD", "G2 vs T1"],
                      "team_A": ["Mega Minors", "LOUD", "G2"], "team_B": ["LOUD", "Mega Minors", "T1"]})
    out = fix_names(r)
    assert out["team_A"].tolist() == ["NRG", "LOUD", "G2"]
    assert out["team_B"].tolist() == ["LOUD", "NRG", "T1"]


def test_scenario_slices_keep_the_cell_average():
    rng = np.random.default_rng(0)
    g = pd.DataFrame({f: rng.random(500) * 5 for f in transitions.FIELDS})
    picked = transitions.pick(g, 12)
    assert np.allclose(picked.mean(axis=0), g[transitions.FIELDS].mean().to_numpy(), atol=0.02)
