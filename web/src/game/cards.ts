// UI pieces shared by the game pages: hero cards, team badges, opponent and map cards.
import { h } from "../ui";
import { HERO, portrait, ROLE_ICON, ULT_TEXT, type Hero } from "./heroes";
import { mapSvg } from "./mapview";
import { DIFFICULTY } from "./sim";
import { CIRCUIT, type GameMap, type Team } from "./world";

export const roleIcon = (x: Hero) => h("span", { class: "role-ic", title: x.role, html: `<svg viewBox="0 0 16 16" aria-hidden="true">${ROLE_ICON[x.role]}</svg>` });

export function face(id: string, cls = "face", title?: string): HTMLElement {
  return h("span", { class: cls, title: title ?? HERO[id]?.name, html: portrait(id) });
}

export function heroCard(id: string, opts: { locked?: boolean; lockNote?: string; picked?: number; onclick?: () => void; full?: boolean } = {}): HTMLElement {
  const x = HERO[id];
  const tag = opts.onclick ? "button" : "div";
  const el = h(tag, {
    class: `hcard${opts.locked ? " locked" : ""}${opts.picked !== undefined ? " picked" : ""}${opts.full ? " full" : ""}`,
    type: opts.onclick ? "button" : undefined,
    "aria-pressed": opts.onclick ? String(opts.picked !== undefined) : undefined,
    disabled: opts.locked && opts.onclick ? true : undefined,
    onclick: opts.locked ? undefined : opts.onclick,
    style: { "--hc": x.look.accent } as any,
  },
    h("div", { class: "hc-art", html: portrait(id) },
      opts.picked !== undefined ? h("span", { class: "hc-pick" }, String(opts.picked + 1)) : null,
      opts.locked ? h("span", { class: "hc-lock" }, "Locked") : null),
    h("div", { class: "hc-body" },
      h("div", { class: "hc-name" }, h("b", {}, x.name), h("span", { class: "hc-role" }, roleIcon(x), x.role)),
      h("div", { class: "hc-aim" }, h("span", { class: "muted small" }, "Aim"), h("div", { class: "aimbar" }, h("i", { style: { width: `${(x.aim - 70) * 5}%` } })), h("b", { class: "small" }, String(x.aim))),
      h("div", { class: "hc-line" }, h("span", { class: "chip trait" }, x.passiveName), opts.full ? h("span", { class: "small" }, x.passiveText) : null),
      h("div", { class: "hc-line" }, h("span", { class: "chip ult" }, `Ult: ${x.ult.name}`), opts.full ? h("span", { class: "small" }, `${ULT_TEXT[x.ult.kind]} Charges in ${x.ult.cost} points.`) : null),
      opts.full ? h("div", { class: "small muted hc-quote" }, `"${x.line}"`) : null,
      opts.locked && opts.lockNote ? h("div", { class: "small warn" }, opts.lockNote) : null));
  if (!opts.full) el.setAttribute("title", `${x.passiveName}: ${x.passiveText}\nUlt, ${x.ult.name}: ${ULT_TEXT[x.ult.kind]}`);
  return el;
}

export function teamBadge(t: Team, big = false): HTMLElement {
  return h("span", { class: `tbadge${big ? " big" : ""}`, style: { background: t.color } }, t.tag);
}

export function stars(d: number): HTMLElement {
  return h("span", { class: "stars", title: DIFFICULTY[d], "aria-label": `Difficulty: ${DIFFICULTY[d]}` },
    ...[0, 1, 2].map((i) => h("i", { class: i <= d ? "on" : "" })));
}

export function opponentCard(t: Team, extra?: Node | null): HTMLElement {
  return h("div", { class: "opp" },
    h("div", { class: "opp-head" }, teamBadge(t, true),
      h("div", {}, h("div", { class: "opp-name" }, t.name), h("div", { class: "small muted" }, stars(t.difficulty), ` ${DIFFICULTY[t.difficulty]} · team aim ${t.aim}`))),
    h("div", { class: "opp-faces" }, ...t.heroes.map((id) => face(id, "face md"))),
    h("div", { class: "small" }, h("b", {}, "Scouting report: "), t.report),
    extra ?? null);
}

export function mapCard(m: GameMap, opts: { on?: boolean; onclick?: () => void } = {}): HTMLElement {
  return h(opts.onclick ? "button" : "div", { class: `mapcard${opts.on ? " on" : ""}`, type: opts.onclick ? "button" : undefined, onclick: opts.onclick, "aria-pressed": opts.onclick ? String(!!opts.on) : undefined },
    h("div", { class: "mc-art", html: mapSvg(m) }),
    h("div", {}, h("b", {}, m.name), h("div", { class: "small muted" }, m.blurb)));
}

export const rewardFor = (heroId: string) => CIRCUIT.find((t) => t.reward === heroId);
