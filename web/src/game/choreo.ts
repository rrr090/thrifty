// The round on the map, beat by beat. The round model decides who wins and who is left standing;
// this decides how it happens in space: attackers walk their route, defenders hold their setup and
// rotate along real corridors once the hit shows, and a kill needs the two players to be in the
// same zone or neighbouring ones. The spike goes down only where an attacker stands on site.
import { hops, near, path, type Nav } from "./nav";
import type { Ev } from "./sim";

export interface Beat { us: string[]; them: string[]; ev: Ev[] }
export interface Choreo {
  us: string[]; them: string[];
  usAlive: boolean[]; themAlive: boolean[];
  usAttack: boolean; site: "A" | "B"; atkT: number;
  routes: { us: string[][]; them: string[][] };
  beat: number; alert: boolean; planted: boolean; slowHeld: boolean;
}

const pickW = (w: number[], u: number) => {
  const tot = w.reduce((s, x) => s + x, 0);
  let x = u * tot;
  for (let i = 0; i < w.length; i++) { if (w[i] <= 0) continue; x -= w[i]; if (x <= 0) return i; }
  return w.findIndex((v) => v > 0);
};

export function choreoInit(nav: Nav, usAttack: boolean, atkT: number, defT: number, site: "A" | "B"): Choreo {
  const target = nav.site[site];
  const laneOf = (s: "A" | "B") => nav.via[s];
  const atkRoutes = [0, 1, 2, 3, 4].map((i) => {
    if (atkT === 3) return path(nav, nav.atk, nav.slow[i]); // spread out, collapse later
    const via = atkT === 0 ? nav.via.A : atkT === 1 ? nav.via.B : i < 3 ? laneOf(site) : nav.mid[site];
    return [...path(nav, nav.atk, via), ...path(nav, via, target)];
  });
  const defSpots = nav.setups[defT];
  const atkPos = [0, 1, 2, 3, 4].map(() => nav.atk);
  const defPos = defSpots.slice();
  const none = [[], [], [], [], []] as string[][];
  return {
    us: usAttack ? atkPos : defPos, them: usAttack ? defPos.slice() : atkPos.slice(),
    usAlive: [true, true, true, true, true], themAlive: [true, true, true, true, true],
    usAttack, site, atkT,
    routes: { us: usAttack ? atkRoutes : none.map(() => []), them: usAttack ? none.map(() => []) : atkRoutes },
    beat: 0, alert: false, planted: false, slowHeld: atkT === 3,
  };
}

export interface SegmentIn {
  usTo: boolean[]; thTo: boolean[];
  usPow: number[]; thPow: number[]; usW: number[]; thW: number[];
  plant: boolean;      // the spike must go down in this segment
  converge: boolean;   // late-round: everyone heads for the site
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

/** Play from the current state until the dead are dead (and the spike is down, if it has to be). */
export function choreoRun(c: Choreo, nav: Nav, rng: () => number, s: SegmentIn): Beat[] {
  const beats: Beat[] = [];
  const target = nav.site[c.site];
  const zone = nav.siteZone[c.site];
  const atkSide = c.usAttack ? "us" : "them";
  const pos = (side: "us" | "them") => (side === "us" ? c.us : c.them);
  const alive = (side: "us" | "them") => (side === "us" ? c.usAlive : c.themAlive);
  const to = (side: "us" | "them") => (side === "us" ? s.usTo : s.thTo);
  const pending = (side: "us" | "them") => [0, 1, 2, 3, 4].filter((i) => alive(side)[i] && !to(side)[i]);
  const count = (xs: boolean[]) => xs.filter(Boolean).length;
  let needPlant = s.plant && !c.planted;

  for (let guard = 0; guard < 140; guard++) {
    const pu = pending("us"), pt = pending("them");
    if (!pu.length && !pt.length && !needPlant) break;
    c.beat++;
    const ev: Ev[] = [];
    const busy = { us: new Set<number>(), them: new Set<number>() };

    // Spike: an attacker standing on site plants.
    if (needPlant) {
      const ap = pos(atkSide), aa = alive(atkSide);
      const on = [0, 1, 2, 3, 4].filter((i) => aa[i] && zone.includes(ap[i]));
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
      return [0, 1, 2, 3, 4].filter((j) => alive(other)[j] && near(nav, pos(side)[i], pos(other)[j]));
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
      c.alert = true;
    }

    // Who heads where.
    const ap = pos(atkSide);
    if (!c.alert && [0, 1, 2, 3, 4].some((i) => alive(atkSide)[i] && hops(nav, ap[i], target) <= 2)) c.alert = true;
    if (c.beat >= 9) c.alert = true;
    if (c.slowHeld && (c.alert || c.beat >= 6)) {
      c.slowHeld = false;
      ap.forEach((p, i) => { c.routes[atkSide][i] = path(nav, p, target); });
    }
    for (const side of ["us", "them"] as const) {
      const isAtk = side === atkSide;
      const ps = pos(side), r = c.routes[side];
      for (let i = 0; i < 5; i++) {
        if (!alive(side)[i] || busy[side].has(i)) continue;
        if (!r[i].length) {
          const onSite = zone.includes(ps[i]);
          if ((s.converge || c.beat > 45) && ps[i] !== target && !(onSite && rng() < 0.5)) r[i] = path(nav, ps[i], target);
          else if (isAtk && !c.slowHeld && !onSite) r[i] = path(nav, ps[i], target);
          else if (!isAtk && c.alert && !onSite) r[i] = path(nav, ps[i], target);
        }
        if (r[i].length) ps[i] = r[i].shift()!;
      }
    }

    beats.push({ us: c.us.slice(), them: c.them.slice(), ev });
  }
  return beats;
}
