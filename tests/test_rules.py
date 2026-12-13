from thrifty import rules


def test_lost_pistol_income_matches_a_real_round():
    # Paper Rex vs Xi Lai, Champions 2025, Bind round 1: PRX lost with 3 kills, no plant.
    assert rules.team_income(won=False, streak=0, kills=3, planted=False, attacking=False) == 10100
    # Xi Lai won with 5 kills and planted on attack.
    assert rules.team_income(won=True, streak=0, kills=5, planted=True, attacking=True) == 17500


def test_loss_streak_bonus_caps_at_third_loss():
    assert [rules.loss_bonus(s) for s in range(5)] == [1900, 2400, 2900, 2900, 2900]


def test_survivors_of_a_lost_round_get_1000():
    # Two defenders alive when the spike goes off: 2 x 1000 + 3 x 1900.
    assert rules.team_income(won=False, streak=0, kills=0, planted=False, attacking=False, survivors=2) == 7700


def test_plant_money_goes_to_attackers_only():
    assert rules.team_income(False, 0, 0, True, attacking=True) - rules.team_income(False, 0, 0, True, attacking=False) == 1500


def test_soft_team_cap():
    assert rules.team_bank(20000) == 20000
    assert rules.team_bank(60000) == 45000
    assert 41000 < rules.team_bank(45000) < 45000
