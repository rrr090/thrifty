import { BUY_COLOR, buyName, h, hideTip, k, moveTip, pct, showTip } from "../ui";

// What the solved buy does with the money you have.
const DECISIONS = ["Save", "Spend part", "Spend it all (or full buy)"];
const DECISION_COLOR = [BUY_COLOR[0], BUY_COLOR[2], BUY_COLOR[3]];
function decision(i: number, L: number[]): number {
  if (L[3] < 6000 || i === 0) return 0;      // broke, or keeping the money
  return L[i] < L[3] ? 1 : 2;
}
import { adviseYou, getEngine, seg, slider, type YouState } from "./advisor";

const SPOTS: [string, Partial<YouState>][] = [
  ["Round 2 (lost pistol)", { you: 0, them: 1, last: 3 }],
  ["Early, behind 1-3", { you: 1, them: 3, last: 3 }],
  ["Mid-half, 4-4", { you: 4, them: 4, last: 3 }],
  ["Last round of half, 5-6", { you: 5, them: 6, last: 3 }],
  ["Second half, 9-9", { you: 9, them: 9, last: 3 }],
  ["Their match point, 10-12", { you: 10, them: 12, last: 3 }],
];

export async function chartPage(main: HTMLElement) {
  const st: YouState = { you: 4, them: 4, side: "attack", bank: 0, gear: 0, obank: 0, ogear: 12000, last: 3, strength: 1 };
  main.append(h("div", { class: "kicker" }, "Cheat sheet"), h("h1", {}, "When to save, when to send it"),
    h("p", { class: "big-line" }, "Blackjack players have a basic strategy card. Here's one for Valorant. You just lost a round, so no guns carried over. Find your money across, theirs up the side, and the square tells you what to do. Hover for details."));
  const controls = h("section", { class: "block" });
  const out = h("section", { class: "block" });
  main.append(controls, out);
  let spot = 2;
  controls.append(
    h("div", { class: "field" }, h("label", {}, "Situation"), seg(SPOTS.map((s) => s[0]), spot, (i) => { spot = i; draw(); })),
    h("div", { class: "controls", style: { marginTop: "14px" } },
      h("div", { class: "field" }, h("label", {}, "Your side"), seg(["Attack", "Defense"], 0, (i) => { st.side = i ? "defense" : "attack"; draw(); })),
      h("div", { class: "field" }, h("label", {}, "Your team vs theirs"), seg(["Underdog", "Even", "Favourite"], 1, (i) => { st.strength = i; draw(); })),
      slider("Gear they kept from the round they won", 0, 24000, 1000, st.ogear, (v) => v.toLocaleString("en-US"), (v) => { st.ogear = v; schedule(); }).el),
  );
  const e = await getEngine();
  let timer = 0;
  const schedule = () => { clearTimeout(timer); timer = window.setTimeout(draw, 150); };
  let run = 0;
  async function draw() {
    const my = ++run;
    Object.assign(st, SPOTS[spot][1]);
    const xs: number[] = [], ys: number[] = [];
    for (let v = 0; v <= 30000; v += 1500) xs.push(v);
    for (let v = 40000; v >= 0; v -= 2000) ys.push(v);
    out.replaceChildren(h("div", { class: "loading" }, "Solving…"));
    const cells: { best: number; mix: number[]; value: number; L: number[] }[][] = [];
    for (const oy of ys) {
      const row = [];
      for (const bx of xs) {
        const r = await adviseYou(e, { ...st, bank: bx, obank: oy });
        if (!r) { out.replaceChildren(h("p", {}, "No buy to solve here.")); return; }
        const mix = r.mine;
        row.push({ best: mix.indexOf(Math.max(...mix)), mix, value: r.value, L: r.L });
      }
      cells.push(row);
      if (my !== run) return;
    }
    const grid = h("div", { class: "heat", style: { gridTemplateColumns: `repeat(${xs.length}, 1fr)` }, role: "img", "aria-label": "Strategy chart" });
    cells.forEach((row, yi) => row.forEach((c, xi) => {
      const mixed = c.mix.filter((p) => p > 0.02).length > 1;
      const d = h("div", { class: mixed ? "mixed" : "", style: { background: DECISION_COLOR[decision(c.best, c.L)] } });
      d.addEventListener("pointerenter", (ev) => showTip(ev as PointerEvent,
        `You ${k(xs[xi])} · They ${k(ys[yi])}<br><b>${buyName(c.best, c.L)}</b> → ${k(c.L[c.best])} loadout${mixed ? " (mixed)" : ""}<br>` +
        c.mix.map((p, i) => (p > 0.005 ? `${buyName(i, c.L, true)} ${pct(p)}` : "")).filter(Boolean).join(" · ") +
        `<br>Map win ${pct(c.value, 1)}`));
      d.addEventListener("pointermove", (ev) => moveTip(ev as PointerEvent));
      d.addEventListener("pointerleave", hideTip);
      grid.append(d);
    }));
    const xAxis = h("div", { style: { display: "flex", justifyContent: "space-between", color: "#9c9c9c", fontSize: "12px", marginTop: "4px" } },
      ...[0, 7500, 15000, 22500, 30000].map((v) => h("span", {}, k(v))));
    out.replaceChildren(
      h("h2", {}, SPOTS[spot][0]),
      h("div", { class: "legend" }, ...DECISIONS.map((n, i) => h("span", {}, h("i", { style: { background: DECISION_COLOR[i] } }), n))),
      h("div", { class: "heat-wrap" },
        h("div", { class: "heat-y-labels" }, ...[40000, 30000, 20000, 10000, 0].map((v) => h("span", {}, k(v)))),
        grid),
      h("div", { style: { paddingLeft: "52px" } }, xAxis, h("div", { class: "axis-label" }, "Your team's credits →")),
      h("p", { class: "small muted", style: { marginTop: "10px" } }, "Up = their credits. Save = keep the money (or too broke to buy anything). Spend part = a light or force buy while more was possible. Spend it all = everything you have, or a full buy. Hover for the exact buy and loadout. Squares with a white dot are mixed spots where the solution splits between two buys."));
  }
  draw();
}
