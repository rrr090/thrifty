// The round on the map, beat by beat. The rules decide who wins and who is left standing; this
// decides how it happens in space. First the opening: defenders take their setup, attackers move up,
// maybe a first duel. Then, after both captains' calls, attackers go for the site, defenders hold or
// rotate along real corridors and react once the hit shows. A kill needs the two players to be in the
// same zone or neighbouring ones, and the spike goes down only where an attacker stands on site.
import { defenderAt, reaction, showSpots, type Lean, type Site, type Thrown } from "./mid";
import { hops, near, path, type Nav } from "./nav";
import type { Ev } from "./sim";

export interface Beat { us: string[]; them: string[]; ev: Ev[] }
export interface Choreo {
  us: string[]; them: string[];
  usAlive: boolean[]; themAlive: boolean[];
  usAttack: boolean; site: Site;
  routes: { us: string[][]; them: string[][] };
  lean: Lean; from: string[]; knows: number; // the defenders' call, where they stood, and when they work out the real hit
  beat: number; alert: boolean; planted: boolean;
  smoke: { us: boolean; them: boolean }; // this side has a smoke in its way into the site
  waited: { us: number[]; them: number[] }; // who has already lost time to it
}

const pickW = (w: number[], u: number) => {
  const tot = w.reduce((s, x) => s + x, 0);
  let x = u * tot;
  for (let i = 0; i < w.length; i++) { if (w[i] <= 0) continue; x -= w[i]; if (x <= 0) return i; }
  return w.findIndex((v) => v > 0);
};
const FIVE = [0, 1, 2, 3, 4];

/** Everyone in their opening spots: defenders already set up, attackers behind the barrier. */
export function choreoInit(nav: Nav, usAttack: boolean, defT: number, site: Site, defJobs: number[]): Choreo {
  const atk = FIVE.map(() => nav.atk), def = FIVE.map((p) => nav.setups[defT][defJobs.indexOf(p)]);
  return {
    us: usAttack ? atk : def, them: usAttack ? def : atk,
    usAlive: FIVE.map(() => true), themAlive: FIVE.map(() => true),
    usAttack, site, routes: { us: FIVE.map(() => []), them: FIVE.map(() => []) },
    lean: "hold", from: def.slice(), knows: 0, beat: 0, alert: false, planted: false,
    smoke: { us: false, them: false }, waited: { us: [], them: [] },
  };
}

/** Before the barriers drop: defenders walk out of spawn to their setup, attackers wait. One entry per corridor. */
export function walkIn(nav: Nav, start: { us: string[]; them: string[] }, usAttack: boolean): { us: string[]; them: string[] }[] {
  const def = usAttack ? start.them : start.us;
  const atk = usAttack ? start.us : start.them;
  const routes = def.map((z) => [nav.def, ...path(nav, nav.def, z)]);
  const steps = Math.max(...routes.map((r) => r.length));
  return Array.from({ length: steps }, (_, n) => {
    const d = routes.map((r) => r[Math.min(n, r.length - 1)]);
    return usAttack ? { us: atk, them: d } : { us: d, them: atk };
  });
}

export interface Duel { us: number; them: number; usWins: boolean; pUs: number }
/** Attackers move up to where the call is made. If the teams meet on the way, there may be a first duel. */
export function choreoOpening(c: Choreo, nav: Nav, atkT: number, jobs: number[], rng: () => number, chance: number, usPow: number[], thPow: number[], usW: number[], thW: number[]): { beats: Beat[]; duel: Duel | null } {
  const atk = c.usAttack ? c.us : c.them, def = c.usAttack ? c.them : c.us;
  const spots = showSpots(nav, atkT, c.site);
  const routes = FIVE.map((p) => path(nav, nav.atk, spots[jobs.indexOf(p)]));
  const steps = Math.max(...routes.map((r) => r.length));
  const beats: Beat[] = [];
  let duel: Duel | null = null, tried = false, dead = -1;
  for (let n = 0; n < steps; n++) {
    routes.forEach((r, i) => { if (!(duel && i === dead) && r[n]) atk[i] = r[n]; });
    const ev: Ev[] = [];
    if (!tried) {
      const pairs = FIVE.flatMap((a) => FIVE.filter((d) => near(nav, atk[a], def[d])).map((d) => [a, d]));
      if (pairs.length) {
        tried = true;
        if (rng() < chance) {
          // Whoever goes first in usually takes it.
          const [a, d] = pairs[pickW(pairs.map(([x]) => (x === jobs[0] ? 5 : 1)), rng())];
          const [us, them] = c.usAttack ? [a, d] : [d, a];
          const pUs = usPow[us] / (usPow[us] + thPow[them]);
          const usWins = rng() < pUs;
          duel = { us, them, usWins, pUs };
          if (usWins) c.themAlive[them] = false; else c.usAlive[us] = false;
          if (usWins !== c.usAttack) dead = a;
          ev.push(usWins ? { t: "kill", us: true, killer: us, victim: them, weapon: usW[us] } : { t: "kill", us: false, killer: them, victim: us, weapon: thW[them] });
        }
      }
    }
    beats.push({ us: c.us.slice(), them: c.them.slice(), ev });
  }
  return { beats, duel };
}

/** Both calls are in: attackers head for `site`, defenders follow `lean` until the real hit shows. */
export function choreoCall(c: Choreo, nav: Nav, site: Site, lean: Lean, thrown: Thrown = {}) {
  const atk = c.usAttack ? c.us : c.them, alive = c.usAttack ? c.usAlive : c.themAlive;
  c.site = site; c.lean = lean;
  c.from = (c.usAttack ? c.them : c.us).slice();
  c.routes[c.usAttack ? "us" : "them"] = atk.map((z) => path(nav, z, nav.site[site]));
  const entry = Math.min(...atk.filter((_, i) => alive[i]).map((z) => Math.min(...nav.siteZone[site].map((s) => hops(nav, z, s)))));
  const slowed = thrown.def?.smoke === site;
  c.knows = lean === site ? 0 : entry + (slowed ? 1 : 0) + reaction(site, lean, thrown.def);
  c.smoke = c.usAttack ? { us: slowed, them: !!thrown.atk?.smoke } : { us: !!thrown.atk?.smoke, them: slowed };
  c.beat = 0; c.alert = lean === site;
}

export interface SegmentIn {
  usTo: boolean[]; thTo: boolean[];
  usPow: number[]; thPow: number[]; usW: number[]; thW: number[];
  plant: boolean;      // the spike must go down in this segment
  converge: boolean;   // late-round: everyone heads for the site
  wait?: "us" | "them";  // survivors of this side stay off the site until their captain decides
  flee?: "us" | "them";  // this side runs for it, and the other side hunts whoever gets caught
}

/** Play from the current state until the dead are dead (and the spike is down, if it has to be). */
export function choreoRun(c: Choreo, nav: Nav, rng: () => number, s: SegmentIn): Beat[] {
  const beats: Beat[] = [];
  const target = nav.site[c.site];
  const zone = nav.siteZone[c.site];
  const atkSide = c.usAttack ? "us" : "them";
  const pos = (side: "us" | "them") => (side === "us" ? c.us : c.them);
  const alive = (side: "us" | "them") => (side === "us" ? c.usAlive : c.themAlive);
  const to = (side: "us" | "them") => (side === "us" ? s.usTo : s.thTo);
  const pending = (side: "us" | "them") => FIVE.filter((i) => alive(side)[i] && !to(side)[i]);
  const count = (xs: boolean[]) => xs.filter(Boolean).length;
  let needPlant = s.plant && !c.planted;

  for (let guard = 0; guard < 140; guard++) {
    const pu = pending("us"), pt = pending("them");
    if (!pu.length && !pt.length && !needPlant && !(s.flee && guard < 3)) break;
    c.beat++;
    const ev: Ev[] = [];
    const busy = { us: new Set<number>(), them: new Set<number>() };

    // Spike: an attacker standing on site plants.
    if (needPlant) {
      const ap = pos(atkSide), aa = alive(atkSide);
      const on = FIVE.filter((i) => aa[i] && zone.includes(ap[i]));
      if (on.length) {
        const by = on[Math.floor(rng() * on.length)];
        ev.push({ t: "plant", us: c.usAttack, by, site: c.site });
        busy[atkSide].add(by);
        c.planted = true; needPlant = false; c.alert = true;
        ap[by] = target;
      }
    }

    // A kill, if two players who can see each other have a fight to lose.
    const canLose = (side: "us" | "them") => {
      const other = side === "us" ? "them" : "us";
      const n = count(alive(side));
      if (n === 1 && pending(other).length > 0) return false;           // the last one standing still has work to do
      if (n === 1 && needPlant && side === atkSide) return false;       // and the spike has to go down first
      return true;
    };
    const contactsOf = (side: "us" | "them", i: number) => {
      const other = side === "us" ? "them" : "us";
      return FIVE.filter((j) => alive(other)[j] && near(nav, pos(side)[i], pos(other)[j]));
    };
    const cand = { us: pu.filter((i) => contactsOf("us", i).length > 0 && canLose("us")), them: pt.filter((i) => contactsOf("them", i).length > 0 && canLose("them")) };
    const tot = cand.us.length + cand.them.length;
    if (tot && (rng() < 0.72 || c.beat > 60)) {
      const side: "us" | "them" = rng() * tot < cand.us.length ? "us" : "them";
      const other = side === "us" ? "them" : "us";
      const victim = cand[side][Math.floor(rng() * cand[side].length)];
      const ks = contactsOf(side, victim);
      const pow = other === "us" ? s.usPow : s.thPow;
      const killer = ks[pickW(ks.map((j) => pow[j]), rng())] ?? ks[0];
      alive(side)[victim] = false;
      ev.push({ t: "kill", us: other === "us", killer, victim, weapon: (other === "us" ? s.usW : s.thW)[killer] });
      busy[side].add(victim); busy[other].add(killer);
    }

    // Who heads where.
    if (c.beat > c.knows) c.alert = true;
    const late = s.converge || c.beat > 45;
    // Nobody walks straight through a smoke: it costs them a beat at the door.
    const smoked = (side: "us" | "them", i: number, next: string | undefined) => {
      if (!c.smoke[side] || !next || !zone.includes(next) || zone.includes(pos(side)[i]) || c.waited[side].includes(i)) return false;
      c.waited[side].push(i);
      return true;
    };
    for (const side of ["us", "them"] as const) {
      const isAtk = side === atkSide;
      const ps = pos(side), r = c.routes[side];
      for (let i = 0; i < 5; i++) {
        if (!alive(side)[i] || busy[side].has(i)) continue;
        if (s.flee && guard < 60) {
          const foe = side === "us" ? "them" : "us";
          if (side === s.flee) {
            // Run to the neighbouring zone furthest from anyone hunting; the ones who get caught are pinned.
            const gap = (z: string) => Math.min(9, ...FIVE.filter((j) => alive(foe)[j]).map((j) => hops(nav, z, pos(foe)[j])));
            if (to(side)[i]) ps[i] = nav.adj[ps[i]].reduce((best, z) => (gap(z) > gap(best) ? z : best), ps[i]);
          } else {
            const prey = pending(foe).map((j) => path(nav, ps[i], pos(foe)[j])).sort((a, b) => a.length - b.length)[0];
            if (prey?.length) ps[i] = prey[0];
          }
          continue;
        }
        if (side === s.wait && to(side)[i] && c.beat <= 20) {
          const next = path(nav, ps[i], target)[0];
          if (!next || zone.includes(next)) continue;
        }
        if (!isAtk && !c.alert) {
          // Following the call: hold, or go to the site it named (and drift back if nothing comes).
          const step = path(nav, ps[i], defenderAt(nav, c.from[i], c.lean, c.beat))[0];
          if (step && !smoked(side, i, step)) ps[i] = step;
          continue;
        }
        if (!r[i].length) {
          const onSite = zone.includes(ps[i]);
          if (late ? ps[i] !== target && !(onSite && rng() < 0.5) : !onSite) r[i] = path(nav, ps[i], target);
        }
        if (r[i].length && !smoked(side, i, r[i][0])) ps[i] = r[i].shift()!;
      }
    }
    beats.push({ us: c.us.slice(), them: c.them.slice(), ev });
  }
  return beats;
}
