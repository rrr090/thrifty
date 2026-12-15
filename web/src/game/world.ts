// Maps, enemy teams and the tactics table.

export type Pt = [number, number];
export interface GameMap {
  id: string; name: string; blurb: string;
  floor: string; wall: string; tint: string;
  walls: [number, number, number, number][]; // x, y, w, h in a 100 x 64 box (cover, or solid blocks on open maps)
  areas?: [number, number, number, number][]; // walkable rooms and corridors; outside them is solid
  callouts?: [number, number, string][];
  A: Pt; B: Pt; mid: Pt; atk: Pt; def: Pt;
  laneA: Pt[]; laneB: Pt[]; laneMid: Pt[]; // attacker routes from spawn towards each site / mid
}

export const MAPS: GameMap[] = [
  {
    // An original layout: two sites, long flanks, a courtyard mid with links to both sites.
    id: "kiln", name: "Kiln", blurb: "A brickworks. Long flanks to both sites, a courtyard mid that links to each.",
    floor: "#262b35", wall: "#3c4352", tint: "#ffb35c",
    areas: [
      [38, 1, 24, 9], [20, 3, 20, 7], [60, 3, 22, 7],          // defender spawn and its two exits
      [5, 7, 27, 19], [69, 8, 26, 20],                         // A site, B site
      [45, 9, 10, 16], [39, 23, 22, 19],                       // mid top, courtyard
      [27, 21, 15, 6], [58, 25, 14, 6],                        // A link, B connector
      [5, 25, 9, 26], [86, 27, 9, 24],                         // A long, B main
      [5, 47, 90, 8], [45, 41, 10, 8], [40, 53, 20, 10],       // attacker lobby, mid lane, attacker spawn
    ],
    walls: [[13, 12, 4, 4], [22, 17, 5, 3], [8, 20, 3, 4], [78, 12, 4, 5], [87, 20, 4, 3], [72, 22, 3, 3],
      [48, 30, 4, 4], [42, 36, 3, 3], [56, 26, 3, 3], [27, 49, 6, 3], [67, 49, 6, 3], [8, 36, 3, 4], [89, 38, 3, 4]],
    callouts: [[18, 9.5, "A Site"], [9.5, 32, "A Long"], [34, 24.5, "A Link"], [50, 40, "Courtyard"], [50, 13, "Mid Top"],
      [82, 10.5, "B Site"], [90.5, 34, "B Main"], [65, 28.5, "Connector"], [25, 52, "Lobby"], [75, 52, "Lobby"], [50, 6, "Def Spawn"], [50, 61, "Atk Spawn"]],
    A: [18, 16], B: [83, 18], mid: [50, 32], atk: [50, 58], def: [50, 5],
    laneA: [[28, 51], [10, 42], [10, 28]], laneB: [[72, 51], [90, 42], [90, 30]], laneMid: [[50, 46], [50, 37], [50, 27]],
  },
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

import type { Passive, Role } from "./roles";

/** A player on a squad: a real pro (or a scrim stand-in), their role, and a trait from their stats. */
export interface Pro {
  name: string; team: string; role: Role; trait: Passive; rating: number; aim: number;
  stats?: { acs: number; kd: number; fkpr: number; hs: number; clutch: number; clutches: number; rounds: number; agents: [string, number][] };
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
  players: ([["Scrim 1", "Duelist", "hothead", 86], ["Scrim 2", "Duelist", "entry", 84], ["Scrim 3", "Initiator", "intel", 78],
    ["Scrim 4", "Controller", "smoke", 76], ["Scrim 5", "Sentinel", "clutch", 81]] as [string, Role, Passive, number][])
    .map(([name, role, trait, aim]) => ({ name, team: "Scrim Partners", role, trait, rating: 1, aim })),
  difficulty: 1, buyBias: 0, habitsReal: false, atk: [1, 1, 1, 1], def: [1, 1, 1, 1], adapt: 0.25,
  report: "No habits worth writing down. Buys like the solver.", rating: 1,
};
