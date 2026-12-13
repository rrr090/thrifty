import numpy as np
import pytest
from scipy.optimize import linprog

from thrifty import solver


def lp_value(Q):
    """Reference minimax value by linear programming: max v s.t. x^T Q >= v, sum x = 1."""
    n, m = Q.shape
    c = np.zeros(n + 1)
    c[-1] = -1
    A_ub = np.hstack([-Q.T, np.ones((m, 1))])
    res = linprog(c, A_ub=A_ub, b_ub=np.zeros(m), A_eq=[[1] * n + [0]], b_eq=[1],
                  bounds=[(0, None)] * n + [(None, None)])
    return res.x[-1]


def check(Q):
    x, y = np.empty(4), np.empty(4)
    v = solver.solve_game(Q, x, y)
    assert v == pytest.approx(lp_value(Q), abs=2e-6)
    assert x.sum() == pytest.approx(1) and y.sum() == pytest.approx(1)
    assert (x >= -1e-12).all() and (y >= -1e-12).all()
    # x guarantees at least v against every column, y concedes at most v to every row.
    assert (x @ Q).min() >= v - 1e-5
    assert (Q @ y).max() <= v + 1e-5


def test_random_games_match_linear_programming():
    rng = np.random.default_rng(0)
    for _ in range(3000):
        check(rng.random((4, 4)))


def test_degenerate_games_with_repeated_buys():
    rng = np.random.default_rng(1)
    for _ in range(2000):
        Q = rng.random((4, 4))
        # Poor teams: several buys give the same loadout, so rows/columns repeat.
        k = rng.integers(1, 4)
        Q[k:] = Q[k - 1]
        j = rng.integers(1, 4)
        Q[:, j:] = Q[:, [j - 1]]
        check(Q)


def test_matching_pennies_is_half_half():
    Q = np.array([[1.0, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]])
    x, y = np.empty(4), np.empty(4)
    assert solver.solve_game(Q, x, y) == pytest.approx(0.25)
    assert np.allclose(x, 0.25) and np.allclose(y, 0.25)


def test_loadout_respects_bank_and_gear():
    # 10k in the bank, 3k of gear: a full buy brings the loadout to 13k, not 23k.
    L, R = solver.loadout(10000.0, 3000.0, 23000.0)
    assert (L, R) == (13000.0, 0.0)
    # Saving with lots of gear keeps the gear and spends nothing.
    L, R = solver.loadout(20000.0, 18000.0, 2500.0)
    assert (L, R) == (18000.0, 20000.0)
