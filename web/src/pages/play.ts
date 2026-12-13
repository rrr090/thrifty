import { BUY_COLOR, getJSON, h, k, link, pct } from "../ui";

export interface Option { buy: number; name: string; L: number; q: number }
export interface Question {
  map_id: number; round: number; event: string; stage: string; map: string; year: number;
  team: string; opp: string; score: [number, number]; side: "attack" | "defense";
  bank: number; gear: number; obank: number; ogear: number; streak: number; ostreak: number;
  options: Option[]; pro: number; best: number; won_round: number; won_map: number;
}

function situation(q: Question): string {
  const [a, b] = q.score;
  const where = a === b ? `It's ${a}–${b}` : a > b ? `You're up ${a}–${b}` : `You're down ${a}–${b}`;
  let last = "";
  if (q.streak >= 3) last = "and you've lost three in a row.";
  else if (q.streak === 2) last = "and you've lost the last two.";
  else if (q.streak === 1) last = q.round === 2 || q.round === 14 ? "and you just lost the pistol." : "and you just lost a round.";
  else if (q.ostreak >= 1) last = q.round === 3 || q.round === 15 ? "and you won both rounds so far this half." : "and you just won a round.";
  return `${where}, ${last}`;
}

function optionName(q: Question, buy: number) {
  return q.options.find((o) => o.buy === buy)?.name ?? "?";
}

/** One question card. onAnswer fires once with (picked the solver's buy, picked the pros' buy). */
export function questionCard(q: Question, onAnswer?: (best: boolean, pro: boolean) => void): HTMLElement {
  const side = q.side === "attack" ? h("span", { class: "chip atk" }, "Attacking") : h("span", { class: "chip def" }, "Defending");
  const card = h("div", { class: "card-q" });
  const reveal = h("div", { class: "reveal", "aria-live": "polite" });
  const buttons: HTMLButtonElement[] = [];
  const choices = h("div", { class: "choices" });
  for (const o of q.options) {
    const left = q.bank - (o.L - q.gear);
    const b = h("button", { class: "choice", type: "button" }, h("b", {}, o.name), h("span", {}, `${k(o.L)} loadout · ${k(Math.max(0, left))} left`)) as HTMLButtonElement;
    b.addEventListener("click", () => answer(o.buy, b));
    buttons.push(b);
    choices.append(b);
  }
  card.append(
    h("div", { class: "q-meta" }, h("span", { class: "chip" }, `${q.event.replace(/^Champions Tour \d+: |^VCT \d+: /, "")} ${q.year}`),
      h("span", { class: "chip" }, q.map), h("span", { class: "chip" }, `Round ${q.round}`), side),
    h("div", { class: "q-title" }, `You're ${q.team} against ${q.opp}. ${situation(q)}`),
    h("div", { class: "money" },
      h("div", {}, h("div", { class: "who" }, "Your team"), h("div", { class: "amt" }, h("span", { class: "coin", "aria-hidden": "true" }), q.bank.toLocaleString("en-US")),
        h("div", { class: "sub" }, q.gear > 500 ? `+ ${k(q.gear)} of guns still in hand` : "no guns left over")),
      h("div", {}, h("div", { class: "who" }, q.opp), h("div", { class: "amt" }, h("span", { class: "coin", "aria-hidden": "true" }), q.obank.toLocaleString("en-US")),
        h("div", { class: "sub" }, q.ogear > 500 ? `+ ${k(q.ogear)} of guns still in hand` : "no guns left over"))),
    h("div", { class: "row-label" }, "What do you buy?"),
    choices, reveal);

  function answer(pick: number, btn: HTMLButtonElement) {
    buttons.forEach((b) => (b.disabled = true));
    btn.classList.add("picked");
    const bestIdx = q.options.findIndex((o) => o.buy === q.best);
    buttons[bestIdx]?.classList.add("best");
    const gotIt = pick === q.best;
    const proRight = q.pro === q.best;
    const top = Math.max(...q.options.map((o) => o.q));
    const lo = Math.max(0, Math.min(...q.options.map((o) => o.q)) - 0.06);
    reveal.append(
      h("div", { class: "verdict-line", style: { color: gotIt ? "#53c556" : "#f5c542" } },
        gotIt ? "Nice, that's the solver's buy." : `The solver goes ${optionName(q, q.best).toLowerCase()} here.`),
      h("p", { style: { margin: "0" } },
        `${q.team} went ${optionName(q, q.pro).toLowerCase()}${proRight ? " too" : ""}, `,
        h("b", {}, q.won_round ? "won the round" : "lost the round"),
        ` and ${q.won_map ? "went on to win the map" : "lost the map"}.`,
        proRight ? "" : ` By the solver's math that buy cost them ${((top - (q.options.find((o) => o.buy === q.pro)?.q ?? top)) * 100).toFixed(1)}% chance to win the map.`),
      ...q.options.map((o) => h("div", { class: "reveal-row" },
        h("span", {}, o.name, o.buy === q.pro ? h("span", { class: "muted small" }, " (pros)") : null),
        h("div", { class: "track" }, h("div", { class: "fill", style: { width: `${((o.q - lo) / Math.max(0.01, top - lo)) * 100}%`, background: o.buy === q.best ? "#53c556" : BUY_COLOR[Math.min(o.buy, 3)] } })),
        h("b", { class: "num", style: { textAlign: "right" } }, pct(o.q)))),
      h("div", { class: "small muted" }, `Chance to win the map with each buy, if ${q.opp} buys the way pros usually do.`),
    );
    onAnswer?.(gotIt, pick === q.pro);
  }
  return card;
}

export async function loadQuiz(): Promise<Question[]> {
  return getJSON("quiz.json");
}

function shuffle<T>(xs: T[]): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export async function playPage(main: HTMLElement) {
  const all = await loadQuiz();
  main.append(h("div", { class: "kicker" }, "The quiz"), h("h1", {}, "Save or force?"),
    h("p", { class: "big-line" }, "Ten real buy decisions from pro VCT matches, 2024 to 2026. Pick a buy, then see what the pro team did, what my solver says, and how the round actually went. Sometimes the pros are right. Sometimes they really aren't."));
  const stage = h("div");
  main.append(stage);
  const start = () => {
    const qs = shuffle(all).slice(0, 10);
    let i = 0, mine = 0, pros = 0, agreedPro = 0;
    const log: { q: Question; best: boolean }[] = [];
    const score = h("div", { class: "score-pill" });
    const draw = () => {
      score.replaceChildren(h("span", {}, `Question ${Math.min(i + 1, 10)} of 10`), h("span", { class: "gold" }, `You: ${mine}`), h("span", {}, `Pros: ${pros}`));
      if (i >= qs.length) return finish();
      const q = qs[i];
      const next = h("button", { class: "btn", type: "button", style: { marginTop: "14px", display: "none" } }, i === 9 ? "See my result" : "Next round →");
      next.addEventListener("click", () => { i++; draw(); window.scrollTo({ top: 0 }); });
      const card = questionCard(q, (best, pro) => {
        log.push({ q, best });
        if (best) mine++;
        if (q.pro === q.best) pros++;
        if (pro) agreedPro++;
        score.firstChild && draw2();
        next.style.display = "inline-block";
      });
      const draw2 = () => score.replaceChildren(h("span", {}, `Question ${i + 1} of 10`), h("span", { class: "gold" }, `You: ${mine}`), h("span", {}, `Pros: ${pros}`));
      stage.replaceChildren(score, h("div", { style: { marginTop: "14px", maxWidth: "760px" } }, card, next));
    };
    const finish = () => {
      const verdict = mine > pros ? "You out-bought the pros." : mine === pros ? "Dead even with the pros." : "The pros edged you this time.";
      const text = `Thrifty quiz: I matched the solver on ${mine}/10 buys. The pros got ${pros}/10.`;
      const copy = h("button", { class: "btn ghost", type: "button" }, "Copy my score");
      copy.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(text); copy.textContent = "Copied"; } catch { copy.textContent = text; }
      });
      stage.replaceChildren(h("section", { class: "block", style: { maxWidth: "760px" } },
        h("div", { class: "kicker" }, "Final score"),
        h("h2", { style: { fontSize: "40px" } }, `${mine} / 10`),
        h("p", { class: "big-line" }, `${verdict} The pro teams in these exact spots made the solver's buy ${pros} out of 10 times, and you copied the pros ${agreedPro === 1 ? "once" : `${agreedPro} times`}.`),
        h("div", { class: "recap" }, ...log.map(({ q: x, best }) => h("div", {},
          h("b", { style: { color: best ? "#53c556" : "#f5c542" } }, best ? "✔" : "✖"),
          h("span", {}, `${x.team} vs ${x.opp}, round ${x.round}`),
          h("span", { class: "muted small" }, `solver: ${optionName(x, x.best).toLowerCase()} · pros: ${optionName(x, x.pro).toLowerCase()}`)))),
        h("div", { class: "cta" }, h("button", { class: "btn", type: "button", onclick: start }, "Play again"), copy, link("#/takes", "Why the solver thinks that", "btn ghost"))));
    };
    draw();
  };
  start();
}
