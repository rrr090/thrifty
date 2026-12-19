// The game's front pages: title screen, Champions run, league, roles, how to play.
import { ABILITY, abilityIcon, KEPT_VALUE, ROLE_ABILITY } from "../game/abilities";
import { mapCard, opponentCard, proCard, teamBadge, teamPicker, token } from "../game/cards";
import { mapSvg, weaponSvg } from "../game/mapview";
import { guideDone } from "../game/guide";
import { PASSIVES, ROLE_ULT, ROLES, ULT_TEXT } from "../game/roles";
import { loadLeague } from "../game/league";
import { dailyNumber, dailySetup, loadMatch, loadProgress, resetProgress, rosterOf, STAGES, today } from "../game/progress";
import { mapModel, WEAPONS } from "../game/sim";
import { ATK_TACTICS, DEF_TACTICS, MAP, MAPS, type Team } from "../game/world";
import { h, inkOn, link, price } from "../ui";

/** What the leaflet says about each gun, dearest first. */
const OFFERS: [number, string][] = [
  [4, "One per team, please."],
  [3, "The one everybody wants."],
  [2, "Nearly a rifle. Nearly half the price."],
  [1, "For when the money's gone."],
];

/** The Champions run as a loyalty card: one stamp per team beaten. */
function stampCard(opponents: (Team | undefined)[], stage: number): HTMLElement {
  return h("div", { class: "stamps", role: "img", "aria-label": `${Math.min(stage, 6)} of 6 matches won` },
    ...Array.from({ length: 6 }, (_, i) => {
      const t = opponents[i];
      const cls = i < stage ? " done" : t && i === stage ? " now" : "";
      return h("span", { class: `stamp${cls}`, title: t ? `${STAGES[i]}: ${t.name}` : STAGES[i], style: t ? { "--hc": t.color, "--hi": inkOn(t.color) } : {} }, t?.tag ?? String(i + 1));
    }));
}

export async function hubPage(main: HTMLElement) {
  const league = await loadLeague();
  const prog = loadProgress();
  const saved = loadMatch();
  const date = today();
  const daily = dailySetup(date, league);
  const doneToday = prog.daily[date];
  const run = prog.run;
  const runTeam = run ? league.byId[run.team] : null;
  const next = run && run.stage < run.opponents.length ? league.byId[run.opponents[run.stage]] : null;

  // Never played: the guided match comes first.
  const fresh = !guideDone() && !run && !saved && !prog.record.w && !prog.record.l;

  main.append(
    h("section", { class: "leaflet" },
      h("div", { class: "lf-lead" },
        h("h1", { class: "title-h" }, "Win more.", h("br"), "Spend less."),
        h("p", { class: "big-line" }, `Captain any of ${league.teams.length} real VCT 2026 teams. Every round you decide what to buy, where to hit, and when to cut your losses and keep the guns.`),
        h("div", { class: "cta" },
          saved ? link("#/match/continue", `Continue: ${saved.g.score[0]}–${saved.g.score[1]} vs ${saved.g.team.name}`, "btn") : null,
          fresh ? link("#/match/learn", "Play your first match", "btn") : null,
          link("#/match/circuit", next ? `Champions run: ${STAGES[run!.stage]}` : "Start a Champions run", saved || fresh ? "btn ghost" : "btn")),
        fresh ? h("p", { class: "small", style: { margin: "12px 0 0" } }, "New here? The first match teaches you one thing per round.") : null),
      h("div", { class: "lf-shelf" }, ...OFFERS.map(([w, line]) => h("div", { class: "offer" },
        h("div", { class: "offer-art", html: weaponSvg(w) }),
        h("div", { class: "offer-tag" }, h("div", {}, h("b", {}, WEAPONS[w].name), h("span", {}, line)), price(WEAPONS[w].value)))))),
    h("div", { class: "modes" },
      h("a", { class: "mode m-run", href: run && !next ? "#/circuit" : "#/match/circuit" },
        h("h3", {}, "Champions run"),
        h("p", {}, runTeam ? (next ? `${runTeam.name}, next up ${next.name}.` : `${runTeam.name}: champions!`) : "Beat six teams, each stronger than the last. Sign a player from every one you beat."),
        stampCard(run ? run.opponents.map((id) => league.byId[id]) : [], run?.stage ?? 0),
        h("span", { class: "mode-go" }, run ? "Carry on" : "Pick a team")),
      h("a", { class: "mode m-daily", href: "#/match/daily" },
        h("span", { class: "burst", "aria-hidden": "true" }, h("span", {}, "Today", h("br"), "only")),
        h("h3", {}, `Daily map #${dailyNumber(date)}`),
        h("p", {}, `${daily.us.name} vs ${daily.team.name} on ${MAP[daily.map].name}. Same teams and luck for everyone.`),
        h("div", { class: "mini-faces" }, ...daily.players.map((p) => token(p.role, daily.us.color, "face sm", p.name))),
        h("span", { class: "mode-go" }, doneToday ? `You: ${doneToday.score[0]}–${doneToday.score[1]}` : "Play today's")),
      h("a", { class: "mode m-quick", href: "#/match/quick" },
        h("h3", {}, "Mix and match"),
        h("p", {}, "Any two teams on any map."),
        h("div", { class: "mq-map", html: mapSvg(MAP.lagoon) }),
        h("span", { class: "mode-go" }, "Quick map"), prog.record.w + prog.record.l ? h("span", { class: "small muted" }, `Record: ${prog.record.w} W · ${prog.record.l} L`) : null)),
    h("section", { class: "block how3" },
      h("h2", {}, "How a round works"),
      h("div", { class: "steps" },
        h("div", {}, h("b", {}, "Buy"), h("p", { class: "small muted" }, "Each player has their own bank. Buy rifles, force with SMGs, or save. Rich teammates can drop guns for poor ones.")),
        h("div", {}, h("b", {}, "Call the plan"), h("p", { class: "small muted" }, "Hit A, hit B, split, or play slow. On defense: stack a site, spread out, or push mid. Guess their plan and you get the edge.")),
        h("div", {}, h("b", {}, "Watch and react"), h("p", { class: "small muted" }, "Watch the round play out on the map. If it goes wrong, you decide: retake or save the guns."))),
      h("p", { class: "small muted", style: { margin: "12px 0 0" } }, link("#/match/learn", "Guided match"), " · ", link("#/rules", "Full rules"), " · ", link("#/league", "All teams and players"), " · ", link("#/roles", "Roles"))),
    h("section", { class: "block lab-teaser" },
      h("div", {}, h("h2", {}, "The Lab"),
        h("p", { style: { margin: 0 } }, "The game runs on a real model of the Valorant economy, solved from VCT pro rounds 2021–2026. Curious how pros actually buy? The Lab has the data.")),
      link("#/lab", "Open the Lab →", "btn ghost sm")),
  );
}

export async function circuitPage(main: HTMLElement) {
  const league = await loadLeague();
  const prog = loadProgress();
  const run = prog.run;
  let confirmReset = false;
  const reset = h("button", { type: "button", class: "btn ghost sm" }, run ? "Abandon this run" : "Reset all progress") as HTMLButtonElement;
  reset.addEventListener("click", () => {
    if (!confirmReset) { confirmReset = true; reset.textContent = "Sure? Click again"; return; }
    if (run) { const p = loadProgress(); p.run = null; localStorage.setItem("thrifty.progress.v2", JSON.stringify(p)); location.hash = "#/match/circuit"; }
    else { resetProgress(); location.hash = "#/"; }
  });
  if (!run) {
    main.append(h("div", { class: "kicker" }, "Champions run"), h("h1", {}, "Collect all six."),
      h("p", { class: "big-line" }, "Pick any 2026 team and take them through six matches. Beat a team and you get their stamp, plus the chance to sign one of their players."),
      h("div", { class: "block loyalty" }, h("div", { class: "ly-head" }, h("b", {}, "Champions card"), h("span", {}, "0 of 6")), stampCard([], 0),
        h("div", { class: "ly-foot" }, ...STAGES.map((x) => h("span", {}, x)))),
      h("div", { class: "cta" }, link("#/match/circuit", "Start a run", "btn"), reset),
      prog.titles.length ? h("p", { class: "small muted" }, `Titles: ${prog.titles.map((id) => league.byId[id]?.name ?? id).join(", ")}`) : "");
    return;
  }
  const mine = league.byId[run.team];
  const champion = run.stage >= run.opponents.length;
  main.append(
    h("div", { class: "kicker" }, "Champions run"),
    h("h1", { class: "vs-title" }, teamBadge(mine, true), ` ${champion ? `${mine.name}: champions.` : mine.name}`),
    h("div", { class: "block loyalty" }, h("div", { class: "ly-head" }, h("b", {}, "Champions card"), h("span", {}, `${run.stage} of 6`)), stampCard(run.opponents.map((id) => league.byId[id]), run.stage),
      h("div", { class: "ly-foot" }, ...STAGES.map((x) => h("span", {}, x)))),
    h("div", { class: "block" }, h("div", { class: "row-label" }, "Your five"),
      h("div", { class: "squad-row" }, ...rosterOf(league, run).map((p) => proCard(p, { color: mine.color, compact: true, note: p.team !== mine.name ? `Signed from ${p.team}` : undefined })))),
    h("div", { class: "ladder" }, ...run.opponents.map((id, i) => {
      const t = league.byId[id];
      const done = i < run.stage, now = i === run.stage;
      return h("div", { class: `rung${done ? " done" : now ? " now" : " later"}` },
        h("div", { class: "rung-n" }, String(i + 1)),
        teamBadge(t, true),
        h("div", { class: "rung-body" },
          h("div", { class: "rung-name" }, h("b", {}, t.name), h("span", { class: "small muted" }, `${STAGES[i]} · ${MAPS[i % MAPS.length].name} · rating ${t.rating.toFixed(2)}`)),
          h("div", { class: "small muted" }, t.report),
          h("div", { class: "mini-faces" }, ...t.players.map((p) => token(p.role, t.color, "face xs", p.name)))),
        now ? link("#/match/circuit", "Play", "btn sm") : done ? h("span", { class: "badge-good" }, "Beaten") : null);
    })),
    h("div", { class: "cta" }, champion ? link("#/match/circuit", "New run", "btn") : null, reset),
    h("p", { class: "small muted" }, `Titles: ${prog.titles.length ? prog.titles.map((x) => league.byId[x]?.name ?? x).join(", ") : "none yet"} · Record: ${prog.record.w} W · ${prog.record.l} L`),
  );
  if (champion) {
    // A finished run frees you to start another from the match page.
    const p = loadProgress(); p.run = null; localStorage.setItem("thrifty.progress.v2", JSON.stringify(p));
  }
}

export async function leaguePage(main: HTMLElement) {
  const league = await loadLeague();
  let pick = league.teams[0].id;
  const detail = h("div");
  const draw = () => {
    const t = league.byId[pick];
    detail.replaceChildren(h("div", { class: "block" },
      opponentCard(t),
      h("div", { class: "squad-row", style: { marginTop: "12px" } }, ...t.players.map((p) => proCard(p, { color: t.color, tag: t.tag }))),
      h("div", { class: "cta" }, h("button", { type: "button", class: "btn sm", onclick: () => { localStorage.setItem("thrifty.quick.us", t.id); location.hash = "#/match/quick"; } }, `Play as ${t.name}`))));
  };
  draw();
  main.append(
    h("div", { class: "kicker" }, "League"),
    h("h1", {}, `${league.teams.length} teams, ${league.teams.length * 5} players.`),
    h("p", { class: "big-line" }, "Every VCT 2026 partner team's latest five, rated from their real 2026 stats. Roles come from the agents each player played most; traits come from standout stats (first kills, clutches, headshots)."),
    h("div", { class: "block" }, teamPicker(league.teams, () => pick, (id) => { pick = id; draw(); })),
    detail,
    h("section", { class: "block" }, h("h2", {}, "Traits"),
      h("div", { class: "kv" }, ...Object.values(PASSIVES).filter((x) => x.why).flatMap((x) => [h("dt", {}, x.label), h("dd", {}, `${x.text} Given for: ${x.why}.`)]))),
  );
}

export function rolesPage(main: HTMLElement) {
  main.append(
    h("div", { class: "kicker" }, "Roles"),
    h("h1", {}, "Four roles, four big plays."),
    h("p", { class: "big-line" }, "Every player's role comes from the agents they played most in 2026. Each role has one big play that charges with kills, deaths and plants; you choose when to use it in the buy phase."),
    h("div", { class: "role-grid" }, ...ROLES.map((r) => {
      const u = ROLE_ULT[r];
      return h("div", { class: "block role-card" }, token(r, "#00713d", "face xl"),
        h("div", {}, h("h2", {}, r), h("div", { class: "chip ult" }, `${u.name} · ${u.cost} points`), h("p", { class: "small", style: { marginTop: "8px" } }, ULT_TEXT[u.kind])));
    })),
    h("section", { class: "block" }, h("h2", {}, "Traits"),
      h("div", { class: "kv" }, ...Object.values(PASSIVES).filter((x) => x.why).flatMap((x) => [h("dt", {}, x.label), h("dd", {}, `${x.text} Given for: ${x.why}.`)]))),
  );
}

export function rulesPage(main: HTMLElement) {
  const cell = (v: number) => {
    const pts = (1 / (1 + Math.exp(-v)) - 0.5) * 100;
    return h("td", { class: "r sw", style: { background: pts > 0 ? `rgba(210,47,39,${Math.min(0.5, pts / 7)})` : pts < 0 ? `rgba(21,86,200,${Math.min(0.5, -pts / 7)})` : undefined } }, `${pts > 0.05 ? "+" : ""}${pts.toFixed(1)}`);
  };
  const mapTabs = (body: (id: string) => HTMLElement) => {
    const el = h("div");
    const draw = (id: string) => el.replaceChildren(
      h("div", { class: "seg", role: "radiogroup", "aria-label": "Map" }, ...MAPS.map((m) => h("button", { type: "button", role: "radio", class: m.id === id ? "on" : "", "aria-checked": String(m.id === id), onclick: () => draw(m.id) }, m.name))),
      body(id));
    draw(MAPS[0].id);
    return el;
  };
  main.append(
    h("div", { class: "kicker" }, "How to play"),
    h("h1", {}, "The rules"),
    h("p", { class: "big-line" }, "Easier to learn by playing: ", link("#/match/learn", "the guided match"), " adds one thing per round."),
    h("section", { class: "block" }, h("h2", {}, "Winning"),
      h("p", {}, "First to 13 rounds. At 12–12 you go to overtime: everyone gets 5,000 each round and you have to win by two. Sides swap after round 12, and money resets for the second pistol round.")),
    h("section", { class: "block" }, h("h2", {}, "Players"),
      h("ul", { class: "rules" },
        h("li", {}, "Teams are the real VCT 2026 rosters. Each player's aim comes from their 2026 rating, so better players make their gear count for more."),
        h("li", {}, "Roles come from the agents each player played most. Traits come from standout stats: lots of first kills (Entry), a top clutch rate (Clutch), a top headshot rate (Headshot Machine), dying first a lot (Aggressive), or their role."),
        h("li", {}, "Enemy buy habits (save-happy or force-happy) come from each team's real 2026 buys where we have them. Which site they like is made up for the game."))),
    h("section", { class: "block" }, h("h2", {}, "Money"),
      h("ul", { class: "rules" },
        h("li", {}, "Every player has their own bank, like in the real game: 3,000 for a round win; 1,900 / 2,400 / 2,900 loss bonus for 1 / 2 / 3+ losses in a row; 200 per kill; 300 to every attacker when the spike goes down; 9,000 cap."),
        h("li", {}, "Players who survive a lost round get 1,000 instead of the loss bonus, but keep their gun and shield. Winners keep their stuff too and pick guns up off the floor."),
        h("li", {}, "A teammate can buy someone's gun for them (a drop). Shields and abilities you pay for yourself."),
        h("li", {}, "Who wins a round comes from a round model trained on pro VCT rounds: it looks at what both teams spent. Aim, traits and ults make your gear count for more."))),
    h("section", { class: "block" }, h("h2", {}, "A round"),
      h("ol", { class: "rules" },
        h("li", {}, h("b", {}, "Buy and plan. "), "The plan decides where your five go and what they can see. You decide who takes which spot: the first one in takes the duel, the last man usually keeps their gun, and on defense someone is often alone on a site."),
        h("li", {}, h("b", {}, "Move out. "), "You only see enemies within two corridors of your living players. If the teams meet on the way, there may be a duel, and first blood is worth a lot."),
        h("li", {}, h("b", {}, "The mid-round call. "), "Attackers pick a site. Defenders hold or rotate. Both sides decide at the same time, and throw their abilities with the call."),
        h("li", {}, h("b", {}, "The hit. "), "The game counts who gets to the site in time along that map's corridors. Late defenders help less the later they are, and stronger players with better guns count for more."),
        h("li", {}, h("b", {}, "The late call. "), "If it's going wrong and some of your players are alive, you retake or save.")),
      h("p", {}, "Teams have mid-round habits. The scouting report tells you theirs, and the call screen counts what they've done so far. Good teams are harder to read, and they learn yours: make the same call three times out of four and they'll start to expect it.")),
    h("section", { class: "block" }, h("h2", {}, "Abilities"),
      h("p", {}, "Everyone who buys gets one ability, set by their role. On a save you only have one if you kept it."),
      h("div", { class: "table-scroll" }, h("table", { class: "data" },
        h("thead", {}, h("tr", {}, ...["", "On attack", "On defense"].map((t) => h("th", {}, t)))),
        h("tbody", {}, ...ROLES.map((r) => { const a = ROLE_ABILITY[r]; return h("tr", {}, h("th", {}, h("span", { class: "ab-name" }, h("span", { html: abilityIcon(a) }), `${ABILITY[a].name} (${r})`)), h("td", { class: "small" }, ABILITY[a].atk), h("td", { class: "small" }, ABILITY[a].def)); })))),
      h("ul", { class: "rules" },
        h("li", {}, "Your team fills in a simple plan: throw everything where the noise is. That's fine, but you can do better."),
        h("li", {}, `What you don't throw carries over, even if its owner dies, and makes that player's next buy ${KEPT_VALUE} cheaper. You can throw one of each kind a round.`),
        h("li", {}, "The odds on gear already count on abilities being used well. So the % you see after the call is how yours did next to theirs, compared with a normal round."))),
    h("section", { class: "block" }, h("h2", {}, "Plans by map"),
      h("p", {}, "How much each plan helps the attackers if both captains then make good mid-round calls, in round win chance. Red is good for attackers, blue for defenders. The plan is only a nudge: a right or wrong mid-round call can move a round by 10 points or more."),
      mapTabs((id) => h("div", { class: "table-scroll" }, h("table", { class: "data swing" },
        h("thead", {}, h("tr", {}, h("th", {}, "Attack ↓  Defense →"), ...DEF_TACTICS.map((d) => h("th", { class: "r" }, d)))),
        h("tbody", {}, ...ATK_TACTICS.map((a, i) => h("tr", {}, h("th", {}, a), ...mapModel(id).plans[i].map(cell)))))))),
    h("section", { class: "block" }, h("h2", {}, "Ults, momentum and timeouts"),
      h("ul", { class: "rules" },
        h("li", {}, "Every kill, death and plant gives a player one ult point. When the bar is full you can use their role's big play in the buy phase. The enemy uses theirs on rounds where they buy, and you can see when theirs are ready."),
        h("li", {}, "Winning rounds builds momentum (up to ▲▲▲), and losing them tilts your team (down to ▼▼▼). Each step is a small edge or penalty in every fight."),
        h("li", {}, "You get two timeouts per half and one in overtime. A timeout clears tilt and gives you a small boost."))),
    h("section", { class: "block" }, h("h2", {}, "Late calls"),
      h("p", {}, "When a round is going wrong and some of your players are still alive, you choose: go for it (if it fails they die and lose their guns) or save (lose the round and run)."),
      h("ul", { class: "rules" },
        h("li", {}, "Your odds come from the numbers, the guns on both sides, how far your players are from the site, and whether they can come in from two sides. Clutch players make it more likely to work."),
        h("li", {}, "Saving isn't free. A player next to the enemy gets away half the time; three corridors off, always. Anyone caught loses their gun."),
        h("li", {}, "The enemy has the same choice, and you can hunt them down too."))),
    h("section", { class: "block" }, h("h2", {}, "Maps"),
      h("p", {}, "Players walk the corridors one at a time and can't see or shoot through walls, so a wrong rotate means a long run back. On Citadel that run is short; on Foundry mid only drops you back on the B lane."),
      h("p", { class: "small muted" }, "The maps are the game's own layouts, not copies of Valorant's."),
      h("div", { class: "maps" }, ...MAPS.map((m) => mapCard(m)))),
    h("p", { class: "small muted" }, "Want the real-world maths behind the buy advice? ", link("#/lab", "It's in the Lab.")),
  );
}
