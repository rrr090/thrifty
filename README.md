# Thrifty: save or force?

**Play it: https://rrr090.github.io/thrifty/** (Captain mode: https://rrr090.github.io/thrifty/#/captain)

Every Valorant round starts with the same voice-comms argument: save, force or full buy? Thrifty settles it. It turns the buy phase into a game between the two teams, solves that game for every score and bank, and then checks every pro buy since 2021 against the answer.

The site is built to be played with. **Captain mode** is a full map where you lead a five-player squad against an AI captain that buys like the solved game: you pick every player's kit, drops happen from rich teammates to poor ones, you only get a rough read of the enemy's bank, and when a round is slipping you choose between a risky retake and saving the guns. Your squad has quirks (a hothead who sometimes ignores save calls, a clutch player, a sniper), the analyst (the solver) can be asked three times a map, and the end screen grades your buys against the solver. Both squads play by the same per-player rules, so only the calls differ. A bot that buys exactly like the solver wins about 52% of maps on Normal, always full buying wins about 47%, and always saving wins none (`web/tests/sim.test.ts`, 600 maps each).

There is also a **save-or-force quiz** on real pro rounds, a **coach** that solves any spot you type in, a blackjack-style **cheat sheet**, **hot takes** on where pros throw in the buy menu (each checked against real matches), **team report cards** with letter grades, and **replays** of every pro map's economy.

**Results (VCT top tier, 75,526 rounds graded):**

| | |
|---|---|
| A team that buys like the solved game beats an equally skilled team that buys like the pros | **55.7% of maps** (±1.5, 4,000 simulated maps) |
| Same, if force buys are really 20% worse than the model measures | 54.9% |
| Map win chance the average team gives away per map through buys | **5.7%** |
| Pro buys that were the best available buy | 65% |
| Best counter to pro buying habits | 56.6% of maps |
| The single most expensive habit | saving round 2 after a lost pistol (pros save 90%, the solution forces 90%) |
| Real-data check of that habit: map win rate after forcing vs saving round 2 (first halves) | **47.0% vs 37.4%**, p = 0.013 after controlling for the situation and both teams' strength |

The site has a live buy advisor (the solver runs in the browser), a blackjack-style strategy chart, the findings with their real-data checks, team report cards, and a round-by-round replay of every audited map.

## How it works

```
Kaggle VCT CSVs ──► data.py ─────► one row per round: banks, gear, side, score, streaks
                    rules.py ────► income rules, confirmed against real player banks
                    winmodel.py ─► P(attack wins round | both loadouts), LightGBM, monotone
                    transitions ─► 12 real outcomes per kind of round (kills, plant, survivors, gear kept)
                    solver.py ───► backward induction over ~4M states, 4x4 minimax game per state (Numba)
                    habits.py ───► how pros actually buy (LightGBM, 90% accurate on 2026)
                    audit.py ────► every real buy vs the best buy, priced in map win chance
                    findings / validate / experiments ─► checks against real outcomes, simulations
                    export.py ───► web/public/data (JSON + uint16 value tables)
web/ (Vite + TypeScript) ──► the site; src/engine.ts is a line-for-line port of the solver
```

**1. Rules from data.** With every player's buy known in this round and the next, a team's next bank must equal what it kept plus its income. That pins the rules down exactly: 3,000 per win; 1,900 / 2,400 / 2,900 per loss in a row; 200 per kill; 300 per attacker for a plant; and one rule most players don't know, that a player alive at the end of a lost round gets 1,000 instead of the loss bonus. The 9,000 per-player cap makes rich teams lose income above ~30.7k team credits (fitted).

**2. Round model.** P(attackers win) from both teams' loadout values, LightGBM with monotone constraints and a tier flag (2021-22 Challengers rounds behave differently). Trained 2021-2025, tested on all of 2026: log loss 0.6127 vs 0.6219 for logistic regression, and calibrated.

**3. Transitions.** For each (winner's side, winner's buy tier, loser's buy tier) the model keeps 12 slice-averaged real outcomes. Income and gear are linear in every field, so slice means keep the exact average next-round bank and gear. Predicted vs real next-round banks agree within 100 credits on average for every side/result group.

**4. Solver.** State = score, each team's bank and carried gear, loss streak. Four buys per team (save / light / force / full, with side-specific full-buy targets measured from teams with unlimited money). Rounds always advance the score, so the map is solved exactly by backward induction from 13; the economy resets at half time. Each state's 4x4 game is solved by pure-saddle check, then support enumeration, then a regret-matching fallback (checked against `scipy.optimize.linprog` on 5,000 random and degenerate games). The standard grid (3k bank, 6k gear steps) agrees with a 4x finer grid on 97-98% of recommended buys; following it costs 0.001% map win in the fine game. One solve takes about 20 seconds.

**5. Is the model world realistic?** Playing pro habits against pro habits in the simulator reproduces real VCT: attack round win 51.2% vs 50.9% real, map balance, average loadouts and the mix of buy matchups.

**6. Are the grades real?** Teams whose buy cost more than their opponent's in a round went on to win the map less often than the model expected, with a slope of −1.65 (±0.13) per unit of cost difference. Each finding also gets its own real-data check; the ones the data can't test yet are labelled that way on the site.

## Run it

Needs Python 3.12 with [uv](https://docs.astral.sh/uv/), Node 20+, and a Kaggle API key for the data.

```bash
# data (MIT licence, about 100 MB)
kaggle datasets download ryanluong1/valorant-champion-tour-2021-2023-data -p data/kaggle --unzip

uv sync
uv run python -m thrifty.pipeline --fast   # everything except the 30-minute simulations
uv run python -m thrifty.experiments       # head-to-head simulations (optional)
uv run pytest                              # 14 Python tests

cd web
npm install
npm test          # TypeScript engine vs Python on 300 real situations
npm run dev       # http://localhost:5173
npm run build     # static site in web/dist
```

`web/public/data` is committed, so the site builds without running the pipeline.

## Deploy

The site is fully static: `npm run build` puts everything in `web/dist`, which works from any folder (relative paths).

- **GitHub Pages:** `.github/workflows/pages.yml` tests and deploys on every push to `main`. It is switched on for this repository (Pages source: GitHub Actions, repository variable `DEPLOY_PAGES=true`), and the live site is https://rrr090.github.io/thrifty/. A fork needs the same two settings.
- **Netlify / Cloudflare Pages / Vercel:** build command `npm ci && npm run build`, base directory `web`, publish directory `web/dist` (`netlify.toml` included).
- **Anything else:** upload `web/dist`.

## Limits

- A loadout is one number. Two 16k buys (five Spectres, or two rifles and three Sheriffs) count the same; within each value range the round model is calibrated on real buys.
- Grades assume equally good teams. Underdog and favourite solves show that strength changes the right buy very little.
- Four buy levels per team; the team total is modelled, not who buys what or weapon drops.
- Both teams are assumed to know each other's money roughly (pros track it).
- Head-to-head results are simulated inside the model, which is why each finding also gets a real-data check.

## Credits

Round data: [Valorant Champion Tour 2021-2026 Data](https://www.kaggle.com/datasets/ryanluong1/valorant-champion-tour-2021-2023-data) by Ryan Luong (MIT licence), compiled from public match pages. Thrifty is an independent fan project. It is not made, endorsed or sponsored by Riot Games. Valorant is a trademark of Riot Games, Inc.
