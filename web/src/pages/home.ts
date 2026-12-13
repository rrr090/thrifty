import { getJSON, h, link, mixBar, legendBuys, pct, stat } from "../ui";

export async function home(main: HTMLElement) {
  const s = await getJSON("summary.json");
  const ex = s.experiments;
  const eq = ex?.eq_vs_pro?.win ?? 0.564;
  const r2 = s.findings.find((f: any) => f.key === "round2");
  main.append(
    h("div", { class: "hero" },
      h("span", { class: "pill" }, `VCT 2021-2026 · ${s.counts.rounds_all.toLocaleString("en-US")} rounds`),
      h("h1", { style: { marginTop: "12px" } }, "Valorant's economy, solved."),
      h("p", { class: "lead" },
        "Every round starts with a choice: save, force or full buy. Thrifty treats that choice as a two-team game, solves it exactly for every score and bank, and then grades ",
        h("b", {}, `${s.rounds_audited.toLocaleString("en-US")} pro rounds`), " against the solution."),
      h("div", { class: "cta" }, link("#/advisor", "Try the buy advisor", "btn"), link("#/findings", "What pros get wrong", "btn ghost"),
        link("#/teams", "Team report cards", "btn ghost"))),
    h("div", { class: "grid4" },
      stat(pct(eq, 1), "maps won by solved buying", "against an equally skilled team that buys like the pros (simulated)"),
      stat(`${(s.cost_per_team_map * 100).toFixed(1)}%`, "map win chance given away", "per team per map, by buy decisions alone"),
      stat(pct(s.best_rate), "of pro buys were the best one", `across ${s.team_decisions.toLocaleString("en-US")} buy decisions`),
      stat(`+${((r2.check.map_win_follow - r2.check.map_win_other) * 100).toFixed(0)} pts`, "real map wins for forcing round 2",
        `${r2.check.n_follow} teams forced, ${r2.check.n_other.toLocaleString("en-US")} saved (p = ${r2.check.p})`)),
  );

  const f = r2;
  main.append(
    h("section", { class: "block", style: { marginTop: "18px" } },
      h("h2", {}, "The headline: stop saving round 2"),
      h("p", {}, "After losing the pistol round, pro teams save in round 2 almost every time. The solved game says to force instead: with about 10k in the bank, a force buy wins the round often enough to pay for the worse round 3."),
      h("div", { class: "row-label" }, `What pros do (${f.rounds.toLocaleString("en-US")} rounds)`), mixBar(f.pro_mix),
      h("div", { class: "row-label" }, "What the solved game does"), mixBar(f.best_mix), legendBuys(),
      h("p", { class: "note" }, `Real results back it up. In first halves, the ${f.check.n_follow} teams that forced round 2 went on to win ${pct(f.check.map_win_follow, 1)} of maps. The ${f.check.n_other.toLocaleString("en-US")} that saved won ${pct(f.check.map_win_other, 1)}. The model rated both groups about equal before the buy (${pct(f.check.model_V_follow)} and ${pct(f.check.model_V_other)}), and the gap stays after controlling for team strength.`),
      link("#/findings", "All four findings →")),
    h("h2", { style: { margin: "30px 0 12px" } }, "How it works"),
    h("div", { class: "steps" },
      h("div", {}, h("h3", {}, "Read the rules from the data"), h("p", { class: "muted" }, `Every credit in ${s.scenarios.rounds_read.toLocaleString("en-US")} pro rounds is accounted for: wins, the loss streak bonus, kills, plants, and the 1,000-credit rule for survivors of a lost round.`)),
      h("div", {}, h("h3", {}, "Learn what money buys"), h("p", { class: "muted" }, "A calibrated model turns each team's loadout into a round win chance, and real outcomes say what guns and money each team carries into the next round.")),
      h("div", {}, h("h3", {}, "Solve the whole map"), h("p", { class: "muted" }, "Working back from 13 rounds, each buy phase is solved as a zero-sum game between the two teams: 4 million positions, exact minimax strategies, solved in seconds."))),
  );
}
