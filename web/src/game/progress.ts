// What the browser remembers: circuit progress, unlocked heroes, daily results, and a map in progress.
import { HEROES, STARTERS } from "./heroes";
import { deserialize, mulberry32, serialize, type Difficulty, type Game } from "./sim";
import { CIRCUIT, MAPS, TEAMS, type Team } from "./world";

export type Mode = "circuit" | "quick" | "daily";
export interface Progress {
  stage: number;              // circuit teams beaten in a row (0..6)
  unlocked: string[];
  record: { w: number; l: number };
  titles: number;             // circuits won
  daily: Record<string, { score: [number, number]; text: string }>;
}
export interface Saved { mode: Mode; game: string; chances: (number | null)[]; date?: string }

const P = "thrifty.progress.v1", M = "thrifty.match.v1";
const store = (() => { try { return window.localStorage; } catch { return null; } })();

export function loadProgress(): Progress {
  const base: Progress = { stage: 0, unlocked: STARTERS.slice(), record: { w: 0, l: 0 }, titles: 0, daily: {} };
  try {
    const o = JSON.parse(store?.getItem(P) ?? "null");
    if (o) return { ...base, ...o, unlocked: Array.from(new Set([...STARTERS, ...(o.unlocked ?? [])])) };
  } catch { /* fresh start */ }
  return base;
}
export function saveProgress(p: Progress) { try { store?.setItem(P, JSON.stringify(p)); } catch { /* private mode */ } }
export function resetProgress() { try { store?.removeItem(P); store?.removeItem(M); } catch { /* ignore */ } }

export function saveMatch(mode: Mode, g: Game, chances: (number | null)[], date?: string) {
  try { store?.setItem(M, JSON.stringify({ mode, game: serialize(g), chances, date } satisfies Saved)); } catch { /* ignore */ }
}
export function loadMatch(): (Saved & { g: Game }) | null {
  try {
    const o = JSON.parse(store?.getItem(M) ?? "null") as Saved | null;
    if (!o) return null;
    const g = deserialize(o.game);
    if (g.over) return null;
    return { ...o, g };
  } catch { return null; }
}
export function clearMatch() { try { store?.removeItem(M); } catch { /* ignore */ } }

/** Record a finished map. Returns the hero unlocked, if any. */
export function recordResult(mode: Mode, g: Game, date?: string, shareText?: string): string | null {
  const p = loadProgress();
  const won = g.score[0] > g.score[1];
  p.record[won ? "w" : "l"]++;
  let unlocked: string | null = null;
  if (mode === "circuit" && won && g.team.id === CIRCUIT[p.stage]?.id) {
    const reward = g.team.reward;
    if (reward && !p.unlocked.includes(reward)) { p.unlocked.push(reward); unlocked = reward; }
    p.stage++;
    if (p.stage >= CIRCUIT.length) { p.titles++; }
  }
  if (mode === "daily" && date && !p.daily[date]) p.daily[date] = { score: [g.score[0], g.score[1]], text: shareText ?? "" };
  saveProgress(p);
  clearMatch();
  return unlocked;
}
export function restartCircuit() {
  const p = loadProgress();
  p.stage = 0;
  saveProgress(p);
}

// ---------- the daily map ----------

export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function dailyNumber(date: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse("2026-12-15T00:00:00Z")) / 86400000) + 1;
}
export function dailySetup(date: string) {
  let seed = 2166136261;
  for (const c of `thrifty-${date}`) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619) >>> 0;
  const r = mulberry32(seed);
  const pool = HEROES.map((x) => x.id);
  const heroes: string[] = [];
  while (heroes.length < 5) { const id = pool.splice(Math.floor(r() * pool.length), 1)[0]; heroes.push(id); }
  const base = CIRCUIT[Math.floor(r() * CIRCUIT.length)];
  const team: Team = { ...base, aim: 81, difficulty: 1 };
  return {
    seed, heroes, team,
    map: MAPS[Math.floor(r() * MAPS.length)].id,
    attackFirst: r() < 0.5,
    difficulty: 1 as Difficulty,
  };
}
export const teamById = (id: string) => TEAMS[id];
