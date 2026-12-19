# Thrifty: captain the buy

**Play it: https://rrr090.github.io/thrifty/**

Thrifty is a browser tactical game where you are the in-game leader of a real VCT 2026 team. You take five pros through a full map, first to 13, and every round you make the calls: who buys what and who drops whom, which plan to run, where to go once you've seen what they're doing, when to use ults and timeouts, who goes in first and who holds a site alone, and whether to throw it all into a late retake or save the guns. Each round plays out on a top-down map with moving players, tracers, the spike and a kill feed.

It runs on a real model. The buy phase of Valorant is solved here as a game between the two teams, built from 75,000+ VCT pro rounds, and the enemy captain buys from that solution. Round odds come from the same round model, and how rounds end (who survives, whether the spike goes down) is drawn from real pro rounds with the same kind of buys.

- **Real rosters.** All 61 VCT 2026 partner teams with their latest five (`thrifty/pros.py` -> `web/public/data/pros.json`, from the 2026 player stats). Each player's aim comes from their 2026 rating, their role (Duelist, Initiator, Controller, Sentinel) from the agents they played most, and their trait from standout stats: lots of first kills (Entry), a top-15% clutch rate (Clutch), a top-10% headshot rate (Headshot Machine), dying first a lot (Aggressive), or their role (Sky Control, Info, Site Anchor). Player cards show each pro's real 2026 agent pool (share of rounds per agent) as a stat. Enemy buy habits come from each team's real 2026 buys where the audit has them.
- **Players, not characters.** On the map every player is a token with their name and role icon (blue for you, red for them). Each role has one big play that charges on kills, deaths and plants: Hero play (duelists fight 30% harder), Full recon (see the enemy's plan), Smoke wall (a bad read doesn't hurt), Lockdown (the team holds harder).
- **The map matters.** Every map is a graph of zones joined by corridors (`web/src/game/nav.ts`). A round plays out beat by beat on it (`web/src/game/choreo.ts`): attackers walk their route, defenders hold their setup and rotate along real corridors once the hit shows, a kill only happens between players in the same or a neighbouring zone, and the spike only goes down where an attacker stands on site. Each of the four maps has its own rooms, corridors and rotations (on Citadel help is one corridor away; on Foundry mid only leads back onto the B lane). The tests check that no corridor or shot line crosses a wall, and replay rounds on every map to check each move, kill and plant.
- **Fog of war and the mid-round call.** Your plan (Hit A, Hit B, Split, Slow default; or Stack A, Stack B, Spread out, Push mid) decides where your five go and what they can see. You only see enemies within two corridors of your living players, and if the teams meet on the way out there may be a first duel. Then both captains call at the same time: attackers pick a site, defenders hold or rotate. The game counts who can reach that site in time along the map's corridors (`web/src/game/mid.ts`) and turns it into an edge on top of the round model's odds. A right or wrong call moves a round by 10 points or more.
- **Abilities.** Everyone who buys carries one, set by their role (`web/src/game/abilities.ts`): flash, recon, smoke or trap. You throw them with the mid-round call. A smoke holds up whoever has to run in, a flash needs a crowd, a trap covers the site you're leaving, a recon shows you everyone before you pick. What you don't throw carries over and takes 200 off that player's next buy. The enemy captain only uses what they can see, and weaker teams waste more.
- **Jobs.** You choose who takes which spot in a plan (`web/src/game/jobs.ts`). The first one in takes most opening duels and dies more, the last man is the likeliest to walk away with their gun, and on defense someone is often alone on a site. Better players with better guns count for more where they stand. A sensible default is filled in, and changes stick for the map.
- **Late calls.** When a round is going wrong you go for it or save. The odds come from numbers, guns, distance to the site and how many ways in you have; saving means running, and anyone close to the enemy may be caught. The enemy has the same choice. To make these calls come up more (about 3.7 a map), a quarter of the wipes are given one or two survivors who then have to fight or run; overall survivors per lost round stay about where they were.
- **Reading each other.** The enemy's call comes from solving that hidden-information game for each map (a quantal-response equilibrium, computed in the browser in a few ms). Teams also have mid-round habits, made up for the game and listed in the scouting report; weaker teams fall into them more. Better teams learn yours.
- **It looks like a cut-price supermarket.** Guns sit on shelves behind price tickets, your buy prints as a till receipt, the score is on the till, maps are store floor plans, the Champions run is a stamp card, and the end of a map is one long receipt with a working barcode. The palette and materials are explained at the top of `web/src/styles/base.css`.
- **Champions run**: pick any team, then beat six stronger and stronger teams. After each win you can sign one of the beaten team's players.
- **Guided first match.** New players start with a real map against an easy team where the controls show up one at a time: the plan, buying, abilities, who goes where, then ults, timeouts and the analyst (`web/src/game/guide.ts`).
- **Quick map** (any two teams, any map) and a **daily map** (same teams and seed for everyone, with a shareable result).
- Per-player money exactly like the game (win 3,000, loss bonus 1,900/2,400/2,900, survivors of a lost round get 1,000 and keep their gear, 9k cap), momentum and timeouts, four maps of the game's own design, all laid out as rooms, corridors and callouts, an analyst you can ask three times a map, and an end screen that grades your buys against the solver.
- Progress and a map in progress are saved in the browser.

Balance is checked in `web/tests/sim.test.ts`: a bot that buys like the solver and picks plans at random wins about 48% of maps against an equal team (2.5 points more than one that always buys full, over 6,000 maps each), and always saving wins none. With real rosters a mid-table team beats the weakest 2026 team about 59% of the time and the strongest about 36%. The tests also check the mid-round call: always making the same kind of call costs about 0.06-0.07 log-odds a round against a team that learns, and answering a predictable team's scouting report gains about 0.07. Abilities matter too: over 2,500 maps each, spending them well wins 50%, throwing everything at the first noise 47%, aiming them at the wrong site 44%, and never using them 38%.

The data behind it lives on in the **Lab** (`#/lab`): a save-or-force **quiz** on real pro rounds, a **coach** that solves any spot you type in, a blackjack-style **cheat sheet**, **hot takes** on where pros throw in the buy menu (each checked against real matches), **team report cards** and **replays** of every pro map's economy.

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
