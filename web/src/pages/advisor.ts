import { Engine, type Advice } from "../engine";
import { BUYS, BUY_COLOR, BUY_HINT, BUY_SHORT, buyName, credits, h, k, loadoutColor, mixBar, legendBuys, pct } from "../ui";

let enginePromise: Promise<Engine> | null = null;
export function getEngine() {
  if (!enginePromise) enginePromise = Engine.load("./data/");
  return enginePromise;
}

export interface YouState {
  you: number; them: number; side: "attack" | "defense";
  bank: number; gear: number; obank: number; ogear: number;
  last: number; // 0..2: we won and they lost 1/2/3+ in a row; 3..5: we lost 1/2/3+ in a row
  strength: number; // 0 underdog, 1 even, 2 favourite (your team)
}

export interface YouAdvice {
  adv: Advice; youAreA: boolean; value: number; mine: number[]; theirs: number[];
  vsEq: number[]; L: number[]; R: number[]; oL: number[]; table: number[][];
}

/** Translate "your team" inputs to the solver's A/B view and back. */
export async function adviseYou(e: Engine, st: YouState): Promise<YouAdvice | null> {
  const total = st.you + st.them;
  const first = total < 12;
  const youAreA = first ? st.side === "attack" : st.side === "defense";
  const youStreak = st.last >= 3 ? st.last - 2 : 0;
  const themStreak = st.last < 3 ? st.last + 1 : 0;
  const sit = youAreA
    ? { a: st.you, b: st.them, bankA: st.bank, gearA: st.gear, bankB: st.obank, gearB: st.ogear, streakA: youStreak, streakB: themStreak }
    : { a: st.them, b: st.you, bankA: st.obank, gearA: st.ogear, bankB: st.bank, gearB: st.gear, streakA: themStreak, streakB: youStreak };
  const strength = youAreA ? st.strength : 2 - st.strength;
  const adv = await e.advise(sit, strength);
  if (!adv) return null;
  const Q = adv.Q;
  if (youAreA) {
    return { adv, youAreA, value: adv.value, mine: adv.x, theirs: adv.y, vsEq: Q.map((r) => r.reduce((s, q, j) => s + q * adv.y[j], 0)),
      L: adv.LA, R: adv.RA, oL: adv.LB, table: Q };
  }
  const T = [0, 1, 2, 3].map((j) => [0, 1, 2, 3].map((i) => 1 - Q[i][j]));
  return { adv, youAreA, value: 1 - adv.value, mine: adv.y, theirs: adv.x,
    vsEq: [0, 1, 2, 3].map((j) => 1 - Q.reduce((s, row, i) => s + row[j] * adv.x[i], 0)), L: adv.LB, R: adv.RB, oL: adv.LA, table: T };
}

const PRESETS: [string, Partial<YouState>][] = [
  ["Round 2, lost the pistol", { you: 0, them: 1, side: "attack", bank: 10400, gear: 0, obank: 16800, ogear: 2000, last: 3 }],
  ["Bonus round (won 1 and 2)", { you: 2, them: 0, side: "attack", bank: 18500, gear: 9000, obank: 21000, ogear: 0, last: 1 }],
  ["Lost a full buy, 17k left", { you: 4, them: 5, side: "defense", bank: 17500, gear: 0, obank: 30000, ogear: 12000, last: 3 }],
  ["Last round of the half", { you: 5, them: 6, side: "attack", bank: 9000, gear: 0, obank: 32000, ogear: 12000, last: 4 }],
  ["Their match point", { you: 10, them: 12, side: "defense", bank: 12500, gear: 0, obank: 26000, ogear: 10000, last: 3 }],
  ["Even gun round", { you: 6, them: 6, side: "defense", bank: 24000, gear: 4000, obank: 22000, ogear: 4000, last: 0 }],
];

const LAST = ["We won · they lost 1 in a row", "We won · they lost 2 in a row", "We won · they lost 3+", "We lost 1", "We lost 2 in a row", "We lost 3+ in a row"];

export function seg(options: string[], value: number, on: (i: number) => void): HTMLElement {
  const box = h("div", { class: "seg", role: "group" });
  options.forEach((o, i) => {
    const b = h("button", { class: i === value ? "on" : "", type: "button", "aria-pressed": i === value ? "true" : "false" }, o);
    b.addEventListener("click", () => {
      box.querySelectorAll("button").forEach((x, j) => { x.classList.toggle("on", j === i); x.setAttribute("aria-pressed", j === i ? "true" : "false"); });
      on(i);
    });
    box.append(b);
  });
  return box;
}

export function slider(label: string, min: number, max: number, stepv: number, value: number, fmt: (v: number) => string, on: (v: number) => void) {
  const out = h("b", {}, fmt(value));
  const input = h("input", { type: "range", min, max, step: stepv, value, "aria-label": label }) as HTMLInputElement;
  input.addEventListener("input", () => { out.textContent = fmt(+input.value); on(+input.value); });
  return { el: h("div", { class: "field" }, h("label", {}, label, out), input), set: (v: number) => { input.value = String(v); out.textContent = fmt(v); } };
}

export async function advisorPage(main: HTMLElement) {
  const st: YouState = { you: 0, them: 1, side: "attack", bank: 10400, gear: 0, obank: 16800, ogear: 2000, last: 3, strength: 1 };
  const result = h("div");
  main.append(
    h("h1", {}, "Buy advisor"),
    h("p", { class: "muted" }, "Set the situation before a round. The advisor solves the buy phase as a game between both teams, for this exact score and bank, and says what to buy and what each option is worth. It uses the same solved tables as the analysis."),
  );
  const presetRow = h("div", { class: "cta", style: { marginTop: "0" } });
  const form = h("section", { class: "block" });
  main.append(h("div", { class: "row-label" }, "Start from a classic spot"), presetRow, form, result);

  const e = await getEngine();
  let pending = 0;
  const update = async () => {
    const my = ++pending;
    const r = await adviseYou(e, st);
    if (my !== pending) return;
    result.replaceChildren(renderAdvice(st, r));
  };

  let upd = () => update();
  const sliders = {
    you: slider("Your score", 0, 12, 1, st.you, String, (v) => { st.you = v; fixScore(); upd(); }),
    them: slider("Their score", 0, 12, 1, st.them, String, (v) => { st.them = v; fixScore(); upd(); }),
    bank: slider("Your team's credits (all 5 players)", 0, 45000, 100, st.bank, credits, (v) => { st.bank = v; upd(); }),
    gear: slider("Your gear kept from last round (value)", 0, 27000, 100, st.gear, credits, (v) => { st.gear = v; upd(); }),
    obank: slider("Their credits", 0, 45000, 100, st.obank, credits, (v) => { st.obank = v; upd(); }),
    ogear: slider("Their gear kept from last round", 0, 27000, 100, st.ogear, credits, (v) => { st.ogear = v; upd(); }),
  };
  function fixScore() {
    if (st.you + st.them > 23) { st.them = 23 - st.you; sliders.them.set(st.them); }
  }
  let sideSeg = seg(["Attack", "Defense"], 0, (i) => { st.side = i ? "defense" : "attack"; upd(); });
  let lastSel = h("select", { "aria-label": "Last round" }, ...LAST.map((t, i) => h("option", { value: i, selected: i === st.last }, t))) as HTMLSelectElement;
  lastSel.addEventListener("change", () => { st.last = +lastSel.value; update(); });
  // Only offer streaks that can have happened at this score (within the current half).
  const validLast = () => {
    const total = st.you + st.them;
    const inHalf = total < 12 ? total : total - 12;
    const ok = (i: number) => {
      const n = i < 3 ? i + 1 : i - 2;
      const wins = i < 3 ? st.you : st.them;
      return inHalf >= 1 && n <= inHalf && n <= wins;
    };
    [...lastSel.options].forEach((o, i) => (o.disabled = !ok(i)));
    if (!ok(st.last)) {
      const first = [...Array(6).keys()].find(ok);
      if (first !== undefined) { st.last = first; lastSel.value = String(first); }
    }
  };
  const baseUpdate = update;
  const update2 = () => { validLast(); return baseUpdate(); };
  upd = update2;
  const strSeg = seg(["Underdog (35%)", "Even", "Favourite (65%)"], 1, (i) => { st.strength = i; update2(); });
  const sideBox = h("div", { class: "field" }, h("label", {}, "Your side this round"), sideSeg);
  form.append(
    h("div", { class: "controls" },
      sliders.you.el, sliders.them.el,
      sideBox,
      h("div", { class: "field" }, h("label", {}, "Last round"), lastSel),
      sliders.bank.el, sliders.obank.el, sliders.gear.el, sliders.ogear.el,
      h("div", { class: "field" }, h("label", {}, "Your team vs theirs (chance to win the map before it starts)"), strSeg)),
    h("p", { class: "small muted", style: { marginTop: "12px" } }, "Gear kept = value of guns and shields still on your players from last round (a rifle with heavy shields is about 3,900). Credits are the team total; you can see them on the scoreboard."),
  );
  PRESETS.forEach(([name, p]) => {
    presetRow.append(h("button", { class: "btn ghost", type: "button", onclick: () => {
      Object.assign(st, p);
      (Object.keys(sliders) as (keyof typeof sliders)[]).forEach((key) => sliders[key].set((st as any)[key]));
      const fresh = seg(["Attack", "Defense"], st.side === "attack" ? 0 : 1, (i) => { st.side = i ? "defense" : "attack"; update2(); });
      sideSeg.replaceWith(fresh); sideSeg = fresh;
      lastSel.value = String(st.last);
      update2();
    } }, name));
  });
  update2();
}

function renderAdvice(st: YouState, r: YouAdvice | null): HTMLElement {
  const total = st.you + st.them;
  if (!r) {
    return h("section", { class: "block" }, h("h2", {}, total === 0 || total === 12 ? "Pistol round" : "Overtime"),
      h("p", { class: "muted" }, total === 0 || total === 12
        ? "Everyone starts with 800 credits, so there is no buy decision to solve. Pick a later round."
        : "In overtime both teams get 5,000 credits per player every round, so both full buy."));
  }
  const mine = r.mine, theirs = r.theirs;
  const best = mine.indexOf(Math.max(...mine));
  const mixed = mine.filter((p) => p > 0.02).length > 1;
  const top = Math.max(...r.vsEq);
  const rows = h("div", { class: "buy-rows" });
  const lo = Math.max(0, Math.min(...r.vsEq) - 0.05), hi = Math.min(1, top + 0.02);
  r.vsEq.forEach((v, i) => {
    const same = i > 0 && r.L[i] === r.L[i - 1];
    const w = ((v - lo) / (hi - lo)) * 100;
    rows.append(h("div", { class: "buy-row" },
      h("div", {}, h("div", {}, BUYS[i]), h("div", { class: "sub" }, same ? "same loadout as above" : `${k(r.L[i])} loadout · ${k(r.R[i])} left`)),
      h("div", { class: "track", title: BUY_HINT[i] }, h("div", { class: "fill", style: { width: `${Math.max(2, w)}%`, background: BUY_COLOR[i] } })),
      h("div", { class: "val" }, pct(v, 1))));
  });
  const name = buyName(best, r.L);
  const verdict = mixed ? `${name} (mix)` : name;
  const theirBest = theirs.indexOf(Math.max(...theirs));
  const theirName = buyName(theirBest, r.oL);
  return h("div", {},
    h("section", { class: "block" },
      h("div", { class: "verdict" },
        h("div", {}, h("div", { class: "muted small" }, "Best buy"), h("div", { class: "verdict-main", style: { color: loadoutColor(r.L[best]) === BUY_COLOR[0] ? "#6aabf1" : loadoutColor(r.L[best]) } }, verdict)),
        h("div", {}, h("div", { class: "muted small" }, "Your chance to win the map"), h("div", { class: "verdict-main" }, pct(r.value, 1))),
        h("div", {}, h("div", { class: "muted small" }, "Their solved buy"), h("div", { class: "verdict-main", style: { fontSize: "24px" } }, theirName))),
      mixed ? h("p", { class: "note" }, "This spot has no single best buy. If they could predict you, they would punish it, so the solution mixes. Use the mix below as odds: pick the bigger part most of the time.") : null,
      h("div", { class: "row-label" }, "Your buy (solved mix)"), mixBar(mine, { L: r.L }),
      h("div", { class: "row-label" }, "Their buy (solved mix)"), mixBar(theirs, { L: r.oL }), legendBuys(),
      r.L[1] < r.L[3] && r.L[2] === r.L[3] ? h("p", { class: "small muted" }, `"All in" = spend everything: you can't reach a full buy, so force and full give the same ${k(r.L[3])} loadout.`) : null,
      h("p", { class: "small muted" }, "Colours show the loadout you end up with: under 6k, 6-12k, 12-19k, 19k and up.")),
    h("section", { class: "block" },
      h("h2", {}, "What each buy is worth"),
      h("p", { class: "muted small" }, "Your chance to win the map with each buy, if they answer with their solved mix and both teams play the rest of the map well."),
      rows),
    h("details", { class: "block" },
      h("summary", {}, "Show the full game table (your map win chance for every pair of buys)"),
      h("div", { class: "qgrid", style: { marginTop: "12px" } },
        h("div", { class: "hd" }, "You \\ They"), ...BUY_SHORT.map((b) => h("div", { class: "hd" }, b)),
        ...r.table.flatMap((row, i) => [h("div", { class: "hd", style: { textAlign: "left" } }, BUY_SHORT[i]),
          ...row.map((q) => h("div", { style: { background: `rgba(51,140,237,${Math.max(0, Math.min(1, (q - 0.2) / 0.8)) * 0.55})` } }, pct(q, 1)))]))),
  );
}
