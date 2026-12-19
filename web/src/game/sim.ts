// The game: one full map where you captain five players. You call every buy, the plan for the
// round, ults and timeouts, and late retakes. Both squads play by the same per-player money rules
// (kits, drops, kept guns and shields, income, loss bonus, survivor rule, 9k cap). Round odds come
// from the solver's round model and outcomes from real pro rounds (model.json); the enemy captain
// buys from the solved game's equilibrium mix, bent by their team's habits.
// Pure logic, no DOM: tests/sim.test.ts plays thousands of maps with it.

import { Engine, type Advice, type Situation } from "../engine";
import { ROLE_ULT, type Passive, type Role } from "./roles";
import { choreoCall, choreoInit, choreoOpening, choreoRun, type Beat, type Choreo, type Duel } from "./choreo";
import {
  aimedAt, callMix, callValues, habitOf, LEANS, midEdge, midModel, other, punish, SITES, spotted,
  comeback, escapeChance, type Comeback, type Habit, type Lean, type MidModel, type Site, type Thrown, type Use,
} from "./mid";
import {
  ABILITIES, bestCall, KEPT_VALUE, reconGain, ROLE_ABILITY, smartUse, teamUse, typical, works, WORTH, type Ability, type Carry, type View,
} from "./abilities";
import { autoJobs, slotsOf, validJobs, type Person } from "./jobs";
import { navOf } from "./nav";
import { MAP, MAPS, SCRIMS, type Pro, type Team } from "./world";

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
  kept?: boolean; // an ability they didn't use last round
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
  history: { atk: boolean; t: number; h?: Habit | null }[]; // our plans and mid-round calls, for the enemy to read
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
  const util = k.util - (p.kept ? Math.min(KEPT_VALUE, k.util) : 0);
  return { weapon, rest: armor + util, total: weapon + armor + util };
}
/** Everyone who buys carries their role's ability. On a save you only have one if you kept it. */
export const carries = (p: Player, k: Kit) => k.id !== 0 || !!p.kept;
/** Money and guns are wiped after this round, so there's nothing to save up for. */
export const lastBeforeReset = (g: Game) => played(g) === 11 || played(g) >= 23;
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
export const mapModel = (id: string): MidModel => midModel(MAP[id] ?? MAPS[0]);
export const counterOf = (map: string, theyAttack: boolean, ours: number) => {
  const { plans } = mapModel(map);
  const opts = [0, 1, 2, 3].map((i) => (theyAttack ? plans[i][ours] : -plans[ours][i]));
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
      return counterOf(g.map, themAtk, counts.indexOf(Math.max(...counts)));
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

export interface Orders { tactic: number; ults: number[]; aim: Site; jobs: number[] }
export type MidCall = Site | Lean;
/** `out` is each survivor's chance to get away if you save (by player; 0 for the dead). */
export interface Call extends Comeback { alive: number; vs: number; usAttack: boolean; planted: boolean; clutch: boolean; out: number[] }
export interface AiCall { alive: number; vs: number; r: number; tried: boolean; won: boolean; caught: number }
/** The round up to the mid-round call: buys and plans are locked, both teams have moved out. */
export interface Opening {
  round: number; usAttack: boolean; phase: Phase;
  plan: Plan; hotheads: number[];
  themCall: number; themPlan: Plan;
  usTactic: number; themTactic: number; ultsUs: number[]; ultsThem: number[];
  aim: Site;            // where the attackers' plan points (a slow default has no real aim: see aimedAt)
  gearOdds: number;     // our chance from gear, aim and momentum, before anyone moves
  duel: Duel | null;    // first blood on the way out
  jobs: { us: number[]; them: number[] }; // slot -> player
  seen: number[];       // enemies our players can spot when the call comes
  recon: boolean;       // Full recon: we see all of them
  options: MidCall[];
  abil: { us: Carry; them: Carry }; // who can still throw what when the call comes
  start: { us: string[]; them: string[] }; opening: Beat[]; choreo: Choreo;
  usPow: number[]; thPow: number[]; usW: number[]; thW: number[];
  chanceBefore: number | null; grade: ReturnType<typeof grade>;
}
export interface Pending extends Opening {
  usMid: MidCall; themMid: MidCall;
  thrown: { us: Use; them: Use }; heldUp: number; abilSwing: number;
  site: Site; home: number; late: number; pincer: boolean; // defenders there when the hit landed, and too late
  swing: number; countered: boolean; pWin: number;
  won: boolean; usAlive: boolean[]; themAlive: boolean[]; planted: boolean;
  rhoUs: number; rhoThem: number;
  aiCall: AiCall | null;
  call: Call | null;
  events: Ev[];   // up to the late call, the opening included
  beats: Beat[];  // from the mid-round call to the late call
}
export interface Money { name: string; role: Role; before: number; spent: number; after: number; why: string; alive: boolean; kills: number; weapon: number; armor: number }
export interface RoundLog {
  round: number; usAttack: boolean; phase: Phase;
  usBuy: string; usL: number; themBuy: string; themL: number;
  usTactic: number; themTactic: number; usMid: MidCall; themMid: MidCall; aim: Site | null; home: number; duel: Duel | null; thrown: { us: Use; them: Use };
  site: Site; swing: number; countered: boolean;
  ultsUs: number[]; ultsThem: number[];
  pWin: number; won: boolean; score: [number, number];
  chanceBefore: number | null; grade: ReturnType<typeof grade>;
  call: null | "retake-won" | "retake-lost" | "saved" | "caught";
  aiCall: AiCall | null;
  usAlive: number; themAlive: number; planted: boolean;
  money: Money[]; themBankAfter: number; drops: Drop[]; hotheads: number[];
  events: Ev[];
  beats: Beat[];  // after the late call (the round's start is in Pending)
  themTimeout: boolean;
}

const sround = (x: number, rng: () => number) => Math.floor(x) + (rng() < x - Math.floor(x) ? 1 : 0);
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const count = (xs: boolean[]) => xs.filter(Boolean).length;
const logit = (p: number) => Math.log(p / (1 - p));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

export const AI_RETAKE = 0.22; // the enemy goes for it at this chance or better
export const teamBuyName = (i: number) => ["Save", "Light buy", "Force buy", "Full buy"][i];

/** Pick who is alive: better-equipped, better-aiming players are a bit more likely to make it. */
function pickAlive(players: Player[], plan: Plan, up: boolean[], luck: number[], n: number, rng: () => number): boolean[] {
  const w = players.map((p, i) => (0.6 + (kitValue(p, plan.kits[i]) / 5000) * playerMult(p, plan.kits[i])) * luck[i]);
  players.forEach((_, i) => { if (!up[i]) w[i] = 0; });
  const alive = new Array(players.length).fill(false);
  for (let k = 0; k < Math.min(n, count(up)); k++) {
    const tot = w.reduce((s, x, i) => s + (alive[i] ? 0 : x), 0);
    let u = rng() * tot, i = 0;
    for (; i < players.length - 1; i++) { if (alive[i] || !up[i]) continue; u -= w[i]; if (u <= 0) break; }
    while (alive[i] || !up[i]) i = (i + 1) % players.length;
    alive[i] = true;
  }
  return alive;
}
/** Keep `keep` of the currently alive players (the rest die). */
function trim(alive: boolean[], keep: number): boolean[] {
  let c = 0;
  return alive.map((a) => a && c++ < keep);
}

/** How often the teams fight when they meet on the way out, and what first blood is worth (log-odds between winning and losing it). */
const DUEL = { chance: 0.6, worth: 0.9 };

/** How often a team spends its abilities well, on top of how sharp it is in general (Team.adapt, 0.1 to 0.6). */
const SHARP = 0.4;

/** How often a round that goes badly still leaves someone with a decision to make. */
const STRAGGLER = 0.25;

const people = (ps: Player[], kits: Kit[]): Person[] => ps.map((p, i) => ({
  role: p.role, passive: p.passive, weapon: heldWeapon(p, kits[i]), power: kitValue(p, kits[i]) * playerMult(p, kits[i]),
}));
/** Who the assistant coach would put where. */
export function defaultJobs(g: Game, us: boolean, kits: Kit[], tactic: number, aim: Site): number[] {
  const attack = us === usAttacking(g);
  return autoJobs(slotsOf(mapModel(g.map).nav, attack, tactic, aim), people(us ? g.us : g.them, kits));
}

const NOTHING: Carry = { recon: [], smoke: [], flash: [], trap: [] };
const carryOf = (ps: Player[], kits: Kit[], alive: boolean[]): Carry => {
  const out = { ...NOTHING };
  ps.forEach((p, i) => { if (alive[i] && carries(p, kits[i])) { const a = ROLE_ABILITY[p.role]; out[a] = [...out[a], i]; } });
  return out;
};
/** The round as one captain knows it when the call comes. */
export function viewOf(op: Pick<Opening, "usAttack" | "usTactic" | "themTactic" | "aim">, us: boolean, recon = false): View {
  const attack = us === op.usAttack;
  const [atkT, setup] = op.usAttack ? [op.usTactic, op.themTactic] : [op.themTactic, op.usTactic];
  return { attack, atkT, aim: op.aim, setup, recon };
}
/** What our team throws if you leave it to them, and what the solver would throw. */
export const ourTeamUse = (op: Opening, call: MidCall): Use => teamUse(viewOf(op, true), call, (a) => op.abil.us[a].length > 0);
export const ourSmartUse = (g: Game, op: Opening, call: MidCall, recon = false): Use =>
  smartUse(mapModel(g.map), viewOf(op, true, recon), call, (a) => op.abil.us[a].length > 0, lastBeforeReset(g) ? 0 : WORTH);
export const ourReconGain = (g: Game, op: Opening) => (op.abil.us.recon.length ? reconGain(mapModel(g.map), viewOf(op, true)) : 0);

/** The enemy captain's mid-round call: the solved mix from what they can see, unless they've read your habits. */
function enemyCall(g: Game, mm: MidModel, op: { usAttack: boolean; usTactic: number; themTactic: number; aim: Site }, recon: boolean, drone: boolean): { call: MidCall; read?: MidCall } {
  const attack = !op.usAttack;
  const [atkT, defT] = attack ? [op.themTactic, op.usTactic] : [op.usTactic, op.themTactic];
  const opts: MidCall[] = attack ? SITES : LEANS;
  if (recon) {
    const v = callValues(mm, attack, atkT, op.aim, defT);
    return { call: opts[v.indexOf(Math.max(...v))] };
  }
  if (drone) return { call: bestCall(mm, viewOf(op, false, true)).call };
  const aim = aimedAt(atkT, op.aim);
  if (aim && g.rng() < g.team.adapt) {
    const hs = g.history.filter((x) => x.atk === op.usAttack && x.h).slice(-4).map((x) => x.h!);
    const top = hs.find((h) => hs.filter((x) => x === h).length >= 3);
    if (top) return { call: punish(top, aim), read: top === "hold" ? "hold" : top === "switch" || top === "away" ? other(aim) : aim };
  }
  const habit = g.team.calls;
  if (aim && habit && g.rng() < habit.often) {
    const h = attack ? habit.atk : habit.def;
    return { call: h === "hold" ? "hold" : h === "switch" || h === "away" ? other(aim) : aim };
  }
  return { call: opts[sample(callMix(mm, attack, atkT, op.aim, defT), g.rng())] };
}

/** What the enemy has called so far on that side, as [habit, times], most common first. */
export function theirCalls(g: Game, theyAttack: boolean): [Habit, number][] {
  const n = new Map<Habit, number>();
  for (const r of g.log) if (r.usAttack !== theyAttack) {
    const h = habitOf(theyAttack, r.aim, r.themMid);
    if (h && (r.aim || h !== "hold")) n.set(h, (n.get(h) ?? 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1]);
}

/** The solved mid-round call for us, as a mix over `op.options`. */
export function ourCallMix(g: Game, op: Opening): number[] {
  return callMix(mapModel(g.map), op.usAttack, op.usAttack ? op.usTactic : op.themTactic, op.aim, op.usAttack ? op.themTactic : op.usTactic);
}

/** Lock in the buy and the plan, and play the round up to the mid-round call. */
export function openRound(g: Game, engine: Engine, b: Briefing, kitsIn: Kit[], orders?: Partial<Orders>): Opening {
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
  if (has(g.them, ultsThem, "reveal") && !has(g.us, ultsUs, "reveal")) themTactic = counterOf(g.map, !usAttack, usTactic);
  g.history.push({ atk: usAttack, t: usTactic });
  const [atkT, defT] = usAttack ? [usTactic, themTactic] : [themTactic, usTactic];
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
  const gearOdds = sigmoid(logit(clamp(pBase, 0.005, 0.995)) + 0.04 * (g.morale[0] - g.morale[1]));

  const pow = (ps: Player[], pl: Plan, ults: number[], attack: boolean) =>
    ps.map((p, i) => kitValue(p, pl.kits[i]) * playerMult(p, pl.kits[i], { attack, ph, ult: ults.includes(i) }) + 400);
  const usPow = pow(g.us, plan, ultsUs, usAttack), thPow = pow(g.them, themPlan, ultsThem, !usAttack);
  const duelPow = (ps: Player[], w: number[]) => w.map((x, i) => x * (ps[i].passive === "entry" ? 1.2 : ps[i].passive === "hothead" ? 1.1 : 1));
  const usW = g.us.map((p, i) => heldWeapon(p, plan.kits[i])), thW = g.them.map((p, i) => heldWeapon(p, themPlan.kits[i]));
  // Both teams move out along the map's corridors.
  const nav = navOf(MAP[g.map] ?? MAPS[0]);
  const coin: Site = rng() < 0.5 ? "A" : "B";
  const aim: Site = atkT === 0 ? "A" : atkT === 1 ? "B" : (usAttack && orders?.aim) || coin;
  const jobs = {
    us: validJobs(orders?.jobs) ? orders.jobs : defaultJobs(g, true, kits, usTactic, aim),
    them: defaultJobs(g, false, themPlan.kits, themTactic, aim),
  };
  const choreo = choreoInit(nav, usAttack, defT, aim, usAttack ? jobs.them : jobs.us);
  const start = { us: choreo.us.slice(), them: choreo.them.slice() };
  const { beats: opening, duel } = choreoOpening(choreo, nav, atkT, usAttack ? jobs.us : jobs.them, rng, DUEL.chance, duelPow(g.us, usPow), duelPow(g.them, thPow), usW, thW);
  return {
    round: g.round, usAttack, phase: ph, plan, hotheads, themCall, themPlan, usTactic, themTactic, ultsUs, ultsThem,
    aim, gearOdds, duel, jobs, recon: has(g.us, ultsUs, "reveal"),
    seen: spotted(nav, choreo.us.filter((_, i) => choreo.usAlive[i]), choreo.them).filter((i) => choreo.themAlive[i]),
    options: usAttack ? SITES : LEANS,
    abil: { us: carryOf(g.us, kits, choreo.usAlive), them: carryOf(g.them, themPlan.kits, choreo.themAlive) },
    start, opening, choreo, usPow, thPow, usW, thW,
    chanceBefore: b.chance, grade: ph === "normal" ? grade(b, g.usFirstAttack, plan.L) : null,
  };
}

/** Both captains make their call, and the round plays out up to the late call (if there is one). */
export function resolveCall(g: Game, engine: Engine, op: Opening, usMid: MidCall, usUse: Use = {}): Pending {
  const rng = g.rng;
  const { usAttack, plan, themPlan, ultsUs, ultsThem, choreo, duel } = op;
  const mm = mapModel(g.map);
  const nav = mm.nav;
  const has = (ps: Player[], ults: number[], kind: string) => ults.some((i) => ROLE_ULT[ps[i].role].kind === kind);
  // The enemy throws what should help from what they can see, and keeps the rest.
  const floor = lastBeforeReset(g) ? 0 : WORTH, theyHave = (a: Ability) => op.abil.them[a].length > 0;
  const allSeen = has(g.them, ultsThem, "reveal");
  const drone = !allSeen && theyHave("recon") && reconGain(mm, viewOf(op, false)) > floor;
  const { call: themMid, read } = enemyCall(g, mm, op, allSeen, drone);
  // Weaker teams more often just throw everything at the first noise.
  const left = (a: Ability) => theyHave(a) && !(drone && a === "recon"), sharp = rng() < SHARP + g.team.adapt || !!read;
  const themUse: Use = { ...(sharp ? smartUse(mm, { ...viewOf(op, false, allSeen || drone), read }, themMid, left, floor) : teamUse(viewOf(op, false), themMid, left)), ...(drone ? { recon: true } : {}) };
  const ourUse: Use = {};
  if (usUse.flash && op.abil.us.flash.length) ourUse.flash = true;
  if (usUse.recon && op.abil.us.recon.length) ourUse.recon = true;
  if (usUse.smoke && op.abil.us.smoke.length) ourUse.smoke = usAttack ? (usMid as Site) : usUse.smoke;
  if (usUse.trap && op.abil.us.trap.length && !usAttack) ourUse.trap = usUse.trap;
  const thrown = usAttack ? { atk: ourUse, def: themUse } : { atk: themUse, def: ourUse };
  const atkT = usAttack ? op.usTactic : op.themTactic;
  g.history[g.history.length - 1].h = habitOf(usAttack, aimedAt(atkT, op.aim), usMid);

  // Who gets there in time.
  const site = (usAttack ? usMid : themMid) as Site, lean = (usAttack ? themMid : usMid) as Lean;
  const up = (zs: string[], alive: boolean[]) => zs.filter((_, i) => alive[i]);
  const ours = up(choreo.us, choreo.usAlive), theirs = up(choreo.them, choreo.themAlive);
  const slots = { us: slotsOf(nav, usAttack, op.usTactic, op.aim), them: slotsOf(nav, !usAttack, op.themTactic, op.aim) };
  const slotOf = (us: boolean, i: number) => (us ? slots.us : slots.them)[(us ? op.jobs.us : op.jobs.them).indexOf(i)];
  // A strong player counts for more wherever they are, and a Site Anchor is worth more alone on a site.
  const quality = (us: boolean) => {
    const pw = us ? op.usPow : op.thPow, ps = us ? g.us : g.them, mean = pw.reduce((a, x) => a + x, 0) / pw.length;
    return pw.map((x, i) => clamp(x / mean, 0.5, 1.6) * (slotOf(us, i).solo && ps[i].passive === "anchor" ? 1.35 : 1));
  };
  const qUs = quality(true).filter((_, i) => choreo.usAlive[i]), qThem = quality(false).filter((_, i) => choreo.themAlive[i]);
  const meet = (u?: Thrown) => midEdge(mm, usAttack ? ours : theirs, usAttack ? theirs : ours, site, lean, atkT === 3,
    { atk: usAttack ? qUs : qThem, def: usAttack ? qThem : qUs }, u);
  const hit = meet(thrown), plain = meet();
  // Who tends to live: not the first one in, more the last man and anyone who got there late.
  const luck = (us: boolean) => {
    const late = us === usAttack ? hit.atkLate : hit.defLate, alive = us ? choreo.usAlive : choreo.themAlive;
    let k = 0;
    return alive.map((a, i) => {
      if (!a) return 0;
      const sl = slotOf(us, i);
      return (sl.first ? 0.6 : sl.last ? 1.7 : 1) * (1 + 0.5 * Math.min(4, late[k++]));
    });
  };
  const holds = (c: Carry) => ABILITIES.filter((a) => c[a].length > 0);
  const [atkCarry, defCarry] = usAttack ? [op.abil.us, op.abil.them] : [op.abil.them, op.abil.us];
  // What the abilities did, next to what both sides' abilities usually do.
  const extra = hit.edge - plain.edge - typical(mm, true, holds(atkCarry).filter((a) => works(a, true))) + typical(mm, false, holds(defCarry));
  const abilSwing = usAttack ? extra : -extra;
  let swingAtk = plain.edge;
  if (atkT === 3 && (usAttack ? g.us : g.them).some((p) => p.passive === "slow")) swingAtk += 0.15;
  let swing = usAttack ? swingAtk : -swingAtk; // our side's edge
  const countered = swing < -0.2;
  if (swing < 0) {
    if (has(g.us, ultsUs, "smoke")) swing = 0;
    else if (g.us.some((p) => p.passive === "smoke")) swing *= 0.5;
  } else if (swing > 0) {
    if (has(g.them, ultsThem, "smoke")) swing = 0;
    else if (g.them.some((p) => p.passive === "smoke")) swing *= 0.5;
  }
  swing += abilSwing;
  // First blood, centred so that taking duels is fair on average.
  const blood = duel ? DUEL.worth * ((duel.usWins ? 1 : 0) - duel.pUs) : 0;
  const pWin = clamp(sigmoid(logit(op.gearOdds) + swing + blood), 0.01, 0.99);
  let won = rng() < pWin;

  // How it went: a real pro round with the same kind of buys on both sides.
  const m = engine.m;
  const wAtt = won === usAttack ? 1 : 0;
  const [Lw, Ll] = won ? [plan.L, themPlan.L] : [themPlan.L, plan.L];
  const pool = op.phase === "pistol" ? m.pistol_scen[wAtt] : m.scen[wAtt][engine.tier(Lw)][engine.tier(Ll)];
  const sc = pool[Math.floor(rng() * pool.length)];
  const winAlive = clamp(5 - sround(sc[1], rng), 1, 5);
  let loseAlive = clamp(sround(sc[3], rng), 0, 4);
  // Some lost rounds still leave one or two players with a choice: go for it, or run.
  if (loseAlive === 0 && rng() < STRAGGLER) loseAlive = rng() < 0.65 ? 1 : 2;
  let planted = rng() < sc[2];
  let usAlive = pickAlive(g.us, plan, choreo.usAlive, luck(true), won ? winAlive : loseAlive, rng);
  let themAlive = pickAlive(g.them, themPlan, choreo.themAlive, luck(false), won ? loseAlive : winAlive, rng);
  // Attackers only win with defenders still standing if the spike went down.
  if (won === usAttack && count(usAttack ? themAlive : usAlive) > 0) planted = true;

  // A revive ult keeps one more player up on the losing side.
  const revives: Ev[] = [];
  const revive = (alive: boolean[], ps: Player[], ults: number[], us: boolean) => {
    const by = ults.find((i) => ROLE_ULT[ps[i].role].kind === "revive");
    if (by === undefined) return alive;
    const dead = [...alive.keys()].filter((i) => !alive[i] && (us ? choreo.usAlive : choreo.themAlive)[i]);
    if (!dead.length) return alive;
    const who = dead[Math.floor(rng() * dead.length)];
    revives.push({ t: "revive", us, who, by });
    return alive.map((a, i) => a || i === who);
  };
  if (won) themAlive = revive(themAlive, g.them, ultsThem, false);
  else usAlive = revive(usAlive, g.us, ultsUs, true);

  choreoCall(choreo, nav, site, lean, thrown);
  const beats = choreoRun(choreo, nav, rng, { usTo: usAlive, thTo: themAlive, usPow: op.usPow, thPow: op.thPow, usW: op.usW, thW: op.thW, plant: planted, converge: false, wait: won ? "them" : "us" });
  if (revives.length) beats.push({ us: choreo.us.slice(), them: choreo.them.slice(), ev: revives });

  const pd: Pending = {
    ...op, usMid, themMid, thrown: { us: ourUse, them: themUse }, heldUp: hit.heldUp, abilSwing, site, home: hit.home, late: hit.late, pincer: hit.pincer, swing, countered, pWin,
    won, usAlive, themAlive, planted,
    rhoUs: won ? sc[4] : sc[5], rhoThem: won ? sc[5] : sc[4],
    aiCall: null, call: null, events: [...op.opening, ...beats].flatMap((x) => x.ev), beats,
  };
  const nu = count(usAlive), nt = count(themAlive);
  const late = (us: boolean) => {
    const [a, b] = us ? [usAlive, themAlive] : [themAlive, usAlive], ps = us ? g.us : g.them;
    const [pa, pb] = us ? [choreo.us, choreo.them] : [choreo.them, choreo.us], [wa, wb] = us ? [op.usPow, op.thPow] : [op.thPow, op.usPow];
    const foes = pb.filter((_, i) => b[i]);
    const clutch = ps.some((p, i) => a[i] && p.passive === "clutch");
    const c = comeback(nav, {
      mine: pa.filter((_, i) => a[i]), theirs: foes, myPow: wa.filter((_, i) => a[i]), theirPow: wb.filter((_, i) => b[i]),
      site, attack: us === usAttack, planted, clutch,
    });
    return { ...c, clutch, out: pa.map((z, i) => (a[i] ? escapeChance(nav, z, foes) : 0)) };
  };
  if (won && nt > 0) {
    // The enemy's own late call: go when the odds are decent, or when running is hopeless anyway.
    const { r, out } = late(false);
    const stay = out.reduce((x, y) => x + y, 0) / nt;
    const tried = r >= AI_RETAKE - 0.15 * (1 - stay);
    const ok = tried && rng() < r;
    if (ok) { won = false; pd.won = false; pd.usAlive = usAlive.map(() => false); pd.themAlive = trim(themAlive, 1 + Math.floor(rng() * nt)); }
    else pd.themAlive = tried ? themAlive.map(() => false) : themAlive.map((x, i) => x && rng() < out[i]);
    pd.aiCall = { alive: nt, vs: nu, r, tried, won: ok, caught: tried ? 0 : nt - count(pd.themAlive) };
  } else if (!won && nu > 0) {
    pd.call = { ...late(true), alive: nu, vs: nt, usAttack, planted };
  }
  return pd;
}

/** The whole round up to the late call in one go, with the mid-round call from the solved mix unless given. */
export function startRound(g: Game, engine: Engine, b: Briefing, kits: Kit[], orders?: Partial<Orders> & { call?: MidCall }): Pending {
  const op = openRound(g, engine, b, kits, orders);
  const call = orders?.call ?? op.options[sample(ourCallMix(g, op), g.rng())];
  return resolveCall(g, engine, op, call, ourSmartUse(g, op, call));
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
  } else if (pd.call) {
    const out = pd.call.out;
    usAlive = usAlive.map((x, i) => x && rng() < out[i]);
    call = usAlive.some(Boolean) ? "saved" : "caught";
  }

  const nav = navOf(MAP[g.map] ?? MAPS[0]);
  const post = choreoRun(pd.choreo, nav, rng, { usTo: usAlive, thTo: themAlive, usPow: pd.usPow, thPow: pd.thPow, usW: pd.usW, thW: pd.thW, plant: false, converge: true,
    flee: pd.call && decision !== "retake" ? "us" : pd.aiCall && !pd.aiCall.tried ? "them" : undefined });
  const events = [...pd.events, ...post.flatMap((x) => x.ev)];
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
  // Abilities nobody threw carry over, even if their owner died.
  const keep = (ps: Player[], kits: Kit[], carry: Carry, used: Use) => ps.forEach((p, i) => {
    const a = ROLE_ABILITY[p.role];
    p.kept = carries(p, kits[i]) && !(used[a] && carry[a][0] === i);
  });
  keep(g.us, pd.plan.kits, pd.abil.us, pd.thrown.us);
  keep(g.them, pd.themPlan.kits, pd.abil.them, pd.thrown.them);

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
    usTactic: pd.usTactic, themTactic: pd.themTactic, usMid: pd.usMid, themMid: pd.themMid,
    aim: aimedAt(pd.usAttack ? pd.usTactic : pd.themTactic, pd.aim), home: pd.home, duel: pd.duel, thrown: pd.thrown, site: pd.site, swing: pd.swing, countered: pd.countered,
    ultsUs: pd.ultsUs, ultsThem: pd.ultsThem,
    pWin: pd.pWin, won, score: [g.score[0], g.score[1]],
    chanceBefore: pd.chanceBefore, grade: pd.grade, call, aiCall: pd.aiCall,
    usAlive: count(usAlive), themAlive: count(themAlive), planted: pd.planted,
    money, themBankAfter: bankOf(g.them), drops: pd.plan.drops, hotheads: pd.hotheads,
    events, beats: post, themTimeout,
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
    all.forEach((p) => { p.bank = 800; p.weapon = 0; p.armor = 0; p.kept = false; });
    g.usStreak = 0; g.themStreak = 0;
    g.timeouts = [2, 2];
  } else if (t >= 24) {
    // Overtime: 5,000 each, every round.
    all.forEach((p) => { p.bank = 5000; p.kept = false; });
    g.usStreak = 0; g.themStreak = 0;
    if (t === 24) g.timeouts = [1, 1];
  }
}
