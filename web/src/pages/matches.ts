import { lineChart } from "../charts";
import { BUY_SHORT, TEAM_COLOR, buyName, getJSON, h, k, link, pct } from "../ui";

export async function matchesPage(main: HTMLElement) {
  const events: any[] = await getJSON("events.json");
  main.append(h("div", { class: "kicker" }, "Replays"), h("h1", {}, "Rewatch the economy"),
    h("p", { class: "big-line" }, "Pick any top-tier map from 2021 to 2026 and watch the money: who could afford what, what they bought, what the solver would have bought, and how the chance to win swung round by round."));
  const years = [...new Set(events.map((e) => e.year))];
  let year = years[0];
  const search = h("input", { type: "search", placeholder: "Find a team…", "aria-label": "Find a team" }) as HTMLInputElement;
  const yearSel = h("select", { "aria-label": "Year" }, ...years.map((y) => h("option", { value: y }, String(y)))) as HTMLSelectElement;
  const list = h("div");
  main.append(h("div", { style: { display: "flex", gap: "10px", margin: "0 0 14px" } }, yearSel, search), list);
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    if (q.length >= 2) {
      const hits = events.flatMap((e) => e.list.filter((m: any) => (m.A + " " + m.B).toLowerCase().includes(q)).map((m: any) => ({ e, m })));
      list.replaceChildren(h("section", { class: "block" }, h("h2", {}, `${hits.length} maps`),
        mapTable(hits.slice(0, 300).map(({ e, m }) => ({ ...m, ev: e.slug, evName: e.name })), true)));
      return;
    }
    list.replaceChildren(...events.filter((e) => e.year === year).map((e) =>
      h("a", { href: `#/event/${e.slug}`, class: "block", style: { display: "flex", justifyContent: "space-between", color: "inherit" } },
        h("span", {}, e.name), h("span", { class: "muted" }, `${e.maps} maps →`))));
  };
  yearSel.addEventListener("change", () => { year = +yearSel.value; draw(); });
  search.addEventListener("input", draw);
  draw();
}

function mapTable(rows: any[], showEvent = false): HTMLElement {
  return h("div", { class: "table-scroll" }, h("table", { class: "data" },
    h("thead", {}, h("tr", {}, showEvent ? h("th", {}, "Event") : null, h("th", {}, "Stage"), h("th", {}, "Teams"), h("th", {}, "Map"), h("th", { class: "r" }, "Score"), h("th", { class: "r" }, "Thrown in the buy menu"))),
    h("tbody", {}, ...rows.map((m) => h("tr", { class: "click", onclick: () => (location.hash = `#/map/${m.ev}/${m.id}`) },
      showEvent ? h("td", { class: "small" }, m.evName) : null,
      h("td", { class: "small muted" }, `${m.stage} · ${m.match_type}`),
      h("td", {}, h("span", { class: "dot", style: { background: TEAM_COLOR[0] } }), m.A, h("span", { class: "muted" }, " vs "), h("span", { class: "dot", style: { background: TEAM_COLOR[1] } }), m.B),
      h("td", {}, m.map), h("td", { class: "r" }, `${m.score[0]}–${m.score[1]}`), h("td", { class: "r" }, `${(m.cost * 100).toFixed(1)}%`))))));
}

export async function eventPage(main: HTMLElement, slug: string) {
  const events: any[] = await getJSON("events.json");
  const e = events.find((x) => x.slug === slug);
  if (!e) { main.append(h("p", {}, "Event not found."), link("#/matches", "All matches")); return; }
  main.append(link("#/matches", "← All events"), h("h1", { style: { marginTop: "10px" } }, e.name),
    h("p", { class: "muted" }, `${e.maps} maps. "Thrown in the buy menu" adds up what both teams gave away with their buys.`),
    h("section", { class: "block" }, mapTable(e.list.map((m: any) => ({ ...m, ev: e.slug })))));
}

export async function mapPage(main: HTMLElement, ev: string, idStr: string) {
  const data = await getJSON(`maps/${ev}.json`).catch(() => null);
  const m = data?.maps.find((x: any) => x.id === +idStr);
  if (!m) { main.append(h("section", { class: "block" }, h("h2", {}, "Map not found"), link("#/matches", "Browse all matches"))); return; }
  const R = m.rounds;
  const teamName = (a: boolean) => (a ? m.A : m.B);
  main.append(link(`#/event/${ev}`, `← ${data.event}`),
    h("h1", { style: { marginTop: "10px" } },
      h("span", { style: { color: TEAM_COLOR[0] } }, m.A), " ", `${m.score[0]}–${m.score[1]}`, " ", h("span", { style: { color: TEAM_COLOR[1] } }, m.B)),
    h("p", { class: "muted" }, `${m.map} · ${m.stage} · ${m.match_type} · ${m.match}. ${m.A} attacked first.`),
    h("div", { class: "grid2" },
      h("div", { class: "stat" }, h("div", { class: "stat-value", style: { color: TEAM_COLOR[0] } }, `${(m.costA * 100).toFixed(1)}%`), h("div", { class: "stat-label" }, `chance to win ${m.A} threw away in the buy menu`)),
      h("div", { class: "stat" }, h("div", { class: "stat-value", style: { color: TEAM_COLOR[1] } }, `${(m.costB * 100).toFixed(1)}%`), h("div", { class: "stat-label" }, `chance to win ${m.B} threw away in the buy menu`))));

  // Win chance line, from A's side, plus the final result.
  const xs = R.map((r: any) => r.r);
  const V = R.map((r: any) => r.V);
  const final = m.score[0] > m.score[1] ? 1 : 0;
  const lab = (i: number) => {
    if (i === R.length) return `Final: ${m.score[0]}–${m.score[1]}`;
    const r = R[i];
    return `<b>Round ${r.r}</b> · ${r.a}–${r.b}<br>${m.A} to win the map: ${pct(r.V, 1)}<br>` +
      `Loadouts: ${k(r.LA)} vs ${k(r.LB)}<br>Round to ${r.w ? m.A : m.B} (${how(r.how)})`;
  };
  main.append(h("section", { class: "block" }, h("h2", {}, "Who was winning, round by round"),
    h("div", { class: "legend" }, h("span", {}, h("i", { style: { background: TEAM_COLOR[0] } }), `${m.A}'s chance before each round (the rest is ${m.B}'s)`)),
    lineChart({ x: [...xs, "end"], series: [{ name: m.A, color: TEAM_COLOR[0], values: [...V, final] }], yMin: 0, yMax: 1, yTicks: [0, 0.25, 0.5, 0.75, 1],
      yFmt: (v) => `${v * 100}%`, refLine: 0.5, xLabel: "Round", tooltip: lab, shade: xs.length > 12 ? [{ from: 12, to: Math.min(23, xs.length - 1) }] : [] }),
    h("p", { class: "small muted" }, "Shaded: second half. The chance comes from the solved game: it knows the score and both teams' money, not which team is better.")));

  const top = Math.ceil(Math.max(...R.map((r: any) => Math.max(r.bA + r.gA, r.bB + r.gB))) / 10000) * 10000;
  const ticks = Array.from({ length: top / 10000 + 1 }, (_, i) => i * 10000);
  main.append(h("section", { class: "block" }, h("h2", {}, "The money"),
    h("div", { class: "legend" }, h("span", {}, h("i", { style: { background: TEAM_COLOR[0] } }), m.A), h("span", {}, h("i", { style: { background: TEAM_COLOR[1] } }), m.B)),
    lineChart({ x: xs, series: [{ name: m.A, color: TEAM_COLOR[0], values: R.map((r: any) => r.bA + r.gA) }, { name: m.B, color: TEAM_COLOR[1], values: R.map((r: any) => r.bB + r.gB) }],
      yMin: 0, yMax: top, yTicks: ticks, yFmt: (v) => k(v), xLabel: "Round", height: 220,
      tooltip: (i) => `<b>Round ${R[i].r}</b><br>${m.A}: ${k(R[i].bA)} credits + ${k(R[i].gA)} gear<br>${m.B}: ${k(R[i].bB)} credits + ${k(R[i].gB)} gear` })));

  const tbody = h("tbody");
  R.forEach((r: any) => {
    const aAtt = r.att === 1;
    tbody.append(h("tr", {},
      h("td", { class: "num" }, String(r.r)), h("td", { class: "num" }, `${r.a}–${r.b}`),
      buyCell(r, "A", aAtt), buyCell(r, "B", !aAtt),
      h("td", {}, h("span", { class: "dot", style: { background: r.w ? TEAM_COLOR[0] : TEAM_COLOR[1] } }), `${teamName(!!r.w)}`, h("div", { class: "small muted" }, how(r.how)))));
  });
  main.append(h("section", { class: "block" }, h("h2", {}, "Every buy, graded"),
    h("p", { class: "small muted" }, "Cost = map win chance lost compared with the best buy, given how the other team usually buys. ✔ = best buy, ≈ = within 0.1%. All in = spend everything (force and full give the same loadout). Pistol rounds and overtime have no decision to grade. Rounds marked ≈ have estimated gear (VLR did not publish player buys for them)."),
    h("div", { class: "table-scroll" }, h("table", { class: "data round-table" },
      h("thead", {}, h("tr", {}, h("th", {}, "Rd"), h("th", {}, "Score"), h("th", {}, m.A), h("th", {}, m.B), h("th", {}, "Round won by"))), tbody))));
}

function how(m: string) {
  return ({ elim: "elimination", boom: "spike detonated", defuse: "spike defused", time: "time ran out" } as any)[m] ?? "—";
}

function buyCell(r: any, T: "A" | "B", attacking: boolean): HTMLElement {
  const side = attacking ? "ATK" : "DEF";
  const L = T === "A" ? r.LA : r.LB, bank = T === "A" ? r.bA : r.bB, gear = T === "A" ? r.gA : r.gB;
  const buy = r[`buy${T}`], best = r[`best${T}`], cost = r[`c${T}`];
  const pistol = r.r === 1 || r.r === 13;
  const base = h("div", { class: "small muted" }, pistol ? `${side} · pistol round` : `${side} · ${k(bank)} + ${k(gear)} gear${r.ex ? "" : " ≈"}`);
  if (buy === undefined) return h("td", { class: "buy" }, h("div", {}, `${k(L)} loadout`), base);
  const opts = r[`o${T}`] as number[];
  const same = opts[buy] === opts[best];
  const q = r[`q${T}`] as number[];
  const tipText = q.map((v: number, i: number) => `${BUY_SHORT[i]}: ${pct(v, 1)}`).join(" · ");
  return h("td", { class: "buy", title: `Map win chance with each buy: ${tipText}` },
    h("div", {}, `${buyName(buy, opts)} `, h("span", { class: "muted small" }, `(${k(L)})`)),
    buy === best || same ? h("div", { class: "badge-good" }, "✔ best buy")
      : cost < 0.001 ? h("div", { class: "badge-good" }, `≈ as good as ${buyName(best, opts).toLowerCase()}`)
      : h("div", { class: cost > 0.01 ? "badge-bad" : "badge-warn" }, `✖ ${buyName(best, opts)} was better · −${(cost * 100).toFixed(1)}%`),
    base);
}
