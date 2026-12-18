// Who does what. A plan has five slots on the map; the captain decides which player takes which.
// First in takes the opening duel, last man is the likeliest to walk away with their gun, and on
// defense it matters who is left alone on a site.
import { showSpots, type Site } from "./mid";
import type { Nav } from "./nav";
import type { Passive, Role } from "./roles";
import type { GameMap } from "./world";

export interface Slot { zone: string; job: string; about: string; first: boolean; last: boolean; solo: boolean }

const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** What people call a zone: the nearest callout, with the side when a name is used twice. */
export function zoneName(m: GameMap, nav: Nav, zone: string): string {
  const p = nav.nodes[zone];
  const c = m.callouts.slice().sort((a, b) => dist(a as unknown as number[], p) - dist(b as unknown as number[], p))[0];
  return m.callouts.filter((x) => x[2] === c[2]).length > 1 ? `${c[2]} (${c[0] < 50 ? "A" : "B"} side)` : c[2];
}

/** The five slots of a plan. */
export function slotsOf(nav: Nav, attack: boolean, tactic: number, aim: Site): Slot[] {
  if (attack) return showSpots(nav, tactic, aim).map((zone, i) => ({
    zone, first: i === 0, last: i === 4, solo: false,
    job: i === 0 ? "First in" : i === 4 ? "Last man" : "Support",
    about: i === 0 ? "Takes the opening duel. Gets kills, dies a lot." : i === 4 ? "Stays back. Most likely to live and keep their gun." : "Follows and trades.",
  }));
  const spots = nav.setups[tactic];
  const on = (s: Site) => spots.filter((z) => nav.siteZone[s].includes(z)).length;
  return spots.map((zone) => {
    const site = (["A", "B"] as Site[]).find((s) => nav.siteZone[s].includes(zone));
    const solo = !!site && on(site) === 1;
    return {
      zone, first: false, last: false, solo,
      job: solo ? `Alone on ${site}` : site ? `${site} site` : "Roamer",
      about: solo ? "Has to slow a hit down on their own. Site Anchors are best at it." : site ? "Holds the site with company." : "In between, first to meet anyone coming through.",
    };
  });
}

export interface Person { role: Role; passive: Passive; power: number; weapon: number }
/** A sensible default: order[slot] = player. */
export function autoJobs(slots: Slot[], ps: Person[]): number[] {
  const mean = ps.reduce((s, p) => s + p.power, 0) / ps.length || 1;
  const fit = (s: Slot, p: Person) => {
    const q = p.power / mean;
    if (s.first) return 3 + q + (p.passive === "entry" ? 0.6 : 0) + (p.passive === "hothead" ? 0.3 : 0) + (p.role === "Duelist" ? 0.3 : 0) - (p.weapon === 4 ? 1 : 0);
    if (s.last) return 2 + (p.weapon === 4 ? 1 : 0) + (p.passive === "clutch" ? 0.4 : 0) + (p.role === "Controller" ? 0.2 : 0);
    if (s.solo) return 2.5 + q + (p.passive === "anchor" ? 0.8 : 0) + (p.role === "Sentinel" ? 0.3 : 0);
    if (s.job === "Roamer") return 1 + (p.role === "Initiator" || p.role === "Duelist" ? 0.4 : 0) + (p.passive === "sniper" || p.weapon === 4 ? 0.3 : 0);
    return 0;
  };
  const order = new Array<number>(slots.length).fill(-1);
  const free = new Set(ps.keys());
  // Fill the slots that care most about who takes them first.
  const rank = (s: Slot) => (s.first ? 0 : s.solo ? 1 : s.last ? 2 : s.job === "Roamer" ? 3 : 4);
  for (const i of [...slots.keys()].sort((a, b) => rank(slots[a]) - rank(slots[b]) || a - b)) {
    const best = [...free].sort((a, b) => fit(slots[i], ps[b]) - fit(slots[i], ps[a]) || a - b)[0];
    order[i] = best; free.delete(best);
  }
  return order;
}
export const validJobs = (o: number[] | undefined): o is number[] => !!o && o.length === 5 && [0, 1, 2, 3, 4].every((i) => o.includes(i));
