// The match: draft, then every round's buy phase, the round on the map, and the end screen.
// Game rules live in ../game/sim.ts.
import { Engine } from "../engine";
import { mapCard, opponentCard, proCard, roleIcon, teamBadge, teamPicker, token } from "../game/cards";
import { PASSIVES, ROLE_ULT, ULT_TEXT, type Role } from "../game/roles";
import { loadLeague, proKey, type League } from "../game/league";
import { walkIn, type Beat } from "../game/choreo";
import { aimedAt, LEANS, other, spotted, type Habit, type Lean, type Site, type Use } from "../game/mid";
import { ABILITIES, ABILITY, abilityIcon, KEPT_VALUE, ROLE_ABILITY, works, type Ability } from "../game/abilities";
import { hops, navOf, spot, type Nav } from "../game/nav";
import { slotsOf, zoneName } from "../game/jobs";
import { buyTip, callTip, debrief, finishGuide, guideDone, LATE_TIP, LESSON, restartGuide, type Tip } from "../game/guide";
import { Arena, mapSvg, weaponSvg } from "../game/mapview";
import {
  clearMatch, dailyNumber, dailySetup, loadMatch, loadProgress, recordResult, rosterOf, saveMatch, sign,
  STAGES, startRun, today, type Mode,
} from "../game/progress";
import {
  brief, callKits, carries, defaultJobs, lastBeforeReset, ourTeamUse, callTimeout, counterOf, finishRound, grade, heldWeapon, kitCost, KITS, makePlan, newGame, openRound, phase,
  resolveCall, TEAM_CALLS, teamBuyName, theirCalls, ultCost, ultReady, usAttacking, WEAPONS,
  type Briefing, type Difficulty, type Ev, type Game, type Kit, type MidCall, type Opening, type Pending, type Player, type RoundLog,
} from "../game/sim";
import { ATK_ABOUT, ATK_TACTICS, DEF_ABOUT, DEF_TACTICS, MAP, MAPS, type Pro, type Team } from "../game/world";
import { barcode, credits, h, inkOn, k, mixBar, pct, price } from "../ui";

let enginePromise: Promise<Engine> | null = null;
const getEngine = () => (enginePromise ??= Engine.load("./data/"));

const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const gear = (p: { weapon: number; armor: number; kept?: boolean; role: Role }) => {
  const w = p.weapon ? WEAPONS[p.weapon].name : "";
  const a = p.armor >= 1000 ? "heavy shield" : p.armor ? "light shield" : "";
  return [w, a, p.kept ? ROLE_ABILITY[p.role] : ""].filter(Boolean).join(" + ") || "nothing";
};
const sideChip = (atk: boolean) => h("span", { class: `chip ${atk ? "atk" : "def"}` }, atk ? "Attacking" : "Defending");
const tacticName = (atk: boolean, t: number) => (atk ? ATK_TACTICS : DEF_TACTICS)[t];

interface Ctx { mode: Mode; g: Game; chances: (number | null)[]; date?: string }

export async function matchPage(main: HTMLElement, mode = "quick") {
  const root = h("div", { class: "captain" });
  main.append(root);
  getEngine(); // start loading early
  root.append(h("div", { class: "loading" }, "Loading the league…"));
  const league = await loadLeague();
  if (mode === "continue") {
    const s = loadMatch();
    if (!s) { location.hash = "#/"; return; }
    run(root, { mode: s.mode, g: s.g, chances: s.chances, date: s.date }, league);
  } else if (mode === "daily") dailyIntro(root, league);
  else if (mode === "circuit") circuitIntro(root, league);
  else if (mode === "learn") learn(root, league);
  else quickSetup(root, league);
}

// ---------- before the map ----------

/** The guided match: a decent team against the weakest one, attacking first on the simplest map. */
function learn(root: HTMLElement, league: League, sure = false) {
  const saved = loadMatch();
  if (saved && !sure) {
    // There's one save slot, so don't throw away a map without asking.
    root.replaceChildren(h("div", { class: "block" }, h("h2", {}, "You have a map in progress"),
      h("p", {}, `${saved.g.score[0]}–${saved.g.score[1]} vs ${saved.g.team.name}. Starting the guided match replaces it.`),
      h("div", { class: "cta" }, h("a", { class: "btn", href: "#/match/continue" }, "Continue that map"),
        h("button", { class: "btn ghost", type: "button", onclick: () => learn(root, league, true) }, "Start the guide"))));
    return;
  }
  restartGuide();
  const ranked = league.teams.slice().sort((a, b) => b.rating - a.rating);
  const us = ranked[Math.floor(ranked.length / 4)], them = ranked[ranked.length - 1];
  const g = newGame({ difficulty: 0, us: us.players, usTeam: us, team: { ...them, difficulty: 0 }, map: "kiln", attackFirst: true });
  run(root, { mode: "learn", g, chances: [] }, league);
}

/** The round of the guide we're in; a normal match has everything. */
const lessonOf = (ctx: Ctx) => (ctx.mode === "learn" && !guideDone() ? ctx.g.round : Infinity);
function coachCard(tip: Tip, skip?: () => void): HTMLElement {
  return h("div", { class: "coach", role: "note" },
    h("div", {}, h("div", { class: "kicker" }, tip.step ?? "Guide"), h("b", { class: "coach-t" }, tip.title), h("p", {}, tip.text)),
    skip ? h("button", { type: "button", class: "btn ghost sm", onclick: skip }, "Skip the guide") : null);
}

function seg(opts: string[], get: () => number, set: (i: number) => void) {
  const el = h("div", { class: "seg", role: "radiogroup" });
  const draw = () => el.replaceChildren(...opts.map((o, i) => h("button", {
    type: "button", class: get() === i ? "on" : "", role: "radio", "aria-checked": String(get() === i),
    onclick: () => { set(i); draw(); },
  }, o)));
  draw();
  return el;
}

function rosterBlock(title: string, players: Pro[], t: { color: string; tag: string }): HTMLElement {
  return h("div", { class: "block" }, h("div", { class: "row-label" }, title),
    h("div", { class: "squad-row" }, ...players.map((p) => proCard(p, { color: t.color, tag: t.tag }))));
}

function startBar(label: string, go: () => void): HTMLElement {
  return h("div", { class: "start-bar" }, h("button", { class: "btn lock", type: "button", onclick: go }, label));
}

function quickSetup(root: HTMLElement, league: League) {
  const teams = league.teams;
  let usId = localStorage.getItem("thrifty.quick.us") ?? teams[0].id;
  if (!league.byId[usId]) usId = teams[0].id;
  let themId = teams.find((t) => t.id !== usId && t.region === league.byId[usId].region)?.id ?? teams[1].id;
  let mapI = Math.floor(Math.random() * MAPS.length), diff: Difficulty = 1, side = 2;
  const opp = h("div"), agents = h("div"), maps = h("div", { class: "maps" });
  const drawOpp = () => opp.replaceChildren(opponentCard(league.byId[themId]));
  const drawAgents = () => agents.replaceChildren(rosterBlock(`Your five: ${league.byId[usId].name}`, league.byId[usId].players, league.byId[usId]));
  const drawMaps = () => maps.replaceChildren(...MAPS.map((m, i) => mapCard(m, { on: i === mapI, onclick: () => { mapI = i; drawMaps(); } })));
  drawOpp(); drawAgents(); drawMaps();
  root.replaceChildren(
    h("div", { class: "kicker" }, "Quick map"),
    h("h1", {}, "Any two teams, any map."),
    h("div", { class: "setup-grid" },
      h("div", { class: "block setup" }, h("div", { class: "row-label" }, "You captain"),
        teamPicker(teams, () => usId, (id) => { usId = id; if (themId === id) themId = teams.find((t) => t.id !== id)!.id; drawAgents(); drawOpp(); }, () => "")),
      h("div", { class: "block setup" }, h("div", { class: "row-label" }, "Against"),
        teamPicker(teams, () => themId, (id) => { themId = id; drawOpp(); }, () => usId), opp)),
    agents,
    h("div", { class: "setup-grid" },
      h("div", { class: "block setup" }, h("div", { class: "row-label" }, "Map"), maps),
      h("div", { class: "block setup" },
        h("div", { class: "setup-row" }, h("span", { class: "row-label" }, "Their form"),
          seg(["Off day", "Normal", "On fire"], () => diff, (i) => { diff = i as Difficulty; })),
        h("div", { class: "setup-row" }, h("span", { class: "row-label" }, "First half"),
          seg(["Attack", "Defense", "Coin flip"], () => side, (i) => (side = i))))),
    startBar("Start the map", () => {
      localStorage.setItem("thrifty.quick.us", usId);
      const g = newGame({ difficulty: diff, us: league.byId[usId].players, usTeam: league.byId[usId], team: { ...league.byId[themId], difficulty: diff }, map: MAPS[mapI].id, attackFirst: side === 2 ? undefined : side === 0 });
      run(root, { mode: "quick", g, chances: [] }, league);
    }),
  );
}

function circuitIntro(root: HTMLElement, league: League) {
  const prog = loadProgress();
  const run0 = prog.run;
  if (!run0) {
    // Pick the team you'll take through the run.
    let pick = league.teams[Math.min(10, league.teams.length - 1)].id;
    const preview = h("div");
    const drawPreview = () => preview.replaceChildren(h("div", { class: "squad-row" }, ...league.byId[pick].players.map((p) => proCard(p, { color: league.byId[pick].color, tag: league.byId[pick].tag, compact: true }))));
    drawPreview();
    root.replaceChildren(
      h("div", { class: "kicker" }, "Champions run"),
      h("h1", {}, "Pick your team."),
      h("p", { class: "big-line" }, "Six matches, each against a stronger team, ending with the best team in the world. Beat a team and you can sign one of their players."),
      h("div", { class: "block" }, teamPicker(league.teams, () => pick, (id) => { pick = id; drawPreview(); }), h("div", { style: { marginTop: "12px" } }, preview)),
      startBar("Start the run", () => { startRun(league, pick); circuitIntro(root, league); }),
    );
    return;
  }
  if (run0.stage >= run0.opponents.length) { location.hash = "#/circuit"; return; }
  const team = league.byId[run0.opponents[run0.stage]];
  const mine = league.byId[run0.team];
  const map = MAPS[run0.stage % MAPS.length];
  const players = rosterOf(league, run0);
  let side = 2;
  root.replaceChildren(
    h("div", { class: "kicker" }, `Champions run · ${STAGES[run0.stage]} (${run0.stage + 1} of ${run0.opponents.length})`),
    h("h1", { class: "vs-title" }, teamBadge(mine, true), ` ${mine.name} vs ${team.name} `, teamBadge(team, true)),
    h("div", { class: "setup-grid" },
      h("div", { class: "block" }, opponentCard(team)),
      h("div", { class: "block setup" }, h("div", { class: "row-label" }, "Map"), mapCard(map),
        h("div", { class: "setup-row" }, h("span", { class: "row-label" }, "First half"),
          seg(["Attack", "Defense", "Coin flip"], () => side, (i) => (side = i))))),
    rosterBlock("Your five", players, mine),
    startBar("Start the map", () => {
      const g = newGame({ us: players, usTeam: mine, team, map: map.id, attackFirst: side === 2 ? undefined : side === 0 });
      run(root, { mode: "circuit", g, chances: [] }, league);
    }),
  );
}

function dailyIntro(root: HTMLElement, league: League) {
  const date = today();
  const d = dailySetup(date, league);
  const prog = loadProgress();
  const done = prog.daily[date];
  const map = MAP[d.map];
  root.replaceChildren(...[
    h("div", { class: "kicker" }, `Daily map #${dailyNumber(date)}`),
    h("h1", { class: "vs-title" }, teamBadge(d.us, true), ` ${d.us.name} vs ${d.team.name} `, teamBadge(d.team, true)),
    h("p", { class: "big-line" }, "Same teams, same players, same seed for everyone today. Your buys and calls are the only difference. Post your score."),
    done ? h("div", { class: "block daily-done" }, h("b", {}, `Today: ${done.score[0]}–${done.score[1]}`),
      h("pre", { class: "share-text" }, done.text), shareButton(done.text),
      h("p", { class: "small muted" }, "You can play it again for fun. Only your first run counts.")) : null,
    h("div", { class: "setup-grid" },
      h("div", { class: "block" }, h("div", { class: "row-label" }, `You captain ${d.us.name}`),
        h("div", { class: "squad-row" }, ...d.players.map((p) => proCard(p, { color: d.us.color, tag: d.us.tag, compact: true }))),
        h("p", { class: "small muted" }, `You start on ${d.attackFirst ? "attack" : "defense"}.`)),
      h("div", { class: "block" }, opponentCard(d.team), h("div", { style: { marginTop: "12px" } }, mapCard(map)))),
    startBar(done ? "Play again (won't count)" : "Start today's map", () => {
      const g = newGame({ seed: d.seed, us: d.players, usTeam: d.us, team: d.team, map: d.map, attackFirst: d.attackFirst, difficulty: d.difficulty });
      run(root, { mode: "daily", g, chances: [], date }, league);
    }),
  ].filter((x): x is HTMLElement => !!x));
}

function shareButton(text: string): HTMLElement {
  const b = h("button", { class: "btn ghost sm", type: "button" }, "Copy result") as HTMLButtonElement;
  b.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(text); b.textContent = "Copied!"; }
    catch { b.textContent = "Select the text above to copy"; }
  });
  return b;
}

// ---------- the map ----------

async function run(root: HTMLElement, ctx: Ctx, league: League) {
  root.replaceChildren(h("div", { class: "loading" }, "Loading the map…"));
  const engine = await getEngine();
  const { g, chances } = ctx;
  const board = h("div", { class: "board" });
  const stage = h("div");
  root.replaceChildren(board, stage);
  const firstRun = !(ctx.mode === "daily" && loadProgress().daily[ctx.date ?? ""]);

  const drawBoard = (b: Briefing | null) => {
    const atk = usAttacking(g);
    const ph = phase(g);
    const chance = b?.chance ?? null;
    board.replaceChildren(...[
      h("div", { class: "sb" },
        h("div", { class: "sb-team us" }, h("span", { class: "sb-name" }, "You", momentum(g.morale[0])), h("b", {}, String(g.score[0]))),
        h("div", { class: "sb-mid" },
          h("div", { class: "sb-round" }, g.over ? "Final" : `Round ${g.round}${ph === "pistol" ? " · pistol" : ph === "ot" ? " · overtime" : ""} · ${MAP[g.map].name}`),
          g.over ? null : sideChip(atk)),
        h("div", { class: "sb-team them" }, h("b", {}, String(g.score[1])), h("span", { class: "sb-name" }, teamBadge(g.team), momentum(g.morale[1])))),
      strip(g),
      chance !== null && !g.over ? meter(chance) : null,
    ].filter((x): x is HTMLElement => !!x));
  };

  const book: JobBook = {};
  const loop = async () => {
    while (!g.over) {
      if (!root.isConnected) return;
      saveMatch(ctx.mode, g, chances, ctx.date);
      const b = await brief(g, engine);
      chances.push(b.chance);
      drawBoard(b);
      const orders = await buyPhase(stage, g, b, book, () => drawBoard(b), () => lessonOf(ctx));
      const op = openRound(g, engine, b, orders.kits, orders);
      const lesson = lessonOf(ctx);
      const log = await playRound(stage, g, engine, op, lesson);
      drawBoard(null);
      if (!g.over) await afterRound(stage, g, log, lesson !== Infinity ? debrief(log) : null);
    }
    drawBoard(null);
    const share = shareText(ctx, g);
    if (ctx.mode === "learn") finishGuide();
    if (ctx.mode === "learn" || (ctx.mode === "daily" && !firstRun)) clearMatch(); else recordResult(ctx.mode, g, ctx.date, share);
    endScreen(stage, ctx, league, share, firstRun);
  };
  loop().catch((e) => stage.replaceChildren(h("div", { class: "block" }, h("h2", {}, "Something went wrong"), h("p", { class: "muted" }, String(e)))));
}

function momentum(m: number): HTMLElement {
  const label = m > 0 ? `Momentum +${m}` : m < 0 ? `Tilted ${m}` : "Steady";
  return h("span", { class: `mo ${m > 0 ? "up" : m < 0 ? "down" : ""}`, title: `${label}: ${m >= 0 ? "a small edge" : "a small penalty"} in each fight. Timeouts reset tilt.` },
    m > 0 ? "▲".repeat(m) : m < 0 ? "▼".repeat(-m) : "•");
}

function strip(g: Game): HTMLElement {
  const cells: HTMLElement[] = [];
  g.log.forEach((r, i) => {
    if (i === 12) cells.push(h("i", { class: "half" }));
    cells.push(h("span", { class: r.won ? "w" : "l", title: `Round ${r.round}: ${r.won ? "won" : "lost"} (${r.usBuy} vs ${r.themBuy})` }));
  });
  return h("div", { class: "strip", "aria-label": `Rounds so far: ${g.log.map((r) => (r.won ? "W" : "L")).join(" ")}` }, ...cells);
}

function meter(v: number): HTMLElement {
  return h("div", { class: "meter", title: "Chance to win the map from here if both captains buy like the solver" },
    h("span", { class: "small muted" }, "Map win chance"),
    h("div", { class: "meter-track" }, h("div", { class: "meter-fill", style: { width: pct(v, 1) } })),
    h("b", { class: "num" }, pct(v)));
}

function ultPips(p: Player): HTMLElement {
  const c = ultCost(p);
  return h("span", { class: `pips${ultReady(p) ? " ready" : ""}`, title: `Ult ${ROLE_ULT[p.role].name}: ${p.ult}/${c} points` },
    ...Array.from({ length: c }, (_, i) => h("i", { class: i < p.ult ? "on" : "" })));
}

// ---------- buy phase ----------

interface BuyOut { kits: Kit[]; tactic: number; ults: number[]; aim: Site; jobs: number[] }
/** Job changes the captain made, by plan, kept for the rest of the map. */
type JobBook = Record<string, number[]>;

function buyPhase(stage: HTMLElement, g: Game, b: Briefing, book: JobBook, redrawBoard: () => void, lessonNow: () => number): Promise<BuyOut> {
  return new Promise((resolve) => {
    const ph = phase(g);
    const atk = usAttacking(g);
    let kits = callKits(g.us, 3, ph);
    let tactic = atk ? 3 : 2;
    let aim: Site = "A";
    let held: number | null = null; // the slot picked up for a swap
    const bookKey = () => `${atk ? "atk" : "def"}${tactic}${atk && tactic === 2 ? aim : ""}`;
    const aimNow = (): Site => (atk && tactic < 2 ? (tactic === 0 ? "A" : "B") : aim);
    const jobsNow = () => book[bookKey()] ?? defaultJobs(g, true, kits, tactic, aimNow());
    const ults = new Set<number>();
    let analystOpen = false;
    const usA = g.usFirstAttack;

    const draw = () => {
      const lesson = lessonNow(), has = (l: number) => lesson >= l; // the guide hides what it hasn't got to yet
      const plan = makePlan(g.us, kits);
      const gr = b.adv ? grade(b, usA, plan.L) : null;
      const revealed = [...ults].some((i) => ROLE_ULT[g.us[i].role].kind === "reveal");
      const squad = h("div", { class: "squad" }, ...g.us.map((p, i) => playerCard(p, i, plan)));

      const tactics = h("div", { class: "tactics" },
        h("div", { class: "row-label" }, atk ? "Attack plan" : "Defense setup"),
        h("div", { class: "tac-grid" }, ...(atk ? ATK_TACTICS : DEF_TACTICS).map((name, t) => h("button", {
          type: "button", class: `tac${tactic === t ? " on" : ""}${revealed && counterOf(g.map, atk, b.themTactic) === t ? " best" : ""}`,
          "aria-pressed": String(tactic === t), onclick: () => { tactic = t; held = null; draw(); },
        }, h("b", {}, name), h("span", {}, (atk ? ATK_ABOUT : DEF_ABOUT)[t])))),
        revealed ? h("div", { class: "scouted" }, "Scouted: they're running ", h("b", {}, tacticName(!atk, b.themTactic)), ". Best answer is highlighted.") : null);

      const m = MAP[g.map], nav = navOf(m);
      const jobs = jobsNow(), slots = slotsOf(nav, atk, tactic, aimNow());
      const lineup = h("div", { class: "lineup" },
        h("div", { class: "row-label" }, "Who goes where",
          atk && tactic === 2 ? h("button", { type: "button", class: "btn ghost xs", onclick: () => { aim = other(aim); held = null; draw(); } }, `Splitting ${aim} · change`) : null,
          book[bookKey()] ? h("button", { type: "button", class: "btn ghost xs", onclick: () => { delete book[bookKey()]; held = null; draw(); } }, "Reset") : null),
        h("div", { class: "lineup-map" }, h("div", { class: "lm-art", html: mapSvg(m) }),
          ...slots.map((sl, i) => {
            const [x, y] = spot(nav, sl.zone, true, i);
            return h("div", { class: `lm-tok${held === i ? " on" : ""}`, title: g.us[jobs[i]].name, style: { left: `${x}%`, top: `${(y / 64) * 100}%` } }, token(g.us[jobs[i]].role, "#1556c8", "face"));
          })),
        h("div", { class: "slots" }, ...slots.map((sl, i) => h("button", {
          type: "button", class: `slot${held === i ? " on" : ""}${sl.first || sl.last || sl.solo ? " key" : ""}`, "aria-pressed": String(held === i), title: sl.about,
          onclick: () => {
            if (held === null) held = i;
            else {
              if (held !== i) { const o = jobs.slice(); [o[held], o[i]] = [o[i], o[held]]; book[bookKey()] = o; }
              held = null;
            }
            draw();
          },
        }, token(g.us[jobs[i]].role, g.usTeam.color, "face xs"), h("b", {}, g.us[jobs[i]].name),
          h("span", {}, / Site$/.test(zoneName(m, nav, sl.zone)) ? sl.job : `${sl.job} · ${zoneName(m, nav, sl.zone)}`)))),
        h("div", { class: "small muted" }, held !== null ? `Swap ${g.us[jobs[held]].name} with… (${slots[held].about})`
          : atk ? "Tap two players to swap. First in takes the duel, last man usually keeps their gun." : "Tap two players to swap. Better players hold longer, so think about who's alone."));

      const calls = ph === "pistol"
        ? h("p", { class: "muted small", style: { margin: "0" } }, "Pistol round: everyone spends their 800 on a light shield and abilities. Pick a plan and lock it in.")
        : h("div", { class: "calls" }, h("span", { class: "row-label" }, "Team buy"),
          ...TEAM_CALLS.map((name, c) => h("button", { type: "button", class: "btn ghost sm", onclick: () => { kits = callKits(g.us, c, ph); draw(); } }, name)));
      // What you're about to buy, as a till receipt.
      const line = (a: string, b: string, cls = "") => h("div", { class: `rc-line ${cls}` }, h("span", {}, a), h("span", {}, b));
      const summary = h("div", { class: "till" }, h("div", { class: "receipt" },
        h("div", { class: "rc-items" },
          ...g.us.map((p, i) => line(`${p.name} · ${kits[i].id <= 0 ? (p.weapon ? `keeps ${WEAPONS[p.weapon].name}` : kits[i].id < 0 ? "Pistol" : "Save") : WEAPONS[heldWeapon(p, kits[i])].name}`, credits(kitCost(p, kits[i]).total))),
          ...plan.drops.map((d) => line(`  ${g.us[d.from].name} pays for ${g.us[d.to].name}`, credits(d.amount), "sub"))),
        line("Total", credits(g.us.reduce((s, p, i) => s + kitCost(p, kits[i]).total, 0)), "total"),
        line("Left in the bank", credits(plan.left.reduce((s, x) => s + x, 0))),
        line("Team loadout", credits(plan.L)),
        gr ? line("Counts as", teamBuyName(gr.buy), "strong") : null));
      const tip = lesson === Infinity ? null : buyTip(g.round, atk, g.log.length ? g.log[g.log.length - 1].won : null, gr ? teamBuyName(gr.best) : null);
      const coach = tip && coachCard(tip, lesson < LESSON.done ? () => { finishGuide(); draw(); } : undefined);

      const read = b.read;
      const t = g.team;
      const w = atk ? t.def : t.atk;
      const wsum = w.reduce((s, x) => s + x, 0);
      const enemy = h("div", { class: "intel" },
        h("div", { class: "row-label" }, "Enemy", teamBadge(t)),
        h("div", { class: "enemy-row" }, ...g.them.map((p) => h("div", { class: "en" }, token(p.role, g.team.color, "face sm", p.name),
          h("span", { class: "en-w", html: p.weapon ? weaponSvg(p.weapon) : "" }), ultReady(p) ? h("span", { class: "ult-ready", title: `${p.name}'s ult (${ROLE_ULT[p.role].name}) is ready: ${ULT_TEXT[ROLE_ULT[p.role].kind]}` }, "ULT") : null))),
        h("div", {}, h("b", { class: "read" }, `${k(read.lo)}–${k(read.hi)}`), h("span", { class: "muted small" }, b.intel ? " in their bank (drone read)" : " in their bank (your guess)")),
        h("div", { class: "small muted" }, ph === "pistol" ? "Everyone starts with 800."
          : `${read.guns} SMG${read.guns === 1 ? "" : "s"} or better kept · ${read.shields} shield${read.shields === 1 ? "" : "s"} kept · ${read.streak ? `lost the last ${read.streak === 1 ? "round" : read.streak}` : "won the last round"}`),
        b.intel ? h("div", { class: "small" }, h("b", {}, "They usually run: "),
          (atk ? DEF_TACTICS : ATK_TACTICS).map((n, i) => `${n} ${Math.round((w[i] / wsum) * 100)}%`).join(" · ")) : null);

      const analyst = h("div", { class: "intel" });
      if (b.adv && b.usMix && b.themMix) {
        if (analystOpen) {
          const best = gr ? gr.best : b.usMix.indexOf(Math.max(...b.usMix));
          analyst.append(h("div", { class: "row-label" }, "Analyst (the solver)"),
            h("div", {}, "Best buy: ", h("b", { class: "gold" }, teamBuyName(best)), gr && gr.loss > 0.002 ? h("span", { class: "muted" }, ` · yours costs ${(gr.loss * 100).toFixed(1)}% map chance`) : null),
            h("div", { class: "small muted", style: { marginTop: "6px" } }, "What they'll probably buy"),
            mixBar(b.themMix, { height: 18 }));
        } else {
          analyst.append(h("div", { class: "row-label" }, "Analyst"),
            h("button", { type: "button", class: "btn ghost sm", disabled: g.analyst <= 0 ? true : undefined,
              onclick: () => { g.analyst--; analystOpen = true; draw(); } }, g.analyst > 0 ? `Ask (${g.analyst} left this map)` : "No calls left"),
            h("div", { class: "small muted" }, "Shows the solver's buy and what the enemy is likely to buy."));
        }
      }

      const timeout = h("div", { class: "intel" },
        h("div", { class: "row-label" }, "Timeout"),
        h("button", { type: "button", class: "btn ghost sm", disabled: g.timeouts[0] <= 0 || g.morale[0] >= 1 ? true : undefined,
          onclick: () => { callTimeout(g); redrawBoard(); draw(); } },
          g.timeouts[0] > 0 ? `Call timeout (${g.timeouts[0]} left)` : "None left this half"),
        h("div", { class: "small muted" }, g.morale[0] < 0 ? "Your team is tilted. A timeout resets it and gives a small boost." : "Use it when the team is tilted (after losses in a row)."));

      const lock = h("button", { class: "btn lock", type: "button", disabled: plan.ok ? undefined : true, onclick: () => resolve({ kits, tactic, ults: [...ults], aim: aimNow(), jobs: jobsNow() }) },
        plan.ok ? "Lock in" : plan.why);
      stage.replaceChildren(h("div", { class: "buy" }, coach,
        h("div", { class: `buy-main${has(LESSON.buy) ? "" : " plan-first"}` }, squad, h("div", { class: `block planner${has(LESSON.jobs) ? "" : " solo"}` }, tactics, has(LESSON.jobs) ? lineup : null)),
        h("div", { class: "buy-side" }, calls, has(LESSON.buy) ? summary : null, lock,
          has(LESSON.buy) ? h("div", { class: "notices" }, enemy, has(LESSON.extras) ? timeout : null, has(LESSON.extras) ? analyst : null) : null)));
    };

    const playerCard = (p: Player, i: number, plan: ReturnType<typeof makePlan>) => {
      const ult = ROLE_ULT[p.role];
      const ready = ultReady(p), lesson = lessonNow();
      const card = h("div", { class: `pcard${ults.has(i) ? " ulting" : ""}`, style: { "--hc": g.usTeam.color, "--hi": inkOn(g.usTeam.color) } },
        h("div", { class: "pc-top" }, token(p.role, g.usTeam.color, "face lg"),
          h("div", { class: "pc-id" }, h("b", {}, p.name), h("span", { class: "hc-role small" }, roleIcon(p.role), p.role),
            h("span", { class: "chip trait", title: PASSIVES[p.passive].text }, PASSIVES[p.passive].label))),
        h("div", { class: "pc-bank" }, h("span", { class: "small muted" }, "Bank"), price(p.bank)),
        lesson < LESSON.buy ? null : h("div", { class: "small muted pc-kept" }, p.weapon || p.armor || (p.kept && lesson >= LESSON.abilities) ? `Kept: ${gear(lesson >= LESSON.abilities ? p : { ...p, kept: false })}` : "Nothing kept"),
        lesson < LESSON.abilities ? null : (() => {
          const a = ROLE_ABILITY[p.role], has = carries(p, kits[i]);
          return h("div", { class: `pc-ab${has ? "" : " no"}`, title: ABILITY[a][atk ? "atk" : "def"] },
            h("span", { html: abilityIcon(a) }), has ? `${ABILITY[a].name}${p.kept ? ` · ${KEPT_VALUE} off` : ""}` : `No ${ABILITY[a].name.toLowerCase()} on a save`);
        })(),
        lesson < LESSON.extras ? null : h("div", { class: "pc-ult" }, ultPips(p),
          h("button", { type: "button", class: `ultbtn${ults.has(i) ? " on" : ""}`, disabled: ready ? undefined : true,
            title: `${ult.name}: ${ULT_TEXT[ult.kind]}`, "aria-pressed": String(ults.has(i)),
            onclick: () => { if (ults.has(i)) ults.delete(i); else ults.add(i); draw(); } },
            ready ? (ults.has(i) ? `${ult.name}!` : `Use ${ult.name}`) : ult.name)));
      if (ph !== "pistol") {
        const btns = h("div", { class: "kits" });
        for (const kit of KITS) {
          if (kit.weapon > 0 && kit.weapon < p.weapon) continue; // a worse gun than the one you hold
          const trial = kits.slice(); trial[i] = kit;
          const ok = makePlan(g.us, trial).ok;
          const c = kitCost(p, kit);
          const keeps = kit.weapon > 0 && kit.weapon === p.weapon;
          const label = kit.id === 0 && p.weapon ? `Save (${WEAPONS[p.weapon].name})` : kit.name;
          btns.append(h("button", {
            type: "button", class: `kit${kits[i] === kit ? " on" : ""}`, disabled: ok ? undefined : true,
            "aria-pressed": String(kits[i] === kit),
            onclick: () => { kits = trial; draw(); },
          }, h("span", { class: "kit-n" }, label), h("span", { class: "kit-g", html: weaponSvg(heldWeapon(p, kit)) }), keeps ? h("small", { class: "kept" }, "kept") : null, price(c.total)));
        }
        card.append(btns);
      }
      const got = plan.drops.filter((d) => d.to === i).map((d) => g.us[d.from].name);
      const gave = plan.drops.filter((d) => d.from === i).map((d) => g.us[d.to].name);
      if (lesson >= LESSON.buy) card.append(h("div", { class: "small pc-after" },
        `${credits(plan.left[i])} left`,
        got.length ? h("span", { class: "gold" }, ` · drop from ${got.join(", ")}`) : null,
        gave.length ? h("span", { class: "muted" }, ` · drops for ${gave.join(", ")}`) : null,
        p.passive === "hothead" && kits[i].weapon < 2 && heldWeapon(p, kits[i]) < 2 && ph === "normal" ? h("div", { class: "warn small" }, "Might not listen…") : null));
      return card;
    };
    draw();
  });
}


// ---------- the round ----------

/** Time to walk one corridor at normal speed. Keep it a little above the .tok transition in styles/match.css, or tokens cut corners. */
const STEP = 380;
const SPEEDS = [1, 1.5, 2];
let speed = (() => { try { const s = Number(localStorage.getItem("thrifty.speed")); return SPEEDS.includes(s) ? s : 1; } catch { return 1; } })();

async function playRound(stage: HTMLElement, g: Game, engine: Engine, op: Opening, lesson: number): Promise<RoundLog> {
  let fast = reduceMotion();
  const wait = (ms: number) => new Promise((r) => setTimeout(r, fast ? 0 : ms / speed));
  const arena = new Arena(g, op);
  const atk = op.usAttack;
  const odds = h("b", { class: "num" }, pct(op.gearOdds));
  const oddsLabel = h("span", { class: "small muted" }, "Odds on gear");
  const head = h("div", { class: "round-head" },
    h("div", {}, h("span", { class: "muted small" }, "You"), h("b", {}, op.phase === "pistol" ? "Pistols" : buyLabel(op)),
      h("span", { class: "small" }, tacticName(atk, op.usTactic))),
    h("div", { class: "vs" }, oddsLabel, odds),
    h("div", {}, h("span", { class: "muted small" }, g.team.name), h("b", {}, op.phase === "pistol" ? "Pistols" : teamBuyName(op.themCall)),
      h("span", { class: "small reveal-t" }, "plan: ?")));
  const skip = h("button", { type: "button", class: "btn ghost sm" }, "Skip ahead");
  skip.addEventListener("click", () => { fast = true; });
  const pace = h("button", { type: "button", class: "btn ghost sm" });
  const setPace = () => { pace.textContent = `Speed ${speed}×`; arena.el.style.setProperty("--glide", `${0.33 / speed}s`); };
  pace.addEventListener("click", () => {
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    try { localStorage.setItem("thrifty.speed", String(speed)); } catch { /* private window */ }
    setPace();
  });
  setPace();
  const notes = h("div", { class: "round-notes" });
  const box = h("div", { class: "block round" }, head, arena.el, Arena.loadouts(g, op), notes, h("div", { class: "cta" }, skip, pace));
  stage.replaceChildren(box);
  box.scrollIntoView?.({ block: "start" });
  const note = (text: string | Node, cls = "") => notes.append(h("div", { class: `rn ${cls}` }, text));

  for (const i of op.hotheads) note(`${g.us[i].name} ignored the call and bought an SMG.`, "warn");
  for (const i of op.ultsUs) note(`${g.us[i].name}: ${ROLE_ULT[g.us[i].role].name}!`, "gold");
  for (const i of op.ultsThem) note(`${g.them[i].name} (${g.team.tag}) pops ${ROLE_ULT[g.them[i].role].name}.`, "bad");

  // Fog of war until the calls are in: you see what your living players can spot.
  const up = new Set([0, 1, 2, 3, 4]);
  const look = (s: { us: string[]; them: string[] }) => arena.show(op.recon ? "all" : spotted(arena.nav, s.us.filter((_, i) => up.has(i)), s.them));
  arena.show(op.recon ? "all" : []);
  await wait(250);
  // Defenders walk out to their setup while the attackers wait behind the barrier.
  for (const s of walkIn(arena.nav, op.start, atk).slice(1)) { arena.step(s); if (!op.recon) arena.show([]); await wait(STEP); }
  look(op.start);
  await wait(450);

  // Beat by beat: everyone walks one corridor, then any fight in reach happens.
  let hitOn: Site | null = null; // the site being hit, until someone gets there
  const play = async (beats: Beat[], fog = false) => {
    for (const bt of beats) {
      arena.step(bt);
      if (hitOn) {
        const zone = arena.nav.siteZone[hitOn], alive = atk ? arena.us : arena.them;
        if ((atk ? bt.us : bt.them).some((z, i) => alive[i].alive && zone.includes(z))) { hitOn = null; arena.hit(); }
      }
      if (fog) look(bt);
      const fights = bt.ev.filter((e) => e.t !== "end");
      await wait(fights.length ? STEP + 80 : STEP);
      for (const e of fights) {
        if (e.t === "kill") { arena.kill(e.us, e.killer, e.victim, e.weapon); if (!e.us) up.delete(e.victim); }
        else if (e.t === "plant") arena.plant(e.us, e.by, e.site);
        else if (e.t === "revive") arena.revive(e.us, e.who, e.by);
      }
      if (fights.length) await wait(e2ms(fights));
    }
  };
  const e2ms = (evs: Ev[]) => (evs.some((e) => e.t === "plant") ? 800 : 520);
  await play(op.opening, true);
  look({ us: op.choreo.us, them: op.choreo.them });
  if (op.duel) {
    const d = op.duel;
    note(d.usWins ? `First blood: ${g.us[d.us].name} drops ${g.them[d.them].name} on the way out.` : `First blood to them: ${g.them[d.them].name} drops ${g.us[d.us].name}.`, d.usWins ? "good" : "bad");
  }

  // The mid-round call.
  const standing = (zs: string[], alive: boolean[]) => zs.filter((_, i) => alive[i]);
  const ours = standing(op.choreo.us, op.choreo.usAlive), theirs = standing(op.choreo.them, op.choreo.themAlive);
  const mid = await midCall(box, g, op, arena, lesson);
  fast = reduceMotion();
  const pd = resolveCall(g, engine, op, mid.call, mid.use);
  arena.abilities(true, atk, atk ? { ...pd.thrown.us, recon: undefined } : pd.thrown.us, theirs, pd.site);
  arena.abilities(false, !atk, pd.thrown.them, ours, pd.site);
  hitOn = pd.site;
  arena.show("all");
  (head.querySelector(".reveal-t") as HTMLElement).textContent = tacticName(!atk, pd.themTactic);
  oddsLabel.textContent = "Odds now";
  odds.textContent = pct(pd.pWin);
  odds.classList.add(pd.pWin >= pd.gearOdds ? "up" : "down");
  arena.say(atk ? `Go ${pd.site}!` : pd.usMid === "hold" ? "Hold your spots" : `Rotate ${pd.usMid}`);
  note(callStory(pd), pd.swing > 0.1 ? "good" : pd.countered || pd.swing < -0.1 ? "bad" : "muted");
  const thrown = abilityStory(pd);
  if (thrown) note(thrown, pd.abilSwing > 0.03 ? "good" : pd.abilSwing < -0.03 ? "bad" : "muted");
  await play(pd.beats);
  arena.clearSmoke();

  let decision: "retake" | "save" | null = null;
  if (pd.call) {
    fast = reduceMotion();
    decision = await lateCall(box, g, pd, lesson !== Infinity && !g.log.some((r) => r.call));
    note(decision === "retake" ? "You go for it…" : "You call the save. Run!", "gold");
  } else if (pd.aiCall) {
    const a = pd.aiCall;
    note(a.tried ? `They're down ${a.alive}v${a.vs} and go for it…` : `They're down ${a.alive}v${a.vs} and save.`, "muted");
  }
  const log = finishRound(g, engine, pd, decision);
  const rest = log.events.slice(pd.events.length);
  await play(log.beats);
  if (pd.aiCall?.tried) note(pd.aiCall.won ? "…and they steal it." : "…and you shut it down.", pd.aiCall.won ? "bad" : "good");
  if (pd.aiCall?.caught) note(`You hunt down ${pd.aiCall.caught === 1 ? "one of them" : `${pd.aiCall.caught} of them`}. No guns saved there.`, "good");
  if (log.call === "saved" && log.usAlive < pd.call!.alive) note("One of them got caught.", "bad");
  if (log.call === "caught") note("They got hunted down. The guns are gone too.", "bad");
  if (log.call === "retake-won") note("…and it works. Round stolen!", "good");
  if (log.call === "retake-lost") note("…and it doesn't work.", "bad");
  const end = rest.find((e) => e.t === "end");
  if (end && end.t === "end") arena.end(end.kind, log.won);
  if (log.themTimeout) note(`${g.team.name} call a timeout to stop the bleeding.`, "muted");
  skip.remove();
  return log;
}

const CALL_DID: Record<Habit, string> = {
  stay: "stuck with the first site", switch: "switched site", toward: "rotated to the noise", hold: "held", away: "left the noise",
};
const onSite = (n: number) => (n === 0 ? "nobody was there" : n === 1 ? "one defender was there" : `${n} defenders were there`);

/** One line on what the two calls did to the round. */
function callStory(pd: Pending): string {
  const lean = (pd.usAttack ? pd.themMid : pd.usMid) as Lean;
  const who = pd.usAttack ? "You" : "They";
  const def = pd.usAttack ? "they" : "you";
  const aim = aimedAt(pd.usAttack ? pd.usTactic : pd.themTactic, pd.aim);
  const faked = aim && aim !== pd.site ? `${who} showed ${aim} and went ${pd.site}` : `${who} went ${pd.site}`;
  const answer = lean === "hold" ? `${def} held` : lean === pd.site ? `${def} had already called it` : `${def} had rotated to ${lean}`;
  const smoke = pd.swing === 0 ? " Smokes evened it out." : "";
  return `${faked}; ${answer}. ${onSite(pd.home)[0].toUpperCase()}${onSite(pd.home).slice(1)} when the hit landed${pd.late ? `, ${pd.late} still running` : ""}${pd.pincer ? ", and it came from two sides" : ""}.${smoke}`;
}

/** What everyone's abilities did, and whether yours beat theirs. */
function abilityStory(pd: Pending): string | null {
  const said = (us: boolean): string[] => {
    const u = us ? pd.thrown.us : pd.thrown.them, attack = us === pd.usAttack, out: string[] = [];
    if (u.recon) out.push(attack ? "recon showed where everyone was" : (pd.usAttack ? pd.themMid : pd.usMid) === "hold" ? "recon sped everyone up" : "recon went nowhere with everyone rotating");
    if (u.smoke) out.push(attack ? (pd.heldUp ? `smoke held up ${pd.heldUp}` : "smoke held up nobody") : u.smoke === pd.site ? "smoke slowed the hit" : `smoke on ${u.smoke} did nothing`);
    if (u.flash) out.push(attack ? (pd.home > 1 ? `flash caught ${pd.home}` : pd.home ? "flash caught just one" : "flash hit an empty site") : pd.home > 1 ? "flash blinded the hit" : "flash had nobody behind it");
    if (u.trap) out.push(u.trap === pd.site ? ((pd.usAttack ? pd.themMid : pd.usMid) === pd.site ? `trap on ${u.trap} wasn't needed` : `trap on ${u.trap} went off`) : `trap on ${u.trap} never went off`);
    return out;
  };
  const [a, b] = [said(true), said(false)];
  if (!a.length && !b.length) return null;
  const before = 1 / (1 + Math.exp(Math.log(1 / pd.pWin - 1) + pd.abilSwing));
  const pts = Math.round((pd.pWin - before) * 100);
  return `Abilities (${pts > 0 ? "+" : pts < 0 ? "−" : "±"}${Math.abs(pts)}%). ${a.length ? `Your ${a.join(", ")}.` : "You kept yours."} ${b.length ? `Their ${b.join(", ")}.` : "They kept theirs."}`;
}

/** "2 on A, 1 mid" for the enemies you can see. */
function seenText(nav: Nav, zones: string[]): string {
  const n: Record<string, number> = {};
  for (const z of zones) {
    const a = hops(nav, z, nav.site.A), b = hops(nav, z, nav.site.B);
    const k = nav.siteZone.A.includes(z) ? "on A" : nav.siteZone.B.includes(z) ? "on B" : b - a > 1 ? "on the A side" : a - b > 1 ? "on the B side" : "mid";
    n[k] = (n[k] ?? 0) + 1;
  }
  return Object.entries(n).sort().map(([k, v]) => `${v} ${k}`).join(", ");
}

function midCall(box: HTMLElement, g: Game, op: Opening, arena: Arena, lesson: number): Promise<{ call: MidCall; use: Use }> {
  const nav = arena.nav;
  const atk = op.usAttack;
  const aim = aimedAt(op.usTactic, op.aim);
  const mine = op.choreo.us.filter((_, i) => op.choreo.usAlive[i]);
  const seen = op.recon ? [0, 1, 2, 3, 4].filter((i) => op.choreo.themAlive[i]) : op.seen;
  const up = [0, 1, 2, 3, 4].filter((i) => op.choreo.themAlive[i]);
  const far = (s: Site) => mine.map((z) => hops(nav, z, nav.site[s])).sort((a, b) => a - b);
  const walk = (n: number) => (n === 0 ? "already there" : n === 1 ? "1 corridor" : `${n} corridors`);
  const past = theirCalls(g, !atk);
  return new Promise((resolve) => {
    const pick = (call: MidCall) => { panel.remove(); resolve({ call, use }); };
    const opt = (c: MidCall, title: string, sub: string) => h("button", { type: "button", class: "tac", onclick: () => pick(c) }, h("b", {}, title), h("span", {}, sub));
    const opts = atk
      ? (["A", "B"] as Site[]).map((s) => opt(s, `Hit ${s}`, `${aim === s ? "Keep going" : aim === other(s) ? "Switch" : "Group up and go"} · ${walk(far(s)[Math.min(2, mine.length - 1)])}`))
      : LEANS.map((l) => (l === "hold" ? opt(l, "Hold", "Keep your spots and react when they hit")
        : opt(l, `Rotate ${l}`, `${mine.filter((z) => nav.siteZone[l].includes(z)).length} there now · last man ${walk(far(l)[mine.length - 1])} away`)));
    const tip = lesson === Infinity ? null : callTip(g.round, atk);
    const sees = h("p", { class: "small" });
    const drawSees = (who: number[]) => sees.replaceChildren(who.length ? h("b", {}, `You see ${seenText(nav, who.map((i) => op.choreo.them[i]))}.`) : h("b", {}, "You don't see anyone."),
      who.length < up.length ? ` ${up.length - who.length} not spotted.` : " That's all of them.");
    drawSees(seen);

    // Abilities: what the team would throw is filled in. Attackers aim theirs at whichever site you hit.
    const use: Use = ourTeamUse(op, atk ? aim ?? "A" : "hold");
    const chip = (a: Ability) => {
      const who = op.abil.us[a], el = h("button", { type: "button", class: "ab-chip" }) as HTMLButtonElement;
      const on = () => use[a] !== undefined;
      const aimed = !atk && (a === "smoke" || a === "trap");
      const draw = () => {
        el.classList.toggle("on", on()); el.setAttribute("aria-pressed", String(on()));
        el.title = `${g.us[who[0]].name}${who.length > 1 ? ` (and ${who.length - 1} more)` : ""}. ${ABILITY[a][atk ? "atk" : "def"]}`;
        el.replaceChildren(h("span", { html: abilityIcon(a) }), h("b", {}, aimed && on() ? `${ABILITY[a].name} ${use[a]}` : ABILITY[a].name),
          h("small", {}, atk && a === "recon" ? (on() ? "used" : "look") : on() ? "throw" : "keep"));
      };
      el.addEventListener("click", () => {
        if (atk && a === "recon") { use.recon = true; el.disabled = true; arena.sweep(); arena.show("all"); drawSees(up); }
        else if (aimed) { const k = a as "smoke" | "trap"; if (use[k] === "A") use[k] = "B"; else if (use[k] === "B") delete use[k]; else use[k] = "A"; }
        else if (on()) delete use[a];
        else if (a === "flash") use.flash = true; else if (a === "recon") use.recon = true; else use.smoke = aim ?? "A";
        draw();
        hint.textContent = ABILITY[a][atk ? "atk" : "def"];
      });
      draw();
      return el;
    };
    const mineNow = ABILITIES.filter((a) => op.abil.us[a].length && works(a, atk) && !(atk && a === "recon" && op.recon));
    const hint = h("p", { class: "small muted ab-hint" }, lastBeforeReset(g) ? "Tap to change. Money resets after this round, so there's nothing to keep them for."
      : `Tap to change. Each one you keep makes that player's next buy ${KEPT_VALUE} cheaper.`);
    const kit = mineNow.length && lesson >= LESSON.abilities ? h("div", { class: "ab-row" }, h("div", { class: "row-label" }, "Abilities"), h("div", { class: "ab-chips" }, ...mineNow.map(chip)), hint) : null;

    const panel = h("div", { class: "late mid", tabindex: "-1", role: "group", "aria-label": "Mid-round call" },
      h("div", { class: "kicker" }, "Your call"),
      h("div", { class: "late-title" }, atk ? (aim ? `You're outside ${aim}. Where do you hit?` : "Where do you hit?") : "They're moving. Hold or rotate?"),
      tip ? h("p", { class: "small coach-line" }, tip) : null,
      sees,
      kit,
      h("div", { class: "tac-grid mid-opts" }, ...opts),
      past.length ? h("p", { class: "small" }, h("b", {}, `${g.team.tag} so far: `), past.map(([x, n]) => `${CALL_DID[x]} ${n}×`).join(" · ")) : null);
    // Beside the map, so you can read it while you decide. Focus the panel, not a button: no option is the default.
    box.querySelector(".arena-side")!.prepend(panel);
    panel.focus({ preventScroll: true });
  });
}

function buyLabel(pd: Opening) {
  return pd.grade ? teamBuyName(pd.grade.buy) : pd.phase === "ot" ? "Overtime buy" : "Buy";
}

function lateCall(box: HTMLElement, g: Game, pd: Pending, first: boolean): Promise<"retake" | "save"> {
  const c = pd.call!;
  const idx = [0, 1, 2, 3, 4].filter((i) => pd.usAlive[i]);
  const gun = (i: number) => WEAPONS[heldWeapon(g.us[i], pd.plan.kits[i])];
  const guns = idx.reduce((s, i) => s + gun(i).value, 0);
  const what = c.usAttack ? (c.planted ? "Spike's down, but they're coming" : "The clock's running out") : (c.planted ? "The spike is ticking" : "They're on your site");
  const go = c.usAttack ? (c.planted ? "Defend the spike" : "Go for it") : "Retake";
  const why = [
    c.planted && !c.usAttack ? (c.away <= 1 ? "You're close" : `You're ${Math.round(c.away)} corridors off`) : null,
    c.planted && c.usAttack && c.away <= 1 ? "They have to come to you" : null,
    idx.length > 1 ? (c.doors > 1 ? "you can come in from two sides" : "you only have one way in") : null,
    c.guns > 1.1 ? "you have the better guns" : c.guns < 0.9 ? "they have the better guns" : null,
    c.clutch ? "your clutch player is up" : null,
  ].filter((x): x is string => !!x).join(", ");
  return new Promise((resolve) => {
    const pick = (x: "retake" | "save") => { panel.remove(); resolve(x); };
    const opt = (x: "retake" | "save", title: string, sub: string) => h("button", { type: "button", class: "tac", onclick: () => pick(x) }, h("b", {}, title), h("span", {}, sub));
    const panel = h("div", { class: "late mid", tabindex: "-1", role: "group", "aria-label": "Late call" },
      h("div", { class: "kicker" }, "Your call"),
      h("div", { class: "late-title" }, `${c.alive}v${c.vs}. ${what}.`),
      first ? h("p", { class: "small coach-line" }, LATE_TIP) : null,
      why ? h("p", { class: "small" }, `${why[0].toUpperCase()}${why.slice(1)}.`) : null,
      h("div", { class: "tac-grid mid-opts" },
        opt("retake", `${go} · ${pct(c.r)} to win`, "If it fails, everyone left dies and loses their gun."),
        opt("save", "Save the guns", guns ? `You lose the round but could keep ${k(guns)} of guns.` : "You lose the round. No guns worth keeping.")),
      h("p", { class: "small" }, h("b", {}, "Getting away: "), idx.map((i) => `${g.us[i].name} (${gun(i).name}) ${pct(c.out[i])}`).join(" · ")));
    box.querySelector(".arena-side")!.prepend(panel);
    panel.focus({ preventScroll: true });
  });
}

function afterRound(stage: HTMLElement, g: Game, log: RoundLog, lesson: string | null): Promise<void> {
  return new Promise((resolve) => {
    const box = stage.querySelector(".round") as HTMLElement;
    // Payday prints under the kills, so the next round is one click away without scrolling.
    const rows = log.money.map((m) => h("div", { class: `pay${m.alive ? "" : " out"}` },
      h("b", {}, m.name), h("span", { class: "pay-g", html: m.weapon ? weaponSvg(m.weapon) : "", title: m.weapon || m.armor ? `Keeps ${gear({ ...m, kept: false })}` : undefined }),
      h("span", {}, `+${credits(m.after - m.before + m.spent)}`), h("b", {}, credits(m.after))));
    const next = h("button", { class: "btn", type: "button", onclick: () => resolve() }, "Next round →");
    const side = box.querySelector(".arena-side")!;
    side.append(h("div", { class: "till payday" }, h("div", { class: "receipt" },
      h("div", { class: "pay head" }, h("span", {}, "Payday"), h("span", {}, "kept"), h("span", {}, "earned"), h("span", {}, "bank")), ...rows)));
    if (lesson) side.append(h("p", { class: "coach-line after" }, lesson));
    side.append(next, h("p", { class: "small muted next-side" }, `Next round you're ${usAttacking(g) ? "attacking" : "defending"}.${phase(g) === "pistol" ? " Half time: money resets and you get fresh timeouts." : ""}`));
    next.focus({ preventScroll: true });
  });
}

// ---------- end of the map ----------

function shareText(ctx: Ctx, g: Game): string {
  const won = g.score[0] > g.score[1];
  const blocks = g.log.map((r) => (r.won ? "🟦" : "🟥")).join("");
  const head = ctx.mode === "daily" ? `Thrifty daily #${dailyNumber(ctx.date ?? today())}` : `Thrifty vs ${g.team.name}`;
  return `${head}: ${g.score[0]}–${g.score[1]} ${won ? "W" : "L"} · buys ${buyGrade(g).grade}\n${blocks}`;
}

function buyGrade(g: Game) {
  const graded = g.log.filter((r) => r.grade);
  const cost = graded.reduce((s, r) => s + r.grade!.loss, 0);
  return { cost, graded, grade: cost < 0.03 ? "A" : cost < 0.07 ? "B" : cost < 0.12 ? "C" : "D" };
}

function endScreen(stage: HTMLElement, ctx: Ctx, league: League, share: string, counted: boolean) {
  const { g, chances } = ctx;
  const won = g.score[0] > g.score[1];
  const { cost, graded, grade } = buyGrade(g);
  const matched = graded.filter((r) => r.grade!.loss < 0.002).length;
  const worst = graded.slice().sort((a, b) => b.grade!.loss - a.grade!.loss).filter((r) => r.grade!.loss >= 0.005).slice(0, 3);
  const retakes = g.log.filter((r) => r.call === "retake-won" || r.call === "retake-lost");
  const saves = g.log.filter((r) => r.call === "saved").length, caught = g.log.filter((r) => r.call === "caught").length;
  const reads = g.log.filter((r) => r.swing > 0.15).length, readBy = g.log.filter((r) => r.countered).length;
  const mvp = g.us.slice().sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)[0];
  const run = loadProgress().run;
  const champion = ctx.mode === "circuit" && won && !!run && run.stage >= run.opponents.length;
  const again = () => {
    const to = `#/match/${ctx.mode}`;
    if (location.hash === to) window.dispatchEvent(new HashChangeEvent("hashchange"));
    else location.hash = to;
  };

  const statTable = (ps: Player[], us: boolean) => h("table", { class: "data kd" },
    h("thead", {}, h("tr", {}, h("th", {}, us ? "Your squad" : g.team.name), h("th", { class: "r" }, "K"), h("th", { class: "r" }, "D"))),
    h("tbody", {}, ...ps.slice().sort((a, b) => b.kills - a.kills).map((p) => h("tr", {},
      h("td", {}, h("span", { class: "who" }, token(p.role, us ? g.usTeam.color : g.team.color, "face xs"), p.name)), h("td", { class: "r" }, String(p.kills)), h("td", { class: "r" }, String(p.deaths))))));

  stage.replaceChildren(
    h("section", { class: `block end ${won ? "won" : "lost"}` },
      h("div", { class: "till end-till" }, mapReceipt(g, won, grade)),
      h("div", { class: "end-main" },
      h("div", { class: "end-top" },
        h("div", {},
          h("h1", {}, won ? "You won the map." : "You lost the map."),
          h("p", { class: "big-line" }, won
            ? (cost < 0.05 ? "Clean win, and your buys were sharp." : "A win's a win. The buys were a bit loose, though.")
            : (cost < 0.05 ? "Your calls were good. Sometimes the rounds just don't fall your way." : "Lost it, and the buy menu didn't help."))),
        h("div", { class: "mvp" }, token(mvp.role, g.usTeam.color, "face xl"), h("div", {}, h("div", { class: "kicker" }, "MVP"), h("b", {}, mvp.name), h("div", { class: "small muted" }, `${mvp.kills} kills · ${mvp.deaths} deaths`)))),
      champion ? h("div", { class: "unlock champ" }, h("div", {}, h("div", { class: "kicker" }, "Champions"), h("b", { class: "unlock-name" }, `${league.byId[run!.team].name} win the whole thing.`), h("div", { class: "small" }, "Six matches, six wins. Start a new run with any team from the Circuit page."))) : null,
      ctx.mode === "circuit" && won && run && !champion ? transferWindow(league, g.team) : null,
      ctx.mode === "daily" ? h("div", { class: "daily-done" }, h("pre", { class: "share-text" }, share), shareButton(share),
        counted ? null : h("div", { class: "small muted" }, "Replay: this one didn't count.")) : null,
      sparkline(chances),
      h("div", { class: "grid3", style: { marginTop: "16px" } },
        h("div", { class: "end-stat" }, h("span", { class: `grade sm ${grade === "A" ? "" : grade === "B" ? "mid" : "low"}` }, grade),
          h("div", {}, h("b", {}, "Buy grade"), h("div", { class: "small muted" }, `${matched} of ${graded.length} buys matched the solver; the rest cost ${(cost * 100).toFixed(1)}% map chance in total.`))),
        h("div", { class: "end-stat" }, h("div", {}, h("b", {}, "Mid-round calls"),
          h("div", { class: "small muted" }, `You out-called them in ${reads} rounds. They out-called you in ${readBy}.`))),
        h("div", { class: "end-stat" }, h("div", {}, h("b", {}, "Late calls"),
          h("div", { class: "small muted" }, retakes.length || saves || caught
            ? `${retakes.filter((r) => r.call === "retake-won").length} of ${retakes.length} retakes worked · ${saves} save${saves === 1 ? "" : "s"}${caught ? ` · caught ${caught}×` : ""}`
            : "None this map.")))),
      h("div", { class: "grid2 kd-grid" }, statTable(g.us, true), statTable(g.them, false)),
      worst.length ? h("div", { style: { marginTop: "14px" } }, h("div", { class: "row-label" }, "Most expensive buys"),
        h("div", { class: "recap" }, ...worst.map((r) => h("div", {},
          h("b", { class: "gold" }, `R${r.round}`),
          h("span", {}, `${r.score[0] - (r.won ? 1 : 0)}–${r.score[1] - (r.won ? 0 : 1)}: you went ${r.grade!.buy === 0 ? "save" : teamBuyName(r.grade!.buy).toLowerCase()}, the solver says ${teamBuyName(r.grade!.best).toLowerCase()}`),
          h("span", { class: "muted small" }, `−${(r.grade!.loss * 100).toFixed(1)}%`))))) : null,
      h("div", { class: "cta" },
        ctx.mode === "circuit"
          ? (won && run && !champion ? h("button", { class: "btn", type: "button", onclick: again }, `Next: ${STAGES[run.stage]} vs ${league.byId[run.opponents[run.stage]].name} →`)
            : !won ? h("button", { class: "btn", type: "button", onclick: again }, "Try again") : null)
          : ctx.mode === "learn" ? h("a", { class: "btn", href: "#/match/circuit" }, "Start a Champions run")
          : h("button", { class: "btn", type: "button", onclick: again }, ctx.mode === "daily" ? "Play it again" : "Play again"),
        h("a", { class: "btn ghost", href: ctx.mode === "circuit" ? "#/circuit" : "#/" }, ctx.mode === "circuit" ? "Circuit" : "Main menu")))),
    h("details", { class: "nerd block" }, h("summary", {}, "Every round"),
      h("div", { class: "table-scroll" }, h("table", { class: "data" },
        h("thead", {}, h("tr", {}, ...["Round", "Side", "You", "Them", "Plans", "Odds", "Result", "Call", "Buy cost"].map((t) => h("th", {}, t)))),
        h("tbody", {}, ...g.log.map((r) => h("tr", {},
          h("td", {}, String(r.round)), h("td", {}, r.usAttack ? "Atk" : "Def"),
          h("td", {}, `${r.usBuy} ${k(r.usL)}`), h("td", {}, `${r.themBuy} ${k(r.themL)}`),
          h("td", { class: "small" }, `${tacticName(r.usAttack, r.usTactic)} (${r.usMid}) vs ${tacticName(!r.usAttack, r.themTactic)} (${r.themMid})`),
          h("td", { class: "r" }, pct(r.pWin)), h("td", {}, r.won ? "Won" : "Lost"),
          h("td", {}, r.call ?? ""), h("td", { class: "r" }, r.grade ? (r.grade.loss < 0.002 ? "—" : `−${(r.grade.loss * 100).toFixed(1)}%`) : "")))))),
    ),
  );
  window.scrollTo({ top: 0 });
}

/** The whole map on one long receipt: every round is a line item. */
function mapReceipt(g: Game, won: boolean, grade: string): HTMLElement {
  const line = (cls: string, ...xs: string[]) => h("div", { class: `rc-line ${cls}` }, ...xs.map((x) => h("span", {}, x)));
  const spent = g.log.reduce((s, r) => s + r.usL, 0), score = `${g.score[0]}-${g.score[1]}`;
  return h("div", { class: "receipt long" },
    h("div", { class: "rc-shop" }, "Thrifty"),
    h("div", { class: "rc-mid" }, `${MAP[g.map].name} · vs ${g.team.name}`),
    h("div", { class: "end-score" }, `${g.score[0]} – ${g.score[1]}`),
    h("div", { class: `rubber ${won ? "win" : "loss"}` }, won ? "Won" : "Lost"),
    h("div", { class: "rc-rounds" }, ...g.log.flatMap((r, i) => [
      i === 12 ? h("div", { class: "rc-mid half" }, "half time") : null,
      line(r.won ? "w" : "l", String(r.round).padStart(2, "0"), r.usBuy, k(r.usL), r.won ? "won" : "lost"),
    ]).filter((x): x is HTMLElement => !!x)),
    line("total", "Loadouts", credits(spent)),
    line("", "Per round won", g.score[0] ? credits(spent / g.score[0]) : "no refunds"),
    line("strong", "Buy grade", grade),
    barcode(`THRIFTY ${score}`),
    h("div", { class: "rc-mid" }, won ? "Thank you for saving" : "Please come again"));
}

/** After a circuit win: sign one of the beaten team's players. */
function transferWindow(league: League, beaten: Team): HTMLElement {
  const el = h("div", { class: "transfer" });
  let inP: Pro | null = null, outP: Pro | null = null, done = "";
  const draw = () => {
    const run = loadProgress().run;
    if (!run) return;
    const roster = rosterOf(league, run);
    const mineKeys = new Set(run.roster);
    const theirs = (league.byId[beaten.id] ?? beaten).players.filter((p) => !mineKeys.has(proKey(p)));
    el.replaceChildren(...[
      h("div", { class: "kicker" }, "Transfer window"),
      done ? h("p", {}, done) : h("p", { class: "small" }, `Sign one player from ${beaten.name}, or keep your five. Pick who comes in, then who leaves.`),
      done ? null : h("div", { class: "row-label" }, `From ${beaten.name}`),
      done ? null : h("div", { class: "squad-row" }, ...theirs.map((p) => proCard(p, { color: beaten.color, tag: beaten.tag, compact: true, picked: inP === p ? true : undefined, onclick: () => { inP = inP === p ? null : p; draw(); } }))),
      done ? null : h("div", { class: "row-label" }, "Your five"),
      done ? null : h("div", { class: "squad-row" }, ...roster.map((p) => proCard(p, { color: league.byId[run.team].color, compact: true, picked: outP === p ? true : undefined, onclick: () => { outP = outP === p ? null : p; draw(); } }))),
      done ? null : h("div", { class: "cta" }, h("button", { class: "btn", type: "button", disabled: inP && outP ? undefined : true, onclick: () => {
        if (!inP || !outP) return;
        sign(proKey(inP), proKey(outP));
        done = `Signed ${inP.name} from ${beaten.name}. ${outP.name} leaves the team.`;
        draw();
      } }, inP && outP ? `Sign ${inP.name}, release ${outP.name}` : "Pick two players")),
    ].filter((x): x is HTMLElement => !!x));
  };
  draw();
  return el;
}

function sparkline(chances: (number | null)[]): HTMLElement | null {
  const pts = chances.map((c, i) => [i, c] as const).filter((p): p is readonly [number, number] => p[1] !== null);
  if (pts.length < 2) return null;
  const W = 640, H = 120, n = Math.max(chances.length - 1, 1);
  const x = (i: number) => 8 + (i / n) * (W - 16), y = (v: number) => 8 + (1 - v) * (H - 16);
  const d = pts.map(([i, v], j) => `${j ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const svg = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Your map win chance before each round">
    <line x1="8" x2="${W - 8}" y1="${y(0.5)}" y2="${y(0.5)}" stroke="#8a968f" stroke-dasharray="3 4"/>
    <path d="${d}" fill="none" stroke="#1556c8" stroke-width="2.5" stroke-linejoin="round"/>
    <text x="${W - 10}" y="${y(0.5) - 5}" class="tick" text-anchor="end">50%</text></svg>`;
  return h("div", { style: { marginTop: "12px" } }, h("div", { class: "row-label" }, "Your map win chance before each round"), h("div", { html: svg }));
}
