"""Write web/tests/fixture.json: Python's answers for real situations, for the TypeScript parity test."""
import json
from pathlib import Path

import numpy as np
import pandas as pd

from . import advisor, solver
from .export import STRENGTHS

ROOT = Path(__file__).resolve().parent.parent


def main(n: int = 300) -> None:
    tab, scen, _, _ = solver.inputs()
    a = pd.read_parquet(ROOT / "data" / "audit.parquet")
    a = a[a["audited"]].sample(n, random_state=1)
    sols = [solver.load(solver.SOLVED / f"{solver.GRID_NAME}_delta_{d:+.2f}") for d, _, _ in STRENGTHS]
    cases = []
    for k, r in enumerate(a.itertuples()):
        s = k % 3
        st = dict(a=int(r.score_A), b=int(r.score_B), bankA=float(r.bank_A), gearA=float(r.gear_A),
                  bankB=float(r.bank_B), gearB=float(r.gear_B), streakA=int(min(r.streak_A, 2)),
                  streakB=int(min(r.streak_B, 2)))
        adv = advisor.advise(sols[s], tab, scen, st["a"], st["b"], st["bankA"], st["gearA"], st["bankB"],
                             st["gearB"], st["streakA"], st["streakB"])
        cases.append({"strength": s, "situation": st, "value": adv.value, "Q": adv.Q.tolist(),
                      "x": adv.x.tolist(), "y": adv.y.tolist(), "LA": adv.LA.tolist(), "LB": adv.LB.tolist()})
    (ROOT / "web" / "tests" / "fixture.json").write_text(json.dumps(cases))
    print(len(cases), "cases")


if __name__ == "__main__":
    main()
