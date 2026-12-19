// The top-down round view: a map, ten player tokens, tracers, the spike and a kill feed.
import { h } from "../ui";
import { avatarSvg, ROLE_ULT } from "./roles";
import type { Game, Opening, Player } from "./sim";
import { heldWeapon, WEAPONS } from "./sim";
import type { Site, Use } from "./mid";
import { navOf, path, spot, type Nav } from "./nav";
import { MAP, type GameMap, type Pt } from "./world";

const H = 64; // map box is 100 x 64
// On the map, sides beat team colours: you are always blue, they are always red.
const SIDE = { us: "#1556c8", them: "#d22f27" };

// Side-on silhouettes in a 120 x 40 box, barrel to the right. Generic guns, drawn for this game.
export const WEAPON_ICON = [
  "M30 11 H82 V20 H60 L57 23 H49 L44 36 H31 L36 20 H30 Z",
  "M24 9 H92 V20 H64 V22 C64 26 61 28 57 28 H50 L46 38 H31 L37 21 H24 Z M54 21 V24.500 H57 C59 24.500 60 23.500 60 21 Z",
  "M8 11 H22 V8 H76 V12 H98 V17 H76 V21 H70 L72 38 H60 L57 22 H50 L46 33 H36 L39 21 H22 L10 27 H8 Z",
  "M2 12 H22 L30 9 H42 V6 H62 V9 H88 V11.500 H118 V15.500 H88 V19 H67 C68 26 71 31 75 35 L65 39 C60 33 57 26 56 19.500 H50 L45 32 H35 L39 20 H28 L6 28 H2 Z",
  "M2 15 H24 L32 12 H46 V9.500 H40 V4 H72 V9.500 H66 V12 H84 V13.500 H119 V17 H84 V20 H62 V27 H52 V20 H48 L43 33 H33 L37 21 H28 L8 29 H2 Z",
];
export function weaponSvg(w: number, cls = "wpn"): string {
  return `<svg class="${cls}" viewBox="0 0 120 40" aria-label="${WEAPONS[w].name}" role="img"><path d="${WEAPON_ICON[w]}" fill="currentColor" fill-rule="evenodd"/></svg>`;
}

let uid = 0;
/** The map as a printed floor plan: hatched walls, pale floors, shelves for cover. */
export function mapSvg(m: GameMap): string {
  const INK = "#14211b", id = `hatch${uid++}`;
  const r = ([x, y, w, hh]: [number, number, number, number], a: string) => `<rect x="${x}" y="${y}" width="${w}" height="${hh}" ${a}/>`;
  const edges = m.areas.map((a) => r(a, `rx=".4" fill="none" stroke="${INK}" stroke-width="1.100"`)).join("");
  const areas = m.areas.map((a) => r(a, `rx=".4" fill="${m.floor}"`)).join("");
  const walls = m.walls.map((a) => r(a, `rx=".2" fill="${m.wall}" stroke="${INK}" stroke-width=".28"`)
    + (a[2] >= a[3] ? `<path d="M${a[0]} ${a[1] + a[3] / 2} h${a[2]}" stroke="${INK}" stroke-width=".18"/>` : `<path d="M${a[0] + a[2] / 2} ${a[1]} v${a[3]}" stroke="${INK}" stroke-width=".18"/>`)).join("");
  const tiles = `<path d="${Array.from({ length: 19 }, (_, i) => `M${(i + 1) * 5} 0V${H}`).join("")}${Array.from({ length: 12 }, (_, i) => `M0 ${(i + 1) * 5}H100`).join("")}" stroke="${INK}" stroke-opacity=".06" stroke-width=".2"/>`;
  const spawn = (p: Pt) => `<rect x="${p[0] - 7}" y="${p[1] - 3}" width="14" height="6" rx=".4" fill="none" stroke="${INK}" stroke-opacity=".3" stroke-width=".25" stroke-dasharray=".8 .8"/>`;
  const callouts = m.callouts.map(([x, y, t]) => `<text x="${x}" y="${y}" text-anchor="middle" font-size="1.950" font-weight="700" fill="${INK}" opacity=".72" font-family="Archivo, sans-serif">${t}</text>`).join("");
  const plant = (p: Pt) => `<rect x="${p[0] - 5}" y="${p[1] - 4}" width="10" height="8" rx=".5" fill="${m.tint}" fill-opacity=".13" stroke="${m.tint}" stroke-width=".4" stroke-dasharray="1.200 .8"/>`;
  const letter = (p: Pt, n: string) => `<text x="${p[0]}" y="${p[1] + 2.5}" text-anchor="middle" font-size="7" fill="${m.tint}" opacity=".75" font-family="Bowlby One, sans-serif">${n}</text>`;
  return `<svg viewBox="0 0 100 ${H}" preserveAspectRatio="xMidYMid meet" class="map-bg" aria-hidden="true">
    <defs><pattern id="${id}" width="1.600" height="1.600" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="1.600" height="1.600" fill="#dce3de"/><path d="M0 0V1.600" stroke="#b3beb7" stroke-width=".7"/></pattern></defs>
    <rect width="100" height="${H}" fill="url(#${id})"/>${edges}${areas}${tiles}
    ${spawn(m.atk)}${spawn(m.def)}
    ${plant(m.A)}${plant(m.B)}${letter(m.A, "A")}${letter(m.B, "B")}${walls}${callouts}
  </svg>`;
}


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
  nav: Nav;

  constructor(private g: Game, pd: Opening) {
    this.m = MAP[g.map];
    this.nav = navOf(this.m);
    this.layer = h("div", { class: "tok-layer" });
    this.fx = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 ${H}" class="fx"></svg>`, "image/svg+xml").documentElement as unknown as SVGSVGElement;
    this.toast = h("div", { class: "arena-toast" });
    const board = h("div", { class: "arena-map", html: mapSvg(this.m) });
    board.append(this.fx as unknown as Node, this.layer, this.toast);
    this.feed = h("ol", { class: "killfeed", "aria-live": "polite", "aria-label": "Kill feed" });
    this.el = h("div", { class: "arena" }, board, h("div", { class: "arena-side" }, this.feed));
    const mk = (us: boolean) => (us ? g.us : g.them).map((p, i) => {
      const el = h("div", { class: `tok ${us ? "us" : "them"}`, title: p.name },
        h("div", { class: "tok-face", html: avatarSvg(p.role, us ? SIDE.us : SIDE.them) }),
        h("span", { class: "tok-name" }, p.name));
      const atk = us === pd.usAttack;
      const tok: Tok = { el, pos: spot(this.nav, atk ? this.nav.atk : this.nav.def, us, i), alive: true, us, i };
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

  /** Everyone walks to their zone for this beat (one corridor at most). */
  step(b: { us: string[]; them: string[] }) {
    const alive = [...this.us, ...this.them].filter((t) => t.alive);
    // Finish the last corridor first: a late timer must not let anyone cut the corner through a wall.
    alive.forEach((t) => { t.el.style.transition = "none"; });
    void this.layer.offsetWidth;
    alive.forEach((t) => { t.el.style.transition = ""; });
    alive.forEach((t) => this.place(t, spot(this.nav, (t.us ? b.us : b.them)[t.i], t.us, t.i)));
  }

  /** Fog of war: only these enemies show on the map (the dead stay visible). */
  show(enemies: number[] | "all") {
    this.them.forEach((t) => t.el.classList.toggle("fog", t.alive && enemies !== "all" && !enemies.includes(t.i)));
  }

  kill(usKiller: boolean, killer: number, victim: number, weapon: number) {
    const k = (usKiller ? this.us : this.them)[killer];
    const v = (usKiller ? this.them : this.us)[victim];
    if (!k || !v) return;
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", String(k.pos[0])); line.setAttribute("y1", String(k.pos[1]));
    line.setAttribute("x2", String(v.pos[0])); line.setAttribute("y2", String(v.pos[1]));
    line.setAttribute("class", `tracer ${usKiller ? "us" : "them"}`);
    this.fx.append(line);
    setTimeout(() => line.remove(), 900);
    k.el.classList.remove("shot"); void k.el.offsetWidth; k.el.classList.add("shot");
    v.alive = false;
    k.el.classList.remove("fog"); v.el.classList.remove("fog");
    v.el.classList.add("dead");
    const kp = (usKiller ? this.g.us : this.g.them)[killer], vp = (usKiller ? this.g.them : this.g.us)[victim];
    this.feed.prepend(h("li", { class: usKiller ? "us" : "them" },
      h("span", { class: "kf-face", html: this.av(kp, usKiller) }), h("b", {}, kp.name),
      h("span", { class: "kf-w", html: weaponSvg(weapon) }),
      h("span", { class: "kf-face dead", html: this.av(vp, !usKiller) }), h("span", {}, vp.name)));
  }

  private av(p: Player, us: boolean) { return avatarSvg(p.role, us ? SIDE.us : SIDE.them); }

  plant(usPlanted: boolean, by: number, where: "A" | "B") {
    const site = this.nav.nodes[this.nav.site[where]];
    const t = (usPlanted ? this.us : this.them)[by];
    if (t) this.place(t, spot(this.nav, this.nav.site[where], usPlanted, by));
    this.spikeEl?.remove();
    this.spikeEl = h("div", { class: "spike planted", style: { left: `${site[0]}%`, top: `${(site[1] / H) * 100}%` } });
    this.layer.append(this.spikeEl);
    this.say(`Spike planted on ${where}`);
  }

  // ---------- abilities ----------

  private mark(p: Pt, cls: string, r = 0): HTMLElement {
    const el = h("div", { class: `ab ${cls}`, style: { left: `${p[0]}%`, top: `${(p[1] / H) * 100}%`, ...(r ? { width: `${r * 2}%` } : {}) } });
    this.el.querySelector(".arena-map")!.append(el);
    return el;
  }
  /** Where a side's living players step onto a site: [the last zone outside, the first one on it]. */
  private doors(from: string[], site: Site): [string, string][] {
    const zone = this.nav.siteZone[site], seen = new Map<string, [string, string]>();
    for (const z of from) {
      const p = [z, ...path(this.nav, z, this.nav.site[site])], i = p.findIndex((x) => zone.includes(x));
      if (i > 0) seen.set(`${p[i - 1]}>${p[i]}`, [p[i - 1], p[i]]);
    }
    return [...seen.values()];
  }
  private pending: (() => void)[] = [];
  /** Put one side's abilities on the map. `foes` is where the other side's living players are, `site` the one being hit. */
  abilities(us: boolean, attack: boolean, use: Use, foes: string[], site: Site) {
    const side = us ? "us" : "them", at = (z: string) => this.nav.nodes[z];
    if (use.smoke) for (const [a, b] of this.doors(foes, use.smoke))
      this.mark([at(a)[0] * 0.55 + at(b)[0] * 0.45, at(a)[1] * 0.55 + at(b)[1] * 0.45], `smoke ${side}`, 5);
    if (use.recon) this.mark([50, H / 2], `recon ${side}`, 60);
    if (use.flash) this.pending.push(() => { this.mark(at(this.nav.site[site]), `flash ${side}`, 13); });
    if (use.trap && !attack) {
      const trap = use.trap, spots = this.doors(foes, trap).map(([, b]) => b);
      for (const z of new Set(spots.length ? spots : [this.nav.site[trap]])) {
        const el = us ? this.mark(at(z), `trap ${side}`) : null; // you only find out about theirs when you step on it
        if (trap === site) this.pending.push(() => (el ?? this.mark(at(z), `trap ${side}`)).classList.add("off"));
      }
    }
  }
  /** The hit has reached the site: flashes pop and traps go off. */
  hit() { this.pending.splice(0).forEach((f) => f()); }
  clearSmoke() { this.el.querySelectorAll(".ab.smoke").forEach((x) => x.classList.add("gone")); }
  sweep() { this.mark([50, H / 2], "recon us", 60); }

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
  static loadouts(g: Game, pd: Opening): HTMLElement {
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
