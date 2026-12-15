import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Engine } from "../src/engine";
import {
  brief, CAP, finishRound, isOver, KITS, makePlan, newGame, phase, startRound, teamCall, type Difficulty, type Game,
} from "../src/game/sim";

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

type Bot = (g: Game, mix: number[] | null) => number;
const solverBot: Bot = (g, mix) => {
  if (!mix) return 3;
  let u = g.rng(), j = 0;
  while (j < 3 && u >= mix[j]) { u -= mix[j]; j++; }
  return j;
};
const alwaysFull: Bot = () => 3;
const alwaysSave: Bot = () => 0;

async function playMap(seed: number, bot: Bot, difficulty: Difficulty = 1, retake = (r: number) => r >= 0.22) {
  const g = newGame({ seed, difficulty });
  let losses = 0;
  while (!g.over) {
    expect(g.round).toBeLessThan(80);
    const b = await brief(g, E);
    const kits = teamCall(g, bot(g, b.usMix));
    const plan = makePlan(g.us, kits);
    expect(plan.ok).toBe(true);
    const pd = startRound(g, E, b, kits);
    const log = finishRound(g, E, pd, pd.call ? (retake(pd.call.r) ? "retake" : "save") : null);
    for (const m of log.money) { expect(m.after).toBeGreaterThanOrEqual(0); expect(m.after).toBeLessThanOrEqual(CAP); }
    for (const p of g.them) { expect(p.bank).toBeGreaterThanOrEqual(0); expect(p.bank).toBeLessThanOrEqual(CAP); }
    if (!log.won) losses++;
  }
  expect(isOver(g.score)).toBe(true);
  return { won: g.score[0] > g.score[1], g };
}

describe("captain mode", () => {
  it("plays legal maps to the end", async () => {
    for (let s = 1; s <= 30; s++) await playMap(s, solverBot);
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
