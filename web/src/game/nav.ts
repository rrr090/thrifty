// Map navigation: zones and the corridors between them. Players move one corridor per beat and
// can only fight someone in the same zone or the next one over.
import type { GameMap, Pt } from "./world";

export interface Nav {
  nodes: Record<string, Pt>;
  adj: Record<string, string[]>;
  atk: string; def: string;
  site: { A: string; B: string };            // where the spike goes down
  siteZone: { A: string[]; B: string[] };    // zones that count as being on site
  via: { A: string; B: string };             // the lane a hit on each site goes through
  mid: { A: string; B: string };             // where the mid half of a split goes
  setups: string[][];                        // defender spots for each defense setup (5 each)
  slow: string[];                            // attacker spread for a slow default (5)
  patience: number;                          // what taking it slow is worth here, in defenders (tuned so no plan is always best)
}

function build(nodes: Record<string, Pt>, edges: [string, string][], rest: Omit<Nav, "nodes" | "adj">): Nav {
  const adj: Record<string, string[]> = Object.fromEntries(Object.keys(nodes).map((k) => [k, []]));
  for (const [a, b] of edges) { adj[a].push(b); adj[b].push(a); }
  return { nodes, adj, ...rest };
}

const NAVS: Record<string, Nav> = {
  kiln: build({
    DS: [50, 6], AX: [30, 6.5], BX: [70, 6.5], MT: [50, 16], CT: [50, 31], AL: [37, 22.5], CN: [65, 26.5],
    AS: [16, 18], AB: [10.5, 22], LA: [10.5, 37], LL: [10.5, 50.5], BS: [83, 18], BB: [89.5, 23], BM: [89.5, 37], LB: [89.5, 50.5],
    LW: [30, 50.5], LE: [70, 50.5], ML: [50, 42], LM: [50, 50.5], AT: [50, 58.5],
  }, [
    ["DS", "AX"], ["DS", "BX"], ["DS", "MT"], ["AX", "AS"], ["BX", "BS"], ["MT", "CT"], ["CT", "AL"], ["AL", "AS"],
    ["CT", "CN"], ["CN", "BS"], ["AS", "AB"], ["AB", "LA"], ["LA", "LL"], ["LL", "LW"], ["LW", "LM"], ["LM", "LE"], ["LE", "LB"],
    ["LB", "BM"], ["BM", "BB"], ["BB", "BS"], ["CT", "ML"], ["ML", "LM"], ["LM", "AT"],
  ], {
    atk: "AT", def: "DS", site: { A: "AS", B: "BS" }, siteZone: { A: ["AS", "AB"], B: ["BS", "BB"] },
    via: { A: "LA", B: "BM" }, mid: { A: "CT", B: "CT" },
    setups: [["AS", "AB", "AL", "MT", "BS"], ["BS", "BB", "CN", "MT", "AS"], ["AS", "AB", "CT", "BS", "BB"], ["AS", "CT", "ML", "CT", "BS"]],
    slow: ["LL", "ML", "LM", "ML", "LB"], patience: 0.65,
  }),
  // Mid reaches A over the catwalk, but B only by the rail, back onto the B lane.
  foundry: build({
    DS: [50, 6.5], XA: [34, 6.5], XB: [66, 6.5], AS: [15, 13], AB: [10.5, 23], BS: [84, 13], BB: [89.5, 20],
    MT: [50, 22.5], CW: [37, 22.5], MS: [50, 36.5], RL: [69, 36.5], A1: [10.5, 37], B1: [89.5, 36.5],
    LL: [10.5, 50.5], LW: [30, 50.5], LM: [50, 50.5], LE: [70, 50.5], LB: [89.5, 50.5], AT: [50, 58.5],
  }, [
    ["DS", "XA"], ["XA", "AS"], ["DS", "XB"], ["XB", "BS"], ["DS", "MT"], ["MT", "CW"], ["CW", "AS"], ["MT", "MS"], ["MS", "LM"],
    ["MS", "RL"], ["RL", "B1"], ["AS", "AB"], ["AB", "A1"], ["A1", "LL"], ["BS", "BB"], ["BB", "B1"], ["B1", "LB"],
    ["LL", "LW"], ["LW", "LM"], ["LM", "LE"], ["LE", "LB"], ["LM", "AT"],
  ], {
    atk: "AT", def: "DS", site: { A: "AS", B: "BS" }, siteZone: { A: ["AS", "AB"], B: ["BS", "BB"] },
    via: { A: "A1", B: "B1" }, mid: { A: "MT", B: "RL" },
    setups: [["AS", "AB", "CW", "MT", "BS"], ["BS", "BB", "XB", "MT", "AS"], ["AS", "AB", "MT", "BS", "BB"], ["AS", "MS", "MS", "MT", "BS"]],
    slow: ["LL", "MS", "LM", "LE", "LB"], patience: 1,
  }),
  // A can be hit from the beach, the pier and the boardwalk; B from one corridor and the culvert.
  lagoon: build({
    DS: [51, 6.5], XA: [37, 8.5], XB: [67, 6.5], AS: [14, 18], AD: [30.5, 20], BS: [84, 13], B2: [89.5, 25],
    MT: [51.5, 19], MB: [51.5, 36], CV: [65, 18.5], BE: [11.5, 37], PI: [30.5, 37], B1: [89.5, 38],
    LL: [11.5, 50], LP: [30.5, 50], LM: [51, 50], LE: [70, 50.5], LB: [89.5, 50.5], AT: [51, 58.5],
  }, [
    ["DS", "XA"], ["XA", "AD"], ["AD", "AS"], ["DS", "XB"], ["XB", "BS"], ["DS", "MT"], ["MT", "AD"], ["MT", "MB"], ["MB", "LM"],
    ["MT", "CV"], ["CV", "BS"], ["AS", "BE"], ["BE", "LL"], ["AD", "PI"], ["PI", "LP"], ["BS", "B2"], ["B2", "B1"], ["B1", "LB"],
    ["LL", "LP"], ["LP", "LM"], ["LM", "LE"], ["LE", "LB"], ["LM", "AT"],
  ], {
    atk: "AT", def: "DS", site: { A: "AS", B: "BS" }, siteZone: { A: ["AS", "AD"], B: ["BS"] },
    via: { A: "BE", B: "B1" }, mid: { A: "PI", B: "CV" },
    setups: [["AS", "AD", "AS", "MT", "BS"], ["BS", "B2", "CV", "MT", "AD"], ["AS", "AD", "MT", "BS", "B2"], ["AD", "MB", "MT", "MB", "BS"]],
    slow: ["BE", "PI", "LM", "MB", "LB"], patience: 0.65,
  }),
  // Sites open off defender spawn. Mid only gets in up the stairs.
  citadel: build({
    DS: [50, 12.5], AS: [26, 13], AB: [11, 13], BS: [74, 13], BB: [89, 13], A1: [10.5, 29], A2: [10.5, 41], B1: [89.5, 29], B2: [89.5, 41],
    WS: [25.5, 35.5], ES: [74.5, 35.5], SA: [25.5, 25], SB: [74.5, 25], CT: [50, 36], GA: [50, 44],
    LL: [10.5, 50.5], LW: [30, 50.5], LM: [50, 50.5], LE: [70, 50.5], LB: [89.5, 50.5], AT: [50, 58.5],
  }, [
    ["DS", "AS"], ["DS", "BS"], ["AS", "AB"], ["BS", "BB"], ["AB", "A1"], ["A1", "A2"], ["A2", "LL"], ["BB", "B1"], ["B1", "B2"], ["B2", "LB"],
    ["AS", "SA"], ["SA", "WS"], ["WS", "CT"], ["BS", "SB"], ["SB", "ES"], ["ES", "CT"], ["CT", "GA"], ["GA", "LM"],
    ["LL", "LW"], ["LW", "LM"], ["LM", "LE"], ["LE", "LB"], ["LM", "AT"],
  ], {
    atk: "AT", def: "DS", site: { A: "AS", B: "BS" }, siteZone: { A: ["AS", "AB"], B: ["BS", "BB"] },
    via: { A: "A1", B: "B1" }, mid: { A: "WS", B: "ES" },
    setups: [["AS", "AB", "SA", "DS", "BS"], ["BS", "BB", "SB", "DS", "AS"], ["AS", "AB", "DS", "BS", "BB"], ["AS", "WS", "CT", "ES", "BS"]],
    slow: ["A2", "GA", "LM", "GA", "B2"], patience: 1.3,
  }),
};

export const navOf = (m: GameMap): Nav => NAVS[m.id];

/** Where player i of a side stands in a zone: a small ring per side, the two sides a step apart, so a stack still reads. */
export function spot(nav: Nav, zone: string, us: boolean, i: number): Pt {
  const p = nav.nodes[zone];
  const ang = (i / 5) * Math.PI * 2 + (us ? 0 : Math.PI / 5);
  return [p[0] + Math.cos(ang) * 1.9 + (us ? -1.3 : 1.3), p[1] + Math.sin(ang) * 1.7];
}

/** Can you walk (and shoot) in a straight line from p to q? Only over rooms and corridors, never through cover. */
export function clear(m: GameMap, p: Pt, q: Pt): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) * 4));
  for (let i = 0; i <= n; i++) {
    const x = p[0] + ((q[0] - p[0]) * i) / n, y = p[1] + ((q[1] - p[1]) * i) / n;
    const inside = ([bx, by, w, h]: [number, number, number, number]) => x >= bx && x <= bx + w && y >= by && y <= by + h;
    if (!m.areas.some(inside) || m.walls.some(inside)) return false;
  }
  return true;
}

const routes = new WeakMap<Nav, Map<string, string[]>>();
function route(nav: Nav, from: string, to: string): string[] {
  let known = routes.get(nav);
  if (!known) routes.set(nav, (known = new Map()));
  const k = `${from}>${to}`;
  let r = known.get(k);
  if (!r) known.set(k, (r = search(nav, from, to)));
  return r;
}
/** Shortest path (list of zones after `from`, ending at `to`). */
export const path = (nav: Nav, from: string, to: string): string[] => route(nav, from, to).slice();

function search(nav: Nav, from: string, to: string): string[] {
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
export const hops = (nav: Nav, a: string, b: string) => route(nav, a, b).length;
