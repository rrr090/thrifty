// Maps, enemy teams and the tactics table.

export type Pt = [number, number];
export interface GameMap {
  id: string; name: string; blurb: string;
  floor: string; wall: string; tint: string;
  walls: [number, number, number, number][]; // x, y, w, h in a 100 x 64 box
  A: Pt; B: Pt; mid: Pt; atk: Pt; def: Pt;
  laneA: Pt[]; laneB: Pt[]; laneMid: Pt[]; // attacker routes from spawn towards each site / mid
}

export const MAPS: GameMap[] = [
  {
    id: "foundry", name: "Foundry", blurb: "An old steelworks. Two long lanes and a tight mid.",
    floor: "#1d2129", wall: "#353b47", tint: "#f5a142",
    walls: [[30, 8, 6, 26], [64, 8, 6, 26], [38, 20, 24, 5], [8, 30, 16, 5], [76, 30, 16, 5], [30, 42, 12, 5], [58, 42, 12, 5], [44, 50, 12, 4]],
    A: [17, 15], B: [83, 15], mid: [50, 33], atk: [50, 58], def: [50, 6],
    laneA: [[30, 54], [16, 44], [14, 26]], laneB: [[70, 54], [84, 44], [86, 26]], laneMid: [[50, 46], [50, 36], [50, 29]],
  },
  {
    id: "lagoon", name: "Lagoon", blurb: "A flooded resort. A is wide open, B is a corridor.",
    floor: "#162127", wall: "#2c4048", tint: "#4fd1c5",
    walls: [[22, 26, 22, 5], [58, 6, 5, 22], [74, 26, 18, 5], [40, 38, 6, 12], [60, 38, 6, 12], [10, 44, 14, 4], [76, 44, 14, 4], [46, 16, 8, 4]],
    A: [22, 14], B: [84, 14], mid: [52, 32], atk: [50, 58], def: [44, 6],
    laneA: [[32, 54], [26, 40], [22, 24]], laneB: [[72, 54], [80, 40], [84, 24]], laneMid: [[52, 48], [53, 38], [52, 26]],
  },
  {
    id: "citadel", name: "Citadel", blurb: "A mountain fortress. Sites sit close to defender spawn.",
    floor: "#211c26", wall: "#3e3348", tint: "#c08bff",
    walls: [[26, 12, 4, 22], [70, 12, 4, 22], [34, 26, 32, 4], [12, 38, 18, 4], [70, 38, 18, 4], [44, 44, 12, 8], [18, 20, 6, 6], [76, 20, 6, 6]],
    A: [20, 12], B: [80, 12], mid: [50, 36], atk: [50, 59], def: [50, 7],
    laneA: [[34, 54], [18, 46], [16, 28]], laneB: [[66, 54], [82, 46], [84, 28]], laneMid: [[40, 46], [50, 38], [50, 30]],
  },
];
export const MAP: Record<string, GameMap> = Object.fromEntries(MAPS.map((m) => [m.id, m]));

// ---------- tactics ----------

export const ATK_TACTICS = ["Hit A", "Hit B", "Split", "Slow default"];
export const DEF_TACTICS = ["Stack A", "Stack B", "Spread out", "Push mid"];
export const ATK_ABOUT = [
  "All five go A fast.",
  "All five go B fast.",
  "Three through a lane, two through mid, meet on site.",
  "Take your time, find the weak spot, hit late.",
];
export const DEF_ABOUT = [
  "Three on A, one mid, one B.",
  "Three on B, one mid, one A.",
  "Two A, one mid, two B. Safe against anything, best against nothing.",
  "Three push into mid early to catch a slow team.",
];
/** Attackers' edge (log-odds) for each attack plan against each defense setup. */
export const SWING: number[][] = [
  [-0.45, 0.45, 0.1, -0.05],
  [0.45, -0.45, 0.1, -0.05],
  [0.15, 0.15, -0.2, -0.25],
  [-0.1, -0.1, 0.05, 0.3],
];

// ---------- teams ----------

import { HERO, STARTERS, type Passive, type Role } from "./heroes";

/** A player on a squad: a real pro (or a scrim stand-in), the hero they play, and a trait from their stats. */
export interface Pro {
  name: string; team: string; role: Role; trait: Passive; rating: number; aim: number; hero: string;
  stats?: { acs: number; kd: number; fkpr: number; hs: number; clutch: number; clutches: number; rounds: number };
}

export interface Team {
  id: string; name: string; tag: string; color: string; region: string;
  players: Pro[];
  difficulty: 0 | 1 | 2;
  buyBias: number;              // >0 forces more than the solver, <0 saves more
  habitsReal: boolean;          // buyBias comes from the team's real 2026 buys
  atk: number[]; def: number[]; // how often they run each plan (made up for the game)
  adapt: number;                // chance they counter your most common plan
  report: string;               // scouting report
  rating: number;               // average 2026 rating
}

export const SCRIMS: Team = {
  id: "scrims", name: "Scrim Partners", tag: "SCR", color: "#9aa3b5", region: "",
  players: STARTERS.slice(0, 5).map((id) => ({ name: HERO[id].name, team: "Scrim Partners", role: HERO[id].role, trait: HERO[id].passive, rating: 1, aim: HERO[id].aim, hero: id })),
  difficulty: 1, buyBias: 0, habitsReal: false, atk: [1, 1, 1, 1], def: [1, 1, 1, 1], adapt: 0.25,
  report: "No habits worth writing down. Buys like the solver.", rating: 1,
};
