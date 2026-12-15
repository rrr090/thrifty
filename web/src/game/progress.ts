// What the browser remembers: the Champions run, hero picks, daily results, and a map in progress.
import { assignHeroes, proKey, type League } from "./league";
import { deserialize, mulberry32, serialize, type Difficulty, type Game } from "./sim";
import { MAPS, type Pro, type Team } from "./world";

export type Mode = "circuit" | "quick" | "daily";
export interface Run {
  team: string;          // the team you captain (id)
  roster: string[];      // pro keys: your five, after signings
  opponents: string[];   // team ids, weakest first
  stage: number;         // matches won so far
  signed: string[];      // pro keys you signed along the way
}
export interface Progress {
  run: Run | null;
  heroPicks: Record<string, string>; // pro key -> hero
  record: { w: number; l: number };
  titles: string[];      // teams you won a run with
  daily: Record<string, { score: [number, number]; text: string }>;
}
export interface Saved { mode: Mode; game: string; chances: (number | null)[]; date?: string }

export const STAGES = ["Group opener", "Group decider", "Quarterfinal", "Semifinal", "Upper final", "Grand final"];
const P = "thrifty.progress.v2", M = "thrifty.match.v2";
const store = (() => { try { return window.localStorage; } catch { return null; } })();

export function loadProgress(): Progress {
  const base: Progress = { run: null, heroPicks: {}, record: { w: 0, l: 0 }, titles: [], daily: {} };
  try {
    const o = JSON.parse(store?.getItem(P) ?? "null");
    if (o) return { ...base, ...o };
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

// ---------- the Champions run ----------

/** Six opponents that get stronger, ending with the best team that isn't you. */
export function pickOpponents(league: League, teamId: string): string[] {
  const others = league.teams.filter((t) => t.id !== teamId).sort((a, b) => a.rating - b.rating);
  const at = [0.3, 0.5, 0.65, 0.8, 0.92, 1].map((f) => Math.round(f * (others.length - 1)));
  return at.map((i) => others[i].id);
}
export function startRun(league: League, teamId: string): Run {
  const p = loadProgress();
  const t = league.byId[teamId];
  p.run = { team: teamId, roster: t.players.map(proKey), opponents: pickOpponents(league, teamId), stage: 0, signed: [] };
  saveProgress(p);
  clearMatch();
  return p.run;
}
export function rosterOf(league: League, run: Run): Pro[] {
  const own = league.byId[run.team];
  return run.roster.map((k, i) => league.pros[k] ?? own.players[i]);
}
export function sign(newKey: string, dropKey: string) {
  const p = loadProgress();
  if (!p.run) return;
  const i = p.run.roster.indexOf(dropKey);
  if (i < 0 || p.run.roster.includes(newKey)) return;
  p.run.roster[i] = newKey;
  p.run.signed.push(newKey);
  saveProgress(p);
}

/** Each player on the hero you last picked for them, or their role's hero. */
export function withHeroes(players: Pro[], picks: Record<string, string> = loadProgress().heroPicks): Pro[] {
  const auto = assignHeroes(players.map((p) => p.role));
  const out = players.map((p, i) => ({ ...p, hero: picks[proKey(p)] ?? auto[i] }));
  // No two players on the same hero.
  const seen = new Set<string>();
  return out.map((p, i) => {
    if (!seen.has(p.hero)) { seen.add(p.hero); return p; }
    const free = [auto[i], ...assignHeroes(["Support", "Entry", "Scout", "Smokes", "Anchor"])].find((h) => !seen.has(h)) ?? p.hero;
    seen.add(free);
    return { ...p, hero: free };
  });
}
export function rememberHeroes(players: Pro[]) {
  const p = loadProgress();
  players.forEach((x) => { p.heroPicks[proKey(x)] = x.hero; });
  saveProgress(p);
}

/** Record a finished map. */
export function recordResult(mode: Mode, g: Game, date?: string, shareText?: string) {
  const p = loadProgress();
  const won = g.score[0] > g.score[1];
  p.record[won ? "w" : "l"]++;
  if (mode === "circuit" && won && p.run && g.team.id === p.run.opponents[p.run.stage]) {
    p.run.stage++;
    if (p.run.stage >= p.run.opponents.length) p.titles.push(p.run.team);
  }
  if (mode === "daily" && date && !p.daily[date]) p.daily[date] = { score: [g.score[0], g.score[1]], text: shareText ?? "" };
  saveProgress(p);
  clearMatch();
}

// ---------- the daily map ----------

export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function dailyNumber(date: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse("2026-12-15T00:00:00Z")) / 86400000) + 1;
}
export function dailySetup(date: string, league: League) {
  let seed = 2166136261;
  for (const c of `thrifty-${date}`) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619) >>> 0;
  const r = mulberry32(seed);
  const pool = league.teams.slice().sort((a, b) => b.rating - a.rating).slice(0, 24);
  const us = pool.splice(Math.floor(r() * pool.length), 1)[0];
  const them: Team = pool[Math.floor(r() * pool.length)];
  return {
    seed, us, team: them,
    players: withHeroes(us.players, {}),
    map: MAPS[Math.floor(r() * MAPS.length)].id,
    attackFirst: r() < 0.5,
    difficulty: 1 as Difficulty,
  };
}
