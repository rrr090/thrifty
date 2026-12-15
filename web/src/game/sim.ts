// Captain mode: one full map where you call every buy for a five-player squad.
// Both squads play by the same per-player rules (kits, drops, kept guns and shields,
// income, loss bonus, survivor rule, 9k cap), so the only edge is the calls. Round
// odds come from the solver's round model and outcomes from real pro rounds
// (model.json); the enemy captain buys from the solved game's equilibrium mix.
// Pure logic, no DOM: tests/sim.test.ts plays thousands of maps with it.

import { Engine, type Advice, type Situation } from "../engine";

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

export type Trait = "hothead" | "clutch" | "sniper" | null;
export const TRAITS: Record<Exclude<Trait, null>, { label: string; about: string }> = {
  hothead: { label: "Hothead", about: "Hates saving. If you call a save or an eco and they can pay for an SMG themselves, they might buy one anyway." },
  clutch: { label: "Clutch", about: "Raises your odds when you call a retake while they're still alive." },
  sniper: { label: "Sniper", about: "Gets more out of a sniper than anyone else. On a full buy call they take one if the team can afford it." },
};

export interface Player { name: string; aim: number; trait: Trait; bank: number; weapon: number; armor: number; kills: number }
export type Difficulty = 0 | 1 | 2;
export const DIFFICULTY = ["Easy", "Normal", "Hard"];
const ENEMY_DELTA = [-0.16, 0, 0.16];

export interface Game {
  seed: number;
  rng: () => number;
  difficulty: Difficulty;
  usFirstAttack: boolean;
  us: Player[];
  them: Player[];
  usStreak: number;   // our losses in a row
  themStreak: number;
  score: [number, number];
  round: number;      // the round about to be played, from 1
  analyst: number;    // analyst calls left
  log: RoundLog[];
  over: boolean;
}

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ROSTER: [string, number, Trait][] = [
  ["Kestrel", 86, "hothead"],
  ["Juno", 81, "clutch"],
  ["Mako", 84, "sniper"],
  ["Brick", 76, null],
  ["Pixel", 78, null],
];
const fresh = (name: string, aim: number, trait: Trait): Player => ({ name, aim, trait, bank: 800, weapon: 0, armor: 0, kills: 0 });

export function newGame(opts: { difficulty?: Difficulty; attackFirst?: boolean; seed?: number } = {}): Game {
  const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rng = mulberry32(seed);
  return {
    seed, rng,
    difficulty: opts.difficulty ?? 1,
    usFirstAttack: opts.attackFirst ?? rng() < 0.5,
    us: ROSTER.map(([n, a, t]) => fresh(n, a, t)),
    them: [1, 2, 3, 4, 5].map((i) => fresh(`Enemy ${i}`, 81, null)),
    usStreak: 0, themStreak: 0,
    score: [0, 0],
    round: 1,
    analyst: 3,
    log: [],
    over: false,
  };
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

/** How much a player's loadout is worth in a fight, relative to its price. */
export function playerMult(p: Player, k: Kit): number {
  let m = 1 + (p.aim - 81) / 120;
  if (p.trait === "sniper" && heldWeapon(p, k) === 4) m += 0.1;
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
  const want = players.map((p) => (call === 3 && p.trait === "sniper" ? 4 : call));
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
  themMix: number[] | null; // how the enemy captain will pick
  read: { lo: number; hi: number; guns: number; shields: number; streak: number };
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
  // The enemy's bank is never shown exactly: you get the kind of estimate an in-game leader would make.
  const est = bankOf(g.them) + (g.rng() + g.rng() + g.rng() - 1.5) * 1400;
  const mid = Math.max(0, Math.round(est / 500) * 500);
  return {
    phase: ph, adv, chance,
    usMix: adv ? (usA ? adv.x : adv.y) : null,
    usL: adv ? (usA ? adv.LA : adv.LB) : null,
    themMix: adv ? (usA ? adv.y : adv.x) : null,
    read: {
      lo: Math.max(0, mid - 1500), hi: mid + 1500,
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

// ---------- playing a round ----------

export interface Call { alive: number; vs: number; r: number; usAttack: boolean; planted: boolean; clutch: boolean }
export interface AiCall { alive: number; vs: number; r: number; tried: boolean; won: boolean }
export interface Pending {
  round: number; usAttack: boolean; phase: Phase;
  plan: Plan; hotheads: number[];
  themCall: number; themPlan: Plan;
  pWin: number; chanceBefore: number | null; grade: ReturnType<typeof grade>;
  won: boolean; usAlive: boolean[]; themAlive: boolean[]; planted: boolean;
  rhoUs: number; rhoThem: number;
  aiCall: AiCall | null;
  call: Call | null;
}
export interface Money { name: string; before: number; spent: number; after: number; why: string; alive: boolean; kills: number; weapon: number; armor: number }
export interface RoundLog {
  round: number; usAttack: boolean; phase: Phase;
  usBuy: string; usL: number; themBuy: string; themL: number;
  pWin: number; won: boolean; score: [number, number];
  chanceBefore: number | null; grade: ReturnType<typeof grade>;
  call: null | "retake-won" | "retake-lost" | "saved";
  aiCall: AiCall | null;
  usAlive: number; themAlive: number; planted: boolean;
  money: Money[]; themBankAfter: number; drops: Drop[]; hotheads: number[];
}

const sround = (x: number, rng: () => number) => Math.floor(x) + (rng() < x - Math.floor(x) ? 1 : 0);
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const count = (xs: boolean[]) => xs.filter(Boolean).length;

export function retakeChance(alive: number, vs: number, clutch: boolean): number {
  if (vs <= 0) return 1;
  return clamp(0.5 * alive / (alive + vs) * (clutch ? 1.4 : 1), 0.04, 0.6);
}
export const AI_RETAKE = 0.22; // the enemy goes for it at this chance or better
export const teamBuyName = (i: number) => ["Save", "Light buy", "Force buy", "Full buy"][i];

function sample(mix: number[], u: number) {
  let j = 0;
  while (j < mix.length - 1 && u >= mix[j]) { u -= mix[j]; j++; }
  return j;
}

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

/** Lock in the buy and play the round up to the late call (if there is one). */
export function startRound(g: Game, engine: Engine, b: Briefing, kitsIn: Kit[]): Pending {
  const rng = g.rng;
  const usAttack = usAttacking(g);
  const ph = phase(g);
  const kits = kitsIn.slice();
  // Hotheads may ignore a save call when their own money pays for an SMG.
  const hotheads: number[] = [];
  if (ph === "normal") {
    g.us.forEach((p, i) => {
      if (p.trait !== "hothead" || heldWeapon(p, kits[i]) >= 2) return;
      const trial = kits.slice(); trial[i] = KITS[2];
      const pl = makePlan(g.us, trial);
      if (pl.ok && pl.drops.every((d) => d.to !== i) && rng() < 0.45) { kits[i] = KITS[2]; hotheads.push(i); }
    });
  }
  const plan = makePlan(g.us, kits);
  if (!plan.ok) throw new Error(plan.why);

  // Enemy captain: the solved game's mix in regulation, full buy in overtime.
  const themCall = ph === "normal" ? sample(b.themMix!, rng()) : 3;
  const themPlan = makePlan(g.them, callKits(g.them, themCall, ph));

  const dE = ENEMY_DELTA[g.difficulty];
  let pWin: number;
  if (ph === "pistol") {
    // The round model doesn't cover pistol rounds; the solver uses the measured attack win rate there, and so do we.
    const pa = engine.m.pistol.p_att;
    const base = Math.log(usAttack ? pa / (1 - pa) : (1 - pa) / pa);
    pWin = 1 / (1 + Math.exp(-(base + 3 * Math.log(plan.eff / themPlan.eff) - dE)));
  } else {
    pWin = usAttack ? engine.pAttack(plan.eff, themPlan.eff, -dE) : 1 - engine.pAttack(themPlan.eff, plan.eff, dE);
  }
  const won = rng() < pWin;

  // How it went: a real pro round with the same kind of buys on both sides.
  const m = engine.m;
  const wAtt = won === usAttack ? 1 : 0;
  const [Lw, Ll] = won ? [plan.L, themPlan.L] : [themPlan.L, plan.L];
  const pool = ph === "pistol" ? m.pistol_scen[wAtt] : m.scen[wAtt][engine.tier(Lw)][engine.tier(Ll)];
  const sc = pool[Math.floor(rng() * pool.length)];
  const winAlive = clamp(5 - sround(sc[1], rng), 1, 5);
  const loseAlive = clamp(sround(sc[3], rng), 0, 4);
  const planted = rng() < sc[2];
  const usAlive = pickAlive(g.us, plan, won ? winAlive : loseAlive, rng);
  const themAlive = pickAlive(g.them, themPlan, won ? loseAlive : winAlive, rng);

  const pd: Pending = {
    round: g.round, usAttack, phase: ph, plan, hotheads, themCall, themPlan,
    pWin, chanceBefore: b.chance, grade: ph === "normal" ? grade(b, g.usFirstAttack, plan.L) : null,
    won, usAlive, themAlive, planted,
    rhoUs: won ? sc[4] : sc[5], rhoThem: won ? sc[5] : sc[4],
    aiCall: null, call: null,
  };
  const nu = count(usAlive), nt = count(themAlive);
  if (won && nt > 0) {
    // The enemy's own late call.
    const r = retakeChance(nt, nu, false);
    const tried = r >= AI_RETAKE;
    const ok = tried && rng() < r;
    pd.aiCall = { alive: nt, vs: nu, r, tried, won: ok };
    if (ok) { pd.won = false; pd.usAlive = usAlive.map(() => false); pd.themAlive = trim(themAlive, 1 + Math.floor(rng() * nt)); }
    else if (tried) pd.themAlive = themAlive.map(() => false);
  } else if (!won && nu > 0) {
    const clutch = g.us.some((p, i) => usAlive[i] && p.trait === "clutch");
    pd.call = { alive: nu, vs: nt, r: retakeChance(nu, nt, clutch), usAttack, planted, clutch };
  }
  return pd;
}

/** Money and kept gear for one side after the round. */
function settle(players: Player[], plan: Plan, won: boolean, alive: boolean[], kills: number[], streakBefore: number,
  plant: boolean, budgetRho: number, flipped: boolean): Money[] {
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
    after += kills[i] * RULES.kill + (plant ? RULES.plant : 0);
    return { name: p.name, before: p.bank, spent: plan.pay[i], after: Math.min(after, CAP), why, alive: alive[i], kills: kills[i], weapon: nextWeapon[i], armor: nextArmor[i] };
  });
}

/** Share `n` kills out by gun and aim (players who lived got a few more). */
function shareKills(players: Player[], plan: Plan, alive: boolean[], n: number, rng: () => number): number[] {
  const w = players.map((p, i) => kitValue(p, plan.kits[i]) * playerMult(p, plan.kits[i]) * (alive[i] ? 1.5 : 1) + 300);
  const kills = new Array(players.length).fill(0);
  for (let k = 0; k < n; k++) kills[sample(w.map((x) => x / w.reduce((s, y) => s + y, 0)), rng())]++;
  return kills;
}

/** Settle the round: the late call (if any), kills, money, guns kept. */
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

  const usKills = shareKills(g.us, pd.plan, usAlive, 5 - count(themAlive), rng);
  const themKills = shareKills(g.them, pd.themPlan, themAlive, 5 - count(usAlive), rng);
  const money = settle(g.us, pd.plan, won, usAlive, usKills, g.usStreak, pd.planted && pd.usAttack, pd.rhoUs, flipped);
  const tMoney = settle(g.them, pd.themPlan, !won, themAlive, themKills, g.themStreak, pd.planted && !pd.usAttack, pd.rhoThem, flipped);
  const apply = (ps: Player[], ms: Money[]) => ps.forEach((p, i) => {
    p.bank = ms[i].after; p.weapon = ms[i].weapon; p.armor = ms[i].armor; p.kills += ms[i].kills;
  });
  apply(g.us, money);
  apply(g.them, tMoney);

  if (won) { g.score[0]++; g.usStreak = 0; g.themStreak++; }
  else { g.score[1]++; g.themStreak = 0; g.usStreak++; }

  const log: RoundLog = {
    round: pd.round, usAttack: pd.usAttack, phase: pd.phase,
    usBuy: pd.phase === "pistol" ? "Pistols" : pd.grade ? teamBuyName(pd.grade.buy) : "Full buy",
    usL: pd.plan.L, themBuy: pd.phase === "pistol" ? "Pistols" : teamBuyName(pd.themCall), themL: pd.themPlan.L,
    pWin: pd.pWin, won, score: [g.score[0], g.score[1]],
    chanceBefore: pd.chanceBefore, grade: pd.grade, call, aiCall: pd.aiCall,
    usAlive: count(usAlive), themAlive: count(themAlive), planted: pd.planted,
    money, themBankAfter: bankOf(g.them), drops: pd.plan.drops, hotheads: pd.hotheads,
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
    // Half time: everything resets, sides swap.
    all.forEach((p) => { p.bank = 800; p.weapon = 0; p.armor = 0; });
    g.usStreak = 0; g.themStreak = 0;
  } else if (t >= 24) {
    // Overtime: 5,000 each, every round.
    all.forEach((p) => { p.bank = 5000; });
    g.usStreak = 0; g.themStreak = 0;
  }
}
