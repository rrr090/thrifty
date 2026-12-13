// Small DOM and formatting helpers shared by every page.

export const BUYS = ["Save", "Light buy", "Force buy", "Full buy"];
export const BUY_SHORT = ["Save", "Light", "Force", "Full"];
export const BUY_HINT = [
  "Keep the money. Abilities and maybe a pistol.",
  "Sheriffs or Ghosts with light shields, about 8.5k for the team.",
  "Spend to about 16k: SMGs, Bulldogs, some rifles.",
  "Rifles, heavy shields and full utility, about 23-24k.",
];
// Ordinal blue ramp (validated: one hue, monotone lightness, light end clears the dark surface).
export const BUY_COLOR = ["#1757ac", "#257de0", "#6aabf1", "#b6d5f8"];
export const TEAM_COLOR = ["#338ced", "#e76624"]; // team A, team B (validated pair)

/** Buys that give the same loadout are one choice: show it under the top buy of the group. */
export function topOfGroup(i: number, L: number[]): number {
  let j = i;
  while (j < 3 && L[j + 1] === L[i]) j++;
  return j;
}
/** Name a buy given the loadouts all four buys would give (ties: the solver keeps the cheapest). */
export function buyName(i: number, L: number[], short = false): string {
  const j = topOfGroup(i, L);
  if (i > 0 && j === 3 && j > i) return "All in";
  return short ? BUY_SHORT[i] : BUYS[i];
}
/** Colour by the loadout you end up with: under 6k / 12k / 19k / more. */
export function loadoutColor(L: number): string {
  return BUY_COLOR[L >= 19000 ? 3 : L >= 12000 ? 2 : L >= 6000 ? 1 : 0];
}

export function h(tag: string, attrs: Record<string, any> = {}, ...kids: (Node | string | null | undefined | false)[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "html") e.innerHTML = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "style" && typeof v === "object") Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) e.append(c as any);
  return e;
}

export const pct = (v: number, d = 0) => `${(v * 100).toFixed(d)}%`;
export const pts = (v: number, d = 1) => `${(v * 100).toFixed(d)}`;
export const signed = (v: number, d = 1) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(d)}`;
export const credits = (v: number) => `${Math.round(v).toLocaleString("en-US")}`;
export const k = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k` : `${Math.round(v)}`);

const cache = new Map<string, Promise<any>>();
export function getJSON<T = any>(path: string): Promise<T> {
  let p = cache.get(path);
  if (!p) {
    p = fetch(`./data/${path}`).then((r) => {
      if (!r.ok) throw new Error(`Could not load ${path}`);
      return r.json();
    });
    cache.set(path, p);
  }
  return p;
}

export function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** Stacked 100% bar for a mix over the four buys, with labels for big enough parts. */
export function mixBar(mix: number[], opts: { height?: number; labels?: boolean; L?: number[] } = {}): HTMLElement {
  const name = (i: number) => (opts.L ? buyName(i, opts.L, true) : BUY_SHORT[i]);
  const color = (i: number) => (opts.L ? loadoutColor(opts.L[i]) : BUY_COLOR[i]);
  const bar = h("div", { class: "mix", style: { height: `${opts.height ?? 22}px` }, role: "img",
    "aria-label": mix.map((m, i) => `${name(i)} ${pct(m)}`).join(", ") });
  mix.forEach((m, i) => {
    if (m < 0.005) return;
    const c = color(i);
    const dark = c === BUY_COLOR[2] || c === BUY_COLOR[3];
    const seg = h("div", { class: "mix-seg", style: { flex: `${m} 0 0`, background: c, color: dark ? "#0b0b0b" : "#fff" } },
      opts.labels !== false && m >= 0.12 ? `${name(i)} ${pct(m)}` : "");
    tip(seg, `${opts.L ? buyName(i, opts.L) : BUYS[i]}: ${pct(m, 1)}`);
    bar.append(seg);
  });
  return bar;
}

export function legendBuys(): HTMLElement {
  return h("div", { class: "legend" }, ...BUY_SHORT.map((n, i) => h("span", {}, h("i", { style: { background: BUY_COLOR[i] } }), n)));
}

// ---------- tooltip ----------
let tipEl: HTMLElement | null = null;
export function tip(el: Element, text: string | (() => string)) {
  el.addEventListener("pointerenter", (e) => showTip(e as PointerEvent, typeof text === "string" ? text : text()));
  el.addEventListener("pointermove", (e) => moveTip(e as PointerEvent));
  el.addEventListener("pointerleave", hideTip);
}
export function showTip(e: PointerEvent | MouseEvent, html: string) {
  if (!tipEl) { tipEl = h("div", { class: "tooltip" }); document.body.append(tipEl); }
  tipEl.innerHTML = html;
  tipEl.style.display = "block";
  moveTip(e);
}
export function moveTip(e: PointerEvent | MouseEvent) {
  if (!tipEl) return;
  const w = tipEl.offsetWidth, hgt = tipEl.offsetHeight;
  let x = e.clientX + 14, y = e.clientY + 14;
  if (x + w > window.innerWidth - 8) x = e.clientX - w - 14;
  if (y + hgt > window.innerHeight - 8) y = e.clientY - hgt - 14;
  tipEl.style.left = `${x}px`;
  tipEl.style.top = `${y}px`;
}
export function hideTip() { if (tipEl) tipEl.style.display = "none"; }

export function stat(value: string, label: string, note?: string): HTMLElement {
  return h("div", { class: "stat" }, h("div", { class: "stat-value" }, value), h("div", { class: "stat-label" }, label),
    note ? h("div", { class: "stat-note" }, note) : null);
}

export function section(title: string, ...kids: (Node | string | null)[]): HTMLElement {
  return h("section", { class: "block" }, h("h2", {}, title), ...kids);
}

export function loading(): HTMLElement {
  return h("div", { class: "loading" }, "Loading…");
}

export function link(href: string, text: string | Node, cls?: string): HTMLElement {
  return h("a", { href, class: cls }, text);
}
