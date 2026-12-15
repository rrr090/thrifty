// The game: one full map where you captain five heroes. You call every buy, the plan for the
// round, ults and timeouts, and late retakes. Both squads play by the same per-player money rules
// (kits, drops, kept guns and shields, income, loss bonus, survivor rule, 9k cap). Round odds come
// from the solver's round model and outcomes from real pro rounds (model.json); the enemy captain
// buys from the solved game's equilibrium mix, bent by their team's habits.
// Pure logic, no DOM: tests/sim.test.ts plays thousands of maps with it.

import { Engine, type Advice, type Situation } from "../engine";
import { ROLE_ULT, type Passive, type Role } from "./roles";
import { MAPS, SCRIMS, SWING, type Pro, type Team } from "./world";

export const WEAPONS = [
  { name: "Sidearm", value: 0 },
  { name: "Pistol", value: 800 },
  { name: "SMG", value: 1600 },
  { name: "Rifle", value: 2900 },
  { name: "Sniper", value: 4700 },
];

export interface Kit { id: number; name: string; weapon: number; armor: number; util: number }
export const KITS: Kit[] = [
  { id: 0, name: "Save", weapon: 0, armor: 0, util: 200 },
  { id: 1, name: "Pistol", weapon: 1, armor: 400, util: 400 },
  { id: 2, name: "SMG", weapon: 2, armor: 1000, util: 600 },
  { id: 3, name: "Rifle", weapon: 3, armor: 1000, util: 700 },
  { id: 4, name: "Sniper", weapon: 4, armor: 1000, util: 600 },
];
export const PISTOL_KIT: Kit = { id: -1, name: "Pistol round", weapon: 0, armor: 400, util: 400 };
export const CAP = 9000;
export const TEAM_CALLS = ["Save", "Eco", "Force", "Full buy"];
const RULES = { win: 3000, loss: [1900, 2400, 2900], survivor: 1000, kill: 200, plant: 300 };

export interface Player {
  name: string; aim: number; passive: Passive; role: Role;
  bank: number; weapon: number; armor: number;
  kills: number; deaths: number; ult: number;
}
export type Difficulty = 0 | 1 | 2;
export const DIFFICULTY = ["Easy", "Normal", "Hard"];
const ENEMY_DELTA = [-0.16, 0, 0.16];

export interface Rng { (): number; s: number }
export function mulberry32(seed: number): Rng {
  const f = (() => {
    f.s = (f.s + 0x6d2b79f5) >>> 0;
    let t = f.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }) as Rng;
  f.s = seed >>> 0;
  return f;
}

export interface Game {
  seed: number;
  rng: Rng;
  difficulty: Difficulty;
  usFirstAttack: boolean;
  map: string;
  team: Team;
  usTeam: { name: string; tag: string; color: string };
  us: Player[];
  them: Player[];
  usStreak: number;   // our losses in a row
  themStreak: number;
  score: [number, number];
  round: number;      // the round about to be played, from 1
  analyst: number;    // analyst calls left
  morale: [number, number];   // -3..3, us and them
  timeouts: [number, number]; // left this half
  history: { atk: boolean; t: number }[]; // our plans, for the enemy to read
  log: RoundLog[];
  over: boolean;
}

const makePlayer = (p: Pro): Player => ({
  name: p.name, aim: p.aim, passive: p.trait, role: p.role,
  bank: 800, weapon: 0, armor: 0, kills: 0, deaths: 0, ult: 0,
});

export function newGame(opts: { difficulty?: Difficulty; attackFirst?: boolean; seed?: number; us?: Pro[]; usTeam?: Game["usTeam"]; team?: Team; map?: string } = {}): Game {
  const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rng = mulberry32(seed);
  const team = opts.team ?? SCRIMS;
  return {
    seed, rng,
    difficulty: opts.difficulty ?? team.difficulty,
    usFirstAttack: opts.attackFirst ?? rng() < 0.5,
    map: opts.map ?? MAPS[0].id,
    team,
    usTeam: opts.usTeam ?? { name: "You", tag: "YOU", color: "#338ced" },
    us: (opts.us ?? SCRIMS.players).map(makePlayer),
    them: team.players.map(makePlayer),
    usStreak: 0, themStreak: 0,
    score: [0, 0],
    round: 1,
    analyst: 3,
    morale: [0, 0],
    timeouts: [2, 2],
    history: [],
    log: [],
    over: false,
  };
}

// ---------- saving ----------

export function serialize(g: Game): string {
  return JSON.stringify({ ...g, rng: g.rng.s });
}
export function deserialize(s: string): Game {
  const o = JSON.parse(s);
  return { ...o, rng: mulberry32(o.rng) };
}

// ---------- sides, phases ----------

export const played = (g: Game) => g.round - 1;
export function usAttacking(g: Game): boolean {
  const t = played(g);
  if (t < 12) return g.usFirstAttack;
  if (t < 24) return !g.usFirstAttack;
  return t % 2 === 0 ? g.usFirstAttack : !g.usFirstAttack;
}
export type Phase = "pistol" | "normal" | "ot";
export function phase(g: Game): Phase {
  const t = played(g);
  return t === 0 || t === 12 ? "pistol" : t >= 24 ? "ot" : "normal";
}
export function isOver(score: [number, number]): boolean {
  const [u, t] = score;
  return Math.max(u, t) >= 13 && Math.abs(u - t) >= 2;
}

// ---------- kits, drops, loadouts ----------

export function kitCost(p: Player, k: Kit) {
  const weapon = k.weapon > p.weapon ? WEAPONS[k.weapon].value : 0;
  const armor = k.armor > p.armor ? k.armor : 0; // survivors keep their shields
  return { weapon, rest: armor + k.util, total: weapon + armor + k.util };
}
export const heldWeapon = (p: Player, k: Kit) => Math.max(p.weapon, k.weapon);
export const heldArmor = (p: Player, k: Kit) => Math.max(p.armor, k.armor);
export const kitValue = (p: Player, k: Kit) => WEAPONS[heldWeapon(p, k)].value + heldArmor(p, k) + k.util;
export const carried = (p: Player) => WEAPONS[p.weapon].value + p.armor;
export const bankOf = (ps: Player[]) => ps.reduce((s, p) => s + p.bank, 0);
export const gearOf = (ps: Player[]) => ps.reduce((s, p) => s + carried(p), 0);
export const ultCost = (p: Player) => ROLE_ULT[p.role].cost;
export const ultReady = (p: Player) => p.ult >= ultCost(p);

/** How much a player's loadout is worth in a fight, relative to its price. */
export function playerMult(p: Player, k: Kit, ctx?: { attack: boolean; ph: Phase; ult: boolean }): number {
  let m = 1 + (p.aim - 81) / 120;
  if (p.passive === "sniper" && heldWeapon(p, k) === 4) m += 0.1;
  if (ctx) {
    if (p.passive === "entry" && ctx.attack) m += 0.08;
    if (p.passive === "anchor" && !ctx.attack) m += 0.08;
    if (p.passive === "eco" && ctx.ph !== "pistol" && heldWeapon(p, k) <= 1) m += 0.25;
    if (ctx.ult && ROLE_ULT[p.role].kind === "power") m += 0.3;
  }
  return m;
}

export interface Drop { from: number; to: number; amount: number }
export interface Plan { ok: boolean; why: string; kits: Kit[]; pay: number[]; left: number[]; drops: Drop[]; L: number; eff: number }

/** Who pays for what. A teammate can buy someone's gun (a drop), but shields and abilities are your own. */
export function makePlan(players: Player[], kits: Kit[]): Plan {
  const n = players.length;
  const left = players.map((p) => p.bank);
  const pay = new Array(n).fill(0);
  const need = new Array(n).fill(0);
  const drops: Drop[] = [];
  let ok = true, why = "";
  for (let i = 0; i < n; i++) {
    const c = kitCost(players[i], kits[i]);
    if (c.rest > players[i].bank) { ok = false; why ||= `${players[i].name} can't pay for their own shields and abilities.`; }
    const own = Math.min(players[i].bank, c.total);
    left[i] -= own; pay[i] += own; need[i] = c.total - own;
  }
  const order = [...need.keys()].filter((i) => need[i] > 0).sort((a, b) => need[b] - need[a]);
  for (const i of order) {
    while (need[i] > 0) {
      let donor = -1;
      for (let j = 0; j < n; j++) if (j !== i && left[j] > 0 && (donor < 0 || left[j] > left[donor])) donor = j;
      if (donor < 0) { ok = false; why ||= "The team doesn't have enough money for that."; break; }
      const amt = Math.min(need[i], left[donor]);
      left[donor] -= amt; pay[donor] += amt; need[i] -= amt;
      drops.push({ from: donor, to: i, amount: amt });
    }
  }
  let L = 0, eff = 0;
  players.forEach((p, i) => { const v = kitValue(p, kits[i]); L += v; eff += v * playerMult(p, kits[i]); });
  return { ok, why, kits, pay, left, drops, L, eff };
}

/** A team call (0 save, 1 eco, 2 force, 3 full) as kits, downgrading the weakest aims first until it's affordable. */
export function callKits(players: Player[], call: number, ph: Phase): Kit[] {
  if (ph === "pistol") return players.map(() => PISTOL_KIT);
  const want = players.map((p) => (call === 3 && p.passive === "sniper" ? 4 : call));
  const byAim = [...players.keys()].sort((a, b) => players[a].aim - players[b].aim);
  for (let guard = 0; guard < 40; guard++) {
    const kits = want.map((w) => KITS[w]);
    if (makePlan(players, kits).ok) return kits;
    const top = Math.max(...want);
    if (top === 0) break;
    want[byAim.find((j) => want[j] === top)!]--;
  }
  return players.map(() => KITS[0]);
}
export const teamCall = (g: Game, call: number) => callKits(g.us, call, phase(g));

// ---------- the solver's view ----------

export function strengthIdx(g: Game): number {
  // Strength tables are for the first-half attackers (A): 0 underdog, 1 even, 2 favourite.
  return g.usFirstAttack ? 2 - g.difficulty : g.difficulty;
}
export function situation(g: Game): Situation {
  const us = { bank: bankOf(g.us), gear: gearOf(g.us), streak: g.usStreak };
  const th = { bank: bankOf(g.them), gear: gearOf(g.them), streak: g.themStreak };
  const [A, B] = g.usFirstAttack ? [us, th] : [th, us];
  const [a, b] = g.usFirstAttack ? g.score : [g.score[1], g.score[0]];
  return { a, b, bankA: A.bank, gearA: A.gear, bankB: B.bank, gearB: B.gear, streakA: A.streak, streakB: B.streak };
}

export interface Briefing {
  phase: Phase;
  adv: Advice | null;
  chance: number | null;    // our map win chance if both captains play the solved game
  usMix: number[] | null;   // the solver's buy mix for us
  usL: number[] | null;     // team loadout each of our four buys gives (solver's targets)
  themMix: number[] | null; // how the enemy captain will pick (with their habits)
  themTactic: number;       // their plan this round (secret unless revealed)
  intel: boolean;           // we have a scout's passive: sharper read
  read: { lo: number; hi: number; guns: number; shields: number; streak: number };
}

const sample = (mix: number[], u: number) => {
  const tot = mix.reduce((s, x) => s + x, 0);
  u *= tot;
  let j = 0;
  while (j < mix.length - 1 && u >= mix[j]) { u -= mix[j]; j++; }
  return j;
};

/** Best answer to a plan: the attack row that beats a defense, or the defense column that beats an attack. */
export const counterOf = (theyAttack: boolean, ours: number) => {
  const opts = [0, 1, 2, 3].map((i) => (theyAttack ? SWING[i][ours] : -SWING[ours][i]));
  return opts.indexOf(Math.max(...opts));
};

function enemyTactic(g: Game): number {
  const themAtk = !usAttacking(g);
  const t = g.team;
  if (g.rng() < t.adapt) {
    const mine = g.history.filter((x) => x.atk === !themAtk).slice(-4).map((x) => x.t);
    if (mine.length >= 2) {
      const counts = [0, 0, 0, 0];
      mine.forEach((m) => counts[m]++);
      return counterOf(themAtk, counts.indexOf(Math.max(...counts)));
    }
  }
  return sample(themAtk ? t.atk : t.def, g.rng());
}

export async function brief(g: Game, engine: Engine): Promise<Briefing> {
  const ph = phase(g);
  const usA = g.usFirstAttack;
  let adv: Advice | null = null;
  let chance: number | null = null;
  const sIdx = strengthIdx(g);
  if (ph === "normal") {
    adv = await engine.advise(situation(g), sIdx);
    if (adv) chance = usA ? adv.value : 1 - adv.value;
  } else if (ph === "pistol") {
    const sit = situation(g);
    const v = engine.m.strengths[sIdx].pistols[`${sit.a}_${sit.b}`];
    if (v !== undefined) chance = usA ? v : 1 - v;
  }
  const intel = g.us.some((p) => p.passive === "intel");
  // The enemy's bank is never shown exactly: you get the kind of estimate an in-game leader would make.
  const spread = intel ? 400 : 1400;
  const est = bankOf(g.them) + (g.rng() + g.rng() + g.rng() - 1.5) * spread;
  const mid = Math.max(0, Math.round(est / 500) * 500);
  const width = intel ? 500 : 1500;
  let themMix: number[] | null = adv ? (usA ? adv.y : adv.x) : null;
  if (themMix && g.team.buyBias) {
    const w = themMix.map((m, i) => m * Math.exp(g.team.buyBias * (i - 1.5) * 0.8));
    const s = w.reduce((a, b) => a + b, 0);
    themMix = w.map((x) => x / s);
  }
  return {
    phase: ph, adv, chance,
    usMix: adv ? (usA ? adv.x : adv.y) : null,
    usL: adv ? (usA ? adv.LA : adv.LB) : null,
    themMix,
    themTactic: enemyTactic(g),
    intel,
    read: {
      lo: Math.max(0, mid - width), hi: mid + width,
      guns: g.them.filter((p) => p.weapon >= 2).length, shields: g.them.filter((p) => p.armor > 0).length,
      streak: g.themStreak,
    },
  };
}

/** How a team buy compares with the solver's best buy, in our map win chance (enemy playing the solved mix). */
export function grade(b: Briefing, usA: boolean, L: number) {
  const adv = b.adv;
  if (!adv) return null;
  const Ls = usA ? adv.LA : adv.LB;
  let near = 0;
  for (let i = 1; i < 4; i++) if (Math.abs(Ls[i] - L) < Math.abs(Ls[near] - L)) near = i;
  const vals = [0, 1, 2, 3].map((i) => usA
    ? adv.Q[i].reduce((s, q, j) => s + q * adv.y[j], 0)
    : 1 - adv.Q.reduce((s, row, j) => s + row[i] * adv.x[j], 0));
  let best = 0;
  for (let i = 1; i < 4; i++) if (vals[i] > vals[best] + 1e-9) best = i;
  return { buy: near, value: vals[near], best, bestValue: vals[best], loss: Math.max(0, vals[best] - vals[near]), vals };
}

// ---------- timeouts ----------

export function callTimeout(g: Game): boolean {
  if (g.timeouts[0] <= 0 || g.over) return false;
  g.timeouts[0]--;
  g.morale[0] = Math.min(3, Math.max(0, g.morale[0]) + 1);
  return true;
}

// ---------- playing a round ----------

export type Ev =
  | { t: "kill"; us: boolean; killer: number; victim: number; weapon: number }
  | { t: "plant"; us: boolean; by: number; site: "A" | "B" }
  | { t: "revive"; us: boolean; who: number; by: number }
  | { t: "end"; kind: "boom" | "defuse" | "elim" | "time" | "saved"; us: boolean };

export interface Orders { tactic: number; ults: number[] }
export interface Call { alive: number; vs: number; r: number; usAttack: boolean; planted: boolean; clutch: boolean }
export interface AiCall { alive: number; vs: number; r: number; tried: boolean; won: boolean }
export interface Pending {
  round: number; usAttack: boolean; phase: Phase;
  plan: Plan; hotheads: number[];
  themCall: number; themPlan: Plan;
  usTactic: number; themTactic: number; site: "A" | "B"; swing: number; countered: boolean;
  ultsUs: number[]; ultsThem: number[];
  pWin: number; chanceBefore: number | null; grade: ReturnType<typeof grade>;
  won: boolean; usAlive: boolean[]; themAlive: boolean[]; planted: boolean;
  rhoUs: number; rhoThem: number;
  aiCall: AiCall | null;
  call: Call | null;
  events: Ev[];   // up to the late call
  preUs: boolean[]; preThem: boolean[]; // alive before the enemy's late call
}
export interface Money { name: string; role: Role; before: number; spent: number; after: number; why: string; alive: boolean; kills: number; weapon: number; armor: number }
export interface RoundLog {
  round: number; usAttack: boolean; phase: Phase;
  usBuy: string; usL: number; themBuy: string; themL: number;
  usTactic: number; themTactic: number; site: "A" | "B"; swing: number; countered: boolean;
  ultsUs: number[]; ultsThem: number[];
  pWin: number; won: boolean; score: [number, number];
  chanceBefore: number | null; grade: ReturnType<typeof grade>;
  call: null | "retake-won" | "retake-lost" | "saved";
  aiCall: AiCall | null;
  usAlive: number; themAlive: number; planted: boolean;
  money: Money[]; themBankAfter: number; drops: Drop[]; hotheads: number[];
  events: Ev[];
  themTimeout: boolean;
}

const sround = (x: number, rng: () => number) => Math.floor(x) + (rng() < x - Math.floor(x) ? 1 : 0);
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const count = (xs: boolean[]) => xs.filter(Boolean).length;
const logit = (p: number) => Math.log(p / (1 - p));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

export function retakeChance(alive: number, vs: number, clutch: boolean): number {
  if (vs <= 0) return 1;
  return clamp(0.5 * alive / (alive + vs) * (clutch ? 1.4 : 1), 0.04, 0.6);
}
export const AI_RETAKE = 0.22; // the enemy goes for it at this chance or better
export const teamBuyName = (i: number) => ["Save", "Light buy", "Force buy", "Full buy"][i];

/** Pick who is alive: better-equipped, better-aiming players are a bit more likely to make it. */
function pickAlive(players: Player[], plan: Plan, n: number, rng: () => number): boolean[] {
  const w = players.map((p, i) => 0.6 + (kitValue(p, plan.kits[i]) / 5000) * playerMult(p, plan.kits[i]));
  const alive = new Array(players.length).fill(false);
  for (let k = 0; k < n; k++) {
    const tot = w.reduce((s, x, i) => s + (alive[i] ? 0 : x), 0);
    let u = rng() * tot, i = 0;
    for (; i < players.length - 1; i++) { if (alive[i]) continue; u -= w[i]; if (u <= 0) break; }
    while (alive[i]) i = (i + 1) % players.length;
    alive[i] = true;
  }
  return alive;
}
/** Keep `keep` of the currently alive players (the rest die). */
function trim(alive: boolean[], keep: number): boolean[] {
  let c = 0;
  return alive.map((a) => a && c++ < keep);
}

/** Kill by kill, from one alive state to another. A team's last player can't fall while they still have kills to make. */
function fight(rng: () => number, usFrom: boolean[], usTo: boolean[], thFrom: boolean[], thTo: boolean[],
  usPow: number[], thPow: number[], usW: number[], thW: number[]): Ev[] {
  const ua = usFrom.slice(), ta = thFrom.slice();
  const shuffle = (xs: number[]) => { for (let i = xs.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [xs[i], xs[j]] = [xs[j], xs[i]]; } return xs; };
  const ud = shuffle([...usFrom.keys()].filter((i) => usFrom[i] && !usTo[i]));
  const td = shuffle([...thFrom.keys()].filter((i) => thFrom[i] && !thTo[i]));
  const evs: Ev[] = [];
  const pick = (alive: boolean[], pow: number[]) => sample(pow.map((p, i) => (alive[i] ? p : 0)), rng());
  for (let guard = 0; guard < 20 && (ud.length || td.length); guard++) {
    const cu = count(ua), ct = count(ta);
    const canU = ud.length > 0 && ct > 0 && !(cu === 1 && td.length > 0);
    const canT = td.length > 0 && cu > 0 && !(ct === 1 && ud.length > 0);
    let ourLoss: boolean;
    if (canU && canT) ourLoss = rng() < ud.length / (ud.length + td.length);
    else if (canU) ourLoss = true;
    else if (canT) ourLoss = false;
    else break;
    if (ourLoss) {
      const victim = ud.pop()!, killer = pick(ta, thPow);
      ua[victim] = false;
      evs.push({ t: "kill", us: false, killer, victim, weapon: thW[killer] });
    } else {
      const victim = td.pop()!, killer = pick(ua, usPow);
      ta[victim] = false;
      evs.push({ t: "kill", us: true, killer, victim, weapon: usW[killer] });
    }
  }
  return evs;
}

/** Lock in the buy and the plan, and play the round up to the late call (if there is one). */
export function startRound(g: Game, engine: Engine, b: Briefing, kitsIn: Kit[], orders?: Partial<Orders>): Pending {
  const rng = g.rng;
  const usAttack = usAttacking(g);
  const ph = phase(g);
  const kits = kitsIn.slice();
  // Hotheads may ignore a save call when their own money pays for an SMG.
  const hotheads: number[] = [];
  if (ph === "normal") {
    g.us.forEach((p, i) => {
      if (p.passive !== "hothead" || heldWeapon(p, kits[i]) >= 2) return;
      const trial = kits.slice(); trial[i] = KITS[2];
      const pl = makePlan(g.us, trial);
      if (pl.ok && pl.drops.every((d) => d.to !== i) && rng() < 0.45) { kits[i] = KITS[2]; hotheads.push(i); }
    });
  }
  const plan = makePlan(g.us, kits);
  if (!plan.ok) throw new Error(plan.why);

  // Enemy captain: the solved game's mix (with their habits) in regulation, full buy in overtime.
  const themCall = ph === "normal" ? sample(b.themMix!, rng()) : 3;
  const themPlan = makePlan(g.them, callKits(g.them, themCall, ph));

  // Ults. The enemy pops theirs on real buys.
  const ultsUs = (orders?.ults ?? []).filter((i) => g.us[i] && ultReady(g.us[i]));
  const ultsThem = themCall >= 2 || ph !== "normal" ? [...g.them.keys()].filter((i) => ultReady(g.them[i])) : [];
  const has = (ps: Player[], ults: number[], kind: string) => ults.some((i) => ROLE_ULT[ps[i].role].kind === kind);
  ultsUs.forEach((i) => { g.us[i].ult = 0; });
  ultsThem.forEach((i) => { g.them[i].ult = 0; });

  // Plans: theirs was picked in the briefing, unless their scout ult lets them counter ours.
  const usTactic = clamp(Math.round(orders?.tactic ?? 2), 0, 3);
  let themTactic = b.themTactic;
  if (has(g.them, ultsThem, "reveal") && !has(g.us, ultsUs, "reveal")) themTactic = counterOf(!usAttack, usTactic);
  g.history.push({ atk: usAttack, t: usTactic });
  const [atkT, defT] = usAttack ? [usTactic, themTactic] : [themTactic, usTactic];
  let swingAtk = SWING[atkT][defT];
  const atkPs = usAttack ? g.us : g.them;
  if (atkT === 3 && atkPs.some((p) => p.passive === "slow")) swingAtk += 0.15;
  let swing = usAttack ? swingAtk : -swingAtk; // our side's edge
  const countered = swing < -0.2;
  if (swing < 0) {
    if (has(g.us, ultsUs, "smoke")) swing = 0;
    else if (g.us.some((p) => p.passive === "smoke")) swing *= 0.5;
  } else if (swing > 0) {
    if (has(g.them, ultsThem, "smoke")) swing = 0;
    else if (g.them.some((p) => p.passive === "smoke")) swing *= 0.5;
  }

  const effOf = (ps: Player[], pl: Plan, ults: number[], attack: boolean) => {
    let e = 0;
    ps.forEach((p, i) => { e += kitValue(p, pl.kits[i]) * playerMult(p, pl.kits[i], { attack, ph, ult: ults.includes(i) }); });
    if (has(ps, ults, "lockdown")) e *= attack ? 1.05 : 1.1;
    return e;
  };
  const usEff = effOf(g.us, plan, ultsUs, usAttack);
  const themEff = effOf(g.them, themPlan, ultsThem, !usAttack);

  const dE = ENEMY_DELTA[g.difficulty];
  let pBase: number;
  if (ph === "pistol") {
    // The round model doesn't cover pistol rounds; the solver uses the measured attack win rate there, and so do we.
    const pa = engine.m.pistol.p_att;
    pBase = sigmoid((usAttack ? logit(pa) : -logit(pa)) + 3 * Math.log(usEff / themEff) - dE);
  } else {
    pBase = usAttack ? engine.pAttack(usEff, themEff, -dE) : 1 - engine.pAttack(themEff, usEff, dE);
  }
  const pWin = clamp(sigmoid(logit(clamp(pBase, 0.005, 0.995)) + swing + 0.04 * (g.morale[0] - g.morale[1])), 0.01, 0.99);
  let won = rng() < pWin;

  // How it went: a real pro round with the same kind of buys on both sides.
  const m = engine.m;
  const wAtt = won === usAttack ? 1 : 0;
  const [Lw, Ll] = won ? [plan.L, themPlan.L] : [themPlan.L, plan.L];
  const pool = ph === "pistol" ? m.pistol_scen[wAtt] : m.scen[wAtt][engine.tier(Lw)][engine.tier(Ll)];
  const sc = pool[Math.floor(rng() * pool.length)];
  const winAlive = clamp(5 - sround(sc[1], rng), 1, 5);
  const loseAlive = clamp(sround(sc[3], rng), 0, 4);
  let planted = rng() < sc[2];
  let usAlive = pickAlive(g.us, plan, won ? winAlive : loseAlive, rng);
  let themAlive = pickAlive(g.them, themPlan, won ? loseAlive : winAlive, rng);
  // Attackers only win with defenders still standing if the spike went down.
  if (won === usAttack && count(usAttack ? themAlive : usAlive) > 0) planted = true;
  const site: "A" | "B" = atkT === 0 ? "A" : atkT === 1 ? "B" : rng() < 0.5 ? "A" : "B";

  // A revive ult keeps one more player up on the losing side.
  const revives: Ev[] = [];
  const revive = (alive: boolean[], ps: Player[], ults: number[], us: boolean) => {
    const by = ults.find((i) => ROLE_ULT[ps[i].role].kind === "revive");
    if (by === undefined) return alive;
    const dead = [...alive.keys()].filter((i) => !alive[i]);
    if (!dead.length) return alive;
    const who = dead[Math.floor(rng() * dead.length)];
    revives.push({ t: "revive", us, who, by });
    return alive.map((a, i) => a || i === who);
  };
  if (won) themAlive = revive(themAlive, g.them, ultsThem, false);
  else usAlive = revive(usAlive, g.us, ultsUs, true);

  const pow = (ps: Player[], pl: Plan, ults: number[], attack: boolean) =>
    ps.map((p, i) => kitValue(p, pl.kits[i]) * playerMult(p, pl.kits[i], { attack, ph, ult: ults.includes(i) }) + 400);
  const usPow = pow(g.us, plan, ultsUs, usAttack), thPow = pow(g.them, themPlan, ultsThem, !usAttack);
  const usW = g.us.map((p, i) => heldWeapon(p, plan.kits[i])), thW = g.them.map((p, i) => heldWeapon(p, themPlan.kits[i]));
  const all = [true, true, true, true, true];
  const events = fight(rng, all, usAlive, all, themAlive, usPow, thPow, usW, thW);
  if (planted) {
    // The spike goes down somewhere after the opening fights, while an attacker is still up.
    const atkAlive = all.slice();
    const valid: number[] = [];
    for (let i = 0; i <= events.length; i++) {
      if (atkAlive.some(Boolean)) valid.push(i);
      const e = events[i];
      if (e && e.t === "kill" && e.us !== usAttack) atkAlive[e.victim] = false;
    }
    const late = valid.filter((i) => i >= Math.ceil(events.length * 0.35));
    const at = (late.length ? late : valid)[Math.floor(rng() * (late.length ? late.length : valid.length))] ?? 0;
    const alive = all.slice();
    for (let i = 0; i < at; i++) { const e = events[i]; if (e.t === "kill" && e.us !== usAttack) alive[e.victim] = false; }
    const ups = [...alive.keys()].filter((i) => alive[i]);
    events.splice(at, 0, { t: "plant", us: usAttack, by: ups[Math.floor(rng() * ups.length)] ?? 0, site });
  }
  events.push(...revives);

  const pd: Pending = {
    round: g.round, usAttack, phase: ph, plan, hotheads, themCall, themPlan,
    usTactic, themTactic, site, swing, countered, ultsUs, ultsThem,
    pWin, chanceBefore: b.chance, grade: ph === "normal" ? grade(b, g.usFirstAttack, plan.L) : null,
    won, usAlive, themAlive, planted,
    rhoUs: won ? sc[4] : sc[5], rhoThem: won ? sc[5] : sc[4],
    aiCall: null, call: null, events, preUs: usAlive, preThem: themAlive,
  };
  const nu = count(usAlive), nt = count(themAlive);
  if (won && nt > 0) {
    // The enemy's own late call.
    const clutch = g.them.some((p, i) => themAlive[i] && p.passive === "clutch");
    const r = clamp(retakeChance(nt, nu, clutch) + (ultsThem.some((i) => ROLE_ULT[g.them[i].role].kind === "revive") ? 0.15 : 0), 0, 0.75);
    const tried = r >= AI_RETAKE;
    const ok = tried && rng() < r;
    pd.aiCall = { alive: nt, vs: nu, r, tried, won: ok };
    if (ok) { won = false; pd.won = false; pd.usAlive = usAlive.map(() => false); pd.themAlive = trim(themAlive, 1 + Math.floor(rng() * nt)); }
    else if (tried) pd.themAlive = themAlive.map(() => false);
  } else if (!won && nu > 0) {
    const clutch = g.us.some((p, i) => usAlive[i] && p.passive === "clutch");
    const r = clamp(retakeChance(nu, nt, clutch) + (ultsUs.some((i) => ROLE_ULT[g.us[i].role].kind === "revive") ? 0.15 : 0), 0, 0.75);
    pd.call = { alive: nu, vs: nt, r, usAttack, planted, clutch };
  }
  return pd;
}

/** Money and kept gear for one side after the round. */
function settle(players: Player[], plan: Plan, won: boolean, alive: boolean[], kills: number[], streakBefore: number,
  plant: boolean, budgetRho: number, flipped: boolean, bonus: number): Money[] {
  const nextWeapon = players.map((p, i) => (alive[i] ? heldWeapon(p, plan.kits[i]) : 0));
  const nextArmor = players.map((p, i) => (alive[i] ? heldArmor(p, plan.kits[i]) : 0));
  if (won) {
    // Winners pick guns up off the floor, as much as real winners of this kind of round kept.
    const share = flipped ? (count(alive) / 5) * 0.9 + 0.3 : budgetRho;
    let budget = share * plan.L - players.reduce((s, _, i) => s + WEAPONS[nextWeapon[i]].value + nextArmor[i], 0);
    const order = [...players.keys()].filter((i) => !alive[i])
      .sort((a, b) => heldWeapon(players[b], plan.kits[b]) - heldWeapon(players[a], plan.kits[a]));
    for (const i of order) {
      const tier = [3, 2, 1].find((t) => WEAPONS[t].value <= budget);
      if (tier === undefined) break;
      nextWeapon[i] = tier; budget -= WEAPONS[tier].value;
    }
  }
  return players.map((p, i) => {
    let after = p.bank - plan.pay[i];
    let why: string;
    if (won) { after += RULES.win; why = "round win"; }
    else if (alive[i]) { after += RULES.survivor; why = "survived a lost round"; }
    else { after += RULES.loss[Math.min(streakBefore, 2)]; why = "loss bonus"; }
    after += kills[i] * RULES.kill + (plant ? RULES.plant : 0) + bonus;
    return { name: p.name, role: p.role, before: p.bank, spent: plan.pay[i], after: Math.min(after, CAP), why, alive: alive[i], kills: kills[i], weapon: nextWeapon[i], armor: nextArmor[i] };
  });
}

/** Settle the round: the late call (if any), kills, money, guns kept, ult points, momentum. */
export function finishRound(g: Game, _engine: Engine, pd: Pending, decision: "retake" | "save" | null): RoundLog {
  const rng = g.rng;
  let won = pd.won;
  let usAlive = pd.usAlive, themAlive = pd.themAlive;
  let call: RoundLog["call"] = null;
  let flipped = !!pd.aiCall?.won;
  if (pd.call && decision === "retake") {
    if (rng() < pd.call.r) {
      won = true; call = "retake-won"; flipped = true;
      usAlive = trim(usAlive, 1 + Math.floor(rng() * pd.call.alive));
      themAlive = themAlive.map(() => false);
    } else {
      call = "retake-lost";
      usAlive = usAlive.map(() => false);
    }
  } else if (pd.call) call = "saved";

  // The rest of the fight: their late call, or ours.
  const pow = (ps: Player[], pl: Plan) => ps.map((p, i) => kitValue(p, pl.kits[i]) * playerMult(p, pl.kits[i]) + 400);
  const usW = g.us.map((p, i) => heldWeapon(p, pd.plan.kits[i])), thW = g.them.map((p, i) => heldWeapon(p, pd.themPlan.kits[i]));
  const events = pd.events.slice();
  events.push(...fight(rng, pd.preUs, usAlive, pd.preThem, themAlive, pow(g.us, pd.plan), pow(g.them, pd.themPlan), usW, thW));
  const atkWon = won === pd.usAttack;
  const loserAlive = count(won ? themAlive : usAlive);
  const endKind = call === "saved" ? "saved" : pd.planted ? (atkWon ? "boom" : "defuse") : loserAlive === 0 ? "elim" : "time";
  events.push({ t: "end", kind: endKind, us: won });

  const usKills = [0, 0, 0, 0, 0], themKills = [0, 0, 0, 0, 0];
  for (const e of events) {
    if (e.t === "kill") {
      if (e.us) { usKills[e.killer]++; g.us[e.killer].ult++; g.them[e.victim].ult++; g.them[e.victim].deaths++; }
      else { themKills[e.killer]++; g.them[e.killer].ult++; g.us[e.victim].ult++; g.us[e.victim].deaths++; }
    } else if (e.t === "plant") (e.us ? g.us : g.them)[e.by].ult++;
  }
  [...g.us, ...g.them].forEach((p) => { p.ult = Math.min(p.ult, ultCost(p)); });

  const bonus = (ps: Player[], ults: number[]) =>
    (ps.some((p) => p.passive === "bank") ? 100 : 0) + (ults.some((i) => ROLE_ULT[ps[i].role].kind === "payday") ? 500 : 0);
  const money = settle(g.us, pd.plan, won, usAlive, usKills, g.usStreak, pd.planted && pd.usAttack, pd.rhoUs, flipped, bonus(g.us, pd.ultsUs));
  const tMoney = settle(g.them, pd.themPlan, !won, themAlive, themKills, g.themStreak, pd.planted && !pd.usAttack, pd.rhoThem, flipped, bonus(g.them, pd.ultsThem));
  const apply = (ps: Player[], ms: Money[]) => ps.forEach((p, i) => {
    p.bank = ms[i].after; p.weapon = ms[i].weapon; p.armor = ms[i].armor; p.kills += ms[i].kills;
  });
  apply(g.us, money);
  apply(g.them, tMoney);

  if (won) { g.score[0]++; g.usStreak = 0; g.themStreak++; }
  else { g.score[1]++; g.themStreak = 0; g.usStreak++; }
  const mo = (m: number, w: boolean) => (w ? (m < 0 ? 1 : Math.min(3, m + 1)) : (m > 0 ? -1 : Math.max(-3, m - 1)));
  g.morale = [mo(g.morale[0], won), mo(g.morale[1], !won)];
  // The enemy calls a timeout when they're tilting.
  let themTimeout = false;
  if (g.morale[1] <= -3 && g.timeouts[1] > 0) { g.timeouts[1]--; g.morale[1] = 1; themTimeout = true; }

  const log: RoundLog = {
    round: pd.round, usAttack: pd.usAttack, phase: pd.phase,
    usBuy: pd.phase === "pistol" ? "Pistols" : pd.grade ? teamBuyName(pd.grade.buy) : "Full buy",
    usL: pd.plan.L, themBuy: pd.phase === "pistol" ? "Pistols" : teamBuyName(pd.themCall), themL: pd.themPlan.L,
    usTactic: pd.usTactic, themTactic: pd.themTactic, site: pd.site, swing: pd.swing, countered: pd.countered,
    ultsUs: pd.ultsUs, ultsThem: pd.ultsThem,
    pWin: pd.pWin, won, score: [g.score[0], g.score[1]],
    chanceBefore: pd.chanceBefore, grade: pd.grade, call, aiCall: pd.aiCall,
    usAlive: count(usAlive), themAlive: count(themAlive), planted: pd.planted,
    money, themBankAfter: bankOf(g.them), drops: pd.plan.drops, hotheads: pd.hotheads,
    events, themTimeout,
  };
  g.log.push(log);
  advance(g);
  return log;
}

function advance(g: Game) {
  if (isOver(g.score)) { g.over = true; return; }
  g.round++;
  const t = played(g);
  const all = [...g.us, ...g.them];
  if (t === 12) {
    // Half time: money and guns reset, sides swap, fresh timeouts.
    all.forEach((p) => { p.bank = 800; p.weapon = 0; p.armor = 0; });
    g.usStreak = 0; g.themStreak = 0;
    g.timeouts = [2, 2];
  } else if (t >= 24) {
    // Overtime: 5,000 each, every round.
    all.forEach((p) => { p.bank = 5000; });
    g.usStreak = 0; g.themStreak = 0;
    if (t === 24) g.timeouts = [1, 1];
  }
}
