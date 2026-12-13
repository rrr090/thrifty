import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Engine, solveGame } from "../src/engine";

const root = new URL("../public/data/", import.meta.url);
const model = JSON.parse(readFileSync(new URL("model.json", root), "utf8"));
const cases = JSON.parse(readFileSync(new URL("./fixture.json", import.meta.url), "utf8"));

function engine() {
  const e = new Engine(model, "");
  for (let s = 0; s < model.strengths.length; s++)
    for (const t of [...Array(11).keys()].map((i) => i + 1).concat([...Array(11).keys()].map((i) => i + 13))) {
      const buf = readFileSync(new URL(`adv/${s}/t${String(t).padStart(2, "0")}.bin`, root));
      e.provide(s, t, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
    }
  return e;
}

describe("engine matches the Python solver", () => {
  const e = engine();
  it("on 300 real situations", async () => {
    let worst = 0;
    let agree = 0;
    for (const c of cases) {
      const adv = await e.advise(c.situation, c.strength);
      expect(adv).not.toBeNull();
      worst = Math.max(worst, Math.abs(adv!.value - c.value));
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) expect(adv!.Q[i][j]).toBeCloseTo(c.Q[i][j], 3);
      expect(adv!.LA).toEqual(c.LA);
      const top = (v: number[]) => v.indexOf(Math.max(...v));
      if (top(adv!.x) === top(c.x)) agree++;
    }
    expect(worst).toBeLessThan(2e-4);
    expect(agree / cases.length).toBeGreaterThan(0.97);
  });
});

describe("matrix game", () => {
  it("solves matching pennies", () => {
    const r = solveGame([[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]);
    expect(r.value).toBeCloseTo(0.25, 9);
  });
  it("guarantees the value on random games", () => {
    for (let n = 0; n < 500; n++) {
      const Q = [0, 1, 2, 3].map(() => [0, 1, 2, 3].map(() => Math.random()));
      const { value, x, y } = solveGame(Q);
      for (let j = 0; j < 4; j++) expect(x.reduce((s, p, i) => s + p * Q[i][j], 0)).toBeGreaterThan(value - 1e-6);
      for (let i = 0; i < 4; i++) expect(Q[i].reduce((s, q, j) => s + q * y[j], 0)).toBeLessThan(value + 1e-6);
    }
  });
});
