// Maps, enemy teams and the tactics table.

export type Pt = [number, number];
export interface GameMap {
  id: string; name: string; blurb: string;
  floor: string; wall: string; tint: string;
  areas: [number, number, number, number][]; // walkable rooms and corridors (x, y, w, h in a 100 x 64 box); the rest is solid
  walls: [number, number, number, number][]; // cover: solid boxes inside the rooms
  callouts: [number, number, string][];
  A: Pt; B: Pt; atk: Pt; def: Pt;            // plant spots and spawns
}

export const MAPS: GameMap[] = [
  {
    // An original layout: two sites, long flanks, a courtyard mid with links to both sites.
    id: "kiln", name: "Kiln", blurb: "A brickworks. Long flanks to both sites, a courtyard mid that links to each.",
    floor: "#262b35", wall: "#3c4352", tint: "#ffb35c",
    areas: [
      [38, 1, 24, 10], [20, 2, 20, 9], [60, 2, 22, 9],         // defender spawn and its two exits
      [5, 7, 27, 20], [69, 7, 26, 21],                         // A site, B site
      [45, 9, 10, 16], [38, 23, 23, 19],                       // mid top, courtyard
      [27, 18, 16, 9], [58, 22, 14, 9],                        // A link, B connector
      [5, 25, 11, 26], [84, 27, 11, 24],                       // A long, B main
      [5, 46, 90, 9], [45, 40, 10, 8], [40, 53, 20, 10],       // attacker lobby, mid lane, attacker spawn
    ],
    walls: [[21, 24, 4, 3], [5, 10, 4, 3], [79, 24.5, 4, 3.5], [91, 9, 4, 4], [39, 37, 4, 5], [57, 37, 4, 5], [55, 23, 3, 2],
      [26, 46, 6, 1.6], [68, 46, 6, 1.6]],
    callouts: [[14, 9.5, "A Site"], [10.5, 33, "A Long"], [35, 25.8, "A Link"], [50, 40.5, "Courtyard"], [50, 13, "Mid Top"],
      [83, 10, "B Site"], [89.5, 33, "B Main"], [65, 30, "Connector"], [24, 54, "Lobby"], [76, 54, "Lobby"], [50, 3, "Def Spawn"], [50, 62, "Atk Spawn"]],
    A: [16, 18], B: [83, 18], atk: [50, 58.5], def: [50, 6],
  },
  {
    // Two long lanes and a tight mid. Mid opens into A up top, but only onto the B lane: B is the long way round.
    id: "foundry", name: "Foundry", blurb: "An old steelworks. A tight mid that opens into A; B is the long way round.",
    floor: "#262a33", wall: "#454c5a", tint: "#f5a142",
    areas: [
      [38, 1, 24, 11], [28, 2, 12, 9], [60, 2, 12, 9],         // defender spawn, two doors
      [4, 3, 26, 25], [70, 3, 26, 20],                         // A site, B site
      [45, 10, 10, 38], [28, 16.5, 19, 10],                      // mid shaft, catwalk to A
      [53, 32, 33, 9],                                         // rail: mid to the B lane
      [5, 26, 11, 22], [84, 21, 11, 27],                       // A lane, B lane
      [5, 46, 90, 9], [40, 53, 20, 10],                        // lobby, attacker spawn
    ],
    walls: [[19, 24.5, 5, 3.5], [4, 4, 4, 4], [75, 18, 4, 3], [91, 4, 4, 4], [75, 4, 4, 2], [66, 32, 5, 1.6], [26, 46, 6, 1.6], [68, 46, 6, 1.6]],
    callouts: [[13, 6, "A Site"], [10.5, 33, "A Lane"], [37, 26, "Catwalk"], [50, 33, "Shaft"], [85, 6, "B Site"],
      [89.5, 30, "B Lane"], [70, 40, "Rail"], [24, 54, "Lobby"], [76, 54, "Lobby"], [50, 3, "Def Spawn"], [50, 62, "Atk Spawn"]],
    A: [15, 13], B: [84, 13], atk: [50, 58.5], def: [50, 6.5],
  },
  {
    // A has two attacker entrances and a wide mouth to mid. B has one narrow lane and a culvert.
    id: "lagoon", name: "Lagoon", blurb: "A flooded resort. A is wide open with two ways in, B is one long corridor.",
    floor: "#1d2c33", wall: "#37505a", tint: "#4fd1c5",
    areas: [
      [40, 1, 22, 11], [32, 3, 12, 10], [60, 2, 14, 9],        // defender spawn, two exits
      [4, 3, 34, 26], [72, 2, 23, 22],                         // A site, B site
      [5, 27, 13, 20], [24, 27, 13, 20],                       // beach, pier
      [46, 10, 11, 37], [36, 15, 12, 11],                      // mid, the boardwalk into A
      [55, 14, 19, 9], [84, 22, 11, 26],                       // culvert, B corridor
      [5, 45, 90, 10], [40, 53, 22, 10],                       // lobby, attacker spawn
    ],
    walls: [[19, 4, 5, 3], [20, 25, 3, 4], [4, 10, 3, 4], [76, 3, 4, 3], [91, 4, 4, 4], [76, 21, 4, 3], [55, 26, 2, 3], [72, 45, 5, 1.8]],
    callouts: [[11, 6.5, "A Site"], [11.5, 36, "Beach"], [30.5, 36, "Pier"], [42, 17, "Boardwalk"], [51, 32, "Mid"],
      [85, 5, "B Site"], [89.5, 33, "Corridor"], [64, 22, "Culvert"], [21, 54, "Lobby"], [78, 54, "Lobby"], [51, 3, "Def Spawn"], [51, 62, "Atk Spawn"]],
    A: [14, 18], B: [84, 13], atk: [51, 58.5], def: [51, 6.5],
  },
  {
    // Both sites open straight off defender spawn, so rotations are quick. Mid never reaches spawn: only two stairs up.
    id: "citadel", name: "Citadel", blurb: "A mountain fortress. Sites sit right next to defender spawn, so help comes fast.",
    floor: "#2c2633", wall: "#51455f", tint: "#c08bff",
    areas: [
      [5, 3, 90, 19],                                          // the hall: A, defender spawn, B
      [5, 20, 11, 28], [84, 20, 11, 28],                       // west ramp, east ramp
      [20, 20, 11, 20], [69, 20, 11, 20],                      // west stairs, east stairs
      [20, 30, 60, 11], [44.5, 39, 11, 9],                     // courtyard, gate
      [5, 45, 90, 10], [40, 53, 20, 10],                       // lobby, attacker spawn
    ],
    walls: [[37, 3, 4, 5], [37, 17, 4, 5], [59, 3, 4, 5], [59, 17, 4, 5], [17, 3, 4, 4], [79, 3, 4, 4], [47, 30, 6, 1.6], [26, 45, 6, 1.8], [68, 45, 6, 1.8]],
    callouts: [[27, 6, "A Site"], [73, 6, "B Site"], [10.5, 30, "W Ramp"], [89.5, 30, "E Ramp"], [25.5, 28, "Stairs"], [74.5, 28, "Stairs"],
      [50, 40, "Courtyard"], [50, 46, "Gate"], [50, 6, "Def Spawn"], [50, 62, "Atk Spawn"]],
    A: [26, 13], B: [74, 13], atk: [50, 58.5], def: [50, 12.5],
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
