import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Engine } from "../src/engine";
import {
  brief, callTimeout, CAP, deserialize, finishRound, isOver, KITS, makePlan, newGame, phase, serialize, startRound, teamCall, ultReady,
  type Difficulty, type Game,
} from "../src/game/sim";
import type { Beat } from "../src/game/choreo";
import { leagueFrom } from "../src/game/league";
import { MAP, SWING } from "../src/game/world";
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

async function playMap(seed: number, bot: Bot, difficulty: Difficulty = 1, retake = (r: number) => r >= 0.22, opts: Parameters<typeof newGame>[0] = {}) {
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
    const pd = startRound(g, E, b, kits, { tactic: Math.floor(g.rng() * 4), ults });
    const opening = pd.beats.slice();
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

  it("the plan table has no free win", () => {
    // Every attack plan loses to some setup and every setup loses to some attack plan.
    for (let a = 0; a < 4; a++) expect(Math.min(...SWING[a])).toBeLessThan(0);
    for (let d = 0; d < 4; d++) expect(Math.max(...SWING.map((r) => r[d]))).toBeGreaterThan(0);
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
