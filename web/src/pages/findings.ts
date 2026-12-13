import { barChart } from "../charts";
import { BUYS, BUY_SHORT, TEAM_COLOR, getJSON, h, legendBuys, mixBar, pct, section, stat } from "../ui";

function verdict(c: any): HTMLElement {
  if (c.p !== undefined && c.p < 0.05 && c.logodds > 0) return h("span", { class: "badge-good" }, "✔ Confirmed by real results");
  if (c.p !== undefined && c.p < 0.05 && c.logodds < 0) return h("span", { class: "badge-bad" }, "✖ Real results disagree");
  if (c.n_follow < 100) return h("span", { class: "badge-warn" }, "◐ Too few teams do this to test it");
  return h("span", { class: "badge-warn" }, "◐ No clear difference in real results yet");
}

function compareBars(c: any): HTMLElement {
  const rows: [string, number, number, number][] = [
    ["Followed the advice", c.map_win_follow, c.model_V_follow, c.n_follow],
    ["Did what pros do", c.map_win_other, c.model_V_other, c.n_other],
  ];
  const box = h("div", { class: "finding compare" });
  for (const [name, real, model, n] of rows) {
    box.append(h("div", { class: "small" }, name, h("div", { class: "muted" }, `${n.toLocaleString("en-US")} teams`)),
      h("div", {},
        h("div", { class: "buy-row", style: { gridTemplateColumns: "1fr 60px" } },
          h("div", { class: "track" }, h("div", { class: "fill", style: { width: `${real * 100}%`, background: TEAM_COLOR[0] } }),
            h("div", { style: { position: "absolute", top: "0", bottom: "0", left: `${model * 100}%`, width: "2px", background: "#efefef" }, title: "Model's expectation before the buy" })),
          h("div", { class: "val" }, pct(real, 1)))));
  }
  return h("div", {}, box, h("div", { class: "small muted", style: { marginTop: "6px" } }, "Bar = maps they really won. White tick = what the model expected before the buy (it already knows the score and both banks)."));
}

export async function findingsPage(main: HTMLElement) {
  const s = await getJSON("summary.json");
  const ex = s.experiments;
  main.append(h("h1", {}, "What pros get wrong"),
    h("p", { class: "muted" }, `Every buy in ${s.rounds_audited.toLocaleString("en-US")} top-tier rounds (VCT 2021-2026) was graded against the solved game. Grades use the opponent's real buying habits, so a "cost" is map win chance a team actually left on the table.`));

  if (ex) {
    main.append(h("div", { class: "grid4" },
      stat(pct(ex.eq_vs_pro.win, 1), "solved buying vs pro buying", `±${(ex.eq_vs_pro.ci95 * 100).toFixed(1)} pts, ${ex.eq_vs_pro.maps.toLocaleString("en-US")} simulated maps, equal skill`),
      stat(pct(ex.br_vs_pro.win, 1), "best counter to pro habits", "a team that knows how pros buy and answers it"),
      stat(pct(ex.eq_vs_pro_weak80.win, 1), "if forcing is 20% worse than measured", "the advice still wins when the model is too kind to cheap buys"),
      stat(pct(ex.pro_vs_pro.win, 1), "pros vs pros (sanity check)", "should be 50%: the simulator has no built-in bias")));
  }

  for (const f of s.findings) {
    const c = f.check;
    main.append(h("section", { class: "block" },
      h("div", { style: { display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" } }, h("h2", {}, f.title), verdict(c)),
      h("p", {}, f.short),
      h("div", { class: "grid2" },
        h("div", {},
          h("div", { class: "row-label" }, `What pros did (${f.rounds.toLocaleString("en-US")} times)`), mixBar(f.pro_mix),
          h("div", { class: "row-label" }, "What the solved game picks"), mixBar(f.best_mix), legendBuys(),
          h("dl", { class: "kv", style: { marginTop: "10px" } },
            h("dt", {}, "Average cost of the pro choice"), h("dd", {}, `${(f.mean_cost * 100).toFixed(2)}% map win chance`),
            h("dt", {}, "Lost per 100 maps (all teams)"), h("dd", {}, `${f.cost_per_100_maps.toFixed(1)} maps' worth`))),
        h("div", {}, h("div", { class: "row-label" }, "Real check: maps won afterwards"), compareBars(c),
          c.p !== undefined ? h("p", { class: "small muted", style: { marginTop: "8px" } },
            `Controlling for the situation and both teams' strength that year: ${c.logodds >= 0 ? "+" : ""}${c.logodds} log-odds (±${c.se}), p = ${c.p}.`) : null))));
  }

  const rih = s.by_round_in_half.filter((r: any) => r.rih >= 2);
  main.append(section("Where the value goes",
    h("p", { class: "muted" }, "Average map win chance given away per team, by round within a half. Round 2 is the most expensive round in Valorant."),
    barChart({ labels: rih.map((r: any) => String(r.rih)), values: rih.map((r: any) => r.cost * 100), color: TEAM_COLOR[0],
      yMax: 1, yTicks: [0, 0.25, 0.5, 0.75, 1], yFmt: (v) => `${v}%`, xLabel: "Round within the half",
      tooltip: (i) => `Round ${rih[i].rih}: ${(rih[i].cost * 100).toFixed(2)}% per team<br>Pros save ${pct(rih[i].pro[0])}, solution saves ${pct(rih[i].best[0])}`, highlight: [0] })));

  const L = s.leaks;
  const tbl = h("table", { class: "data" },
    h("thead", {}, h("tr", {}, h("th", {}, "Pros bought ↓ / best was →"), ...BUYS.map((b) => h("th", { class: "r" }, b)))),
    h("tbody", {}, ...L.cost_per_map.map((row: number[], i: number) => h("tr", {}, h("td", {}, BUYS[i]),
      ...row.map((v, j) => h("td", { class: "r", style: { color: i === j ? "#9c9c9c" : v > 0.01 ? "#f18a59" : "#efefef" } },
        i === j ? `✔ ${L.count[i][j].toLocaleString("en-US")}` : `${(v * 100).toFixed(2)}% · ${L.count[i][j].toLocaleString("en-US")}`))))));
  main.append(section("The leak table",
    h("p", { class: "muted" }, "Each cell: map win chance lost per map (both teams together) and how many buys fell there. The diagonal is buys that matched the best one."),
    h("div", { class: "table-scroll" }, tbl)));

  const yrs = Object.keys(s.cost_by_year);
  main.append(h("div", { class: "grid2" },
    section("Are pros getting better?",
      h("p", { class: "muted" }, "Map win chance given away per team per map, by year. Slowly, yes."),
      barChart({ labels: yrs, values: yrs.map((y) => s.cost_by_year[y] * 100), color: TEAM_COLOR[0], yMax: 8, yTicks: [0, 2, 4, 6, 8], width: 420,
        yFmt: (v) => `${v}%`, tooltip: (i) => `${yrs[i]}: ${(s.cost_by_year[yrs[i]] * 100).toFixed(2)}% per team per map`, height: 240 })),
    section("Does it matter who is better?",
      h("p", { class: "muted" }, "Average solved buy mix on real situations, solved for an underdog (35% to win the map), even teams and a favourite (65%). The right buy barely depends on strength: it depends on money."),
      ...Object.entries(s.strength_mix).flatMap(([name, mix]) => [h("div", { class: "row-label" }, name), mixBar(mix as number[])]), legendBuys())));

  const cv = s.cost_validation;
  main.append(section("Do the grades mean anything?",
    h("p", { class: "muted" }, `If a costly buy really hurts, teams that buy worse than their opponent in a round should go on to win the map less often than the model expected. They do. Slope: ${cv.slope} (±${cv.se}). A slope of −1 would mean the grades are exactly right. Steeper means weaker teams also buy worse.`),
    barChart({ labels: cv.bins.map((b: any) => `${b.gap > 0 ? "+" : ""}${(b.gap * 100).toFixed(1)}`), values: cv.bins.map((b: any) => b.res * 100),
      color: TEAM_COLOR[0], yMin: -6, yMax: 6, yTicks: [-6, -3, 0, 3, 6], yFmt: (v) => `${v > 0 ? "+" : ""}${v}`, height: 220,
      xLabel: "Cost of your buy minus cost of theirs (points of map win chance)",
      tooltip: (i) => `${cv.bins[i].n.toLocaleString("en-US")} team-rounds<br>Won the map ${(cv.bins[i].res * 100).toFixed(1)} pts ${cv.bins[i].res >= 0 ? "more" : "less"} than expected` }),
    h("p", { class: "small muted" }, "Bars: how many points of map win chance real results landed above (up) or below (down) the model's expectation."),
    h("p", { class: "small muted" }, `Buy names: ${BUY_SHORT.join(", ")}.`)));
}
