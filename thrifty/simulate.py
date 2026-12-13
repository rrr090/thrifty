"""Play whole maps inside the model: both teams follow given buy policies.

Used to check the solved world against real VCT (attack win rate, how often
each buy happens) and to measure how much a policy is worth against another.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from . import advisor, solver
from .transitions import tier


def play_map(sol, tab, scen, pistol, p_pistol, rng, policy_a="eq", policy_b="eq", delta=0.0, record=False,
             weak_buy_odds=1.0):
    """One map. policy: "eq" (equilibrium mix) or a callable(adv, team, ctx) -> P(each buy).

    weak_buy_odds < 1 makes the simulated world harsher than the model the
    policies were solved in: any loadout under 19k wins with its odds multiplied
    by this factor (a robustness test for the advice).
    """
    a = b = 0
    rows = []
    bank = {"A": 0.0, "B": 0.0}
    gear = {"A": 0.0, "B": 0.0}
    streak = {"A": 0, "B": 0}
    rnd = 1
    while a < 13 and b < 13:
        if a == 12 and b == 12:
            # Overtime: even full buys, sides swap every round.
            a_att = rnd % 2 == 1
            pf = solver.p_attack(tab, 23400.0, 24100.0, delta if a_att else -delta)
            a_won = rng.random() < (pf if a_att else 1 - pf)
            lead = 0
            while abs(lead) < 2:
                a_att = rnd % 2 == 1
                pf = solver.p_attack(tab, 23400.0, 24100.0, delta if a_att else -delta)
                w = rng.random() < (pf if a_att else 1 - pf)
                lead += 1 if w else -1
                rnd += 1
            return (1 if lead > 0 else 0), rows
        first_half = rnd <= 12
        a_att = 1 if first_half else 0
        if rnd in (1, 13):
            lo = np.log(p_pistol / (1 - p_pistol)) + (delta if a_att else -delta)
            pa = 1 / (1 + np.exp(-lo))
            a_won = rng.random() < (pa if a_att else 1 - pa)
            w_att = a_att if a_won else 1 - a_att
            sc = pistol[w_att, rng.integers(pistol.shape[1])]
            LA = LB = solver.PISTOL_L
            RA = RB = solver.PISTOL_R
            ia = jb = -1
            sa = sb = 0
        else:
            adv = advisor.advise(sol, tab, scen, a, b, bank["A"], gear["A"], bank["B"], gear["B"],
                                 streak["A"], streak["B"])
            ctx = {"a": a, "b": b, "round": rnd, "a_att": a_att, "bank": bank, "gear": gear, "streak": streak}
            ia = rng.choice(4, p=adv.x) if policy_a == "eq" else rng.choice(4, p=policy_a(adv, "A", ctx))
            jb = rng.choice(4, p=adv.y) if policy_b == "eq" else rng.choice(4, p=policy_b(adv, "B", ctx))
            LA, RA = solver.loadout(bank["A"], gear["A"], solver.TARGETS[a_att, ia])
            LB, RB = solver.loadout(bank["B"], gear["B"], solver.TARGETS[1 - a_att, jb])
            if a_att:
                p = solver.p_attack(tab, LA, LB, delta)
            else:
                p = 1 - solver.p_attack(tab, LB, LA, -delta)
            if weak_buy_odds != 1.0:
                odds = p / (1 - p)
                if LA < 19000:
                    odds *= weak_buy_odds
                if LB < 19000:
                    odds /= weak_buy_odds
                p = odds / (1 + odds)
            a_won = rng.random() < p
            w_att = a_att if a_won else 1 - a_att
            tw, tl = (tier(LA), tier(LB)) if a_won else (tier(LB), tier(LA))
            sc = scen[w_att, int(tw), int(tl), rng.integers(scen.shape[3])]
            sa, sb = min(streak["A"], 2), min(streak["B"], 2)
        if record:
            rows.append({"round": rnd, "a": a, "b": b, "a_att": a_att, "ia": ia, "jb": jb, "LA": LA, "LB": LB,
                         "bankA": bank["A"], "bankB": bank["B"], "a_won": int(a_won)})
        k_w, k_l, planted, s_l, rho_w, rho_l = sc
        W, Lz = ("A", "B") if a_won else ("B", "A")
        Rw, Rl = (RA, RB) if a_won else (RB, RA)
        Lw, Ll = (LA, LB) if a_won else (LB, LA)
        w_is_att = (a_att == 1) == a_won
        s_loser = min(streak[Lz], 2)
        bank[W] = solver.cap(Rw + 15000 + 200 * k_w + (1500 * planted if w_is_att else 0))
        bank[Lz] = solver.cap(Rl + s_l * 1000 + (5 - s_l) * [1900, 2400, 2900][s_loser] + 200 * k_l
                       + (0 if w_is_att else 1500 * planted))
        gear[W], gear[Lz] = rho_w * Lw, rho_l * Ll
        streak[W], streak[Lz] = 0, streak[Lz] + 1
        if a_won:
            a += 1
        else:
            b += 1
        rnd += 1
        if rnd == 13:
            bank = {"A": 0.0, "B": 0.0}
            gear = {"A": 0.0, "B": 0.0}
            streak = {"A": 0, "B": 0}
    return (1 if a >= 13 else 0), rows


def habit_policy(model):
    """Buy like the pros: sample from the habits model."""
    from . import habits

    def policy(adv, team, ctx):
        o = "B" if team == "A" else "A"
        att = ctx["a_att"] if team == "A" else 1 - ctx["a_att"]
        rnd = ctx["round"]
        score = ctx["a"] if team == "A" else ctx["b"]
        opp = ctx["b"] if team == "A" else ctx["a"]
        row = pd.DataFrame([{"bank": ctx["bank"][team], "gear": ctx["gear"][team], "opp_bank": ctx["bank"][o],
                             "opp_gear": ctx["gear"][o], "score": score, "opp_score": opp,
                             "streak": min(ctx["streak"][team], 2), "opp_streak": min(ctx["streak"][o], 2),
                             "att": att, "round_in_half": rnd if rnd <= 12 else rnd - 12,
                             "half": 1 if rnd <= 12 else 2}])
        return habits.predict(model, row)[0]
    return policy


def best_reply_policy(model, team_policy_is_for="A"):
    """Best response to pro habits: pick the buy that maximises map win vs the habit mix."""
    hp = habit_policy(model)

    def policy(adv, team, ctx):
        o = "B" if team == "A" else "A"
        opp_mix = hp(adv, o, ctx)
        vals = adv.Q @ opp_mix if team == "A" else -(adv.Q.T @ opp_mix)
        out = np.zeros(4)
        out[int(np.argmax(vals))] = 1.0
        return out
    return policy


def many(sol, tab, scen, pistol, p_pistol, n=2000, seed=0, **kw):
    rng = np.random.default_rng(seed)
    wins = 0
    rows = []
    for g in range(n):
        w, rr = play_map(sol, tab, scen, pistol, p_pistol, rng, record=True, **kw)
        wins += w
        for x in rr:
            x["game"] = g
        rows += rr
    return wins / n, pd.DataFrame(rows)
