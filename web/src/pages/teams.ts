import { barChart } from "../charts";
import { BUYS, TEAM_COLOR, getJSON, h, legendBuys, link, mixBar, pct, section, stat } from "../ui";

export async function teamsPage(main: HTMLElement) {
  const teams: any[] = await getJSON("teams.json");
  const s = await getJSON("summary.json");
  main.append(h("h1", {}, "Team report cards"),
    h("p", { class: "muted" }, "VCT top tier 2023-2026, teams with at least 20 audited maps. Ranked by map win chance given away through buys per map (lower is better). Grades assume both teams are equally good, so they measure decisions, not aim."));
  type Col = [string, string, (t: any) => number | string, (t: any) => string, boolean];
  const cols: Col[] = [
    ["#", "rank", (t) => t.rank, (t) => String(t.rank), true],
    ["Team", "team", (t) => t.team, (t) => t.team, false],
    ["Maps", "maps", (t) => t.maps, (t) => String(t.maps), true],
    ["Map win", "map_win", (t) => t.map_win, (t) => pct(t.map_win), true],
    ["Lost to buys / map", "cost_per_map", (t) => t.cost_per_map, (t) => `${(t.cost_per_map * 100).toFixed(2)}%`, true],
    ["Best buy", "best_rate", (t) => t.best_rate, (t) => pct(t.best_rate), true],
    ["Force round 2", "round2_force", (t) => t.round2_force ?? -1, (t) => (t.round2_force === null ? "–" : pct(t.round2_force)), true],
  ];
  let sortKey = "rank", dir = 1;
  const tbody = h("tbody");
  const draw = () => {
    const col = cols.find((c) => c[1] === sortKey)!;
    const rows = [...teams].sort((a, b) => { const x = col[2](a), y = col[2](b); return (x < y ? -1 : x > y ? 1 : 0) * dir; });
    tbody.replaceChildren(...rows.map((t) => {
      const tr = h("tr", { class: "click", onclick: () => (location.hash = `#/team/${t.slug}`) },
        ...cols.map((c) => h("td", { class: c[4] ? "r" : "" }, c[1] === "team" ? link(`#/team/${t.slug}`, t.team) : c[3](t))));
      return tr;
    }));
  };
  const head = h("tr", {}, ...cols.map((c) => h("th", { class: `sort ${c[4] ? "r" : ""}`, onclick: () => { dir = sortKey === c[1] ? -dir : 1; sortKey = c[1]; draw(); } }, c[0])));
  main.append(h("section", { class: "block" }, h("div", { class: "table-scroll" }, h("table", { class: "data" }, h("thead", {}, head), tbody)),
    h("p", { class: "small muted", style: { marginTop: "10px" } }, `Average team: ${(teams.reduce((a, t) => a + t.cost_per_map, 0) / teams.length * 100).toFixed(2)}% per map. All rounds 2021-2026: ${(s.cost_per_team_map * 100).toFixed(2)}%. Click a header to sort.`)));
  draw();
}

export async function teamPage(main: HTMLElement, slug: string) {
  const teams: any[] = await getJSON("teams.json");
  const t = teams.find((x) => x.slug === slug);
  if (!t) { main.append(h("p", {}, "Team not found. "), link("#/teams", "All teams")); return; }
  const league = teams.reduce((a, x) => a + x.cost_per_map, 0) / teams.length;
  const leagueMix = [0, 1, 2, 3].map((i) => teams.reduce((a, x) => a + x.mix[i], 0) / teams.length);
  main.append(link("#/teams", "← All teams"), h("h1", { style: { marginTop: "10px" } }, t.team),
    h("p", { class: "muted" }, `Rank ${t.rank} of ${teams.length} for buy decisions · ${t.maps} maps · ${t.rounds.toLocaleString("en-US")} rounds audited (VCT 2023-2026)`),
    h("div", { class: "grid4" },
      stat(`${(t.cost_per_map * 100).toFixed(2)}%`, "map win chance lost to buys, per map", `${t.cost_per_map <= league ? "better" : "worse"} than the average team (${(league * 100).toFixed(2)}%) by ${Math.abs((t.cost_per_map - league) * 100).toFixed(2)} pts`),
      stat(pct(t.best_rate), "of buys were the best one"),
      stat(t.round2_force === null ? "–" : pct(t.round2_force), "force round 2 after a lost pistol", `${t.round2_n} times in that spot; the solution forces ~90%`),
      stat(t.bonus_rifles === null ? "–" : pct(t.bonus_rifles), "buy rifles on the bonus round", "the solution says yes most of the time")));
  const yrs = Object.keys(t.by_year);
  main.append(h("div", { class: "grid2", style: { marginTop: "18px" } },
    section("By year", barChart({ labels: yrs, values: yrs.map((y) => t.by_year[y] * 100), color: TEAM_COLOR[0], yMax: Math.max(8, ...yrs.map((y) => t.by_year[y] * 100 + 1)),
      yTicks: [0, 2, 4, 6, 8], yFmt: (v) => `${v}%`, height: 240, width: 420, tooltip: (i) => `${yrs[i]}: ${(t.by_year[yrs[i]] * 100).toFixed(2)}% per map<br>League: ${(league * 100).toFixed(2)}%` })),
    section("How they buy", h("div", { class: "row-label" }, t.team), mixBar(t.mix), h("div", { class: "row-label" }, "Average team"), mixBar(leagueMix), legendBuys())));
  main.append(section("Most expensive buys",
    h("table", { class: "data" }, h("thead", {}, h("tr", {}, h("th", {}, "Against"), h("th", {}, "Round"), h("th", {}, "Bought"), h("th", {}, "Best"), h("th", { class: "r" }, "Cost"), h("th", {}))),
      h("tbody", {}, ...t.worst.map((w: any) => h("tr", {}, h("td", {}, w.opp), h("td", {}, String(w.round)), h("td", {}, BUYS[w.buy]), h("td", {}, BUYS[w.best]),
        h("td", { class: "r" }, `${(w.cost * 100).toFixed(1)}%`), h("td", {}, h("a", { href: "#", onclick: (e: Event) => { e.preventDefault(); openMap(w.map_id); } }, "Replay →"))))))));
}

/** Find which event file holds a map, then open its replay. */
export async function openMap(id: number) {
  const events: any[] = await getJSON("events.json");
  for (const e of events) if (e.list.some((m: any) => m.id === id)) { location.hash = `#/map/${e.slug}/${id}`; return; }
}
