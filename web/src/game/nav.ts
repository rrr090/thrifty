// Map navigation: zones and the corridors between them. Players move one corridor per beat and
// can only fight someone in the same zone or the next one over.
import type { GameMap, Pt } from "./world";

export interface Nav {
  nodes: Record<string, Pt>;
  adj: Record<string, string[]>;
  atk: string; def: string;
  site: { A: string; B: string };            // where the spike goes down
  siteZone: { A: string[]; B: string[] };    // zones that count as being on site
  via: { A: string; B: string; mid: string }; // the lane each route commits through
  setups: string[][];                        // defender spots for each defense setup (5 each)
  slow: string[];                            // attacker spread for a slow default (5)
}

function build(nodes: Record<string, Pt>, edges: [string, string][], rest: Omit<Nav, "nodes" | "adj">): Nav {
  const adj: Record<string, string[]> = Object.fromEntries(Object.keys(nodes).map((k) => [k, []]));
  for (const [a, b] of edges) { adj[a].push(b); adj[b].push(a); }
  return { nodes, adj, ...rest };
}

/** Kiln: zones placed so every corridor between neighbours stays on walkable floor. */
function kiln(): Nav {
  return build({
    DS: [50, 5], AX: [30, 6.5], BX: [71, 6.5], MT: [50, 15], CT: [50, 33], AL: [35, 24], CN: [65, 28],
    AS: [18, 16], AB: [10, 22], LA: [9.5, 38], LL: [12, 51], BS: [82, 18], BB: [90, 24], BM: [90.5, 38], LB: [88, 51],
    ML: [50, 44], LM: [50, 51], AT: [50, 58],
  }, [
    ["DS", "AX"], ["DS", "BX"], ["DS", "MT"], ["AX", "AS"], ["BX", "BS"], ["MT", "CT"], ["CT", "AL"], ["AL", "AS"],
    ["CT", "CN"], ["CN", "BS"], ["AS", "AB"], ["AB", "LA"], ["LA", "LL"], ["LL", "LM"], ["LM", "LB"], ["LB", "BM"],
    ["BM", "BB"], ["BB", "BS"], ["CT", "ML"], ["ML", "LM"], ["LM", "AT"],
  ], {
    atk: "AT", def: "DS",
    site: { A: "AS", B: "BS" }, siteZone: { A: ["AS", "AB"], B: ["BS", "BB"] },
    via: { A: "LA", B: "BM", mid: "CT" },
    setups: [
      ["AS", "AB", "AL", "MT", "BS"], ["BS", "BB", "CN", "MT", "AS"],
      ["AS", "AB", "CT", "BS", "BB"], ["AS", "CT", "ML", "CT", "BS"],
    ],
    slow: ["LL", "ML", "LM", "ML", "LB"],
  });
}

/** The open maps: lanes from the map definition, both sites linked to defender spawn and to mid. */
function generic(m: GameMap): Nav {
  const nodes: Record<string, Pt> = { AT: m.atk, DS: m.def, AS: m.A, BS: m.B, MD: [m.mid[0], m.mid[1] - 6] };
  m.laneA.forEach((p, i) => (nodes[`a${i}`] = p));
  m.laneB.forEach((p, i) => (nodes[`b${i}`] = p));
  m.laneMid.forEach((p, i) => (nodes[`m${i}`] = p));
  const chain = (ids: string[]) => ids.slice(1).map((id, i) => [ids[i], id] as [string, string]);
  return build(nodes, [
    ...chain(["AT", "a0", "a1", "a2", "AS"]), ...chain(["AT", "b0", "b1", "b2", "BS"]), ...chain(["AT", "m0", "m1", "m2", "MD"]),
    ["MD", "AS"], ["MD", "BS"], ["DS", "AS"], ["DS", "BS"], ["DS", "MD"],
  ], {
    atk: "AT", def: "DS",
    site: { A: "AS", B: "BS" }, siteZone: { A: ["AS"], B: ["BS"] },
    via: { A: "a2", B: "b2", mid: "m2" },
    setups: [
      ["AS", "AS", "AS", "MD", "BS"], ["BS", "BS", "BS", "MD", "AS"],
      ["AS", "AS", "MD", "BS", "BS"], ["AS", "m2", "m1", "m2", "BS"],
    ],
    slow: ["a1", "m1", "m0", "m1", "b1"],
  });
}

const cache: Record<string, Nav> = {};
export function navOf(m: GameMap): Nav {
  return (cache[m.id] ??= m.id === "kiln" ? kiln() : generic(m));
}

/** Shortest path (list of zones after `from`, ending at `to`). */
export function path(nav: Nav, from: string, to: string): string[] {
  if (from === to) return [];
  const prev: Record<string, string> = { [from]: from };
  const q = [from];
  while (q.length) {
    const x = q.shift()!;
    if (x === to) break;
    for (const y of nav.adj[x]) if (!(y in prev)) { prev[y] = x; q.push(y); }
  }
  if (!(to in prev)) return [];
  const out: string[] = [];
  for (let x = to; x !== from; x = prev[x]) out.unshift(x);
  return out;
}

export const near = (nav: Nav, a: string, b: string) => a === b || nav.adj[a].includes(b);
export const hops = (nav: Nav, a: string, b: string) => path(nav, a, b).length;
