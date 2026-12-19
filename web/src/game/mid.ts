// The middle of the round. Both teams have moved out, each side sees only the enemies near its own
// players, and both captains make a call: attackers pick the site to hit, defenders hold or rotate.
// What it's worth comes from the map: who can get to the site in time, along real corridors.
// The enemy captain's calls come from solving this little hidden-information game for each map.
import { ABILITIES, smartUse, works } from "./abilities"; // only used inside functions, so the two files can import each other
import { hops, navOf, path, type Nav } from "./nav";
import type { GameMap } from "./world";

export type Site = "A" | "B";
export type Lean = "A" | "hold" | "B";
export const SITES: Site[] = ["A", "B"];
export const LEANS: Lean[] = ["A", "hold", "B"];
export const other = (s: Site): Site => (s === "A" ? "B" : "A");

/** How far away (in corridors) a player can spot someone. */
export const SIGHT = 2;
/** Corridors' worth of time defenders need to react to a hit their captain didn't call: less if they held their spots. */
export const REACT = { hold: 1, wrong: 2 };
/** How long defenders wait on a site they rotated to before drifting back when nothing comes. */
export const PATIENCE = 4;
export const TUNE = { perMan: 0.26, late: 0.28, floor: 0.15, pincer: 0.5, clock: 0.12, set: 0.2, cap: 0.9 };

/** Where the attackers are when the call comes. */
export function showSpots(nav: Nav, atkT: number, site: Site): string[] {
  if (atkT === 0) return Array(5).fill(nav.via.A);
  if (atkT === 1) return Array(5).fill(nav.via.B);
  if (atkT === 2) return [0, 1, 2, 3, 4].map((i) => (i < 2 ? nav.via[site] : nav.mid[site]));
  return nav.slow.slice();
}

const weight = (late: number) => (late <= 0 ? 1 : Math.max(TUNE.floor, 1 - TUNE.late * late));

/** Where a defender is `t` corridors after the call, as long as no hit has come. */
export function defenderAt(nav: Nav, from: string, lean: Lean, t: number): string {
  if (lean === "hold") return from;
  const out = [from, ...path(nav, from, nav.site[lean])];
  if (t <= PATIENCE) return out[Math.min(t, out.length - 1)];
  const reached = Math.min(PATIENCE, out.length - 1);
  return out[Math.max(0, reached - (t - PATIENCE))];
}

/** Abilities thrown with the call. Attackers always use theirs on the site they hit. */
export interface Use { flash?: boolean; smoke?: Site; trap?: Site; recon?: boolean }
export interface Thrown { atk?: Use; def?: Use }
/** What a flash is worth (in players), by how many defenders are there when the hit lands. It takes a crowd. */
export const FLASH = [0, 0.1, 0.55, 0.65, 0.65, 0.65];
/** How long defenders need to react to a hit on `site`, in corridors. A trap there saves one whatever you called; a recon saves one on either site, but only if you held. */
export const reaction = (site: Site, lean: Lean, u?: Use) =>
  (lean === "hold" ? REACT.hold - +(u?.trap === site || !!u?.recon) : REACT.wrong - +(u?.trap === site));

export interface Arrival {
  raw: number; home: number; late: number; atkTime: number; pincer: boolean; atkLate: number[]; defLate: number[];
  heldUp: number; // defenders who had to wait behind the attackers' smoke
}
/** How much each living player counts for, 1 being the average of their team. */
export interface Quality { atk: number[]; def: number[] }
/** Who makes it: attackers (living, at `atk`) hit `site` while defenders (living, at `def`) made the call `lean`. */
export function arrivals(nav: Nav, atk: string[], def: string[], site: Site, lean: Lean, slow = false, q?: Quality, u?: Thrown): Arrival {
  const target = nav.site[site];
  const smoked = u?.def?.smoke === site ? 1 : 0; // a smoke on the way in costs everyone a corridor's worth of time
  const aArr = atk.map((z) => hops(nav, z, target) + smoked);
  const tA = aArr.slice().sort((a, b) => a - b)[Math.min(2, atk.length - 1)] ?? 0; // the hit lands when the third attacker is there
  // Until someone steps on site, defenders only follow their captain's call.
  const seenAt = Math.min(...atk.map((z) => Math.min(...nav.siteZone[site].map((s) => hops(nav, z, s)))));
  const knows = seenAt + smoked + reaction(site, lean, u?.def);
  const outside = def.map((z) => !nav.siteZone[site].includes(z));
  const dArr = def.map((z, i) => (lean === site || (lean === "hold" && z === target) ? hops(nav, z, target)
    : knows + hops(nav, defenderAt(nav, z, lean, knows), target)) + (u?.atk?.smoke && outside[i] ? 1 : 0));
  const home = dArr.filter((x) => x <= tA).length;
  const blind = FLASH[home];
  const set = lean === "hold" ? def.filter((z) => nav.siteZone[site].includes(z)).length : 0;
  const doors = new Set(atk.map((z) => { const p = path(nav, z, target); return p.length > 1 ? p[p.length - 2] : p.length ? z : target; }));
  const pincer = doors.size > 1;
  const sum = (xs: number[], w?: number[]) => xs.reduce((s, x, i) => s + weight(x - tA) * (w?.[i] ?? 1), 0);
  return {
    raw: sum(aArr, q?.atk) - sum(dArr, q?.def) - TUNE.set * set - TUNE.clock * tA + (pincer ? TUNE.pincer : 0) + (slow ? nav.patience : 0)
      + (u?.atk?.flash ? blind : 0) - (u?.def?.flash ? blind : 0),
    home, heldUp: u?.atk?.smoke ? outside.filter(Boolean).length : 0, late: dArr.filter((x) => x > tA).length, atkTime: tA, pincer,
    atkLate: aArr.map((x) => Math.max(0, x - tA)), defLate: dArr.map((x) => Math.max(0, x - tA)),
  };
}

/** Indexes of the enemies somebody can spot. */
export function spotted(nav: Nav, mine: string[], theirs: string[]): number[] {
  return theirs.map((z, i) => (mine.some((m) => hops(nav, m, z) <= SIGHT) ? i : -1)).filter((i) => i >= 0);
}

// ---------- the solved call ----------

interface AtkType { t: number; site: Site; p: number; spots: string[] }
export interface MidModel {
  nav: Nav; center: number;
  /** Attackers' average edge (log-odds) for each attack plan against each setup, with both captains calling well. */
  plans: number[][];
  atk: Record<string, number[]>; // info -> chance of calling A, B
  def: Record<string, number[]>; // info -> chance of calling A, hold, B
}
const keyOf = (own: string, seen: string[]) => `${own}|${seen.slice().sort().join(",")}`;
export const atkKey = (nav: Nav, spots: string[], setup: number) =>
  keyOf(spots.join(","), spotted(nav, spots, nav.setups[setup]).map((i) => nav.setups[setup][i]));
export const defKey = (nav: Nav, setup: number, spots: string[]) =>
  keyOf(String(setup), spotted(nav, nav.setups[setup], spots).map((i) => spots[i]));

const softmax = (v: number[], t: number) => {
  const m = Math.max(...v), e = v.map((x) => Math.exp((x - m) / t)), s = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / s);
};

const cache: Record<string, MidModel> = {};
export function midModel(m: GameMap): MidModel {
  if (!cache[m.id]) {
    // First without abilities, then a few rounds where both captains also spend theirs well: what you can throw
    // changes which calls are good (a trap covers the site you leave), and the calls change what's worth throwing.
    let mm = solve(navOf(m));
    for (let i = 0; i < 4; i++) mm = solve(mm.nav, mm);
    cache[m.id] = mm;
  }
  return cache[m.id];
}

/** Both captains respond to each other until the calls settle (a quantal-response equilibrium, by damped iteration). */
function solve(nav: Nav, last?: MidModel): MidModel {
  const types: AtkType[] = [[0, "A", 1], [1, "B", 1], [2, "A", 0.5], [2, "B", 0.5], [3, "A", 1]]
    .map(([t, site, p]) => ({ t: t as number, site: site as Site, p: (p as number) / 4, spots: showSpots(nav, t as number, site as Site) }));
  const cells = types.flatMap((a) => nav.setups.map((setup, d) => ({
    a, d, w: a.p / 4, ak: atkKey(nav, a.spots, d), dk: defKey(nav, d, a.spots),
    plain: SITES.map((s) => LEANS.map((l) => TUNE.perMan * arrivals(nav, a.spots, setup, s, l, a.t === 3).raw)),
    pay: SITES.map((s) => LEANS.map((l) => {
      if (!last) return TUNE.perMan * arrivals(nav, a.spots, setup, s, l, a.t === 3).raw;
      const v = { atkT: a.t, aim: a.site, setup: d };
      const thrown = { atk: smartUse(last, { ...v, attack: true }, s, (x) => works(x, true)), def: smartUse(last, { ...v, attack: false }, l, (x) => ABILITIES.includes(x)) };
      return TUNE.perMan * arrivals(nav, a.spots, setup, s, l, a.t === 3, undefined, thrown).raw;
    })),
  })));
  const atk: Record<string, number[]> = {}, def: Record<string, number[]> = {};
  for (const c of cells) { atk[c.ak] = [0.5, 0.5]; def[c.dk] = [1 / 3, 1 / 3, 1 / 3]; }
  for (let it = 0; it < 400; it++) {
    const ev: Record<string, number[]> = {}, dv: Record<string, number[]> = {}, aw: Record<string, number> = {}, dw: Record<string, number> = {};
    for (const c of cells) {
      const x = atk[c.ak], y = def[c.dk];
      const e = (ev[c.ak] ??= [0, 0]), f = (dv[c.dk] ??= [0, 0, 0]);
      aw[c.ak] = (aw[c.ak] ?? 0) + c.w; dw[c.dk] = (dw[c.dk] ?? 0) + c.w;
      for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) { e[i] += c.w * y[j] * c.pay[i][j]; f[j] -= c.w * x[i] * c.pay[i][j]; }
    }
    const step = 2 / (it + 4);
    const mix = (cur: Record<string, number[]>, v: Record<string, number[]>, w: Record<string, number>) => {
      for (const k in v) { const s = softmax(v[k].map((q) => q / w[k]), 0.05); cur[k] = cur[k].map((q, i) => q + step * (s[i] - q)); }
    };
    mix(atk, ev, aw); mix(def, dv, dw);
  }
  const val = (c: (typeof cells)[number], what: "plain" | "pay") => {
    let v = 0;
    for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) v += atk[c.ak][i] * def[c.dk][j] * c[what][i][j];
    return v;
  };
  const center = cells.reduce((s, c) => s + c.w * val(c, "plain"), 0), fair = cells.reduce((s, c) => s + c.w * val(c, "pay"), 0);
  const plans = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);
  for (const c of cells) plans[c.a.t][c.d] += (val(c, "pay") - fair) * c.a.p * 4;
  return { nav, center, plans, atk, def };
}

/** The attackers' edge in log-odds. */
export function midEdge(mm: MidModel, atk: string[], def: string[], site: Site, lean: Lean, slow = false, q?: Quality, u?: Thrown): Arrival & { edge: number } {
  const a = arrivals(mm.nav, atk, def, site, lean, slow, q, u);
  return { ...a, edge: Math.max(-TUNE.cap, Math.min(TUNE.cap, TUNE.perMan * a.raw - mm.center)) };
}

// ---------- making the call ----------

/** The site an attack plan is pointed at, or null for a slow default that hasn't picked yet. */
export const aimedAt = (atkT: number, site: Site): Site | null => (atkT === 3 ? null : site);

/** The solved call for one side, from what it can see. Options: SITES for attackers, LEANS for defenders. */
export function callMix(mm: MidModel, attack: boolean, atkT: number, site: Site, setup: number): number[] {
  const spots = showSpots(mm.nav, atkT, site);
  return attack ? mm.atk[atkKey(mm.nav, spots, setup)] : mm.def[defKey(mm.nav, setup, spots)];
}

/** What each call is worth to that side when it can see everything (a recon), against the other side's solved mix. */
export function callValues(mm: MidModel, attack: boolean, atkT: number, site: Site, setup: number): number[] {
  const spots = showSpots(mm.nav, atkT, site);
  const edge = (s: Site, l: Lean) => midEdge(mm, spots, mm.nav.setups[setup], s, l, atkT === 3).edge;
  const reply = callMix(mm, !attack, atkT, site, setup);
  return attack
    ? SITES.map((s) => LEANS.reduce((v, l, j) => v + reply[j] * edge(s, l), 0))
    : LEANS.map((l) => -SITES.reduce((v, s, i) => v + reply[i] * edge(s, l), 0));
}

/** How a call looks from the outside, so the other captain can learn your habits. */
export type Habit = "stay" | "switch" | "toward" | "hold" | "away";
export function habitOf(attack: boolean, aim: Site | null, call: Site | Lean): Habit | null {
  if (!attack && call === "hold") return "hold";
  if (!aim) return null;
  return attack ? (call === aim ? "stay" : "switch") : (call === aim ? "toward" : "away");
}
/** The answer to a habit, given where the attack is pointed. */
export function punish(h: Habit, aim: Site): Site {
  return h === "switch" || h === "toward" ? other(aim) : aim;
}

// ---------- the late call ----------

/** Chance to get away, by how many corridors off the nearest enemy is. */
export const ESCAPE = [0.5, 0.7, 0.9, 1];
export const escapeChance = (nav: Nav, from: string, enemies: string[]) =>
  (enemies.length ? ESCAPE[Math.min(ESCAPE.length - 1, Math.min(...enemies.map((z) => hops(nav, from, z))))] : 1);

export interface Comeback { r: number; away: number; doors: number; guns: number }
/** The odds of turning a lost round: numbers, guns, how far the survivors are, and how many ways in they have. */
export function comeback(nav: Nav, o: { mine: string[]; theirs: string[]; myPow: number[]; theirPow: number[]; site: Site; attack: boolean; planted: boolean; clutch: boolean }): Comeback {
  const n = o.mine.length, target = nav.site[o.site];
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
  const away = mean(o.mine.map((z) => hops(nav, z, target)));
  const doors = new Set(o.mine.map((z) => { const p = path(nav, z, target); return p.length > 1 ? p[p.length - 2] : z; })).size;
  const guns = Math.max(0.6, Math.min(1.4, Math.sqrt(mean(o.myPow) / Math.max(1, mean(o.theirPow)))));
  let r = 0.55 * n / (n + o.theirs.length) * guns;
  if (o.planted && !o.attack) r *= Math.max(0.55, 1.15 - 0.12 * away); // the spike is ticking
  if (o.planted && o.attack) r *= away <= 1 ? 1.25 : 0.8;              // they have to come to you
  if (n > 1 && doors > 1) r *= 1.25;
  if (o.clutch) r *= 1.4;
  return { r: Math.max(0.03, Math.min(0.65, r)), away, doors, guns };
}
