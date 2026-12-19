// UI pieces shared by the game pages: player cards, tokens, team badges, opponent and map cards.
import { h, inkOn } from "../ui";
import { mapSvg } from "./mapview";
import { avatarSvg, PASSIVES, ROLE_COLOR, ROLE_ICON, ROLE_ULT, ULT_TEXT, type Role } from "./roles";
import { DIFFICULTY } from "./sim";
import type { GameMap, Pro, Team } from "./world";

export const roleIcon = (role: Role) =>
  h("span", { class: "role-ic", title: role, style: { color: ROLE_COLOR[role] }, html: `<svg viewBox="0 0 16 16" aria-hidden="true">${ROLE_ICON[role]}</svg>` });

/** Round token for a player: team colour and role icon. */
export function token(role: Role, color: string, cls = "face", title?: string): HTMLElement {
  return h("span", { class: cls, title, html: avatarSvg(role, color) });
}

export function traitChip(p: { trait: Pro["trait"] }): HTMLElement {
  const t = PASSIVES[p.trait];
  return h("span", { class: "chip trait", title: `${t.text}${t.why ? ` (${t.why})` : ""}` }, t.label);
}

export function agentPool(p: Pro): HTMLElement | null {
  const a = p.stats?.agents;
  if (!a?.length) return null;
  return h("div", { class: "pool small", title: "Share of their 2026 rounds on each agent" },
    h("span", { class: "muted" }, "2026: "), a.map(([n, s]) => `${n} ${Math.round(s * 100)}%`).join(" · "));
}

/** A real player. */
export function proCard(p: Pro, opts: { color?: string; tag?: string; onclick?: () => void; picked?: boolean; compact?: boolean; note?: string } = {}): HTMLElement {
  const tag = opts.onclick ? "button" : "div";
  const color = opts.color ?? "#55625b";
  const s = p.stats;
  const ult = ROLE_ULT[p.role];
  return h(tag, {
    class: `hcard pro${opts.picked ? " picked" : ""}${opts.compact ? " compact" : ""}`,
    type: opts.onclick ? "button" : undefined, onclick: opts.onclick,
    "aria-pressed": opts.onclick ? String(!!opts.picked) : undefined,
    style: { "--hc": color, "--hi": inkOn(color) },
  },
    h("div", { class: "pc-art" },
      h("span", { class: "pc-tok", html: avatarSvg(p.role, color) }),
      h("div", { class: "pc-handle" }, h("b", {}, p.name), h("span", { class: "tiny" }, opts.tag ?? p.team))),
    h("div", { class: "hc-body" },
      h("div", { class: "hc-name" }, h("span", { class: "hc-role" }, roleIcon(p.role), p.role), traitChip(p)),
      opts.compact ? null : h("div", { class: "hc-aim" }, h("span", { class: "muted small" }, "Aim"), h("div", { class: "aimbar" }, h("i", { style: { width: `${Math.max(4, (p.aim - 60) * 2.5)}%` } })), h("b", { class: "small" }, String(p.aim))),
      s ? h("div", { class: "hc-stats small muted" }, `Rating ${p.rating.toFixed(2)} · ACS ${s.acs} · K/D ${s.kd.toFixed(2)}`) : null,
      opts.compact ? null : agentPool(p),
      opts.compact ? null : h("div", { class: "small muted", title: ULT_TEXT[ult.kind] }, `Ult: ${ult.name}`),
      opts.note ? h("div", { class: "small gold" }, opts.note) : null));
}

export function teamBadge(t: { tag: string; color: string }, big = false): HTMLElement {
  return h("span", { class: `tbadge${big ? " big" : ""}`, style: { background: t.color, color: inkOn(t.color) } }, t.tag);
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
    h("div", { class: "opp-roster" }, ...t.players.map((p) => h("div", {
      class: "opp-p", title: `${p.name}: ${p.role}, ${PASSIVES[p.trait].label}, rating ${p.rating.toFixed(2)}${p.stats?.agents.length ? `\n2026: ${p.stats.agents.map(([a, s]) => `${a} ${Math.round(s * 100)}%`).join(", ")}` : ""}`,
    }, token(p.role, t.color, "face md"), h("b", { class: "small" }, p.name), h("span", { class: "tiny muted" }, p.role)))),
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
