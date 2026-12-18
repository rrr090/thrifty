import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Engine } from "../src/engine";
import {
  brief, callTimeout, CAP, deserialize, finishRound, isOver, KITS, makePlan, newGame, openRound, ourCallMix, phase, resolveCall, serialize, startRound, teamCall, ultReady,
  type Difficulty, type Game, type MidCall, type Opening,
} from "../src/game/sim";
import type { Beat } from "../src/game/choreo";
import { leagueFrom } from "../src/game/league";
import { MAP, MAPS, SCRIMS, type Team } from "../src/game/world";
import { aimedAt, callValues, midEdge, midModel, other, punish, showSpots, LEANS, type Site } from "../src/game/mid";
import { autoJobs, slotsOf } from "../src/game/jobs";
import { comeback, escapeChance } from "../src/game/mid";
import { clear, navOf, near, spot } from "../src/game/nav";
import { walkIn } from "../src/game/choreo";

const root = new URL("../public/data/", import.meta.url);
const model = JSON.parse(readFileSync(new URL("model.json", root), "utf8"));
function engine() {
  const e = new Engine(model, "");
  for (let s = 0; s < 3; s++)
    for (let t = 1; t <= 23; t++) {
      if (t === 12) continue;
      const buf = readFileSync(new URL(`adv/${s}/t${String(t).padStart(2, "0")}.bin`, root));
      e.provide(s, t, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
    }
  return e;
}
const E = engine();
const league = leagueFrom(JSON.parse(readFileSync(new URL("pros.json", root), "utf8")));

type Bot = (g: Game, mix: number[] | null) => number;
const solverBot: Bot = (g, mix) => {
  if (!mix) return 3;
  let u = g.rng(), j = 0;
  while (j < 3 && u >= mix[j]) { u -= mix[j]; j++; }
  return j;
};
const alwaysFull: Bot = () => 3;
const alwaysSave: Bot = () => 0;

/** Every step follows a corridor, every kill has a clear line, and the spike goes down on site. */
function checkOnMap(id: string, usAttack: boolean, start: { us: string[]; them: string[] }, beats: Beat[]) {
  const m = MAP[id], nav = navOf(m);
  const bad: string[] = [];
  const walk = walkIn(nav, start, usAttack);
  if (JSON.stringify(walk[walk.length - 1]) !== JSON.stringify({ us: start.us, them: start.them })) bad.push("walk-in ends elsewhere");
  if (![...walk[0].us, ...walk[0].them].every((z) => z === nav.atk || z === nav.def)) bad.push("round doesn't start in spawn");
  let prev: { us: string[]; them: string[] } = walk[0];
  for (const b of [...walk.slice(1).map((w) => ({ ...w, ev: [] as Beat["ev"] })), ...beats]) {
    for (const side of ["us", "them"] as const) b[side].forEach((z, i) => {
      const a = prev[side][i], us = side === "us";
      if (a !== z && (!near(nav, a, z) || !clear(m, spot(nav, a, us, i), spot(nav, z, us, i)))) bad.push(`move ${a}-${z}`);
    });
    for (const e of b.ev) {
      if (e.t === "kill") {
        const k = (e.us ? b.us : b.them)[e.killer], v = (e.us ? b.them : b.us)[e.victim];
        if (!near(nav, k, v) || !clear(m, spot(nav, k, e.us, e.killer), spot(nav, v, !e.us, e.victim))) bad.push(`kill ${k}-${v}`);
      }
      if (e.t === "plant" && !nav.siteZone[e.site].includes((e.us ? b.us : b.them)[e.by])) bad.push("plant off site");
    }
    prev = b;
  }
  expect(bad).toEqual([]);
}

/** Ways to make the mid-round call. */
type Mid = (g: Game, op: Opening) => MidCall;
const solved: Mid = (g, op) => {
  const mix = ourCallMix(g, op);
  let u = g.rng(), j = 0;
  while (j < mix.length - 1 && u >= mix[j]) { u -= mix[j]; j++; }
  return op.options[j];
};
const aimOf = (op: Opening): Site => aimedAt(op.usAttack ? op.usTactic : op.themTactic, op.aim) ?? "A";
const stubborn: Mid = (_, op) => (op.usAttack ? aimOf(op) : "hold");            // never changes the plan
const jumpy: Mid = (_, op) => (op.usAttack ? other(aimOf(op)) : aimOf(op));     // always switches, always rotates to the noise
const backwards: Mid = (_, op) => (op.usAttack ? other(aimOf(op)) : other(aimOf(op)));

async function playMap(seed: number, bot: Bot, difficulty: Difficulty = 1, retake = (r: number) => r >= 0.22, opts: Parameters<typeof newGame>[0] = {}, mid: Mid = solved) {
  const g = newGame({ seed, difficulty, ...opts });
  while (!g.over) {
    expect(g.round).toBeLessThan(80);
    if (g.morale[0] <= -3) callTimeout(g);
    const b = await brief(g, E);
    const call = bot(g, b.usMix);
    const kits = teamCall(g, call);
    const plan = makePlan(g.us, kits);
    expect(plan.ok).toBe(true);
    // Random plan; ults on real buys, like the enemy.
    const ults = call >= 2 || phase(g) !== "normal" ? [...g.us.keys()].filter((i) => ultReady(g.us[i])) : [];
    const op = openRound(g, E, b, kits, { tactic: Math.floor(g.rng() * 4), ults });
    const pd = resolveCall(g, E, op, mid(g, op));
    const opening = [...pd.opening, ...pd.beats];
    const log = finishRound(g, E, pd, pd.call ? (retake(pd.call.r) ? "retake" : "save") : null);
    if (opts.map) checkOnMap(opts.map, pd.usAttack, pd.start, [...opening, ...log.beats]);
    for (const m of log.money) { expect(m.after).toBeGreaterThanOrEqual(0); expect(m.after).toBeLessThanOrEqual(CAP); }
    for (const p of g.them) { expect(p.bank).toBeGreaterThanOrEqual(0); expect(p.bank).toBeLessThanOrEqual(CAP); }
    // The kill feed agrees with who is alive and who got paid for kills.
    const kills = log.events.filter((e) => e.t === "kill");
    expect(kills.filter((e) => e.t === "kill" && !e.us).length).toBe(5 - log.usAlive);
    expect(kills.filter((e) => e.t === "kill" && e.us).length).toBe(5 - log.themAlive);
    expect(log.money.reduce((s, m) => s + m.kills, 0)).toBe(5 - log.themAlive);
    expect(log.events.filter((e) => e.t === "plant").length).toBe(log.planted ? 1 : 0);
    expect(log.events[log.events.length - 1].t).toBe("end");
  }
  expect(isOver(g.score)).toBe(true);
  return { won: g.score[0] > g.score[1], g };
}

describe("captain mode", () => {
  it("plays legal maps to the end", async () => {
    for (let s = 1; s <= 30; s++) await playMap(s, solverBot);
  });

  it("plays maps between real 2026 teams on every map", async () => {
    expect(league.teams.length).toBeGreaterThan(40);
    for (const t of league.teams) {
      expect(t.players).toHaveLength(5);
      for (const p of t.players) expect(["Duelist", "Initiator", "Controller", "Sentinel"]).toContain(p.role);
    }
    for (let i = 0; i < 12; i++) {
      const us = league.teams[(i * 5) % league.teams.length], team = league.teams[(i * 7 + 3) % league.teams.length];
      for (const map of ["kiln", "foundry", "lagoon", "citadel"]) await playMap(500 + i * 7 + map.length, solverBot, 1, undefined, { us: us.players, team, map });
    }
  });

  it("better real teams win more", async () => {
    const top = league.teams.slice().sort((a, b) => b.rating - a.rating);
    const best = top[0], worst = top[top.length - 1], mid = top[Math.floor(top.length / 2)];
    let w = 0, l = 0;
    for (let s = 0; s < 150; s++) {
      if ((await playMap(7000 + s, solverBot, 1, undefined, { us: mid.players, team: worst })).won) w++;
      if ((await playMap(8000 + s, solverBot, 1, undefined, { us: mid.players, team: best })).won) l++;
    }
    console.log({ vsWorst: w / 150, vsBest: l / 150 });
    expect(w / 150).toBeGreaterThan(l / 150);
  }, 120_000);

  it("a saved map picks up exactly where it was", async () => {
    const g = newGame({ seed: 42 });
    for (let r = 0; r < 5; r++) {
      const b = await brief(g, E);
      finishRound(g, E, startRound(g, E, b, teamCall(g, 3), { tactic: 1 }), "save");
    }
    const copy = deserialize(serialize(g));
    const [b1, b2] = [await brief(g, E), await brief(copy, E)];
    const l1 = finishRound(g, E, startRound(g, E, b1, teamCall(g, 2), { tactic: 0 }), "retake");
    const l2 = finishRound(copy, E, startRound(copy, E, b2, teamCall(copy, 2), { tactic: 0 }), "retake");
    expect(l2).toEqual(l1);
  });

  it("no plan and no mid-round call is a free win", () => {
    for (const m of MAPS) {
      const mm = midModel(m);
      // Plans are fair on average, and close enough that habits and reads matter more.
      expect(Math.abs(mm.plans.flat().reduce((a, b) => a + b, 0) / 16)).toBeLessThan(1e-9);
      for (const x of mm.plans.flat()) expect(Math.abs(x)).toBeLessThan(0.2);
      for (const row of mm.plans) expect(Math.abs(row.reduce((a, b) => a + b, 0) / 4)).toBeLessThan(0.12);
      for (const [t, aim] of [[0, "A"], [1, "B"], [2, "A"], [2, "B"], [3, "A"]] as [number, Site][]) for (const setup of mm.nav.setups) {
        const edge = (s: Site, i: number) => midEdge(mm, showSpots(mm.nav, t, aim), setup, s, LEANS[i], t === 3).edge;
        // The best site depends on the defenders' call, and calling it right always beats calling it wrong.
        expect(edge("A", 0)).toBeLessThan(edge("B", 0) + 0.05);
        expect(edge("B", 2)).toBeLessThan(edge("A", 2) + 0.05);
        expect(edge("A", 0)).toBeLessThan(edge("A", 2));
        expect(edge("B", 2)).toBeLessThan(edge("B", 0));
      }
    }
  });

  it("the enemy learns your mid-round habits, and good reads pay", async () => {
    // Measured as our average edge per round (log-odds), which is far less noisy than map wins.
    const players = SCRIMS.players.map((p) => (p.trait === "smoke" ? { ...p, trait: "anchor" as const } : p));
    const edge = async (mid: Mid, adapt: number, n = 60, calls?: Team["calls"]) => {
      let sum = 0, rounds = 0;
      for (let s = 0; s < n; s++) {
        const { g } = await playMap(20_000 + s, solverBot, 1, undefined, { us: players, team: { ...SCRIMS, players, adapt, calls }, map: MAPS[s % 4].id }, mid);
        for (const r of g.log) { sum += r.swing; rounds++; }
      }
      return sum / rounds;
    };
    const reader: Mid = (g, op) => {
      const v = callValues(midModel(MAP[g.map]), op.usAttack, op.usAttack ? op.usTactic : op.themTactic, op.aim, op.usAttack ? op.themTactic : op.usTactic);
      return op.options[v.indexOf(Math.max(...v))];
    };
    // Reads the scouting report of a predictable team and answers it.
    const scout: Mid = (g, op) => {
      const aim = aimedAt(op.usAttack ? op.usTactic : op.themTactic, op.aim), c = g.team.calls!;
      return aim ? punish(op.usAttack ? c.def : c.atk, aim) : solved(g, op);
    };
    const weak = (def: "toward" | "hold" | "away", atk: "stay" | "switch") => ({ atk, def, often: 0.5 });
    const r = {
      solved: await edge(solved, 0.6), reader: await edge(reader, 0),
      scout: (await edge(scout, 0.1, 40, weak("toward", "switch")) + await edge(scout, 0.1, 40, weak("away", "stay"))) / 2, stubborn: await edge(stubborn, 0.6), jumpy: await edge(jumpy, 0.6), backwards: await edge(backwards, 0.6)
    };
    console.log("edge per round", r);
    expect(Math.abs(r.solved)).toBeLessThan(0.05);
    expect(r.reader).toBeGreaterThan(r.solved + 0.02);
    expect(r.scout).toBeGreaterThan(0.03);
    for (const k of ["stubborn", "jumpy", "backwards"] as const) expect(r[k]).toBeLessThan(r.solved - 0.03);
  }, 120_000);

  it("jobs: first in fights and dies more, last man lives, and the coach's default is sensible", async () => {
    const people = [["Duelist", "entry"], ["Initiator", "intel"], ["Controller", "smoke"], ["Sentinel", "anchor"], ["Initiator", "clutch"]]
      .map(([role, passive]) => ({ role, passive, power: 100, weapon: 3 })) as Parameters<typeof autoJobs>[1];
    const nav = navOf(MAPS[0]);
    expect(autoJobs(slotsOf(nav, true, 0, "A"), people)[0]).toBe(0);          // the entry goes first
    const stack = slotsOf(nav, false, 0, "A");
    expect(autoJobs(stack, people)[stack.findIndex((x) => x.solo)]).toBe(3);  // the anchor holds alone
    // Same five players, so any difference comes from the job.
    const players = SCRIMS.players.map((p) => ({ ...p, trait: "bank" as const, aim: 81 }));
    const n = { first: 0, last: 0, mid: 0, duels: 0, duelFirst: 0, rounds: 0 };
    for (let s = 0; s < 60; s++) {
      const g = newGame({ seed: 900 + s, us: players, team: { ...SCRIMS, players }, map: MAPS[s % 4].id });
      while (!g.over) {
        const b = await brief(g, E);
        const pd = startRound(g, E, b, teamCall(g, 3), { tactic: s % 4, jobs: [4, 0, 1, 2, 3] });
        if (pd.usAttack) {
          n.rounds++; n.first += +pd.usAlive[4]; n.last += +pd.usAlive[3]; n.mid += +pd.usAlive[1];
          if (pd.duel) { n.duels++; n.duelFirst += +(pd.duel.us === 4); }
        }
        const log = finishRound(g, E, pd, pd.call ? "save" : null);
        if (log.call) {
          expect(["saved", "caught"]).toContain(log.call);
          expect(log.usAlive).toBeLessThanOrEqual(pd.call!.alive);
        }
      }
    }
    console.log("jobs", n);
    expect(n.first).toBeLessThan(n.mid * 0.9);
    expect(n.last).toBeGreaterThan(n.mid * 1.1);
    expect(n.duelFirst / n.duels).toBeGreaterThan(0.3);
  }, 60_000);

  it("late calls depend on the map", () => {
    const nav = navOf(MAP.kiln), base = { theirs: ["AS", "AS"], myPow: [4000, 4000], theirPow: [4000, 4000], site: "A" as Site, attack: false, planted: true, clutch: false };
    const near1 = comeback(nav, { ...base, mine: ["AX", "AX"] }), far = comeback(nav, { ...base, mine: ["BS", "BS"] }), split = comeback(nav, { ...base, mine: ["AX", "AL"] });
    expect(near1.r).toBeGreaterThan(far.r);
    expect(split.r).toBeGreaterThan(near1.r);
    expect(comeback(nav, { ...base, mine: ["AX", "AX"], myPow: [900, 900] }).r).toBeLessThan(near1.r);
    expect(escapeChance(nav, "AS", ["AS"])).toBeLessThan(escapeChance(nav, "AX", ["AS"]));
    expect(escapeChance(nav, "BS", ["AS"])).toBe(1);
  });

  it("pistol rounds use the 800 kit and half time resets money", async () => {
    const g = newGame({ seed: 7 });
    expect(phase(g)).toBe("pistol");
    for (let r = 0; r < 12; r++) {
      const b = await brief(g, E);
      const kits = teamCall(g, 3);
      finishRound(g, E, startRound(g, E, b, kits), "save");
    }
    expect(phase(g)).toBe("pistol");
    expect(g.us.every((p) => p.bank === 800 && p.weapon === 0)).toBe(true);
  });

  it("drops only pay for guns", () => {
    const g = newGame({ seed: 3 });
    g.round = 2;
    g.us.forEach((p, i) => { p.bank = i === 0 ? 9000 : 1500; });
    const rifles = makePlan(g.us, g.us.map(() => KITS[3]));
    expect(rifles.ok).toBe(false); // nobody but player 0 can pay for their own shields and abilities (1700)
    const smgs = makePlan(g.us, g.us.map((_, i) => (i === 0 ? KITS[3] : KITS[1])));
    expect(smgs.ok).toBe(true);
  });

  it("is balanced on Normal and follows difficulty", async () => {
    const rate = async (bot: Bot, d: Difficulty, n: number) => {
      let w = 0;
      for (let s = 0; s < n; s++) if ((await playMap(1000 + s, bot, d)).won) w++;
      return w / n;
    };
    const n = 600;
    const even = await rate(solverBot, 1, n);
    const easy = await rate(solverBot, 0, n);
    const hard = await rate(solverBot, 2, n);
    const full = await rate(alwaysFull, 1, n);
    const save = await rate(alwaysSave, 1, n);
    console.log({ even, easy, hard, full, save });
    expect(even).toBeGreaterThan(0.42);
    expect(even).toBeLessThan(0.62);
    expect(easy).toBeGreaterThan(even);
    expect(hard).toBeLessThan(even);
    expect(save).toBeLessThan(0.1);
  }, 120_000);
});
