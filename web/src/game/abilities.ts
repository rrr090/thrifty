// Abilities. Everyone who buys (or kept one from last round) carries one, set by their role.
// They're thrown with the mid-round call. What you don't use carries over and makes the next buy cheaper,
// so throwing one for nothing costs money. `smartUse` is how the enemy captain spends theirs: from what
// they can see, throw what should help enough and keep the rest.
import { arrivals, atkKey, defKey, LEANS, showSpots, SITES, spotted, TUNE, type Lean, type MidModel, type Site, type Thrown, type Use } from "./mid";
import type { Role } from "./roles";

export type Ability = keyof Use;
export const ABILITIES: Ability[] = ["recon", "smoke", "flash", "trap"];
export const ROLE_ABILITY: Record<Role, Ability> = { Duelist: "flash", Initiator: "recon", Controller: "smoke", Sentinel: "trap" };
export const ABILITY: Record<Ability, { name: string; atk: string; def: string }> = {
  recon: { name: "Recon", atk: "Shows where all of them are before you call.", def: "If you hold, everyone reacts a step faster, wherever they hit." },
  smoke: { name: "Smoke", atk: "Holds up everyone who has to run in from outside the site. Best when they're somewhere else.", def: "Slows a hit on that site, so help gets there. Nothing happens if they go elsewhere." },
  flash: { name: "Flash", atk: "Blinds defenders on the site. Needs two or more there to be worth it.", def: "Blinds the hit. Needs two or more of you there to be worth it." },
  trap: { name: "Trap", atk: "Traps only work on defense, so it carries over.", def: "Warns you early if they hit that site. Good for the site you're leaving." },
};
export const ABILITY_ICON: Record<Ability, string> = {
  recon: `<circle cx="8" cy="8" r="2" fill="currentColor"/><path d="M3.5 12.5a6.4 6.4 0 0 1 0-9M12.5 3.5a6.4 6.4 0 0 1 0 9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
  smoke: `<circle cx="5.5" cy="9.5" r="3.5" fill="currentColor"/><circle cx="10.5" cy="9" r="4" fill="currentColor"/><circle cx="8" cy="5.8" r="3.2" fill="currentColor"/>`,
  flash: `<path d="M8 1v4M8 11v4M1 8h4M11 8h4M3 3l2.5 2.5M10.5 10.5 13 13M13 3l-2.5 2.5M5.5 10.5 3 13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
  trap: `<path d="M8 2 14.5 13.5H1.5Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M8 6.5v3.2M8 11.6v.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
};
export const abilityIcon = (a: Ability) => `<svg viewBox="0 0 16 16" class="ab-icon" aria-hidden="true">${ABILITY_ICON[a]}</svg>`;
/** What a kept ability takes off the next buy. */
export const KEPT_VALUE = 200;
/** Throw it if it should be worth at least this much (log-odds); otherwise the money is worth more. */
export const WORTH = 0.03;

/** Living players who can throw each ability. */
export type Carry = Record<Ability, number[]>;
export const works = (a: Ability, attack: boolean) => !(attack && a === "trap");

// ---------- what you can tell from what you see ----------

/** The round as one captain knows it: their own plan for sure, the other side's only as far as they see it. */
export interface View { attack: boolean; atkT: number; aim: Site; setup: number; recon?: boolean; read?: Site | Lean /* the call they expect from the other side */ }
interface World { w: number; atk: string[]; def: string[]; slow: boolean; reply: number[] }
const TYPES: [number, Site, number][] = [[0, "A", 1], [1, "B", 1], [2, "A", 0.5], [2, "B", 0.5], [3, "A", 1]];

// A map only has a few dozen of these situations, so each answer is worked out once.
const memos = new WeakMap<MidModel, Map<string, unknown>>();
function once<T>(mm: MidModel, key: string, make: () => T): T {
  let memo = memos.get(mm);
  if (!memo) memos.set(mm, (memo = new Map()));
  if (!memo.has(key)) memo.set(key, make());
  return memo.get(key) as T;
}
const viewKey = (v: View) => `${v.attack}|${v.atkT}|${v.aim}|${v.setup}|${!!v.recon}|${v.read ?? ""}`;

/** Every plan of theirs that looks the same from here, with what they'd call in each. */
function worlds(mm: MidModel, v: View): World[] {
  const { nav } = mm;
  const look = (mine: string[], theirs: string[]) => (v.recon ? theirs : spotted(nav, mine, theirs).map((i) => theirs[i])).slice().sort().join();
  const atk = showSpots(nav, v.atkT, v.aim), def = nav.setups[v.setup];
  const all: World[] = v.attack
    ? nav.setups.map((d, i) => ({ w: 1, atk, def: d, slow: v.atkT === 3, reply: mm.def[defKey(nav, i, atk)] }))
    : TYPES.map(([t, s, w]) => { const a = showSpots(nav, t, s); return { w, atk: a, def, slow: t === 3, reply: mm.atk[atkKey(nav, a, v.setup)] }; });
  const real = v.attack ? look(atk, def) : look(def, atk);
  const same = all.filter((x) => (v.attack ? look(x.atk, x.def) : look(x.def, x.atk)) === real);
  const tot = same.reduce((s, x) => s + x.w, 0);
  const opts: (Site | Lean)[] = v.attack ? LEANS : SITES;
  return same.map((x) => ({ ...x, w: x.w / tot, reply: v.read ? opts.map((o) => +(o === v.read)) : x.reply }));
}

/** What a call is worth to this captain (log-odds, before centring), averaged over everything they can't see. */
function worth(mm: MidModel, v: View, ws: World[], call: Site | Lean, use: Use): number {
  const thrown: Thrown = v.attack ? { atk: use } : { def: use };
  let sum = 0;
  for (const x of ws) x.reply.forEach((p, i) => {
    const site = v.attack ? (call as Site) : SITES[i], lean = v.attack ? LEANS[i] : (call as Lean);
    sum += x.w * p * TUNE.perMan * arrivals(mm.nav, x.atk, x.def, site, lean, x.slow, undefined, thrown).raw;
  });
  return v.attack ? sum : -sum;
}

/** The best call from what you can see. */
export function bestCall(mm: MidModel, v: View): { call: Site | Lean; value: number } {
  return once(mm, `call|${viewKey(v)}`, () => {
    const ws = worlds(mm, v);
    return (v.attack ? SITES : LEANS).map((call) => ({ call, value: worth(mm, v, ws, call, {}) })).reduce((a, b) => (b.value > a.value ? b : a));
  });
}

/** Throw what should help enough, given the call. */
export function smartUse(mm: MidModel, v: View, call: Site | Lean, has: (a: Ability) => boolean, min = WORTH): Use {
  const have = ABILITIES.filter(has);
  return { ...once(mm, `use|${viewKey(v)}|${call}|${have.join()}|${min}`, () => workOut(mm, v, call, have, min)) };
}
function workOut(mm: MidModel, v: View, call: Site | Lean, have: Ability[], min: number): Use {
  const ws = worlds(mm, v);
  const options: [Ability, Use[]][] = v.attack
    ? [["smoke", [{ smoke: call as Site }]], ["flash", [{ flash: true }]]]
    : [["smoke", SITES.map((s) => ({ smoke: s }))], ["flash", [{ flash: true }]], ["trap", SITES.map((s) => ({ trap: s }))], ["recon", [{ recon: true }]]];
  const out: Use = {};
  for (const [a, uses] of options) {
    if (!have.includes(a)) continue;
    const base = worth(mm, v, ws, call, out);
    const best = uses.map((u) => ({ u, gain: worth(mm, v, ws, call, { ...out, ...u }) - base })).reduce((x, y) => (y.gain > x.gain ? y : x));
    if (best.gain > min) Object.assign(out, best.u);
  }
  return out;
}

/** What an attacker's recon should be worth, averaged over everything it could show. */
export function reconGain(mm: MidModel, v: View): number {
  if (!v.attack || v.recon) return 0;
  return once(mm, `recon|${viewKey(v)}`, () => worlds(mm, v)
    .reduce((s, x) => s + x.w * bestCall(mm, { ...v, recon: true, setup: mm.nav.setups.indexOf(x.def) }).value, 0) - bestCall(mm, v).value);
}

/** Left to themselves the team throws everything, at the first noise. */
export function teamUse(v: View, call: Site | Lean, has: (a: Ability) => boolean): Use {
  const out: Use = {};
  const at: Site = v.attack ? (call as Site) : v.atkT === 3 ? (call === "B" ? "B" : "A") : v.aim;
  if (has("smoke")) out.smoke = at;
  if (has("flash")) out.flash = true;
  if (!v.attack && has("trap")) out.trap = at;
  if (!v.attack && has("recon")) out.recon = true;
  return out;
}

// ---------- keeping it fair ----------

/**
 * What a side's abilities are worth on average when its captain uses them well (log-odds for that side). The odds
 * on gear already count abilities as part of the buy, so this comes off: beat it and they help, waste them and it hurts.
 */
export function typical(mm: MidModel, attack: boolean, have: Ability[]): number {
  return once(mm, `typical|${attack}|${have.slice().sort().join()}`, () => average(mm, attack, have));
}
function average(mm: MidModel, attack: boolean, have: Ability[]): number {
  let sum = 0;
  for (const [atkT, aim, p] of TYPES) mm.nav.setups.forEach((_, setup) => {
    const spots = showSpots(mm.nav, atkT, aim), v: View = { attack, atkT, aim, setup }, w = p / 16;
    const scouted = have.includes("recon") ? reconGain(mm, v) : 0;
    if (scouted > WORTH) sum += w * scouted;
    const ws = worlds(mm, v), mix = attack ? mm.atk[atkKey(mm.nav, spots, setup)] : mm.def[defKey(mm.nav, setup, spots)];
    (attack ? SITES : LEANS).forEach((call, i) => {
      const u = smartUse(mm, v, call, (a) => have.includes(a));
      sum += w * mix[i] * (worth(mm, v, ws, call, u) - worth(mm, v, ws, call, {}));
    });
  });
  return sum;
}
