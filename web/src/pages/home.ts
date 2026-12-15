import { getJSON, h, link, mixBar, legendBuys, pct } from "../ui";
import { loadQuiz, questionCard } from "./play";

const TOOLS: [string, string, string][] = [
  ["#/captain", "Captain mode", "A full map where you call every buy, every drop and every retake. Can you out-buy the solver?"],
  ["#/play", "Play the quiz", "Ten real pro buy rounds. Make the call, then see who was right."],
  ["#/coach", "Ask the coach", "Plug in the score and both banks. Get the buy, solved on the spot."],
  ["#/cheatsheet", "Cheat sheet", "A blackjack-style card for when to save and when to go all in."],
  ["#/takes", "Hot takes", "Where pros lose games in the buy menu, and which takes real matches back up."],
  ["#/teams", "Team report cards", "Every VCT team graded on its buys. Who's the thriftiest?"],
  ["#/matches", "Replays", "Any pro map, round by round: money, buys and win chance."],
];

export async function home(main: HTMLElement) {
  const [s, quiz] = await Promise.all([getJSON("summary.json"), loadQuiz()]);
  const ex = s.experiments;
  const r2 = s.findings.find((f: any) => f.key === "round2");
  // Open on the classic: round 2, lost pistol, pros saved, solver forces.
  const classic = quiz.find((q) => (q.round === 2 || q.round === 14) && q.streak === 1 && q.pro === 0 && q.best > 0)
    ?? quiz[0];

  main.append(
    h("div", { class: "hero-grid" },
      h("div", {},
        h("div", { class: "kicker" }, "A Valorant economy side project"),
        h("h1", {}, "Save or force?"),
        h("p", { class: "big-line" },
          "Every round starts with the same argument in voice comms. I turned it into a game between the two teams, solved it for every score and bank, then checked every pro buy since 2021 against the answer."),
        h("p", { class: "big-line" },
          "Turns out pros leave about ", h("b", { class: "gold" }, `${Math.round(s.cost_per_team_map * 100)}%`),
          " of their chance to win each map in the buy menu."),
        h("div", { class: "cta" }, link("#/captain", "Play Captain mode", "btn"), link("#/play", "Quick quiz", "btn ghost"))),
      h("div", {}, h("div", { class: "row-label" }, "Try one. This really happened:"), questionCard(classic))),
  );

  main.append(h("div", { class: "tool-cards", style: { marginTop: "10px" } },
    ...TOOLS.map(([href, title, text], i) => h("a", { href, class: i === 0 ? "tool feature" : "tool" }, h("h3", {}, title), h("p", {}, text)))));

  main.append(
    h("section", { class: "block", style: { marginTop: "26px" } },
      h("div", { class: "take-num" }, "The spiciest take"),
      h("h2", {}, "Stop saving round 2"),
      h("p", {}, "You lose the pistol, you've got about 10k, so you save. Everyone does it. The solver hates it: with 10k a force buy wins the round often enough to be worth a worse round 3."),
      h("div", { class: "row-label" }, "Pros after losing the pistol"), mixBar(r2.pro_mix),
      h("div", { class: "row-label" }, "The solver"), mixBar(r2.best_mix), legendBuys(),
      h("p", { class: "note" },
        `And real matches agree. The few teams that did force round 2 (${r2.check.n_follow} of them) won ${pct(r2.check.map_win_follow)} of those maps. Teams that saved won ${pct(r2.check.map_win_other)}. That gap holds up even after accounting for which teams are just better.`),
      link("#/takes", "More hot takes →")),
    h("section", { class: "block" },
      h("h2", {}, "Fun numbers"),
      h("div", { class: "grid3" },
        h("div", {}, h("div", { class: "stat-value gold" }, "2 in 3"), h("p", { class: "muted" }, "pro buys are the best one available. The rest cost something.")),
        h("div", {}, h("div", { class: "stat-value gold" }, ex ? `${Math.round(ex.eq_vs_pro.win * 100)} / 100` : "56 / 100"),
          h("p", { class: "muted" }, "maps won by a team that buys like the solver against an equally good team that buys like the pros (simulated).")),
        h("div", {}, h("div", { class: "stat-value gold" }, "1,000"),
          h("p", { class: "muted" }, "credits for surviving a lost round instead of the loss bonus. Found it hiding in the data; easy to miss in game."))),
      h("p", { class: "small muted", style: { margin: "6px 0 0" } }, "Curious how any of this works? ", link("#/how", "Here's the short version, plus the nerd stuff."))),
  );
}
