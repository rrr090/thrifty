import { barChart } from "../charts";
import { BUYS, TEAM_COLOR, getJSON, h, legendBuys, mixBar, pct } from "../ui";

// Plain-words version of each take: why the solver thinks it, in gamer terms.
const WHY: Record<string, string> = {
  round2: "With about 10k after a lost pistol, Sheriffs, light shields and a couple of Spectres win the round surprisingly often against SMG-armed winners. Winning it breaks their economy. Losing it only makes round 3 a bit worse, because the loss bonus keeps paying you.",
  allin: "After a lost gun round with 16-20k, pros often buy half and keep money back for a full buy next round. The solver says holding money is worth less than it feels: rounds you give up now cost more than the slightly better buy later.",
  bonus: "You won the pistol and the anti-eco, and the classic move is to keep your SMGs for a 'bonus' round. The solver would rather you buy rifles: the other team is on a full buy by now, and SMGs lose that fight too often.",
  antieco: "When the other team is broke, a full buy is overkill. Spectres and shields win almost as often and leave thousands in the bank for the next gun round.",
};

function verdict(c: any): HTMLElement {
  if (c.p !== undefined && c.p < 0.05 && c.logodds > 0) return h("span", { class: "badge-good" }, "✔ Real matches agree");
  if (c.p !== undefined && c.p < 0.05 && c.logodds < 0) return h("span", { class: "badge-bad" }, "✖ Real matches disagree");
  if (c.n_follow < 100) return h("span", { class: "badge-warn" }, "◐ Almost nobody does this, so no real-match test yet");
  return h("span", { class: "badge-warn" }, "◐ Solver says yes, real matches can't tell yet");
}

function realCheck(c: any, title: string): HTMLElement {
  const rows: [string, number, number, number][] = [
    ["Teams that did it", c.map_win_follow, c.model_V_follow, c.n_follow],
    ["Teams that didn't", c.map_win_other, c.model_V_other, c.n_other],
  ];
  return h("div", {},
    h("div", { class: "row-label" }, `Did it work in real matches? Maps won after this spot:`),
    ...rows.map(([name, real, model, n]) => h("div", { class: "reveal-row", style: { gridTemplateColumns: "150px 1fr 56px" } },
      h("span", {}, name, h("span", { class: "muted small" }, ` (${n.toLocaleString("en-US")})`)),
      h("div", { class: "track", style: { position: "relative" } }, h("div", { class: "fill", style: { width: `${real * 100}%`, background: TEAM_COLOR[0] } }),
        h("div", { title: `Expected before the buy: ${pct(model)}`, style: { position: "absolute", top: "-3px", bottom: "-3px", left: `${model * 100}%`, width: "3px", background: "#efefef", borderRadius: "2px" } })),
      h("b", { class: "num", style: { textAlign: "right" } }, pct(real)))),
    h("div", { class: "small muted" }, "White line = where that group was expected to finish before the buy, given the score and money. Beating your line is what counts."),
    h("details", { class: "nerd" }, h("summary", {}, "Nerd stuff"),
      h("p", { class: "small muted" }, `${title}. Before the buy, the model expected ${pct(c.model_V_follow, 1)} and ${pct(c.model_V_other, 1)} for the two groups, so they started in similar spots. Logistic regression of the map result on following the advice, controlling for the situation (the model's map value) and both teams' strength that year: ${c.logodds >= 0 ? "+" : ""}${c.logodds} log-odds (±${c.se}), p = ${c.p}.`)));
}

export async function findingsPage(main: HTMLElement) {
  const s = await getJSON("summary.json");
  const ex = s.experiments;
  main.append(h("div", { class: "kicker" }, "Hot takes"), h("h1", {}, "Where pros throw in the buy menu"),
    h("p", { class: "big-line" }, `I graded ${s.rounds_audited.toLocaleString("en-US")} pro rounds against the solved game. Most buys are fine. These four spots are where the money really leaks. For each one I also checked what happened in real matches, because a model saying so isn't proof.`));

  s.findings.forEach((f: any, i: number) => {
    const c = f.check;
    main.append(h("section", { class: "block take" },
      h("div", { class: "take-head" }, h("div", {}, h("div", { class: "take-num" }, `Take #${i + 1}`), h("h2", { style: { margin: 0 } }, f.title)), verdict(c)),
      h("p", { class: "big-line", style: { margin: 0 } }, WHY[f.key] ?? f.short),
      h("div", { class: "grid2" },
        h("div", {},
          h("div", { class: "row-label" }, "What pros did"), mixBar(f.pro_mix),
          h("div", { class: "row-label" }, "What the solver does"), mixBar(f.best_mix), legendBuys(),
          h("p", { class: "small muted" }, `Seen ${f.rounds.toLocaleString("en-US")} times. Each time costs about ${(f.mean_cost * 100).toFixed(1)}% chance to win the map.`)),
        realCheck(c, f.title))));
  });

  const rih = s.by_round_in_half.filter((r: any) => r.rih >= 2);
  main.append(h("section", { class: "block" },
    h("h2", {}, "Round 2 is where it hurts most"),
    h("p", { class: "muted" }, "How much chance to win the map each team gives away with its buy, by round of the half. Round 2 is double anything else."),
    barChart({ labels: rih.map((r: any) => String(r.rih)), values: rih.map((r: any) => r.cost * 100), color: "#f5c542",
      yMax: 1, yTicks: [0, 0.5, 1], yFmt: (v) => `${v}%`, xLabel: "Round of the half",
      tooltip: (i) => `Round ${rih[i].rih}: ${(rih[i].cost * 100).toFixed(2)}% per team<br>Pros save ${pct(rih[i].pro[0])} of the time, the solver ${pct(rih[i].best[0])}`, highlight: [0] })));

  const yrs = Object.keys(s.cost_by_year);
  main.append(h("div", { class: "grid2" },
    h("section", { class: "block" }, h("h2", {}, "Are pros getting better?"),
      h("p", { class: "muted" }, "Chance to win the map thrown away per team per map, each year. A little, yes."),
      barChart({ labels: yrs, values: yrs.map((y) => s.cost_by_year[y] * 100), color: TEAM_COLOR[0], yMax: 8, yTicks: [0, 4, 8], width: 420,
        yFmt: (v) => `${v}%`, tooltip: (i) => `${yrs[i]}: ${(s.cost_by_year[yrs[i]] * 100).toFixed(1)}% per team per map`, height: 240 })),
    h("section", { class: "block" }, h("h2", {}, "Underdogs, favourites, whatever"),
      h("p", { class: "muted" }, "I also solved the game for an underdog (35% to win the map) and a favourite (65%). The right buy barely changes. It's about money, not who's better."),
      ...Object.entries(s.strength_mix).flatMap(([name, mix]) => [h("div", { class: "row-label" }, name), mixBar(mix as number[])]), legendBuys())));

  if (ex) {
    main.append(h("section", { class: "block" },
      h("h2", {}, "So how much is all this worth?"),
      h("p", { class: "big-line" }, `I simulated thousands of maps between two equally good teams: one buys like the solver, one buys the way pros actually do. The solver team wins `, h("b", { class: "gold" }, `${Math.round(ex.eq_vs_pro.win * 100)} out of 100`),
        `. Even if I make cheap buys 20% worse than the data says, it still wins ${Math.round(ex.eq_vs_pro_weak80.win * 100)}.`),
      h("details", { class: "nerd" }, h("summary", {}, "Nerd stuff"),
        h("table", { class: "data" }, h("tbody", {},
          ...[["Solver vs pro habits", ex.eq_vs_pro], ["Best counter to pro habits", ex.br_vs_pro], ["Solver vs pros, cheap buys 10% worse", ex.eq_vs_pro_weak90],
            ["Solver vs pros, cheap buys 20% worse", ex.eq_vs_pro_weak80], ["Pros vs pros (should be 50%)", ex.pro_vs_pro]]
            .map(([n, x]: any) => h("tr", {}, h("td", {}, n), h("td", { class: "r" }, `${pct(x.win, 1)} ± ${(x.ci95 * 100).toFixed(1)}`), h("td", { class: "r muted" }, `${x.maps.toLocaleString("en-US")} maps`))))),
        h("p", { class: "small muted" }, `Do the grades mean anything? Teams whose buy was worse than their opponent's in a round went on to lose the map more often than the model expected: slope ${s.cost_validation.slope} (±${s.cost_validation.se}) per unit of cost gap (−1 would be exactly right).`),
        h("p", { class: "small muted" }, `Where the leaks sit (pros' buy vs best buy, map win chance lost per map): ${s.leaks.cost_per_map.flatMap((row: number[], i: number) => row.map((v, j) => (i !== j && v > 0.01 ? `${BUYS[i]} instead of ${BUYS[j].toLowerCase()} ${(v * 100).toFixed(1)}%` : ""))).filter(Boolean).join(", ")}.`))));
  }
}
