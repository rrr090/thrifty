import { calibration } from "../charts";
import { TEAM_COLOR, getJSON, h, k, pct, section } from "../ui";

export async function methodPage(main: HTMLElement) {
  const s = await getJSON("summary.json");
  const m = await getJSON("model.json");
  const v = s.validation;
  const wm = s.winmodel;
  main.append(h("div", { class: "kicker" }, "How it works"), h("h1", {}, "How do you 'solve' a buy phase?"),
    h("p", { class: "big-line" }, "Short version: work out what money really does in pro Valorant, then let a computer play every possible buy against every possible buy, from every score, until it knows the best move everywhere."));
  main.append(h("div", { class: "tool-cards" },
    h("div", { class: "tool" }, h("h3", {}, "1. Read the rules off the scoreboard"), h("p", {}, "I tracked every player's credits round to round in pro matches. Wins, loss bonus, kills, plants all add up to the credit, plus one sneaky rule: survive a lost round and you get 1,000 instead of the loss bonus.")),
    h("div", { class: "tool" }, h("h3", {}, "2. Learn what money buys"), h("p", {}, "A model learned from about 370,000 pro rounds how often a 10k buy beats a 24k buy, on attack and defense. Then real rounds tell me what each team walks away with: kills, plants, guns still in hand.")),
    h("div", { class: "tool" }, h("h3", {}, "3. Solve it backwards from 13"), h("p", {}, "Each round both teams pick a buy at the same time, like rock-paper-scissors with money. Starting from match point and working back to the pistol, the computer finds the unbeatable mix in about 4 million situations.")),
    h("div", { class: "tool" }, h("h3", {}, "4. Grade the pros"), h("p", {}, "For every real pro buy, compare it with the best buy in that exact spot. The difference, in chance to win the map, is the grade.")),
    h("div", { class: "tool" }, h("h3", {}, "5. Check it against reality"), h("p", {}, "Pros-vs-pros inside the simulator plays out like real VCT. And where real matches can test a take, I show whether they agree, even when they don't.")),
    h("div", { class: "tool" }, h("h3", {}, "6. Ship it to your browser"), h("p", {}, "The coach and cheat sheet run the same solver in TypeScript, right on this page, checked against the Python version on 300 real rounds."))));
  main.append(h("section", { class: "block", style: { marginTop: "18px" } }, h("h2", {}, "What it can't know"),
    h("ul", {},
      h("li", {}, "It sees a buy as a credit number. Five Spectres, or two Vandals plus three Sheriffs: both count as about 16k."),
      h("li", {}, "It assumes both teams are equally good unless you tell the coach otherwise. Aim, comms and that one Jett don't show up in an economy."),
      h("li", {}, "The simulated head-to-heads happen inside the model. That's why every hot take also gets a real-match check."))));
  const nerd = h("details", { class: "nerd" }, h("summary", { style: { fontSize: "18px", fontFamily: "var(--display)", color: "var(--green)", margin: "10px 0" } }, "Open the nerd stuff: data, models, checks"));
  main.append(nerd);

  nerd.append(section("1. The data",
    h("p", {}, `${s.counts.rounds_all.toLocaleString("en-US")} rounds from ${s.counts.maps_all.toLocaleString("en-US")} maps (VCT 2021-2026, Kaggle dataset compiled from public match pages). For every round: each team's loadout value, credits left after buying, and how the round ended. From 2023 on, ${pct(s.counts.exact_share_2023)} of rounds also have every player's buy, which makes the economy exact. Maps whose round list runs past the deciding round were dropped. Analysis uses top-tier play (franchised VCT, Masters, Champions): ${s.rounds_audited.toLocaleString("en-US")} rounds graded.`),
    h("p", { class: "muted" }, "Team bank = credits spent + credits left. Gear carried = loadout value − credits spent. Where player buys are missing, total worth (loadout + credits left) is still exact and only the split into gear and credits is estimated.")));

  const r = m.rules;
  nerd.append(section("2. The rules, read from the data",
    h("p", {}, "Each team's next-round bank must equal what it kept plus its income. Solving that for every round with full player buys pins down the rules exactly, including one most players don't know:"),
    h("table", { class: "data" }, h("tbody", {},
      ...[["Round win", `${r.win.toLocaleString("en-US")} per player`], ["Round loss", `${r.loss.join(" / ")} for 1st / 2nd / 3rd+ loss in a row, reset by a win and at half time`],
        ["Alive at the end of a lost round", `${r.survivor.toLocaleString("en-US")} instead of the loss bonus (saving has a price)`], ["Kill", `${r.kill} each`],
        ["Spike planted", `${r.plant} to every attacker, win or lose`], ["Cap", `${r.cap.toLocaleString("en-US")} per player. Team banks above ~${k(r.soft_start)} lose credits to the cap (fitted)`]]
        .map(([a, b]) => h("tr", {}, h("td", {}, a), h("td", {}, b))))),
    h("p", { class: "small muted", style: { marginTop: "10px" } }, `${s.scenarios.rounds_read.toLocaleString("en-US")} rounds were decoded exactly into kills, plant and survivors this way.`)));

  nerd.append(section("3. What money buys: the round model",
    h("div", { class: "grid2" },
      h("div", {},
        h("p", {}, "LightGBM learns the attackers' round win chance from both loadout values, with monotone constraints: more gear never lowers your chance. Trained on 2021-2025, tested on all of 2026:"),
        h("table", { class: "data" }, h("thead", {}, h("tr", {}, h("th", {}, "Model"), h("th", { class: "r" }, "Log loss"), h("th", { class: "r" }, "Brier"))),
          h("tbody", {}, ...[["Always the average", wm.base_rate], ["Logistic regression", wm.logistic], ["Thrifty round model", wm.thrifty]].map(([n, x]: any) =>
            h("tr", {}, h("td", {}, n), h("td", { class: "r" }, x.log_loss.toFixed(4)), h("td", { class: "r" }, x.brier.toFixed(4)))))),
        h("p", { class: "small muted", style: { marginTop: "8px" } }, "A tier flag separates 2021-22 Challengers rounds, where ecos convert less often, from top-tier play.")),
      h("div", {}, h("div", { class: "row-label" }, `Calibration on 2026 (${wm.test_rounds.toLocaleString("en-US")} rounds)`), calibration(wm.calibration.map((c: any) => ({ pred: c.pred, real: c.real, n: c.n })), TEAM_COLOR[0])))));

  nerd.append(section("4. What a round leaves behind",
    h("p", {}, "For each kind of round (winner's side × both teams' buy levels) the model keeps 12 typical outcomes from real rounds: kills for each team, plant, survivors, and the share of each team's loadout still alive next round. Each outcome is the average of one slice of the real rounds, so average income and gear carried over match the data exactly. Check on real rounds with exact buys:"),
    v ? h("div", { class: "table-scroll" }, h("table", { class: "data" }, h("thead", {}, h("tr", {}, ...["Team", "Rounds", "Next bank: model", "real", "Gear kept: model", "real"].map((t, i) => h("th", { class: i ? "r" : "" }, t)))),
      h("tbody", {}, ...v.transitions.map((t: any) => h("tr", {}, h("td", {}, `${t.side}, ${t.result}`), h("td", { class: "r" }, t.n.toLocaleString("en-US")),
        h("td", { class: "r" }, t.bank_pred.toLocaleString("en-US")), h("td", { class: "r" }, t.bank_real.toLocaleString("en-US")), h("td", { class: "r" }, t.gear_pred.toLocaleString("en-US")), h("td", { class: "r" }, t.gear_real.toLocaleString("en-US"))))))) : null));

  nerd.append(section("5. Solving the map",
    h("p", {}, `State before a round: score, each team's credits and carried gear, and who is on a loss streak. Each team picks one of four buys at the same time. Save tops the loadout up to ${k(m.targets[0][0])}-${k(m.targets[1][0])}, light to ${k(m.targets[0][1])}, force to ${k(m.targets[0][2])}, and full to ${k(m.targets[1][3])} on attack or ${k(m.targets[0][3])} on defense, which is what top teams spend when money is no object. A team can't spend money it doesn't have and keeps any gear it already carries.`),
    h("p", {}, "Every round moves the score forward, so the map is solved exactly by backward induction from 13 rounds. At each state the 4×4 buy game is solved for its minimax strategies (support enumeration, checked against linear programming on 5,000 games). The economy resets at half time, so the first half only needs the 13 second-half pistol values. About 4 million states, solved in seconds with Numba. Values between grid points are read by 4-D linear interpolation. A grid twice as fine agrees on 97% (team A) and 98.5% (team B) of recommended buys."),
    h("p", { class: "muted" }, "The same tables were solved for an underdog and a favourite by shifting every round's win chance in log-odds (35% and 65% to win the map before it starts).")));

  if (v) {
    const pw = v.pro_world;
    nerd.append(section("6. Does the model world look like VCT?",
      h("p", {}, "A second model learns how pros actually buy (LightGBM, 90% accurate on 2026 buys). Playing pro habits against pro habits inside the simulator should reproduce real top-tier play:"),
      h("table", { class: "data" }, h("thead", {}, h("tr", {}, h("th", {}, ""), h("th", { class: "r" }, "Simulated"), h("th", { class: "r" }, "Real VCT"))),
        h("tbody", {},
          h("tr", {}, h("td", {}, "Attackers win a (non-pistol) round"), h("td", { class: "r" }, pct(pw.sim.attack_round_win, 1)), h("td", { class: "r" }, pct(pw.real.attack_round_win, 1))),
          h("tr", {}, h("td", {}, "First-half attackers win the map"), h("td", { class: "r" }, pct(pw.sim.first_attack_map_win, 1)), h("td", { class: "r" }, pct(pw.real.first_attack_map_win, 1))),
          h("tr", {}, h("td", {}, "Average attack loadout"), h("td", { class: "r" }, pw.sim.L_att.toLocaleString("en-US")), h("td", { class: "r" }, pw.real.L_att.toLocaleString("en-US"))),
          h("tr", {}, h("td", {}, "Average defense loadout"), h("td", { class: "r" }, pw.sim.L_def.toLocaleString("en-US")), h("td", { class: "r" }, pw.real.L_def.toLocaleString("en-US"))),
          h("tr", {}, h("td", {}, "Full buy vs full buy rounds"), h("td", { class: "r" }, pct(pw.sim.mix[3][3], 1)), h("td", { class: "r" }, pct(pw.real.mix[3][3], 1))))),
      h("div", { class: "grid2", style: { marginTop: "14px" } },
        h("div", {}, h("p", {}, "The solved map values, before each real round, against who actually won the map:"),
          h("p", { class: "small muted" }, "The values are less extreme than reality because they assume equal teams. In real games the team ahead is usually also the better team.")),
        calibration(v.map_calibration, TEAM_COLOR[0]))));
  }

  nerd.append(section("7. Limits",
    h("ul", {},
      h("li", {}, "A loadout is one number. Two 16k buys (five Spectres or two rifles and three Sheriffs) count the same. Inside each value range, the round model is calibrated on real buys."),
      h("li", {}, "Grades assume equally good teams. The underdog and favourite solves show that strength changes the right buy very little."),
      h("li", {}, "Only four buy levels. Real teams fine-tune who buys what and drop weapons to each other; the team total is what is modelled."),
      h("li", {}, "Both teams are assumed to know each other's money roughly, which pros track from the kill feed and buy history."),
      h("li", {}, "Simulated head-to-head results happen inside the model. That is why each finding also gets a real-data check, and why the ones that can't be checked yet are marked."))));
}
