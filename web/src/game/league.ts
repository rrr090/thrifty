// The real 2026 league: every VCT team's latest five (data/pros.json), turned into game teams.
// Names, teams, roles and stats are real. Aim comes from each player's 2026 rating. Buy habits come
// from the team's real 2026 buys where we have them. Plan habits (which site they like) are made up.
import { getJSON } from "../ui";
import type { Passive, Role } from "./heroes";
import { mulberry32 } from "./sim";
import { ATK_TACTICS, DEF_TACTICS, type Pro, type Team } from "./world";

interface RawPlayer { name: string; role: Role; trait: Passive; rating: number; acs: number; kd: number; fkpr: number; hs: number; clutch: number; clutches: number; rounds: number }
interface RawTeam { name: string; tag: string; color: string; region: string; rating: number; buyBias: number; habitsReal: boolean; players: RawPlayer[] }
export interface RawLeague { season: number; source: string; teams: RawTeam[] }

export interface League { teams: Team[]; byId: Record<string, Team>; pros: Record<string, Pro> }

/** The hero each role plays by default; duplicates on a team take the next one. */
export const ROLE_HEROES: Record<Role, string[]> = {
  Entry: ["kestrel", "ember", "sable"],
  Scout: ["pixel", "rook"],
  Smokes: ["brick", "quill"],
  Anchor: ["mako", "bastion"],
  Support: ["juno", "nyx", "tally"],
};
const ALL_HEROES = Object.values(ROLE_HEROES).flat();

export const aimFromRating = (r: number) => Math.round(Math.max(60, Math.min(100, 81 + (r - 0.99) * 110)));
export const teamId = (name: string) => name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "team";

export function assignHeroes(roles: Role[]): string[] {
  const used = new Set<string>();
  return roles.map((r) => {
    const pick = [...ROLE_HEROES[r], ...ROLE_HEROES.Support, ...ALL_HEROES].find((id) => !used.has(id))!;
    used.add(pick);
    return pick;
  });
}

const lc = (x: string) => x.charAt(0).toLowerCase() + x.slice(1);

function hash(s: string): number {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
}

export function leagueFrom(raw: RawLeague): League {
  const n = raw.teams.length;
  const ranked = raw.teams.slice().sort((a, b) => b.rating - a.rating);
  const teams = raw.teams.map((t): Team => {
    const heroes = assignHeroes(t.players.map((p) => p.role));
    const players: Pro[] = t.players.map((p, i) => ({
      name: p.name, team: t.name, role: p.role, trait: p.trait, rating: p.rating, aim: aimFromRating(p.rating), hero: heroes[i],
      stats: { acs: p.acs, kd: p.kd, fkpr: p.fkpr, hs: p.hs, clutch: p.clutch, clutches: p.clutches, rounds: p.rounds },
    }));
    // Made-up plan habits, the same every time for a team.
    const r = mulberry32(hash(t.name));
    const fa = Math.floor(r() * 4), fd = Math.floor(r() * 4);
    const atk = [1, 1, 1, 1], def = [1, 1, 1, 1];
    atk[fa] += 1 + r() * 2.5; def[fd] += 1 + r() * 2.5;
    const strength = 1 - ranked.indexOf(t) / Math.max(1, n - 1); // 1 = best team
    const adapt = Math.round((0.1 + 0.5 * strength) * 100) / 100;
    const buy = t.buyBias > 0.3 ? "Force-buy more than most teams" : t.buyBias < -0.3 ? "Save more than most teams" : "Buy about like an average team";
    const report = `${buy}${t.habitsReal ? " (from their real buys)" : ""}. Like to ${lc(ATK_TACTICS[fa])} on attack and ${lc(DEF_TACTICS[fd])} on defense${adapt >= 0.4 ? ", and they adjust to your habits fast" : ""}.`;
    return {
      id: teamId(t.name), name: t.name, tag: t.tag, color: t.color, region: t.region, players,
      difficulty: 1, buyBias: t.buyBias, habitsReal: t.habitsReal, atk, def, adapt, report, rating: t.rating,
    };
  });
  const byId = Object.fromEntries(teams.map((t) => [t.id, t]));
  const pros = Object.fromEntries(teams.flatMap((t) => t.players.map((p) => [`${t.id}/${p.name}`, p])));
  return { teams, byId, pros };
}

let cached: Promise<League> | null = null;
export const loadLeague = () => (cached ??= getJSON<RawLeague>("pros.json").then(leagueFrom));

/** Key for a pro across teams (rosters can mix after signings). */
export const proKey = (p: Pro) => `${teamId(p.team)}/${p.name}`;
