"""Valorant's economy rules, as confirmed from VCT 2023-2026 player banks.

Every number here was checked against the data (see tests/test_rules.py and the
Method page): the bank a player brings into round r+1 equals what they kept
after buying in round r plus exactly this income.
"""
from __future__ import annotations

PLAYERS = 5
WIN = 3000                 # each player on the winning team
LOSS = (1900, 2400, 2900)  # 1st, 2nd, 3rd+ loss in a row (resets after a win and at half time)
SURVIVOR = 1000            # a player alive at the end of a lost round gets this instead of the loss bonus
KILL = 200
PLANT = 300                # each attacker, win or lose, once the spike is planted
CAP = 9000                 # per player
PISTOL = 800               # per player, rounds 1 and 13
OVERTIME = 5000            # per player, every overtime round
TEAM_CAP = CAP * PLAYERS
ROUNDS_TO_WIN = 13
HALF = 12


def loss_bonus(streak: int) -> int:
    """streak = losses in a row before this round."""
    return LOSS[min(streak, 2)]


def team_income(won: bool, streak: int, kills: int, planted: bool, attacking: bool, survivors: int = 0) -> int:
    """Credits one team earns from a round, summed over its five players."""
    base = PLAYERS * WIN if won else survivors * SURVIVOR + (PLAYERS - survivors) * loss_bonus(streak)
    return base + KILL * kills + (PLANT * PLAYERS if planted and attacking else 0)


# Each player caps at 9,000, so a rich team loses credits before the 45,000 team total:
# income above about 30.7k is shaved quadratically (fitted on 2023-2026 banks, see Method).
SOFT_CAP_START = 30680.0
SOFT_CAP_K = 1.04e-5


def team_bank(x: float) -> float:
    over = max(0.0, x - SOFT_CAP_START)
    return min(x - SOFT_CAP_K * over * over, float(TEAM_CAP))
