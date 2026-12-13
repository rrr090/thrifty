"""Solve a Valorant map's buy phase as a two-team zero-sum stochastic game.

State before a round: score (a, b), each team's bank B and carried gear C
(gear still on players who survived last round), and who is on a loss streak.
Both teams pick a buy at the same time, without seeing the other's buy:

    save   bring the loadout up to  2,600 on defence / 3,000 on attack (abilities, a pistol)
    light  bring the loadout up to  8,500 (Sheriffs, light shields)
    force  bring the loadout up to 16,000 (SMGs, Bulldogs, some rifles)
    full   bring the loadout up to 24,100 on defence / 23,400 on attack

(the save and full targets are what top-tier teams spend when money is no
object; defenders spend more on a full buy: Operators and setup utility).

A team cannot spend money it does not have and cannot drop below the gear it
already carries. The round is won with the chance from winmodel.py; the next
state follows the income rules (rules.py) under one of the real round outcomes
from transitions.py. Rounds always move the score forward, so the whole map is
solved exactly by backward induction from 13-x, one score at a time. At each
state the 4x4 matrix game is solved for its minimax (Nash) value and strategies.

A is the team that attacks first. V[a][b] holds P(A wins the map) for every
economic state at score a:b. Halves reset the economy, so the first half only
needs the 13 values of the second-half pistol rounds.

Run:  uv run python -m thrifty.solver [--delta 0.0]
"""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
from numba import njit, prange

from . import rules

ROOT = Path(__file__).resolve().parent.parent
SOLVED = ROOT / "data" / "solved"

# Grid steps for team bank and carried gear (THRIFTY_GRID=fine|standard). The standard grid
# agrees with the fine one on 97-98% of recommended buys; see the Method page.
import os
_GRIDS = {"fine": (1500.0, 3000.0), "standard": (3000.0, 6000.0)}
GRID_NAME = os.environ.get("THRIFTY_GRID", "standard")
DB, DC = _GRIDS[GRID_NAME]
BG = np.arange(0.0, rules.TEAM_CAP + 1, DB)
CG = np.arange(0.0, 27000.0 + 1, DC)
NB, NC, NZ = len(BG), len(CG), 4
# TARGETS[attacking, buy]
TARGETS = np.array([[2600.0, 8500.0, 16000.0, 24100.0],
                    [3000.0, 8500.0, 16000.0, 23400.0]])
ACTIONS = ["save", "light", "force", "full"]
# z: who is on a loss streak coming into the round -> (A losses in a row, B losses in a row)
Z_A = np.array([1, 2, 0, 0])
Z_B = np.array([0, 0, 1, 2])
PISTOL_L, PISTOL_R = 3800.0, 200.0
LOSS = np.array(rules.LOSS, dtype=np.float64)
TIER_EDGES = np.array([6000.0, 12000.0, 19000.0])
WSTEP, WMAX = 250.0, 32000.0


@njit(cache=False)
def p_attack(tab, l_att, l_def, delta_att):
    fa = min(max(l_att, 0.0), WMAX) / WSTEP
    fd = min(max(l_def, 0.0), WMAX) / WSTEP
    n = tab.shape[0]
    i = min(int(fa), n - 2)
    j = min(int(fd), n - 2)
    u, v = fa - i, fd - j
    p = ((1 - u) * (1 - v) * tab[i, j] + u * (1 - v) * tab[i + 1, j]
         + (1 - u) * v * tab[i, j + 1] + u * v * tab[i + 1, j + 1])
    if delta_att != 0.0:
        lo = np.log(p / (1 - p)) + delta_att
        p = 1.0 / (1.0 + np.exp(-lo))
    return p


@njit(cache=False)
def cap(x):
    over = max(0.0, x - rules.SOFT_CAP_START)
    return min(x - rules.SOFT_CAP_K * over * over)


@njit(cache=False)
def tier_of(L):
    t = 0
    for e in TIER_EDGES:
        if L >= e:
            t += 1
    return t


@njit(cache=False)
def interp(V, b_a, c_a, b_b, c_b, z):
    """Multilinear read of V[bA, cA, bB, cB, z] at continuous banks and gear."""
    fa = min(max(b_a, 0.0), BG[-1]) / DB
    ga = min(max(c_a, 0.0), CG[-1]) / DC
    fb = min(max(b_b, 0.0), BG[-1]) / DB
    gb = min(max(c_b, 0.0), CG[-1]) / DC
    i0 = min(int(fa), NB - 2)
    j0 = min(int(ga), NC - 2)
    k0 = min(int(fb), NB - 2)
    l0 = min(int(gb), NC - 2)
    ui, uj, uk, ul = fa - i0, ga - j0, fb - k0, gb - l0
    s = 0.0
    for di in range(2):
        wi = ui if di else 1 - ui
        for dj in range(2):
            wj = uj if dj else 1 - uj
            for dk in range(2):
                wk = uk if dk else 1 - uk
                for dl in range(2):
                    wl = ul if dl else 1 - ul
                    s += wi * wj * wk * wl * V[i0 + di, j0 + dj, k0 + dk, l0 + dl, z]
    return s


@njit(cache=False)
def next_value(V, const, use_const, b_a, c_a, b_b, c_b, z):
    if use_const:
        return const
    return interp(V, b_a, c_a, b_b, c_b, z)


@njit(cache=False)
def loadout(bank, gear, target):
    L = max(gear, min(gear + bank, target))
    return L, bank - (L - gear)


@njit(cache=False)
def qmatrix(b_a, c_a, b_b, c_b, z, a_att, Vw, cw, uw, Vl, cl, ul, tab, scen, delta, Q, LA, LB):
    """Q[i, j] = P(A wins map) if A buys i and B buys j, then both play on optimally."""
    s_a, s_b = Z_A[z], Z_B[z]
    za_win = 2 if min(s_b + 1, 2) == 1 else 3   # A wins: B's streak grows
    zb_win = 0 if min(s_a + 1, 2) == 1 else 1   # B wins: A's streak grows
    RA = np.empty(4)
    RB = np.empty(4)
    for i in range(4):
        LA[i], RA[i] = loadout(b_a, c_a, TARGETS[a_att, i])
        LB[i], RB[i] = loadout(b_b, c_b, TARGETS[1 - a_att, i])
    m = scen.shape[3]
    for i in range(4):
        for j in range(4):
            if i > 0 and LA[i] == LA[i - 1]:
                Q[i, j] = Q[i - 1, j]
                continue
            if j > 0 and LB[j] == LB[j - 1]:
                Q[i, j] = Q[i, j - 1]
                continue
            la, lb, ra, rb = LA[i], LB[j], RA[i], RB[j]
            if a_att:
                p = p_attack(tab, la, lb, delta)
            else:
                p = 1.0 - p_attack(tab, lb, la, -delta)
            ta, tb = tier_of(la), tier_of(lb)
            # A wins: scen[w_att, t_w, t_l, m, (k_w, k_l, planted, s_l, rho_w, rho_l)]
            vw = 0.0
            for k in range(m):
                sc = scen[a_att, ta, tb, k]
                nb_a = cap(ra + 15000.0 + 200.0 * sc[0] + (1500.0 * sc[2] if a_att else 0.0))
                nb_b = cap(rb + sc[3] * 1000.0 + (5 - sc[3]) * LOSS[s_b] + 200.0 * sc[1]
                           + (0.0 if a_att else 1500.0 * sc[2]))
                vw += next_value(Vw, cw, uw, nb_a, sc[4] * la, nb_b, sc[5] * lb, za_win)
            vl = 0.0
            for k in range(m):
                sc = scen[1 - a_att, tb, ta, k]
                nb_b = cap(rb + 15000.0 + 200.0 * sc[0] + (0.0 if a_att else 1500.0 * sc[2]))
                nb_a = cap(ra + sc[3] * 1000.0 + (5 - sc[3]) * LOSS[s_a] + 200.0 * sc[1]
                           + (1500.0 * sc[2] if a_att else 0.0))
                vl += next_value(Vl, cl, ul, nb_a, sc[5] * la, nb_b, sc[4] * lb, zb_win)
            Q[i, j] = p * vw / m + (1 - p) * vl / m


@njit(cache=False)
def _solve_sq(M, rhs, k):
    """Gaussian elimination with partial pivoting on a (k x k) system; returns ok flag."""
    A = M.copy()
    b = rhs.copy()
    for c in range(k):
        piv = c
        for r in range(c + 1, k):
            if abs(A[r, c]) > abs(A[piv, c]):
                piv = r
        if abs(A[piv, c]) < 1e-12:
            return False, b
        if piv != c:
            for t in range(k):
                A[c, t], A[piv, t] = A[piv, t], A[c, t]
            b[c], b[piv] = b[piv], b[c]
        for r in range(c + 1, k):
            f = A[r, c] / A[c, c]
            for t in range(c, k):
                A[r, t] -= f * A[c, t]
            b[r] -= f * b[c]
    x = np.zeros(k)
    for r in range(k - 1, -1, -1):
        s = b[r]
        for t in range(r + 1, k):
            s -= A[r, t] * x[t]
        x[r] = s / A[r, r]
    return True, x


@njit(cache=False)
def solve_game(Q, x, y):
    """Minimax value of the 4x4 zero-sum game Q (row player maximises).

    Writes the row (x) and column (y) equilibrium strategies. Identical rows or
    columns (two buys that give the same loadout) are merged first; then a pure
    saddle point is tried, then support enumeration, then regret matching.
    """
    n = 4
    rows = np.zeros(n, dtype=np.int64)
    cols = np.zeros(n, dtype=np.int64)
    nr = 0
    for i in range(n):
        dup = False
        for r in range(nr):
            same = True
            for j in range(n):
                if Q[i, j] != Q[rows[r], j]:
                    same = False
                    break
            if same:
                dup = True
                break
        if not dup:
            rows[nr] = i
            nr += 1
    nc = 0
    for j in range(n):
        dup = False
        for c in range(nc):
            same = True
            for i in range(n):
                if Q[i, j] != Q[i, cols[c]]:
                    same = False
                    break
            if same:
                dup = True
                break
        if not dup:
            cols[nc] = j
            nc += 1
    x[:] = 0.0
    y[:] = 0.0
    # Pure saddle point.
    best_lo, bi = -1.0, 0
    for a in range(nr):
        lo = 1e9
        for c in range(nc):
            lo = min(lo, Q[rows[a], cols[c]])
        if lo > best_lo:
            best_lo, bi = lo, a
    best_hi, bj = 2.0, 0
    for c in range(nc):
        hi = -1e9
        for a in range(nr):
            hi = max(hi, Q[rows[a], cols[c]])
        if hi < best_hi:
            best_hi, bj = hi, c
    if best_hi - best_lo <= 1e-12:
        x[rows[bi]] = 1.0
        y[cols[bj]] = 1.0
        return best_lo
    # Support enumeration over equal-size supports.
    eps = 1e-9
    for k in range(2, min(nr, nc) + 1):
        for mi in range(1, 1 << nr):
            if _popcount(mi) != k:
                continue
            for mj in range(1, 1 << nc):
                if _popcount(mj) != k:
                    continue
                I = np.empty(k, dtype=np.int64)
                J = np.empty(k, dtype=np.int64)
                t = 0
                for a in range(nr):
                    if mi >> a & 1:
                        I[t] = rows[a]
                        t += 1
                t = 0
                for c in range(nc):
                    if mj >> c & 1:
                        J[t] = cols[c]
                        t += 1
                # y on J: Q[I,J] y - v = 0, sum y = 1  ->  (k+1) unknowns
                M = np.zeros((k + 1, k + 1))
                rhs = np.zeros(k + 1)
                for a in range(k):
                    for c in range(k):
                        M[a, c] = Q[I[a], J[c]]
                    M[a, k] = -1.0
                for c in range(k):
                    M[k, c] = 1.0
                rhs[k] = 1.0
                ok, sol = _solve_sq(M, rhs, k + 1)
                if not ok:
                    continue
                v = sol[k]
                good = True
                for c in range(k):
                    if sol[c] < -eps:
                        good = False
                if not good:
                    continue
                # x on I
                M2 = np.zeros((k + 1, k + 1))
                for c in range(k):
                    for a in range(k):
                        M2[c, a] = Q[I[a], J[c]]
                    M2[c, k] = -1.0
                for a in range(k):
                    M2[k, a] = 1.0
                ok2, sol2 = _solve_sq(M2, rhs, k + 1)
                if not ok2:
                    continue
                for a in range(k):
                    if sol2[a] < -eps:
                        good = False
                if not good or abs(sol2[k] - v) > 1e-7:
                    continue
                # Best-response checks over all actions.
                for a in range(n):
                    s = 0.0
                    for c in range(k):
                        s += Q[a, J[c]] * sol[c]
                    if s > v + 1e-8:
                        good = False
                for c in range(n):
                    s = 0.0
                    for a in range(k):
                        s += Q[I[a], c] * sol2[a]
                    if s < v - 1e-8:
                        good = False
                if good:
                    for c in range(k):
                        y[J[c]] = max(sol[c], 0.0)
                    for a in range(k):
                        x[I[a]] = max(sol2[a], 0.0)
                    sx = x.sum()
                    sy = y.sum()
                    x /= sx
                    y /= sy
                    return v
    # Fallback: regret matching (rarely needed in degenerate games).
    rx = np.zeros(n)
    ry = np.zeros(n)
    sx = np.zeros(n)
    sy = np.zeros(n)
    xi = np.full(n, 0.25)
    yi = np.full(n, 0.25)
    for it in range(20000):
        u_row = Q @ yi
        u_col = xi @ Q
        val = xi @ u_row
        for a in range(n):
            rx[a] = max(rx[a] + u_row[a] - val, 0.0)
            ry[a] = max(ry[a] + val - u_col[a], 0.0)
        tx, ty = rx.sum(), ry.sum()
        xi = rx / tx if tx > 0 else np.full(n, 0.25)
        yi = ry / ty if ty > 0 else np.full(n, 0.25)
        sx += xi * (it + 1)
        sy += yi * (it + 1)
    x[:] = sx / sx.sum()
    y[:] = sy / sy.sum()
    return x @ Q @ y


@njit(cache=False)
def _popcount(v):
    c = 0
    while v:
        c += v & 1
        v >>= 1
    return c


@njit(parallel=True, cache=False)
def solve_node(a_att, Vw, cw, uw, Vl, cl, ul, tab, scen, delta):
    V = np.empty((NB, NC, NB, NC, NZ), dtype=np.float32)
    total = NB * NC * NB * NC * NZ
    for flat in prange(total):
        z = flat % NZ
        rest = flat // NZ
        lb = rest % NC
        rest //= NC
        kb = rest % NB
        rest //= NB
        jc = rest % NC
        ia = rest // NC
        Q = np.empty((4, 4))
        LA = np.empty(4)
        LB = np.empty(4)
        x = np.empty(4)
        y = np.empty(4)
        qmatrix(BG[ia], CG[jc], BG[kb], CG[lb], z, a_att, Vw, cw, uw, Vl, cl, ul, tab, scen, delta, Q, LA, LB)
        V[ia, jc, kb, lb, z] = solve_game(Q, x, y)
    return V


@njit(parallel=True, cache=False)
def batch_games(b_a, c_a, b_b, c_b, z, a_att, Vw, cw, uw, Vl, cl, ul, tab, scen, delta):
    """Q matrix, equilibrium mixes and value for many states that share one score."""
    n = len(b_a)
    Qs = np.empty((n, 4, 4))
    xs = np.empty((n, 4))
    ys = np.empty((n, 4))
    vs = np.empty(n)
    LAs = np.empty((n, 4))
    LBs = np.empty((n, 4))
    for k in prange(n):
        Q = np.empty((4, 4))
        LA = np.empty(4)
        LB = np.empty(4)
        x = np.empty(4)
        y = np.empty(4)
        qmatrix(b_a[k], c_a[k], b_b[k], c_b[k], z[k], a_att, Vw, cw, uw, Vl, cl, ul, tab, scen, delta, Q, LA, LB)
        vs[k] = solve_game(Q, x, y)
        Qs[k] = Q
        xs[k] = x
        ys[k] = y
        LAs[k] = LA
        LBs[k] = LB
    return Qs, xs, ys, vs, LAs, LBs


@njit(cache=False)
def pistol_value(a_att, Vw, cw, uw, Vl, cl, ul, pistol, p_att, delta):
    """Pistol rounds: both teams buy the standard 3.8k pistol kit."""
    lo = np.log(p_att / (1 - p_att)) + (delta if a_att else -delta)
    pa = 1.0 / (1.0 + np.exp(-lo))
    p = pa if a_att else 1.0 - pa
    m = pistol.shape[1]
    vw = 0.0
    for k in range(m):
        sc = pistol[a_att, k]
        nb_a = PISTOL_R + 15000.0 + 200.0 * sc[0] + (1500.0 * sc[2] if a_att else 0.0)
        nb_b = PISTOL_R + sc[3] * 1000.0 + (5 - sc[3]) * LOSS[0] + 200.0 * sc[1] + (0.0 if a_att else 1500.0 * sc[2])
        vw += next_value(Vw, cw, uw, nb_a, sc[4] * PISTOL_L, nb_b, sc[5] * PISTOL_L, 2)
    vl = 0.0
    for k in range(m):
        sc = pistol[1 - a_att, k]
        nb_b = PISTOL_R + 15000.0 + 200.0 * sc[0] + (0.0 if a_att else 1500.0 * sc[2])
        nb_a = PISTOL_R + sc[3] * 1000.0 + (5 - sc[3]) * LOSS[0] + 200.0 * sc[1] + (1500.0 * sc[2] if a_att else 0.0)
        vl += next_value(Vl, cl, ul, nb_a, sc[5] * PISTOL_L, nb_b, sc[4] * PISTOL_L, 0)
    return p * vw / m + (1 - p) * vl / m


def overtime_value(tab: np.ndarray, delta: float) -> float:
    """12-12: every OT round both teams get 5,000 each and full-buy; sides swap each round."""
    if delta == 0:
        return 0.5
    pf = float(p_attack(tab, 23400.0, 24100.0, 0.0))
    lo = np.log(pf / (1 - pf))
    pa = 1 / (1 + np.exp(-(lo + delta)))          # A attacking
    pd_ = 1 - 1 / (1 + np.exp(-(lo - delta)))     # A defending
    w, l = pa * pd_, (1 - pa) * (1 - pd_)
    return float(w / (w + l))


class Solution:
    """All solved values for one strength gap delta (log-odds edge of team A per round)."""

    def __init__(self, delta: float, values: dict, pistols: dict, meta: dict):
        self.delta, self.values, self.pistols, self.meta = delta, values, pistols, meta

    def node(self, a: int, b: int):
        """(V array or None, constant or None) for score a:b."""
        if a >= 13:
            return None, 1.0
        if b >= 13:
            return None, 0.0
        if a == 12 and b == 12:
            return None, self.meta["ot"]
        if a + b in (0, 12):
            return None, self.pistols[(a, b)]
        return self.values[(a, b)], None


def solve(tab: np.ndarray, scen: np.ndarray, pistol: np.ndarray, p_pistol: float, delta: float = 0.0,
          verbose: bool = True) -> Solution:
    dummy = np.zeros((2, 2, 2, 2, 1), dtype=np.float32)
    ot = overtime_value(tab, delta)
    values: dict = {}
    pistols: dict = {}
    sol = Solution(delta, values, pistols, {"ot": ot})
    t0 = time.time()

    def nxt(a, b):
        V, c = sol.node(a, b)
        return (dummy, float(c), True) if V is None else (V, 0.0, False)

    # Second half (A defends), then first half (A attacks), each from the last round back.
    for half, a_att, lo, hi in ((2, 0, 12, 23), (1, 1, 0, 11)):
        for total in range(hi, lo - 1, -1):
            for a in range(max(0, total - 12), min(12, total) + 1):
                b = total - a
                if a > 12 or b > 12:
                    continue
                Vw, cw, uw = nxt(a + 1, b)
                Vl, cl, ul = nxt(a, b + 1)
                if total == lo:  # pistol round
                    pistols[(a, b)] = float(pistol_value(a_att, Vw, cw, uw, Vl, cl, ul, pistol, p_pistol, delta))
                else:
                    values[(a, b)] = solve_node(a_att, Vw, cw, uw, Vl, cl, ul, tab, scen, delta)
            if verbose:
                print(f"  half {half}, rounds played {total:2d}  ({time.time() - t0:5.1f}s)", flush=True)
    sol.meta["map_value"] = pistols[(0, 0)]
    return sol


def save(sol: Solution, path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)
    arrays = {f"v_{a}_{b}": V.astype(np.float16) for (a, b), V in sol.values.items()}
    np.savez(path / "values.npz", **arrays)
    meta = dict(sol.meta, delta=sol.delta, pistols={f"{a}_{b}": v for (a, b), v in sol.pistols.items()},
                grid={"DB": DB, "DC": DC, "NB": NB, "NC": NC, "targets_def": TARGETS[0].tolist(),
                      "targets_att": TARGETS[1].tolist()})
    (path / "meta.json").write_text(json.dumps(meta, indent=1))


def load(path: Path) -> Solution:
    meta = json.loads((path / "meta.json").read_text())
    z = np.load(path / "values.npz")
    values = {}
    for k in z.files:
        _, a, b = k.split("_")
        values[(int(a), int(b))] = z[k].astype(np.float32)
    pistols = {tuple(int(t) for t in k.split("_")): v for k, v in meta["pistols"].items()}
    return Solution(meta["delta"], values, pistols, meta)


def inputs():
    from . import winmodel
    tab = winmodel.load().astype(np.float64)
    s = np.load(ROOT / "data" / "scenarios.npz")
    p_pistol = json.loads((ROOT / "data" / "pistol.json").read_text())["p_att"]
    return tab, s["scen"].astype(np.float64), s["pistol"].astype(np.float64), p_pistol


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--delta", type=float, default=0.0)
    args = ap.parse_args()
    tab, scen, pistol, p_pistol = inputs()
    sol = solve(tab, scen, pistol, p_pistol, args.delta)
    out = SOLVED / f"{GRID_NAME}_delta_{args.delta:+.2f}"
    save(sol, out)
    print("map value for the first-half attackers:", round(sol.meta["map_value"], 4), "->", out)


if __name__ == "__main__":
    main()
