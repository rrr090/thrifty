// The match: draft, then every round's buy phase, the round on the map, and the end screen.
// Game rules live in ../game/sim.ts.
import { Engine } from "../engine";
import { face, mapCard, opponentCard, proCard, roleIcon, teamBadge, teamPicker } from "../game/cards";
import { HERO, HEROES, PASSIVES, portrait, ULT_TEXT } from "../game/heroes";
import { loadLeague, proKey, type League } from "../game/league";
import { Arena, weaponSvg } from "../game/mapview";
import {
  clearMatch, dailyNumber, dailySetup, loadMatch, loadProgress, recordResult, rememberHeroes, rosterOf, saveMatch, sign,
  STAGES, startRun, today, withHeroes, type Mode,
} from "../game/progress";
import {
  brief, callKits, callTimeout, counterOf, finishRound, grade, heldWeapon, kitCost, KITS, makePlan, newGame, phase,
  startRound, TEAM_CALLS, teamBuyName, ultCost, ultReady, usAttacking, WEAPONS,
  type Briefing, type Difficulty, type Ev, type Game, type Kit, type Pending, type Player, type RoundLog,
} from "../game/sim";
import { ATK_ABOUT, ATK_TACTICS, DEF_ABOUT, DEF_TACTICS, MAP, MAPS, type Pro, type Team } from "../game/world";
import { credits, h, k, mixBar, pct } from "../ui";

let enginePromise: Promise<Engine> | null = null;
const getEngine = () => (enginePromise ??= Engine.load("./data/"));

const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const gear = (p: { weapon: number; armor: number }) => {
  const w = p.weapon ? WEAPONS[p.weapon].name : "";
  const a = p.armor >= 1000 ? "heavy shield" : p.armor ? "light shield" : "";
  return [w, a].filter(Boolean).join(" + ") || "nothing";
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
  else quickSetup(root, league);
}

// ---------- before the map ----------

function seg(opts: string[], get: () => number, set: (i: number) => void) {
  const el = h("div", { class: "seg", role: "radiogroup" });
  const draw = () => el.replaceChildren(...opts.map((o, i) => h("button", {
    type: "button", class: get() === i ? "on" : "", role: "radio", "aria-checked": String(get() === i),
    onclick: () => { set(i); draw(); },
  }, o)));
  draw();
  return el;
}

/** Agent select: every player picks a hero. Matching their role is best; off-role costs a little. */
function agentSelect(players: Pro[], onChange: () => void = () => {}): HTMLElement {
  const el = h("div", { class: "block" });
  let open = 0;
  const draw = () => {
    const taken = new Set(players.map((p) => p.hero));
    const p = players[open];
    el.replaceChildren(
      h("div", { class: "pick-head" }, h("h2", { style: { margin: 0 } }, "Agent select"),
        h("span", { class: "muted small" }, "Click a player, then pick the hero they play. Heroes that fit their role work best.")),
      h("div", { class: "squad-row" }, ...players.map((x, i) => proCard(x, { onclick: () => { open = i; draw(); }, picked: i === open ? true : undefined, compact: true }))),
      h("div", { class: "hero-pick" },
        h("div", { class: "small" }, h("b", {}, p.name), ` plays ${p.role}. Pick a hero:`),
        h("div", { class: "hp-grid" }, ...HEROES.map((x) => {
          const mine = p.hero === x.id;
          const busy = taken.has(x.id) && !mine;
          return h("button", {
            type: "button", class: `hp${mine ? " on" : ""}${x.role === p.role ? " fit" : ""}`, disabled: busy ? true : undefined,
            title: `${x.name} (${x.role}) · Ult ${x.ult.name}: ${ULT_TEXT[x.ult.kind]}`, "aria-pressed": String(mine),
            onclick: () => { players[open] = { ...p, hero: x.id }; draw(); onChange(); },
          }, h("span", { class: "hp-face", html: portrait(x.id) }), h("span", { class: "hp-name" }, x.name), h("span", { class: "tiny muted" }, x.role));
        }))),
    );
  };
  draw();
  return el;
}

function startBar(label: string, go: () => void): HTMLElement {
  return h("div", { class: "start-bar" }, h("button", { class: "btn lock", type: "button", onclick: go }, label));
}

function quickSetup(root: HTMLElement, league: League) {
  const prog = loadProgress();
  const teams = league.teams;
  let usId = localStorage.getItem("thrifty.quick.us") ?? teams[0].id;
  if (!league.byId[usId]) usId = teams[0].id;
  let themId = teams.find((t) => t.id !== usId && t.region === league.byId[usId].region)?.id ?? teams[1].id;
  let mapI = Math.floor(Math.random() * MAPS.length), diff: Difficulty = 1, side = 2;
  let players = withHeroes(league.byId[usId].players, prog.heroPicks);
  const opp = h("div"), agents = h("div"), maps = h("div", { class: "maps" });
  const drawOpp = () => opp.replaceChildren(opponentCard(league.byId[themId]));
  const drawAgents = () => agents.replaceChildren(agentSelect(players));
  const drawMaps = () => maps.replaceChildren(...MAPS.map((m, i) => mapCard(m, { on: i === mapI, onclick: () => { mapI = i; drawMaps(); } })));
  drawOpp(); drawAgents(); drawMaps();
  root.replaceChildren(
    h("div", { class: "kicker" }, "Quick map"),
    h("h1", {}, "Any two teams, any map."),
    h("div", { class: "setup-grid" },
      h("div", { class: "block setup" }, h("div", { class: "row-label" }, "You captain"),
        teamPicker(teams, () => usId, (id) => { usId = id; players = withHeroes(league.byId[id].players, loadProgress().heroPicks); if (themId === id) themId = teams.find((t) => t.id !== id)!.id; drawAgents(); drawOpp(); }, () => "")),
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
      rememberHeroes(players);
      const g = newGame({ difficulty: diff, us: players, team: { ...league.byId[themId], difficulty: diff }, map: MAPS[mapI].id, attackFirst: side === 2 ? undefined : side === 0 });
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
    const drawPreview = () => preview.replaceChildren(h("div", { class: "squad-row" }, ...withHeroes(league.byId[pick].players, {}).map((p) => proCard(p, { compact: true }))));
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
  const players = withHeroes(rosterOf(league, run0), prog.heroPicks);
  let side = 2;
  root.replaceChildren(
    h("div", { class: "kicker" }, `Champions run · ${STAGES[run0.stage]} (${run0.stage + 1} of ${run0.opponents.length})`),
    h("h1", { class: "vs-title" }, teamBadge(mine, true), ` ${mine.name} vs ${team.name} `, teamBadge(team, true)),
    h("div", { class: "setup-grid" },
      h("div", { class: "block" }, opponentCard(team)),
      h("div", { class: "block setup" }, h("div", { class: "row-label" }, "Map"), mapCard(map),
        h("div", { class: "setup-row" }, h("span", { class: "row-label" }, "First half"),
          seg(["Attack", "Defense", "Coin flip"], () => side, (i) => (side = i))))),
    agentSelect(players),
    startBar("Start the map", () => {
      rememberHeroes(players);
      const g = newGame({ us: players, team, map: map.id, attackFirst: side === 2 ? undefined : side === 0 });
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
    h("p", { class: "big-line" }, "Same teams, same heroes, same seed for everyone today. Your buys and calls are the only difference. Post your score."),
    done ? h("div", { class: "block daily-done" }, h("b", {}, `Today: ${done.score[0]}–${done.score[1]}`),
      h("pre", { class: "share-text" }, done.text), shareButton(done.text),
      h("p", { class: "small muted" }, "You can play it again for fun. Only your first run counts.")) : null,
    h("div", { class: "setup-grid" },
      h("div", { class: "block" }, h("div", { class: "row-label" }, `You captain ${d.us.name}`),
        h("div", { class: "squad-row" }, ...d.players.map((p) => proCard(p, { compact: true }))),
        h("p", { class: "small muted" }, `You start on ${d.attackFirst ? "attack" : "defense"}.`)),
      h("div", { class: "block" }, opponentCard(d.team), h("div", { style: { marginTop: "12px" } }, mapCard(map)))),
    startBar(done ? "Play again (won't count)" : "Start today's map", () => {
      const g = newGame({ seed: d.seed, us: d.players, team: d.team, map: d.map, attackFirst: d.attackFirst, difficulty: d.difficulty });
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

  const loop = async () => {
    while (!g.over) {
      if (!root.isConnected) return;
      saveMatch(ctx.mode, g, chances, ctx.date);
      const b = await brief(g, engine);
      chances.push(b.chance);
      drawBoard(b);
      const orders = await buyPhase(stage, g, b, () => drawBoard(b));
      const pd = startRound(g, engine, b, orders.kits, orders);
      const log = await playRound(stage, g, engine, pd);
      drawBoard(null);
      if (!g.over) await afterRound(stage, g, log);
    }
    drawBoard(null);
    const share = shareText(ctx, g);
    if (ctx.mode === "daily" && !firstRun) clearMatch(); else recordResult(ctx.mode, g, ctx.date, share);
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
  return h("span", { class: `pips${ultReady(p) ? " ready" : ""}`, title: `Ult ${HERO[p.hero].ult.name}: ${p.ult}/${c} points` },
    ...Array.from({ length: c }, (_, i) => h("i", { class: i < p.ult ? "on" : "" })));
}

// ---------- buy phase ----------

interface BuyOut { kits: Kit[]; tactic: number; ults: number[] }

function buyPhase(stage: HTMLElement, g: Game, b: Briefing, redrawBoard: () => void): Promise<BuyOut> {
  return new Promise((resolve) => {
    const ph = phase(g);
    const atk = usAttacking(g);
    let kits = callKits(g.us, 3, ph);
    let tactic = atk ? 3 : 2;
    const ults = new Set<number>();
    let analystOpen = false;
    const usA = g.usFirstAttack;

    const draw = () => {
      const plan = makePlan(g.us, kits);
      const gr = b.adv ? grade(b, usA, plan.L) : null;
      const revealed = [...ults].some((i) => HERO[g.us[i].hero].ult.kind === "reveal");
      const squad = h("div", { class: "squad" }, ...g.us.map((p, i) => playerCard(p, i, plan)));

      const tactics = h("div", { class: "tactics" },
        h("div", { class: "row-label" }, atk ? "Attack plan" : "Defense setup"),
        h("div", { class: "tac-grid" }, ...(atk ? ATK_TACTICS : DEF_TACTICS).map((name, t) => h("button", {
          type: "button", class: `tac${tactic === t ? " on" : ""}${revealed && counterOf(atk, b.themTactic) === t ? " best" : ""}`,
          "aria-pressed": String(tactic === t), onclick: () => { tactic = t; draw(); },
        }, h("b", {}, name), h("span", {}, (atk ? ATK_ABOUT : DEF_ABOUT)[t])))),
        revealed ? h("div", { class: "scouted" }, "Scouted: they're running ", h("b", {}, tacticName(!atk, b.themTactic)), ". Best answer is highlighted.") : null);

      const calls = ph === "pistol"
        ? h("p", { class: "muted small", style: { margin: "0" } }, "Pistol round: everyone spends their 800 on a light shield and abilities. Pick a plan and lock it in.")
        : h("div", { class: "calls" }, h("span", { class: "row-label" }, "Team buy"),
          ...TEAM_CALLS.map((name, c) => h("button", { type: "button", class: "btn ghost sm", onclick: () => { kits = callKits(g.us, c, ph); draw(); } }, name)));
      const drops = plan.drops.length
        ? h("div", { class: "small muted" }, "Drops: ", plan.drops.map((d) => `${g.us[d.from].name} → ${g.us[d.to].name} (${credits(d.amount)})`).join(", "))
        : null;
      const summary = h("div", { class: "buy-sum" },
        h("div", {}, h("span", { class: "muted small" }, "Team loadout"), h("b", {}, k(plan.L))),
        h("div", {}, h("span", { class: "muted small" }, "Left in the bank"), h("b", {}, k(plan.left.reduce((s, x) => s + x, 0)))),
        gr ? h("div", {}, h("span", { class: "muted small" }, "Counts as"), h("b", {}, teamBuyName(gr.buy))) : null);

      const read = b.read;
      const t = g.team;
      const w = atk ? t.def : t.atk;
      const wsum = w.reduce((s, x) => s + x, 0);
      const enemy = h("div", { class: "intel" },
        h("div", { class: "row-label" }, "Enemy", teamBadge(t)),
        h("div", { class: "enemy-row" }, ...g.them.map((p) => h("div", { class: "en" }, face(p.hero, "face sm"),
          h("span", { class: "en-w", html: p.weapon ? weaponSvg(p.weapon) : "" }), ultReady(p) ? h("span", { class: "ult-ready", title: `${p.name}'s ult (${HERO[p.hero].ult.name}) is ready: ${ULT_TEXT[HERO[p.hero].ult.kind]}` }, "ULT") : null))),
        h("div", {}, h("span", { class: "coin" }), h("b", {}, `${k(read.lo)}–${k(read.hi)}`), h("span", { class: "muted small" }, b.intel ? " in their bank (drone read)" : " in their bank (your guess)")),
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

      const lock = h("button", { class: "btn lock", type: "button", disabled: plan.ok ? undefined : true, onclick: () => resolve({ kits, tactic, ults: [...ults] }) },
        plan.ok ? "Lock in" : plan.why);
      stage.replaceChildren(h("div", { class: "buy" }, squad, h("div", { class: "buy-side" }, tactics, calls, summary, drops, lock, enemy, timeout, analyst)));
    };

    const playerCard = (p: Player, i: number, plan: ReturnType<typeof makePlan>) => {
      const x = HERO[p.hero];
      const ready = ultReady(p);
      const card = h("div", { class: `pcard${ults.has(i) ? " ulting" : ""}`, style: { "--hc": x.look.accent } as any },
        h("div", { class: "pc-top" }, face(p.hero, "face lg"),
          h("div", { class: "pc-id" }, h("b", {}, p.name), h("span", { class: "hc-role small" }, roleIcon(p.role, x.look.accent), p.role, h("span", { class: "tiny muted" }, ` · ${x.name}`)),
            h("span", { class: "chip trait", title: PASSIVES[p.passive].text }, PASSIVES[p.passive].label))),
        h("div", { class: "pc-bank" }, h("span", { class: "coin" }), credits(p.bank)),
        h("div", { class: "small muted pc-kept" }, p.weapon || p.armor ? `Kept: ${gear(p)}` : "Nothing kept"),
        h("div", { class: "pc-ult" }, ultPips(p),
          h("button", { type: "button", class: `ultbtn${ults.has(i) ? " on" : ""}`, disabled: ready ? undefined : true,
            title: `${x.ult.name}: ${ULT_TEXT[x.ult.kind]}`, "aria-pressed": String(ults.has(i)),
            onclick: () => { if (ults.has(i)) ults.delete(i); else ults.add(i); draw(); } },
            ready ? (ults.has(i) ? `${x.ult.name}!` : `Use ${x.ult.name}`) : x.ult.name)));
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
          }, h("span", {}, label), h("small", {}, keeps ? `kept · ${credits(c.total)}` : credits(c.total))));
        }
        card.append(btns);
      }
      const got = plan.drops.filter((d) => d.to === i).map((d) => g.us[d.from].name);
      const gave = plan.drops.filter((d) => d.from === i).map((d) => g.us[d.to].name);
      card.append(h("div", { class: "small pc-after" },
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

async function playRound(stage: HTMLElement, g: Game, engine: Engine, pd: Pending): Promise<RoundLog> {
  let fast = reduceMotion();
  const wait = (ms: number) => new Promise((r) => setTimeout(r, fast ? 0 : ms));
  const arena = new Arena(g, pd);
  const atk = pd.usAttack;
  const head = h("div", { class: "round-head" },
    h("div", {}, h("span", { class: "muted small" }, "You"), h("b", {}, pd.phase === "pistol" ? "Pistols" : buyLabel(pd)),
      h("span", { class: "small" }, tacticName(atk, pd.usTactic))),
    h("div", { class: "vs" }, h("span", { class: "small muted" }, "Odds"), h("b", { class: "num" }, pct(pd.pWin))),
    h("div", {}, h("span", { class: "muted small" }, g.team.name), h("b", {}, pd.phase === "pistol" ? "Pistols" : teamBuyName(pd.themCall)),
      h("span", { class: "small reveal-t" }, "plan: ?")));
  const skip = h("button", { type: "button", class: "btn ghost sm" }, "Skip to the end");
  skip.addEventListener("click", () => { fast = true; });
  const notes = h("div", { class: "round-notes" });
  const box = h("div", { class: "block round" }, head, arena.el, Arena.loadouts(g, pd), notes, h("div", { class: "cta" }, skip));
  stage.replaceChildren(box);
  box.scrollIntoView?.({ block: "nearest" });
  const note = (text: string | Node, cls = "") => notes.append(h("div", { class: `rn ${cls}` }, text));

  for (const i of pd.hotheads) note(`${g.us[i].name} ignored the call and bought an SMG.`, "warn");
  for (const i of pd.ultsUs) note(`${g.us[i].name}: ${HERO[g.us[i].hero].ult.name}!`, "gold");
  for (const i of pd.ultsThem) note(`${g.them[i].name} (${g.team.tag}) pops ${HERO[g.them[i].hero].ult.name}.`, "bad");
  await wait(250);
  arena.setup();
  await wait(1200);
  // Plans revealed.
  (head.querySelector(".reveal-t") as HTMLElement).textContent = tacticName(!atk, pd.themTactic);
  arena.say(pd.swing > 0.15 ? `Read them! They ran ${tacticName(!atk, pd.themTactic)}` : pd.countered ? `They read you: ${tacticName(!atk, pd.themTactic)}` : `They ran ${tacticName(!atk, pd.themTactic)}`);
  if (pd.swing > 0.15) note(`Your ${tacticName(atk, pd.usTactic).toLowerCase()} beat their ${tacticName(!atk, pd.themTactic).toLowerCase()}.`, "good");
  else if (pd.countered) note(`Their ${tacticName(!atk, pd.themTactic).toLowerCase()} was ready for your ${tacticName(atk, pd.usTactic).toLowerCase()}${pd.swing === 0 ? ", but your smokes covered it" : ""}.`, "bad");
  arena.execute();
  await wait(900);

  const play = async (evs: Ev[]) => {
    let kills = 0;
    const total = evs.filter((e) => e.t === "kill").length;
    let collapsed = false;
    for (const e of evs) {
      if (e.t === "kill") {
        arena.kill(e.us, e.killer, e.victim, e.weapon);
        kills++;
        if (!collapsed && kills >= Math.ceil(total / 2)) { arena.collapse(0.5); collapsed = true; }
        await wait(700);
      } else if (e.t === "plant") {
        arena.plant(e.us, e.by);
        arena.collapse(0.6); collapsed = true;
        await wait(900);
      } else if (e.t === "revive") {
        arena.revive(e.us, e.who, e.by);
        await wait(700);
      }
    }
  };
  await play(pd.events);

  let decision: "retake" | "save" | null = null;
  if (pd.call) {
    fast = false;
    decision = await lateCall(box, g, pd);
    note(decision === "retake" ? "You call the retake. Everyone goes in…" : "You call the save. Guns stay home.", "gold");
  } else if (pd.aiCall) {
    const a = pd.aiCall;
    note(a.tried ? `They're down ${a.alive}v${a.vs} and go for it…` : `They're down ${a.alive}v${a.vs} and save.`, "muted");
  }
  const log = finishRound(g, engine, pd, decision);
  const rest = log.events.slice(pd.events.length);
  arena.collapse(0.8);
  await play(rest);
  if (pd.aiCall?.tried) note(pd.aiCall.won ? "…and they steal it." : "…and you shut it down.", pd.aiCall.won ? "bad" : "good");
  if (log.call === "retake-won") note("…and it works. Round stolen!", "good");
  if (log.call === "retake-lost") note("…and it doesn't work.", "bad");
  const end = rest.find((e) => e.t === "end");
  if (end && end.t === "end") arena.end(end.kind, log.won);
  if (log.themTimeout) note(`${g.team.name} call a timeout to stop the bleeding.`, "muted");
  skip.remove();
  return log;
}

function buyLabel(pd: Pending) {
  return pd.grade ? teamBuyName(pd.grade.buy) : pd.phase === "ot" ? "Overtime buy" : "Buy";
}

function lateCall(box: HTMLElement, g: Game, pd: Pending): Promise<"retake" | "save"> {
  const c = pd.call!;
  const alive = g.us.filter((_, i) => pd.usAlive[i]);
  const guns = g.us.reduce((s, p, i) => s + (pd.usAlive[i] ? WEAPONS[heldWeapon(p, pd.plan.kits[i])].value : 0), 0);
  const what = c.usAttack ? (c.planted ? "Spike's down but they're on it" : "Clock's running out") : (c.planted ? "Spike's planted" : "They're on your site");
  return new Promise((resolve) => {
    const panel = h("div", { class: "late" },
      h("div", { class: "kicker" }, "Your call"),
      h("div", { class: "late-title" }, `${c.alive}v${c.vs}. ${what}.`),
      h("div", { class: "late-faces" }, ...alive.map((p) => face(p.hero, "face md"))),
      h("p", { class: "small" },
        `${c.clutch ? "Your clutch player is still up. " : ""}Retake and you win the round about ${pct(c.r)} of the time; if it fails they die, lose their guns and get the loss bonus. `,
        `Save and you lose the round but keep ${k(guns)} of guns, and they get 1,000 each.`),
      h("div", { class: "cta" },
        h("button", { class: "btn", type: "button", onclick: () => { panel.remove(); resolve("retake"); } }, `Retake (${pct(c.r)})`),
        h("button", { class: "btn ghost", type: "button", onclick: () => { panel.remove(); resolve("save"); } }, "Save the guns")));
    box.querySelector(".arena")!.after(panel);
    (panel.querySelector("button") as HTMLButtonElement).focus({ preventScroll: true });
    panel.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  });
}

function afterRound(stage: HTMLElement, g: Game, log: RoundLog): Promise<void> {
  return new Promise((resolve) => {
    const box = stage.querySelector(".round") as HTMLElement;
    const rows = log.money.map((m, i) => h("tr", {},
      h("td", {}, h("span", { class: "who" }, face(m.hero, `face xs${m.alive ? "" : " dead"}`), h("b", {}, m.name))),
      h("td", { class: "r" }, m.kills ? `${m.kills}` : ""),
      h("td", { class: "r" }, `+${credits(m.after - m.before + m.spent)}`),
      h("td", { class: "r" }, h("b", {}, credits(m.after))),
      h("td", { class: "small muted hide-sm" }, m.weapon || m.armor ? gear(m) : ""),
      h("td", {}, ultPips(g.us[i]))));
    const next = h("button", { class: "btn", type: "button", onclick: () => resolve() }, "Next round →");
    box.append(
      h("div", { class: "table-scroll" }, h("table", { class: "data money-table" },
        h("thead", {}, h("tr", {}, h("th", {}, "Player"), h("th", { class: "r" }, "Kills"), h("th", { class: "r" }, "Earned"), h("th", { class: "r" }, "Bank"), h("th", { class: "hide-sm" }, "Kept"), h("th", {}, "Ult"))),
        h("tbody", {}, ...rows))),
      h("p", { class: "small muted" }, `Next round you're ${usAttacking(g) ? "attacking" : "defending"}. ${phase(g) === "pistol" ? "Half time: money resets and you get fresh timeouts." : ""}`),
      h("div", { class: "cta" }, next));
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
  const saves = g.log.filter((r) => r.call === "saved").length;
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
      h("td", {}, h("span", { class: "who" }, face(p.hero, "face xs"), p.name)), h("td", { class: "r" }, String(p.kills)), h("td", { class: "r" }, String(p.deaths))))));

  stage.replaceChildren(
    h("section", { class: `block end ${won ? "won" : "lost"}` },
      h("div", { class: "end-top" },
        h("div", {},
          h("div", { class: "kicker" }, won ? "Victory" : "Defeat", ` · vs ${g.team.name} on ${MAP[g.map].name}`),
          h("h2", { class: "end-score" }, `${g.score[0]} – ${g.score[1]}`),
          h("p", { class: "big-line" }, won
            ? (cost < 0.05 ? "Clean win, and your buys were sharp." : "A win's a win. The buys were a bit loose, though.")
            : (cost < 0.05 ? "Your calls were good. Sometimes the rounds just don't fall your way." : "Lost it, and the buy menu didn't help."))),
        h("div", { class: "mvp" }, face(mvp.hero, "face xl"), h("div", {}, h("div", { class: "kicker" }, "MVP"), h("b", {}, mvp.name), h("div", { class: "small muted" }, `${mvp.kills} kills · ${mvp.deaths} deaths`)))),
      champion ? h("div", { class: "unlock champ" }, h("div", {}, h("div", { class: "kicker" }, "Champions"), h("b", { class: "unlock-name" }, `${league.byId[run!.team].name} win the whole thing.`), h("div", { class: "small" }, "Six matches, six wins. Start a new run with any team from the Circuit page."))) : null,
      ctx.mode === "circuit" && won && run && !champion ? transferWindow(league, g.team) : null,
      ctx.mode === "daily" ? h("div", { class: "daily-done" }, h("pre", { class: "share-text" }, share), shareButton(share),
        counted ? null : h("div", { class: "small muted" }, "Replay: this one didn't count.")) : null,
      sparkline(chances),
      h("div", { class: "grid3", style: { marginTop: "16px" } },
        h("div", { class: "end-stat" }, h("span", { class: `grade sm ${grade === "A" ? "" : grade === "B" ? "mid" : "low"}` }, grade),
          h("div", {}, h("b", {}, "Buy grade"), h("div", { class: "small muted" }, `${matched} of ${graded.length} buys matched the solver; the rest cost ${(cost * 100).toFixed(1)}% map chance in total.`))),
        h("div", { class: "end-stat" }, h("div", {}, h("b", {}, "Reads"),
          h("div", { class: "small muted" }, `Your plan beat theirs in ${reads} rounds. They read you in ${readBy}.`))),
        h("div", { class: "end-stat" }, h("div", {}, h("b", {}, "Late calls"),
          h("div", { class: "small muted" }, retakes.length || saves
            ? `${retakes.filter((r) => r.call === "retake-won").length} of ${retakes.length} retakes worked · ${saves} save${saves === 1 ? "" : "s"}`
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
          : h("button", { class: "btn", type: "button", onclick: again }, ctx.mode === "daily" ? "Play it again" : "Play again"),
        h("a", { class: "btn ghost", href: ctx.mode === "circuit" ? "#/circuit" : "#/" }, ctx.mode === "circuit" ? "Circuit" : "Main menu"))),
    h("details", { class: "nerd block" }, h("summary", {}, "Every round"),
      h("div", { class: "table-scroll" }, h("table", { class: "data" },
        h("thead", {}, h("tr", {}, ...["Round", "Side", "You", "Them", "Plans", "Odds", "Result", "Call", "Buy cost"].map((t) => h("th", {}, t)))),
        h("tbody", {}, ...g.log.map((r) => h("tr", {},
          h("td", {}, String(r.round)), h("td", {}, r.usAttack ? "Atk" : "Def"),
          h("td", {}, `${r.usBuy} ${k(r.usL)}`), h("td", {}, `${r.themBuy} ${k(r.themL)}`),
          h("td", { class: "small" }, `${tacticName(r.usAttack, r.usTactic)} vs ${tacticName(!r.usAttack, r.themTactic)}`),
          h("td", { class: "r" }, pct(r.pWin)), h("td", {}, r.won ? "Won" : "Lost"),
          h("td", {}, r.call ?? ""), h("td", { class: "r" }, r.grade ? (r.grade.loss < 0.002 ? "—" : `−${(r.grade.loss * 100).toFixed(1)}%`) : "")))))),
    ),
  );
  window.scrollTo({ top: 0 });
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
      done ? null : h("div", { class: "squad-row" }, ...theirs.map((p) => proCard(withHeroes([p])[0], { compact: true, picked: inP === p ? true : undefined, onclick: () => { inP = inP === p ? null : p; draw(); } }))),
      done ? null : h("div", { class: "row-label" }, "Your five"),
      done ? null : h("div", { class: "squad-row" }, ...roster.map((p) => proCard(withHeroes([p])[0], { compact: true, picked: outP === p ? true : undefined, onclick: () => { outP = outP === p ? null : p; draw(); } }))),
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
    <line x1="8" x2="${W - 8}" y1="${y(0.5)}" y2="${y(0.5)}" stroke="#474747" stroke-dasharray="3 4"/>
    <path d="${d}" fill="none" stroke="#f5c542" stroke-width="2.5" stroke-linejoin="round"/>
    <text x="${W - 10}" y="${y(0.5) - 5}" class="tick" text-anchor="end">50%</text></svg>`;
  return h("div", { style: { marginTop: "12px" } }, h("div", { class: "row-label" }, "Your map win chance before each round"), h("div", { html: svg }));
}
