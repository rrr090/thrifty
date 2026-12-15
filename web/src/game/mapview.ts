// The top-down round view: a map, ten hero tokens, tracers, the spike and a kill feed.
import { h } from "../ui";
import { avatarSvg, ROLE_ULT } from "./roles";
import type { Game, Pending, Player } from "./sim";
import { heldWeapon, WEAPONS } from "./sim";
import { MAP, type GameMap, type Pt } from "./world";

const H = 64; // map box is 100 x 64
// On the map, sides beat team colours: you are always blue, they are always orange.
const SIDE = { us: "#2f7fd6", them: "#d9622a" };

export const WEAPON_ICON = [
  "M6 4 H20 V8 H13 L11 13 H7 L8 8 H6 Z",
  "M3 3 H24 V8 H14 L12 13 H7 L8 8 H3 Z",
  "M2 4 H30 V8 H23 V12 H19 V8 H13 L11 13 H6 L7 8 H2 Z",
  "M1 5 H37 V7.5 H31 V9.5 H21 V12.5 H17 V9.5 H11 L9 13 H4 L5 9.5 H1 Z",
  "M0 5.5 H40 V7.5 H29 V9.5 H19 L17 13 H12 L13 9.5 H0 Z M19 2 H29 V5 H19 Z",
];
export function weaponSvg(w: number, cls = "wpn"): string {
  return `<svg class="${cls}" viewBox="0 0 40 14" aria-label="${WEAPONS[w].name}" role="img"><path d="${WEAPON_ICON[w]}" fill="currentColor"/></svg>`;
}

export function mapSvg(m: GameMap, opts: { labels?: boolean } = {}): string {
  const walls = m.walls.map(([x, y, w, hh]) => `<rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="1" fill="${m.wall}"/>`).join("");
  const site = (p: Pt, n: string) => `<circle cx="${p[0]}" cy="${p[1]}" r="9" fill="${m.tint}" opacity=".10"/>
    <circle cx="${p[0]}" cy="${p[1]}" r="9" fill="none" stroke="${m.tint}" stroke-opacity=".5" stroke-width=".4" stroke-dasharray="1.5 1.2"/>
    <text x="${p[0]}" y="${p[1] + 2.6}" text-anchor="middle" font-size="7.5" font-weight="700" fill="${m.tint}" opacity=".55" font-family="Chakra Petch, sans-serif">${n}</text>`;
  const lane = (pts: Pt[]) => `<polyline points="${[m.atk, ...pts].map((p) => p.join(",")).join(" ")}" fill="none" stroke="#fff" stroke-opacity=".05" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>`;
  const grid = Array.from({ length: 9 }, (_, i) => `<line x1="${(i + 1) * 10}" y1="0" x2="${(i + 1) * 10}" y2="${H}" stroke="#fff" stroke-opacity=".025" stroke-width=".3"/>`).join("")
    + Array.from({ length: 6 }, (_, i) => `<line x1="0" y1="${(i + 1) * 10}" x2="100" y2="${(i + 1) * 10}" stroke="#fff" stroke-opacity=".025" stroke-width=".3"/>`).join("");
  const spawn = (p: Pt, c: string) => `<rect x="${p[0] - 7}" y="${p[1] - 3}" width="14" height="6" rx="2" fill="${c}" opacity=".12"/>`;
  if (m.areas) {
    // Rooms and corridors on solid ground: reads like a real tactical map.
    const areas = m.areas.map(([x, y, w, hh]) => `<rect x="${x}" y="${y}" width="${w}" height="${hh}" rx=".8" fill="${m.floor}"/>`).join("");
    const edges = m.areas.map(([x, y, w, hh]) => `<rect x="${x}" y="${y}" width="${w}" height="${hh}" rx=".8" fill="none" stroke="#5b6476" stroke-width=".9"/>`).join("");
    const callouts = (m.callouts ?? []).map(([x, y, t]) => `<text x="${x}" y="${y}" text-anchor="middle" font-size="1.9" font-weight="600" fill="#fff" opacity=".42" font-family="Inter, sans-serif" letter-spacing=".05">${t.toUpperCase()}</text>`).join("");
    const plant = (p: Pt) => `<rect x="${p[0] - 5}" y="${p[1] - 4}" width="10" height="8" rx="1" fill="${m.tint}" opacity=".13" stroke="${m.tint}" stroke-opacity=".55" stroke-width=".35" stroke-dasharray="1 .8"/>`;
    const letter = (p: Pt, n: string) => `<text x="${p[0]}" y="${p[1] + 2.4}" text-anchor="middle" font-size="7" font-weight="700" fill="${m.tint}" opacity=".5" font-family="Chakra Petch, sans-serif">${n}</text>`;
    return `<svg viewBox="0 0 100 ${H}" preserveAspectRatio="xMidYMid meet" class="map-bg" aria-hidden="true">
      <rect width="100" height="${H}" rx="3" fill="#0d1016"/>${edges}${areas}${grid}
      ${spawn(m.atk, "#e76624")}${spawn(m.def, "#338ced")}
      ${plant(m.A)}${plant(m.B)}${letter(m.A, "A")}${letter(m.B, "B")}${walls}${callouts}
    </svg>`;
  }
  return `<svg viewBox="0 0 100 ${H}" preserveAspectRatio="xMidYMid meet" class="map-bg" aria-hidden="true">
    <rect width="100" height="${H}" rx="3" fill="${m.floor}"/>${grid}
    ${lane(m.laneA)}${lane(m.laneB)}${lane(m.laneMid)}
    ${spawn(m.atk, "#e76624")}${spawn(m.def, "#338ced")}
    ${site(m.A, "A")}${site(m.B, "B")}${walls}
    ${opts.labels ? `<text x="50" y="${m.mid[1] + 1.5}" text-anchor="middle" font-size="3.2" fill="#fff" opacity=".25" font-family="Inter, sans-serif">MID</text>` : ""}
  </svg>`;
}

const SPOTS: Pt[] = [[0, 0], [3.4, 2.2], [-3.4, 2.2], [2.6, -3], [-2.6, -3]];
const around = (p: Pt, i: number, s = 1): Pt => [p[0] + SPOTS[i % 5][0] * s, p[1] + SPOTS[i % 5][1] * s];
const toward = (a: Pt, b: Pt, f: number): Pt => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];

interface Tok { el: HTMLElement; pos: Pt; alive: boolean; us: boolean; i: number }

export class Arena {
  el: HTMLElement;
  private layer: HTMLElement;
  private fx: SVGSVGElement;
  feed: HTMLElement;
  private toast: HTMLElement;
  private spikeEl: HTMLElement | null = null;
  us: Tok[]; them: Tok[];
  m: GameMap;

  constructor(private g: Game, private pd: Pending) {
    this.m = MAP[g.map];
    this.layer = h("div", { class: "tok-layer" });
    this.fx = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 ${H}" class="fx"></svg>`, "image/svg+xml").documentElement as unknown as SVGSVGElement;
    this.toast = h("div", { class: "arena-toast" });
    const board = h("div", { class: "arena-map", html: mapSvg(this.m) });
    board.append(this.fx as unknown as Node, this.layer, this.toast);
    this.feed = h("ol", { class: "killfeed", "aria-live": "polite", "aria-label": "Kill feed" });
    this.el = h("div", { class: "arena" }, board, this.feed);
    const atkSpawn = this.m.atk, defSpawn = this.m.def;
    const mk = (us: boolean) => (us ? g.us : g.them).map((p, i) => {
      const el = h("div", { class: `tok ${us ? "us" : "them"}`, title: p.name },
        h("div", { class: "tok-face", html: avatarSvg(p.role, us ? SIDE.us : SIDE.them) }),
        h("span", { class: "tok-name" }, p.name));
      const atk = us === pd.usAttack;
      const tok: Tok = { el, pos: around(atk ? atkSpawn : defSpawn, i, 1.1), alive: true, us, i };
      this.layer.append(el);
      this.place(tok, tok.pos, true);
      return tok;
    });
    this.us = mk(true);
    this.them = mk(false);
  }

  private place(t: Tok, p: Pt, instant = false) {
    t.pos = p;
    if (instant) t.el.style.transition = "none";
    t.el.style.left = `${p[0]}%`;
    t.el.style.top = `${(p[1] / H) * 100}%`;
    if (instant) { void t.el.offsetWidth; t.el.style.transition = ""; }
  }

  get attackers() { return this.pd.usAttack ? this.us : this.them; }
  get defenders() { return this.pd.usAttack ? this.them : this.us; }
  private sitePt(s: "A" | "B" = this.pd.site) { return s === "A" ? this.m.A : this.m.B; }
  private lane(s: "A" | "B") { return s === "A" ? this.m.laneA : this.m.laneB; }

  /** Everyone takes their opening spots for this round's plans. */
  setup() {
    const m = this.m, pd = this.pd;
    const atkT = pd.usAttack ? pd.usTactic : pd.themTactic;
    const defT = pd.usAttack ? pd.themTactic : pd.usTactic;
    const midDef: Pt = [m.mid[0], m.mid[1] - 6];
    const push: Pt = m.laneMid[1];
    const plans: Pt[][] = [
      [m.A, m.A, m.A, midDef, m.B], [m.B, m.B, m.B, midDef, m.A],
      [m.A, m.A, midDef, m.B, m.B], [m.A, push, push, push, m.B],
    ];
    this.defenders.forEach((t, i) => this.place(t, around(plans[defT][i], i, 1.3)));
    const s = pd.site;
    const atkPlans: Pt[][] = [
      Array(5).fill(m.laneA[1]), Array(5).fill(m.laneB[1]),
      [this.lane(s)[1], this.lane(s)[1], this.lane(s)[1], m.laneMid[1], m.laneMid[1]],
      [m.laneA[1], m.laneMid[0], m.laneMid[1], m.laneMid[1], m.laneB[1]],
    ];
    this.attackers.forEach((t, i) => this.place(t, around(atkPlans[atkT][i], i, 1.2)));
  }

  /** Attackers commit to the site entrance; defenders brace. */
  execute() {
    const s = this.pd.site;
    const atkT = this.pd.usAttack ? this.pd.usTactic : this.pd.themTactic;
    this.attackers.forEach((t, i) => {
      if (!t.alive) return;
      const viaMid = atkT === 2 && i >= 3;
      this.place(t, around(viaMid ? toward(this.m.laneMid[2], this.sitePt(s), 0.35) : this.lane(s)[2], i, 1.2));
    });
  }

  /** Everyone left alive collapses on the site. */
  collapse(f = 0.75) {
    const site = this.sitePt();
    [...this.attackers, ...this.defenders].forEach((t, i) => {
      if (!t.alive) return;
      this.place(t, around(toward(t.pos, site, f), i, 0.9));
    });
  }

  kill(usKiller: boolean, killer: number, victim: number, weapon: number) {
    const k = (usKiller ? this.us : this.them)[killer];
    const v = (usKiller ? this.them : this.us)[victim];
    if (!k || !v) return;
    // Pull the two a little closer so the fight reads.
    this.place(k, toward(k.pos, v.pos, 0.25));
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", String(k.pos[0])); line.setAttribute("y1", String(k.pos[1]));
    line.setAttribute("x2", String(v.pos[0])); line.setAttribute("y2", String(v.pos[1]));
    line.setAttribute("class", `tracer ${usKiller ? "us" : "them"}`);
    this.fx.append(line);
    setTimeout(() => line.remove(), 900);
    k.el.classList.remove("shot"); void k.el.offsetWidth; k.el.classList.add("shot");
    v.alive = false;
    v.el.classList.add("dead");
    const kp = (usKiller ? this.g.us : this.g.them)[killer], vp = (usKiller ? this.g.them : this.g.us)[victim];
    this.feed.prepend(h("li", { class: usKiller ? "us" : "them" },
      h("span", { class: "kf-face", html: this.av(kp, usKiller) }), h("b", {}, kp.name),
      h("span", { class: "kf-w", html: weaponSvg(weapon) }),
      h("span", { class: "kf-face dead", html: this.av(vp, !usKiller) }), h("span", {}, vp.name)));
  }

  private av(p: Player, us: boolean) { return avatarSvg(p.role, us ? SIDE.us : SIDE.them); }

  plant(usPlanted: boolean, by: number) {
    const site = this.sitePt();
    const t = (usPlanted ? this.us : this.them)[by];
    if (t) this.place(t, site);
    this.spikeEl?.remove();
    this.spikeEl = h("div", { class: "spike planted", style: { left: `${site[0]}%`, top: `${(site[1] / H) * 100}%` } });
    this.layer.append(this.spikeEl);
    this.say(`Spike planted on ${this.pd.site}`);
  }

  revive(us: boolean, who: number, by: number) {
    const ps = us ? this.g.us : this.g.them;
    this.say(`${ps[by].name}'s ${ROLE_ULT[ps[by].role].name}: ${ps[who].name} is back up`);
  }

  end(kind: string, usWon: boolean) {
    if (this.spikeEl) this.spikeEl.className = `spike ${kind === "boom" ? "boom" : kind === "defuse" ? "defused" : "planted"}`;
    const banner = h("div", { class: `arena-banner ${usWon ? "win" : "loss"}` },
      h("b", {}, usWon ? "Round won" : "Round lost"),
      h("span", {}, kind === "boom" ? "Spike detonated" : kind === "defuse" ? "Spike defused" : kind === "time" ? "Time ran out" : kind === "saved" ? "Guns saved" : "Team eliminated"));
    this.el.querySelector(".arena-map")!.append(banner);
  }

  say(text: string) {
    this.toast.textContent = text;
    this.toast.classList.remove("show"); void this.toast.offsetWidth; this.toast.classList.add("show");
  }

  /** Small loadout row (gun icons) under the map. */
  static loadouts(g: Game, pd: Pending): HTMLElement {
    const row = (us: boolean) => h("div", { class: `lo-row ${us ? "us" : "them"}` },
      ...(us ? g.us : g.them).map((p, i) => {
        const kit = (us ? pd.plan : pd.themPlan).kits[i];
        const ult = (us ? pd.ultsUs : pd.ultsThem).includes(i);
        return h("div", { class: `lo${ult ? " ult" : ""}`, title: `${p.name}: ${WEAPONS[heldWeapon(p, kit)].name}${ult ? ` · ${ROLE_ULT[p.role].name}` : ""}` },
          h("span", { class: "lo-face", html: avatarSvg(p.role, us ? SIDE.us : SIDE.them) }),
          h("span", { class: "lo-name" }, p.name),
          h("span", { class: "lo-w", html: weaponSvg(heldWeapon(p, kit)) }));
      }));
    return h("div", { class: "loadouts" }, row(true), row(false));
  }
}
