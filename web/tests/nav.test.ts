import { describe, expect, it } from "vitest";
import { clear, navOf, path, spot } from "../src/game/nav";
import { MAPS } from "../src/game/world";

const everyone = [true, false].flatMap((us) => [0, 1, 2, 3, 4].map((i) => ({ us, i })));

describe.each(MAPS.map((m) => [m.id, m] as const))("map %s", (_, m) => {
  const nav = navOf(m);
  const links = Object.keys(nav.adj).flatMap((a) => nav.adj[a].filter((b) => a < b).map((b) => [a, b] as const));

  it("nobody walks through a wall", () => {
    const bad: string[] = [];
    for (const [a, b] of links) for (const { us, i } of everyone)
      if (!clear(m, spot(nav, a, us, i), spot(nav, b, us, i))) { bad.push(`${a}-${b}`); break; }
    expect(bad).toEqual([]);
  });

  it("nobody shoots through a wall", () => {
    const bad = new Set<string>();
    for (const [a, b] of [...links, ...links.map(([a, b]) => [b, a] as const), ...Object.keys(nav.nodes).map((z) => [z, z] as const)])
      for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++)
        if (!clear(m, spot(nav, a, true, i), spot(nav, b, false, j))) bad.add(`${a}-${b}`);
    expect([...bad]).toEqual([]);
  });

  it("every route exists, and sites sit on the plant spots", () => {
    expect(nav.nodes[nav.site.A]).toEqual(m.A);
    expect(nav.nodes[nav.site.B]).toEqual(m.B);
    for (const z of [...nav.setups.flat(), ...nav.slow, ...Object.values(nav.via), ...Object.values(nav.mid)]) {
      expect(nav.nodes[z]).toBeDefined();
      for (const s of ["A", "B"] as const) expect(z === nav.site[s] || path(nav, z, nav.site[s]).length > 0).toBe(true);
    }
    for (const s of nav.setups) expect(s).toHaveLength(5);
  });
});

it("no two maps share a layout", () => {
  const shape = (m: (typeof MAPS)[number]) => { const n = navOf(m); return Object.values(n.adj).map((x) => x.length).sort().join("") + path(n, n.atk, n.site.A).length + path(n, n.atk, n.site.B).length + path(n, n.site.A, n.site.B).length; };
  expect(new Set(MAPS.map(shape)).size).toBe(MAPS.length);
});
