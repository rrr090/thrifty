import { barChart } from "../charts";
import { BUYS, getJSON, h, legendBuys, link, mixBar, pct } from "../ui";

/** Letter grade from the team's rank (thriftiest first). */
export function grade(rank: number, n: number): string {
  const q = (rank - 1) / n;
  return q < 0.1 ? "A+" : q < 0.25 ? "A" : q < 0.45 ? "B" : q < 0.7 ? "C" : "D";
}
function gradeEl(g: string, small = false) {
  const cls = g.startsWith("A") ? "" : g === "D" ? " low" : " mid";
  return h("span", { class: `grade${cls}${small ? " sm" : ""}` }, g);
}

/** A personality from the team's most unusual habit compared with the other teams. */
type Trait = { get: (t: any) => number | null; hi: [string, string]; lo: [string, string] };
const TRAITS: Trait[] = [
  { get: (t) => t.round2_force, hi: ["Round-2 gamblers", "They force round 2 after a lost pistol far more than other teams. The solver approves."],
    lo: ["Round-2 savers", "They save round 2 after a lost pistol basically every time, the most expensive habit in pro Valorant."] },
  { get: (t) => t.mix[0] + t.mix[1], hi: ["Penny pinchers", "They save and half-buy more than other teams. Sometimes smart, often it costs rounds."],
    lo: ["Never save", "They almost never sit on their money. Mostly what the solver wants."] },
  { get: (t) => t.mix[3], hi: ["Full-buy enjoyers", "More full buys than almost anyone. Great when the money's there, pricey when it isn't."],
    lo: ["Budget buyers", "Fewer full buys than most teams, so more rounds on a weaker loadout."] },
  { get: (t) => t.mix[2], hi: ["Force-buy fans", "They force more than other teams, which is mostly what the solver likes."],
    lo: ["All or nothing", "They rarely force: it's either a full buy or a save."] },
  { get: (t) => t.bonus_rifles, hi: ["Rifle-first", "They skip the bonus round and buy rifles more than other teams, like the solver wants."],
    lo: ["Bonus round believers", "Win the first two and they keep the SMGs, almost every time."] },
  { get: (t) => t.best_rate, hi: ["Textbook buyers", "They pick the solver's buy more often than nearly anyone."],
    lo: ["Chaos economy", "Their buys disagree with the solver more than most teams' do."] },
];
const STATS = new WeakMap<any[], { m: number; s: number }[]>();
function nickname(t: any, teams: any[]): [string, string] {
  let st = STATS.get(teams);
  if (!st) {
    st = TRAITS.map((tr) => {
      const v = teams.map(tr.get).filter((x): x is number => x !== null);
      const m = v.reduce((a, b) => a + b, 0) / v.length;
      return { m, s: Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length) || 1 };
    });
    STATS.set(teams, st);
  }
  let best: [string, string] = ["By the book", "Their buying looks a lot like the average pro team, mistakes included."];
  let top = 1.0;
  TRAITS.forEach((tr, i) => {
    const v = tr.get(t);
    if (v === null) return;
    const z = (v - st![i].m) / st![i].s;
    if (Math.abs(z) > top) { top = Math.abs(z); best = z > 0 ? tr.hi : tr.lo; }
  });
  return best;
}

export async function teamsPage(main: HTMLElement) {
  const teams: any[] = await getJSON("teams.json");
  main.append(h("div", { class: "kicker" }, "Report cards"), h("h1", {}, "Who's the thriftiest team?"),
    h("p", { class: "big-line" }, "Every VCT team from 2023 to 2026 with 20+ maps, graded on its buys alone. This is decision-making, not aim: a team can top this list and still lose, or bottom it and win Champions."));
  type Col = [string, string, (t: any) => number | string, (t: any) => Node | string, boolean];
  const cols: Col[] = [
    ["Grade", "rank", (t) => t.rank, (t) => gradeEl(grade(t.rank, teams.length), true), false],
    ["Team", "team", (t) => t.team, (t) => link(`#/team/${t.slug}`, t.team), false],
    ["Style", "style", (t) => nickname(t, teams)[0], (t) => nickname(t, teams)[0], false],
    ["Thrown in the buy menu", "cost_per_map", (t) => t.cost_per_map, (t) => `${(t.cost_per_map * 100).toFixed(1)}% a map`, true],
    ["Maps won", "map_win", (t) => t.map_win, (t) => pct(t.map_win), true],
  ];
  let sortKey = "rank", dir = 1;
  const tbody = h("tbody");
  const draw = () => {
    const col = cols.find((c) => c[1] === sortKey)!;
    const rows = [...teams].sort((a, b) => { const x = col[2](a), y = col[2](b); return (x < y ? -1 : x > y ? 1 : 0) * dir; });
    tbody.replaceChildren(...rows.map((t) => h("tr", { class: "click", onclick: () => (location.hash = `#/team/${t.slug}`) },
      ...cols.map((c) => h("td", { class: c[4] ? "r" : "" }, c[3](t))))));
  };
  const head = h("tr", {}, ...cols.map((c) => h("th", { class: `sort ${c[4] ? "r" : ""}`, onclick: () => { dir = sortKey === c[1] ? -dir : 1; sortKey = c[1]; draw(); } }, c[0])));
  main.append(h("section", { class: "block" }, h("div", { class: "table-scroll" }, h("table", { class: "data" }, h("thead", {}, head), tbody)),
    h("p", { class: "small muted", style: { marginTop: "10px" } }, "Tap a team for its card. Tap a column to sort.")));
  draw();
}

export async function teamPage(main: HTMLElement, slug: string) {
  const teams: any[] = await getJSON("teams.json");
  const t = teams.find((x) => x.slug === slug);
  if (!t) { main.append(h("p", {}, "Team not found. "), link("#/teams", "All teams")); return; }
  const league = teams.reduce((a, x) => a + x.cost_per_map, 0) / teams.length;
  const avgMix = [0, 1, 2, 3].map((i) => teams.reduce((a, x) => a + x.mix[i], 0) / teams.length);
  const g = grade(t.rank, teams.length);
  const [nick, nickText] = nickname(t, teams);
  const diff = (t.cost_per_map - league) * 100;
  main.append(link("#/teams", "← All teams"),
    h("div", { style: { display: "flex", gap: "18px", alignItems: "center", margin: "14px 0 6px", flexWrap: "wrap" } },
      gradeEl(g), h("div", {}, h("h1", { style: { margin: 0 } }, t.team), h("div", { class: "kicker" }, nick))),
    h("p", { class: "big-line" }, `${nickText} Over ${t.maps} maps they threw away about `, h("b", { class: "gold" }, `${(t.cost_per_map * 100).toFixed(1)}%`),
      ` of their chance to win each map in the buy menu, which is ${Math.abs(diff) < 0.15 ? "about average" : `${Math.abs(diff).toFixed(1)} points ${diff < 0 ? "better" : "worse"} than the average team`}. #${t.rank} of ${teams.length}.`));
  const yrs = Object.keys(t.by_year);
  main.append(h("div", { class: "grid2", style: { marginTop: "18px" } },
    h("section", { class: "block" }, h("h2", {}, "How they buy"), h("div", { class: "row-label" }, t.team), mixBar(t.mix), h("div", { class: "row-label" }, "Average team"), mixBar(avgMix), legendBuys(),
      h("p", { class: "small muted" }, `Best buy picked ${pct(t.best_rate)} of the time. ` +
        (t.round2_force === null ? "" : `Forced round 2 after a lost pistol ${pct(t.round2_force)} of the time (${t.round2_n} chances).`))),
    h("section", { class: "block" }, h("h2", {}, "Year by year"),
      barChart({ labels: yrs, values: yrs.map((y) => t.by_year[y] * 100), color: "#00713d", yMax: Math.max(8, ...yrs.map((y) => t.by_year[y] * 100 + 1)),
        yTicks: [0, 4, 8], yFmt: (v) => `${v}%`, height: 240, width: 420, tooltip: (i) => `${yrs[i]}: ${(t.by_year[yrs[i]] * 100).toFixed(1)}% a map thrown in the buy menu<br>Average team: ${(league * 100).toFixed(1)}%` }))));
  main.append(h("section", { class: "block" }, h("h2", {}, "Their priciest buys"),
    h("p", { class: "muted" }, "The rounds where the buy cost them the most. Open the replay to see the whole map."),
    h("div", { class: "table-scroll" }, h("table", { class: "data" }, h("thead", {}, h("tr", {}, h("th", {}, "Against"), h("th", {}, "Round"), h("th", {}, "They went"), h("th", {}, "Solver says"), h("th", { class: "r" }, "Cost"), h("th", {}))),
      h("tbody", {}, ...t.worst.map((w: any) => h("tr", {}, h("td", {}, w.opp), h("td", {}, String(w.round)), h("td", {}, BUYS[w.buy]), h("td", {}, BUYS[w.best]),
        h("td", { class: "r" }, `${(w.cost * 100).toFixed(1)}%`), h("td", {}, h("a", { href: "#", onclick: (e: Event) => { e.preventDefault(); openMap(w.map_id); } }, "Replay →")))))))));

}

/** Find which event file holds a map, then open its replay. */
export async function openMap(id: number) {
  const events: any[] = await getJSON("events.json");
  for (const e of events) if (e.list.some((m: any) => m.id === id)) { location.hash = `#/map/${e.slug}/${id}`; return; }
}
