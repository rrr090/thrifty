// The real 2026 league: every VCT team's latest five (data/pros.json), turned into game teams.
// Names, teams, roles, stats and agent pools are real. Aim comes from each player's 2026 rating. Buy habits come
// from the team's real 2026 buys where we have them. Plan habits (which site they like) are made up.
import { getJSON } from "../ui";
import type { Habit } from "./mid";
import type { Passive, Role } from "./roles";
import { mulberry32 } from "./sim";
import { ATK_TACTICS, DEF_TACTICS, type Pro, type Team } from "./world";

interface RawPlayer { name: string; role: Role; trait: Passive; rating: number; acs: number; kd: number; fkpr: number; hs: number; clutch: number; clutches: number; rounds: number; agents: [string, number][] }
interface RawTeam { name: string; tag: string; color: string; region: string; rating: number; buyBias: number; habitsReal: boolean; players: RawPlayer[] }
export interface RawLeague { season: number; source: string; teams: RawTeam[] }

export interface League { teams: Team[]; byId: Record<string, Team>; pros: Record<string, Pro> }

export const aimFromRating = (r: number) => Math.round(Math.max(60, Math.min(100, 81 + (r - 0.99) * 110)));
export const teamId = (name: string) => name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "team";

const lc = (x: string) => x.charAt(0).toLowerCase() + x.slice(1);

function hash(s: string): number {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
}

export const CALL_HABIT: Record<Habit, string> = {
  stay: "stick with the first site", switch: "like to switch sites",
  toward: "rotate at the first noise", hold: "hold their spots", away: "expect a fake and leave the noise",
};
const often = (p: number) => (p >= 0.4 ? " a lot" : p >= 0.25 ? " fairly often" : ", but not often enough to count on");

export function leagueFrom(raw: RawLeague): League {
  const n = raw.teams.length;
  const ranked = raw.teams.slice().sort((a, b) => b.rating - a.rating);
  const teams = raw.teams.map((t): Team => {
    const players: Pro[] = t.players.map((p) => ({
      name: p.name, team: t.name, role: p.role, trait: p.trait, rating: p.rating, aim: aimFromRating(p.rating),
      stats: { acs: p.acs, kd: p.kd, fkpr: p.fkpr, hs: p.hs, clutch: p.clutch, clutches: p.clutches, rounds: p.rounds, agents: p.agents ?? [] },
    }));
    // Made-up plan habits, the same every time for a team.
    const r = mulberry32(hash(t.name));
    const fa = Math.floor(r() * 4), fd = Math.floor(r() * 4);
    const atk = [1, 1, 1, 1], def = [1, 1, 1, 1];
    atk[fa] += 1 + r() * 2.5; def[fd] += 1 + r() * 2.5;
    const strength = 1 - ranked.indexOf(t) / Math.max(1, n - 1); // 1 = best team
    const adapt = Math.round((0.1 + 0.5 * strength) * 100) / 100;
    // Mid-round habits: every team has one per side, and weaker teams fall into them more.
    const calls: NonNullable<Team["calls"]> = {
      atk: r() < 0.5 ? "stay" : "switch", def: (["toward", "hold", "away"] as const)[Math.floor(r() * 3)],
      often: Math.round((0.55 - 0.4 * strength) * 100) / 100,
    };
    const buy = t.buyBias > 0.3 ? "Force-buy more than most teams" : t.buyBias < -0.3 ? "Save more than most teams" : "Buy about like an average team";
    const report = `${buy}${t.habitsReal ? " (from their real buys)" : ""}. Like to ${lc(ATK_TACTICS[fa])} on attack and ${lc(DEF_TACTICS[fd])} on defense${adapt >= 0.4 ? ", and they adjust to your habits fast" : ""}. Mid-round they ${CALL_HABIT[calls.atk]} and ${CALL_HABIT[calls.def]}${often(calls.often)}.`;
    return {
      id: teamId(t.name), name: t.name, tag: t.tag, color: t.color, region: t.region, players,
      difficulty: 1, buyBias: t.buyBias, habitsReal: t.habitsReal, atk, def, adapt, calls, report, rating: t.rating,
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
