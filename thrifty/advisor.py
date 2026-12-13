"""Ask the solved game about one situation: what should each team buy, and what is it worth?"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from . import solver


@dataclass
class Advice:
    value: float              # P(A wins the map) if both play the equilibrium from here
    Q: np.ndarray             # Q[i, j] = P(A wins map) if A buys i and B buys j
    x: np.ndarray             # A's equilibrium mix over save/light/force/full
    y: np.ndarray             # B's equilibrium mix
    LA: np.ndarray            # loadout each A buy would give
    LB: np.ndarray

    def best_reply_A(self, y=None) -> np.ndarray:
        """P(A wins map) for each A buy, against B's mix (equilibrium by default)."""
        return self.Q @ (self.y if y is None else y)

    def best_reply_B(self, x=None) -> np.ndarray:
        return self.Q.T @ (self.x if x is None else x)


DUMMY = np.zeros((2, 2, 2, 2, 1), dtype=np.float32)


def z_index(streak_a: int, streak_b: int) -> int:
    """Map loss streaks (losses in a row before this round) to the solver's z index."""
    if streak_a > 0:
        return 0 if streak_a == 1 else 1
    if streak_b > 0:
        return 2 if streak_b == 1 else 3
    return 2  # start of a half: nobody on a streak; nearest state is "B lost one"


def advise(sol: solver.Solution, tab, scen, a: int, b: int, bank_a: float, gear_a: float,
           bank_b: float, gear_b: float, streak_a: int = 0, streak_b: int = 0) -> Advice:
    total = a + b
    a_att = 1 if total < 12 else 0
    if total >= 24:
        a_att = 1 if (total - 24) % 2 == 0 else 0

    def nxt(aa, bb):
        V, c = sol.node(aa, bb)
        return (DUMMY, float(c), True) if V is None else (V, 0.0, False)

    Vw, cw, uw = nxt(a + 1, b)
    Vl, cl, ul = nxt(a, b + 1)
    Q = np.empty((4, 4))
    LA = np.empty(4)
    LB = np.empty(4)
    solver.qmatrix(float(bank_a), float(gear_a), float(bank_b), float(gear_b), z_index(streak_a, streak_b),
                   a_att, Vw, cw, uw, Vl, cl, ul, tab, scen, sol.delta, Q, LA, LB)
    x = np.empty(4)
    y = np.empty(4)
    v = solver.solve_game(Q, x, y)
    return Advice(v, Q, x, y, LA, LB)


def show(adv: Advice) -> str:
    lines = [f"value (A wins map): {adv.value:.3f}"]
    lines.append("        " + "  ".join(f"B {n:>5}" for n in solver.ACTIONS) + "    A mix")
    for i, n in enumerate(solver.ACTIONS):
        lines.append(f"A {n:>5} " + "  ".join(f"{q:7.3f}" for q in adv.Q[i]) + f"   {adv.x[i]:.2f}  (L={adv.LA[i]:.0f})")
    lines.append("B mix   " + "  ".join(f"{p:7.2f}" for p in adv.y))
    return "\n".join(lines)
