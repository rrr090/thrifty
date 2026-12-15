// UI pieces shared by the game pages: player and hero cards, team badges, opponent and map cards.
import { h } from "../ui";
import { HERO, PASSIVES, portrait, ROLE_ICON, ULT_TEXT, type Hero, type Role } from "./heroes";
import { mapSvg } from "./mapview";
import { DIFFICULTY } from "./sim";
import type { GameMap, Pro, Team } from "./world";

export const roleIcon = (role: Role, color?: string) =>
  h("span", { class: "role-ic", title: role, style: color ? { color } : undefined, html: `<svg viewBox="0 0 16 16" aria-hidden="true">${ROLE_ICON[role]}</svg>` });

export function face(id: string, cls = "face", title?: string): HTMLElement {
  return h("span", { class: cls, title: title ?? HERO[id]?.name, html: portrait(id) });
}

export function traitChip(p: Pro): HTMLElement {
  const t = PASSIVES[p.trait];
  return h("span", { class: "chip trait", title: `${t.text}${t.why ? ` (${t.why})` : ""}` }, t.label);
}

/** A real player: the hero they play is the picture, their name and real stats are the card. */
export function proCard(p: Pro, opts: { team?: Team; onclick?: () => void; picked?: number | boolean; compact?: boolean; note?: string } = {}): HTMLElement {
  const x = HERO[p.hero];
  const tag = opts.onclick ? "button" : "div";
  const off = x.role !== p.role;
  const s = p.stats;
  return h(tag, {
    class: `hcard pro${opts.picked !== undefined && opts.picked !== false ? " picked" : ""}${opts.compact ? " compact" : ""}`,
    type: opts.onclick ? "button" : undefined, onclick: opts.onclick,
    "aria-pressed": opts.onclick ? String(opts.picked !== undefined && opts.picked !== false) : undefined,
    style: { "--hc": x.look.accent } as any,
  },
    h("div", { class: "hc-art", html: portrait(p.hero) },
      typeof opts.picked === "number" ? h("span", { class: "hc-pick" }, String(opts.picked + 1)) : null,
      h("span", { class: "hc-hero" }, `on ${x.name}`)),
    h("div", { class: "hc-body" },
      h("div", { class: "hc-name" }, h("b", {}, p.name), h("span", { class: "hc-role" }, roleIcon(p.role, x.look.accent), p.role)),
      opts.compact ? null : h("div", { class: "hc-aim" }, h("span", { class: "muted small" }, "Aim"), h("div", { class: "aimbar" }, h("i", { style: { width: `${Math.max(4, (p.aim - 60) * 2.5)}%` } })), h("b", { class: "small" }, String(p.aim))),
      h("div", { class: "hc-line" }, traitChip(p)),
      !opts.compact && s ? h("div", { class: "hc-stats small muted" }, `Rating ${p.rating.toFixed(2)} · ACS ${s.acs} · K/D ${s.kd.toFixed(2)}`) : null,
      off ? h("div", { class: "small warn" }, `Off-role on ${x.name} (${x.role})`) : null,
      opts.note ? h("div", { class: "small gold" }, opts.note) : null));
}

/** A hero: role, ult and look. Players pick one in agent select. */
export function heroCard(id: string, opts: { full?: boolean } = {}): HTMLElement {
  const x: Hero = HERO[id];
  return h("div", { class: `hcard${opts.full ? " full" : ""}`, style: { "--hc": x.look.accent } as any },
    h("div", { class: "hc-art", html: portrait(id) }),
    h("div", { class: "hc-body" },
      h("div", { class: "hc-name" }, h("b", {}, x.name), h("span", { class: "hc-role" }, roleIcon(x.role, x.look.accent), x.role)),
      h("div", { class: "hc-line" }, h("span", { class: "chip ult" }, `Ult: ${x.ult.name}`), opts.full ? h("span", { class: "small" }, `${ULT_TEXT[x.ult.kind]} Charges in ${x.ult.cost} points.`) : null),
      opts.full ? h("div", { class: "small muted hc-quote" }, `"${x.line}"`) : null));
}

export function teamBadge(t: { tag: string; color: string }, big = false): HTMLElement {
  return h("span", { class: `tbadge${big ? " big" : ""}`, style: { background: t.color } }, t.tag);
}

export function stars(d: number): HTMLElement {
  return h("span", { class: "stars", title: DIFFICULTY[d], "aria-label": `Enemy form: ${DIFFICULTY[d]}` },
    ...[0, 1, 2].map((i) => h("i", { class: i <= d ? "on" : "" })));
}

export function opponentCard(t: Team, extra?: Node | null): HTMLElement {
  return h("div", { class: "opp" },
    h("div", { class: "opp-head" }, teamBadge(t, true),
      h("div", {}, h("div", { class: "opp-name" }, t.name),
        h("div", { class: "small muted" }, `${t.region ? `${t.region} · ` : ""}team rating ${t.rating.toFixed(2)}`))),
    h("div", { class: "opp-roster" }, ...t.players.map((p) => h("div", { class: "opp-p", title: `${p.name}: ${p.role}, ${PASSIVES[p.trait].label}, rating ${p.rating.toFixed(2)}` },
      face(p.hero, "face md"), h("b", { class: "small" }, p.name), h("span", { class: "tiny muted" }, p.role)))),
    h("div", { class: "small" }, h("b", {}, "Scouting report: "), t.report),
    extra ?? null);
}

export function mapCard(m: GameMap, opts: { on?: boolean; onclick?: () => void } = {}): HTMLElement {
  return h(opts.onclick ? "button" : "div", { class: `mapcard${opts.on ? " on" : ""}`, type: opts.onclick ? "button" : undefined, onclick: opts.onclick, "aria-pressed": opts.onclick ? String(!!opts.on) : undefined },
    h("div", { class: "mc-art", html: mapSvg(m) }),
    h("div", {}, h("b", {}, m.name), h("div", { class: "small muted" }, m.blurb)));
}

/** Pick a team from the league, filtered by region. */
export function teamPicker(teams: Team[], get: () => string, set: (id: string) => void, exclude?: () => string): HTMLElement {
  const regions = ["Americas", "EMEA", "Pacific", "China"];
  let region = teams.find((t) => t.id === get())?.region ?? "Americas";
  const el = h("div", { class: "team-picker" });
  const draw = () => {
    el.replaceChildren(
      h("div", { class: "seg", role: "tablist" }, ...regions.map((r) => h("button", {
        type: "button", class: r === region ? "on" : "", role: "tab", "aria-selected": String(r === region), onclick: () => { region = r; draw(); },
      }, r))),
      h("div", { class: "team-pick" }, ...teams.filter((t) => t.region === region).sort((a, b) => b.rating - a.rating).map((t) => h("button", {
        type: "button", class: `tp${t.id === get() ? " on" : ""}`, disabled: exclude && exclude() === t.id ? true : undefined,
        "aria-pressed": String(t.id === get()), onclick: () => { set(t.id); draw(); },
      }, teamBadge(t), h("span", {}, t.name), h("span", { class: "tiny muted" }, t.rating.toFixed(2))))));
  };
  draw();
  return el;
}
