import { BUYS, BUY_COLOR, BUY_SHORT, h, hideTip, k, legendBuys, moveTip, pct, showTip } from "../ui";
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
  main.append(h("h1", {}, "Strategy chart"),
    h("p", { class: "muted" }, "Like a blackjack basic strategy card. You just lost a round, so you carry no gear. Across: your team's credits. Down: their credits. Each square is the buy the solved game picks. Hover a square for the numbers."));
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
        row.push({ best: r.mine.indexOf(Math.max(...r.mine)), mix: r.mine, value: r.value, L: r.L });
      }
      cells.push(row);
      if (my !== run) return;
    }
    const grid = h("div", { class: "heat", style: { gridTemplateColumns: `repeat(${xs.length}, 1fr)` }, role: "img", "aria-label": "Strategy chart" });
    cells.forEach((row, yi) => row.forEach((c, xi) => {
      const mixed = c.mix.filter((p) => p > 0.02).length > 1;
      const d = h("div", { style: { background: BUY_COLOR[c.best], opacity: mixed ? "0.75" : "1" } });
      d.addEventListener("pointerenter", (ev) => showTip(ev as PointerEvent,
        `You ${k(xs[xi])} · They ${k(ys[yi])}<br><b>${BUYS[c.best]}</b>${mixed ? " (mixed)" : ""}<br>` +
        c.mix.map((p, i) => (p > 0.005 ? `${BUY_SHORT[i]} ${pct(p)}` : "")).filter(Boolean).join(" · ") +
        `<br>Map win ${pct(c.value, 1)}`));
      d.addEventListener("pointermove", (ev) => moveTip(ev as PointerEvent));
      d.addEventListener("pointerleave", hideTip);
      grid.append(d);
    }));
    const xAxis = h("div", { style: { display: "flex", justifyContent: "space-between", color: "#9c9c9c", fontSize: "12px", marginTop: "4px" } },
      ...[0, 7500, 15000, 22500, 30000].map((v) => h("span", {}, k(v))));
    out.replaceChildren(
      h("h2", {}, SPOTS[spot][0]),
      legendBuys(),
      h("div", { class: "heat-wrap" },
        h("div", { style: { display: "flex", flexDirection: "column", justifyContent: "space-between", color: "#9c9c9c", fontSize: "12px", textAlign: "right" } },
          ...[40000, 30000, 20000, 10000, 0].map((v) => h("span", {}, k(v)))),
        h("div", {}, grid, xAxis, h("div", { class: "axis-label" }, "Your team's credits →"))),
      h("p", { class: "small muted", style: { marginTop: "10px" } }, "Up = their credits. Lighter squares are mixed spots where the solution splits between two buys. Light buy rarely shows up: in the solved game it is almost never worth it."));
  }
  draw();
}
