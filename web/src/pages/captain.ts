// Captain mode: the UI. Game rules live in ../game/sim.ts.
import { Engine } from "../engine";
import {
  brief, callKits, DIFFICULTY, finishRound, grade, heldWeapon, kitCost, KITS, makePlan, newGame, phase,
  startRound, TEAM_CALLS, teamBuyName, TRAITS, usAttacking, WEAPONS,
  type Briefing, type Difficulty, type Game, type Kit, type Pending, type Player, type RoundLog,
} from "../game/sim";
import { credits, h, k, mixBar, pct } from "../ui";

let enginePromise: Promise<Engine> | null = null;
const getEngine = () => (enginePromise ??= Engine.load("./data/"));

const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, reduceMotion() ? 0 : ms));
const gear = (p: { weapon: number; armor: number }) => {
  const w = p.weapon ? WEAPONS[p.weapon].name : "";
  const a = p.armor >= 1000 ? "heavy shield" : p.armor ? "light shield" : "";
  return [w, a].filter(Boolean).join(" + ") || "nothing";
};
const sideChip = (atk: boolean) => h("span", { class: `chip ${atk ? "atk" : "def"}` }, atk ? "Attacking" : "Defending");
const traitChip = (p: Player) => (p.trait ? h("span", { class: "chip trait", title: TRAITS[p.trait].about }, TRAITS[p.trait].label) : null);

interface Settings { difficulty: Difficulty; side: "attack" | "defense" | "random" }
let last: Settings = { difficulty: 1, side: "random" };

export async function captainPage(main: HTMLElement) {
  const root = h("div", { class: "captain" });
  main.append(root);
  setup(root);
  getEngine(); // start loading early
}

// ---------- setup ----------

function setup(root: HTMLElement) {
  const s: Settings = { ...last };
  const seg = (opts: string[], get: () => number, set: (i: number) => void) => {
    const el = h("div", { class: "seg", role: "radiogroup" });
    const draw = () => el.replaceChildren(...opts.map((o, i) => h("button", {
      type: "button", class: get() === i ? "on" : "", role: "radio", "aria-checked": String(get() === i),
      onclick: () => { set(i); draw(); },
    }, o)));
    draw();
    return el;
  };
  const sides: Settings["side"][] = ["attack", "defense", "random"];
  const demo = newGame({ seed: 1 });
  root.replaceChildren(
    h("div", { class: "kicker" }, "Captain mode"),
    h("h1", {}, "You make the calls."),
    h("p", { class: "big-line" },
      "One full map, first to 13. You're the in-game leader of five players: every round you decide who buys what, who drops whom, and whether to throw it all into a retake or save the guns. The other captain buys like the solver."),
    h("div", { class: "block setup" },
      h("div", { class: "setup-row" }, h("span", { class: "row-label" }, "Enemy"),
        seg(DIFFICULTY.map((d, i) => `${d}${i === 0 ? " (weaker team)" : i === 2 ? " (better team)" : ""}`), () => s.difficulty, (i) => (s.difficulty = i as Difficulty))),
      h("div", { class: "setup-row" }, h("span", { class: "row-label" }, "First half"),
        seg(["Attack", "Defense", "Coin flip"], () => sides.indexOf(s.side), (i) => (s.side = sides[i]))),
      h("div", { class: "row-label", style: { marginTop: "16px" } }, "Your squad"),
      h("div", { class: "roster" }, ...demo.us.map((p) => h("div", { class: "roster-card" },
        h("b", {}, p.name), h("span", { class: "muted small" }, `Aim ${p.aim}`), traitChip(p),
        p.trait ? h("div", { class: "small muted" }, TRAITS[p.trait].about) : h("div", { class: "small muted" }, "Does what you say.")))),
      h("div", { class: "cta" }, h("button", { class: "btn", type: "button", onclick: () => { last = s; start(root, s); } }, "Start the map"))),
    h("details", { class: "nerd block" }, h("summary", {}, "How it works (rules)"),
      h("ul", { class: "small rules" },
        h("li", {}, "Money is per player, like in the game: 3,000 for a round win; 1,900 / 2,400 / 2,900 loss bonus for 1 / 2 / 3+ losses in a row; 200 per kill; 300 to every attacker when the spike goes down; 9,000 cap."),
        h("li", {}, "Players who survive a lost round get 1,000 instead of the loss bonus, but keep their gun and shield. Players who survive a won round keep theirs too, and winners pick guns up off the floor."),
        h("li", {}, "A teammate can buy someone's gun for them (a drop). Shields and abilities you pay for yourself."),
        h("li", {}, "Who wins a round comes from the same round model as the rest of the site, trained on pro VCT rounds: it looks at what both teams spent, and better aim makes your gear count for a bit more. How many players live and whether the spike gets planted come from real pro rounds with the same kind of buys."),
        h("li", {}, "The enemy captain buys like the solved game. On Normal both squads are equally good, and a captain who buys exactly like the solver wins about 53% of maps (always full buying when you can: 49%)."))),
  );
}

// ---------- the map ----------

async function start(root: HTMLElement, s: Settings) {
  root.replaceChildren(h("div", { class: "loading" }, "Loading the map…"));
  const engine = await getEngine();
  const g = newGame({ difficulty: s.difficulty, attackFirst: s.side === "random" ? undefined : s.side === "attack" });
  const chances: (number | null)[] = [];
  const board = h("div", { class: "board" });
  const stage = h("div");
  root.replaceChildren(board, stage);

  const drawBoard = (b: Briefing | null) => {
    const atk = usAttacking(g);
    const ph = phase(g);
    const chance = b?.chance ?? null;
    board.replaceChildren(...[
      h("div", { class: "sb" },
        h("div", { class: "sb-team us" }, h("span", {}, "You"), h("b", {}, String(g.score[0]))),
        h("div", { class: "sb-mid" },
          h("div", { class: "sb-round" }, g.over ? "Final" : `Round ${g.round}${ph === "pistol" ? " · pistol" : ph === "ot" ? " · overtime" : ""}`),
          g.over ? null : sideChip(atk)),
        h("div", { class: "sb-team them" }, h("b", {}, String(g.score[1])), h("span", {}, "Them"))),
      strip(g),
      chance !== null && !g.over ? meter(chance) : null,
    ].filter((x): x is HTMLElement => !!x));
  };

  const loop = async () => {
    while (!g.over) {
      const b = await brief(g, engine);
      chances.push(b.chance);
      drawBoard(b);
      const kits = await buyPhase(stage, g, b);
      const pd = startRound(g, engine, b, kits);
      const log = await playRound(stage, g, engine, pd);
      drawBoard(null);
      if (!g.over) await afterRound(stage, g, log);
    }
    drawBoard(null);
    endScreen(stage, g, chances, () => start(root, s), () => setup(root));
  };
  loop().catch((e) => stage.replaceChildren(h("div", { class: "block" }, h("h2", {}, "Something went wrong"), h("p", { class: "muted" }, String(e)))));
}

function strip(g: Game): HTMLElement {
  const cells: HTMLElement[] = [];
  g.log.forEach((r, i) => {
    if (i === 12) cells.push(h("i", { class: "half" }));
    cells.push(h("span", { class: r.won ? "w" : "l", title: `Round ${r.round}: ${r.won ? "won" : "lost"} (${r.usBuy} vs ${r.themBuy})` }));
  });
  return h("div", { class: "strip", "aria-label": `Rounds so far: ${g.log.map((r) => (r.won ? "W" : "L")).join(" ")}` }, ...cells);
}

function meter(v: number): HTMLElement {
  return h("div", { class: "meter", title: "Chance to win the map from here if both captains buy like the solver" },
    h("span", { class: "small muted" }, "Map win chance"),
    h("div", { class: "meter-track" }, h("div", { class: "meter-fill", style: { width: pct(v, 1) } })),
    h("b", { class: "num" }, pct(v)));
}

// ---------- buy phase ----------

function buyPhase(stage: HTMLElement, g: Game, b: Briefing): Promise<Kit[]> {
  return new Promise((resolve) => {
    const ph = phase(g);
    let kits = callKits(g.us, 3, ph);
    let analystOpen = false;
    const usA = g.usFirstAttack;

    const draw = () => {
      const plan = makePlan(g.us, kits);
      const gr = b.adv ? grade(b, usA, plan.L) : null;
      const squad = h("div", { class: "squad" }, ...g.us.map((p, i) => playerCard(p, i, plan)));
      const calls = ph === "pistol"
        ? h("p", { class: "muted", style: { margin: "0" } }, "Pistol round: everyone spends their 800 on a light shield and abilities. Nothing to decide yet, so lock it in.")
        : h("div", { class: "calls" }, h("span", { class: "row-label" }, "Team call"),
          ...TEAM_CALLS.map((name, c) => h("button", { type: "button", class: "btn ghost sm", onclick: () => { kits = callKits(g.us, c, ph); draw(); } }, name)));
      const drops = plan.drops.length
        ? h("div", { class: "small muted" }, "Drops: ", plan.drops.map((d) => `${g.us[d.from].name} → ${g.us[d.to].name} (${credits(d.amount)})`).join(", "))
        : null;
      const summary = h("div", { class: "buy-sum" },
        h("div", {}, h("span", { class: "muted small" }, "Team loadout"), h("b", {}, k(plan.L))),
        h("div", {}, h("span", { class: "muted small" }, "Left in the bank"), h("b", {}, k(plan.left.reduce((s, x) => s + x, 0)))),
        gr ? h("div", {}, h("span", { class: "muted small" }, "Counts as"), h("b", {}, teamBuyName(gr.buy))) : null);

      const read = b.read;
      const enemy = h("div", { class: "intel" },
        h("div", { class: "row-label" }, "Enemy read"),
        h("div", {}, h("span", { class: "coin" }), h("b", {}, `${k(read.lo)}–${k(read.hi)}`), h("span", { class: "muted" }, " in their bank (your best guess)")),
        h("div", { class: "small muted" }, ph === "pistol" ? "Everyone starts with 800."
          : `${read.guns} SMG${read.guns === 1 ? "" : "s"} or better kept · ${read.shields} shield${read.shields === 1 ? "" : "s"} kept · ${read.streak ? `lost the last ${read.streak === 1 ? "round" : read.streak}` : "won the last round"}`));

      const analyst = h("div", { class: "intel" });
      if (b.adv && b.usMix && b.themMix) {
        if (analystOpen) {
          const best = gr ? gr.best : b.usMix.indexOf(Math.max(...b.usMix));
          analyst.append(h("div", { class: "row-label" }, "Analyst (the solver)"),
            h("div", {}, "Best buy: ", h("b", { class: "gold" }, teamBuyName(best)), gr && gr.loss > 0.002 ? h("span", { class: "muted" }, ` · yours costs ${(gr.loss * 100).toFixed(1)}% map chance`) : null),
            h("div", { class: "small muted", style: { marginTop: "6px" } }, "What they'll probably do"),
            mixBar(b.themMix, { height: 18 }));
        } else {
          analyst.append(h("div", { class: "row-label" }, "Analyst"),
            h("button", { type: "button", class: "btn ghost sm", disabled: g.analyst <= 0 ? true : undefined,
              onclick: () => { g.analyst--; analystOpen = true; draw(); } }, g.analyst > 0 ? `Ask (${g.analyst} left this map)` : "No calls left"),
            h("div", { class: "small muted" }, "Shows the solver's buy and what the enemy is likely to do."));
        }
      }

      const lock = h("button", { class: "btn lock", type: "button", disabled: plan.ok ? undefined : true, onclick: () => resolve(kits) }, plan.ok ? "Lock in" : plan.why);
      stage.replaceChildren(h("div", { class: "buy" }, squad, h("div", { class: "buy-side" }, calls, summary, drops, enemy, analyst, lock)));
    };

    const playerCard = (p: Player, i: number, plan: ReturnType<typeof makePlan>) => {
      const card = h("div", { class: "pcard" },
        h("div", { class: "pc-head" }, h("b", {}, p.name), traitChip(p)),
        h("div", { class: "pc-bank" }, h("span", { class: "coin" }), credits(p.bank)),
        h("div", { class: "small muted" }, p.weapon || p.armor ? `Kept: ${gear(p)}` : "Nothing kept"));
      if (ph !== "pistol") {
        const btns = h("div", { class: "kits" });
        for (const kit of KITS) {
          if (kit.weapon > 0 && kit.weapon < p.weapon) continue; // a worse gun than the one you hold
          const trial = kits.slice(); trial[i] = kit;
          const ok = makePlan(g.us, trial).ok;
          const c = kitCost(p, kit);
          const keeps = kit.weapon > 0 && kit.weapon === p.weapon;
          const label = kit.id === 0 && p.weapon ? `Save (${WEAPONS[p.weapon].name})` : kit.name;
          btns.append(h("button", {
            type: "button", class: `kit${kits[i] === kit ? " on" : ""}`, disabled: ok ? undefined : true,
            "aria-pressed": String(kits[i] === kit),
            onclick: () => { kits = trial; draw(); },
          }, h("span", {}, label), h("small", {}, keeps ? `kept · ${credits(c.total)}` : credits(c.total))));
        }
        card.append(btns);
      }
      const got = plan.drops.filter((d) => d.to === i).map((d) => g.us[d.from].name);
      const gave = plan.drops.filter((d) => d.from === i).map((d) => g.us[d.to].name);
      card.append(h("div", { class: "small pc-after" },
        `${credits(plan.left[i])} left`,
        got.length ? h("span", { class: "gold" }, ` · drop from ${got.join(", ")}`) : null,
        gave.length ? h("span", { class: "muted" }, ` · drops for ${gave.join(", ")}`) : null,
        p.trait === "hothead" && kits[i].weapon < 2 && heldWeapon(p, kits[i]) < 2 && ph === "normal" ? h("div", { class: "warn small" }, "Might not listen…") : null));
      return card;
    };
    draw();
  });
}

// ---------- the round ----------

async function playRound(stage: HTMLElement, g: Game, engine: Engine, pd: Pending): Promise<RoundLog> {
  const feed = h("ol", { class: "feed", "aria-live": "polite" });
  const head = h("div", { class: "round-head" },
    h("div", {}, h("span", { class: "muted small" }, "You"), h("b", {}, pd.phase === "pistol" ? "Pistols" : buyLabel(pd)), h("span", { class: "num" }, k(pd.plan.L))),
    h("div", { class: "vs" }, "vs"),
    h("div", {}, h("span", { class: "muted small" }, "Them"), h("b", {}, pd.phase === "pistol" ? "Pistols" : teamBuyName(pd.themCall)), h("span", { class: "num" }, k(pd.themPlan.L))));
  const odds = h("div", { class: "small muted" }, `Your odds this round: ${pct(pd.pWin)}`);
  const skip = h("button", { type: "button", class: "btn ghost sm" }, "Skip");
  let fast = false;
  skip.addEventListener("click", () => { fast = true; });
  const box = h("div", { class: "block round" }, head, odds, feed, h("div", { class: "cta" }, skip));
  stage.replaceChildren(box);
  const say = async (text: string | Node, cls = "") => {
    feed.append(h("li", { class: cls }, text));
    if (!fast) await sleep(520);
  };

  for (const i of pd.hotheads) await say(`${g.us[i].name} ignored the call and bought an SMG.`, "warn");
  for (const d of pd.plan.drops) await say(`${g.us[d.from].name} drops ${g.us[d.to].name} a gun.`, "muted");

  // The fight, up to the late call.
  const ourDead = g.us.map((p, i) => (!pd.usAlive[i] ? p.name : null)).filter((x): x is string => !!x);
  const theirDead = pd.themAlive.filter((a) => !a).length;
  const events: string[] = [...ourDead.map((n) => `${n} goes down.`), ...Array.from({ length: theirDead }, () => "enemy")];
  for (let i = events.length - 1; i > 0; i--) { const j = Math.floor(g.rng() * (i + 1)); [events[i], events[j]] = [events[j], events[i]]; }
  let killed = 0;
  for (const e of events) {
    if (e === "enemy") { killed++; await say(`Enemy down (${killed}).`, "good"); }
    else await say(e, "bad");
  }
  let decision: "retake" | "save" | null = null;
  if (pd.call) {
    decision = await lateCall(box, g, pd);
    await say(decision === "retake" ? "You call the retake. Everyone goes in…" : "You call the save. Guns stay home.", "gold");
  } else if (pd.aiCall) {
    const a = pd.aiCall;
    await say(a.tried ? `They're down ${a.alive}v${a.vs} and go for it…` : `They're down ${a.alive}v${a.vs} and save.`, "muted");
  }
  const log = finishRound(g, engine, pd, decision);
  if (pd.aiCall?.tried) await say(pd.aiCall.won ? "…and they steal it." : "…and you shut it down.", pd.aiCall.won ? "bad" : "good");
  if (log.call === "retake-won") await say("…and it works. Round stolen!", "good");
  if (log.call === "retake-lost") await say("…and it doesn't work. Everyone's down.", "bad");
  await say(endLine(log), log.won ? "good big" : "bad big");
  skip.remove();
  return log;
}

function buyLabel(pd: Pending) {
  return pd.grade ? teamBuyName(pd.grade.buy) : pd.phase === "ot" ? "Overtime buy" : "Buy";
}

function endLine(r: RoundLog): string {
  if (r.call === "retake-won") return "Round won.";
  if (r.won) return r.usAttack ? (r.planted ? "Spike goes off. Round won." : "Last defender down. Round won.") : (r.planted ? "Spike defused. Round won." : "Last attacker down. Round won.");
  if (r.call === "saved") return "Round lost, but the guns are safe.";
  return r.usAttack ? (r.planted ? "Spike defused. Round lost." : "Round lost.") : (r.planted ? "Spike goes off. Round lost." : "Round lost.");
}

function lateCall(box: HTMLElement, g: Game, pd: Pending): Promise<"retake" | "save"> {
  const c = pd.call!;
  const alive = g.us.filter((_, i) => pd.usAlive[i]);
  const guns = g.us.reduce((s, p, i) => s + (pd.usAlive[i] ? WEAPONS[heldWeapon(p, pd.plan.kits[i])].value : 0), 0);
  const what = c.usAttack ? (c.planted ? "Spike's down but they're on it" : "Clock's running out") : (c.planted ? "Spike's planted" : "They're pushing your site");
  return new Promise((resolve) => {
    const panel = h("div", { class: "late" },
      h("div", { class: "kicker" }, "Your call"),
      h("div", { class: "late-title" }, `${c.alive}v${c.vs}. ${what}.`),
      h("p", { class: "small" },
        `Alive: ${alive.map((p) => p.name).join(", ")}${c.clutch ? " (your clutch player is still up)" : ""}. Retake and you win the round about ${pct(c.r)} of the time; if it fails they die, lose their guns and get the loss bonus. `,
        `Save and you lose the round but keep ${k(guns)} of guns, and they get 1,000 each.`),
      h("div", { class: "cta" },
        h("button", { class: "btn", type: "button", onclick: () => { panel.remove(); resolve("retake"); } }, `Retake (${pct(c.r)})`),
        h("button", { class: "btn ghost", type: "button", onclick: () => { panel.remove(); resolve("save"); } }, "Save the guns")));
    box.append(panel);
    (panel.querySelector("button") as HTMLButtonElement).focus();
  });
}

function afterRound(stage: HTMLElement, g: Game, log: RoundLog): Promise<void> {
  return new Promise((resolve) => {
    const box = stage.querySelector(".round") as HTMLElement;
    const rows = log.money.map((m) => h("tr", {},
      h("td", {}, h("b", {}, m.name), m.alive ? null : h("span", { class: "muted small" }, " ✕")),
      h("td", { class: "r" }, m.kills ? `${m.kills}` : ""),
      h("td", { class: "r" }, `${m.after - m.before + m.spent >= 0 ? "+" : ""}${credits(m.after - m.before + m.spent)}`),
      h("td", { class: "r" }, h("b", {}, credits(m.after))),
      h("td", { class: "small muted" }, m.weapon || m.armor ? gear(m) : "")));
    const next = h("button", { class: "btn", type: "button", onclick: () => resolve() }, "Next round →");
    box.append(
      h("table", { class: "data money-table" },
        h("thead", {}, h("tr", {}, h("th", {}, "Player"), h("th", { class: "r" }, "Kills"), h("th", { class: "r" }, "Earned"), h("th", { class: "r" }, "Bank"), h("th", {}, "Kept"))),
        h("tbody", {}, ...rows)),
      h("p", { class: "small muted" }, `Next round you're ${usAttacking(g) ? "attacking" : "defending"}. ${phase(g) === "pistol" ? "Half time: money resets." : ""}`),
      h("div", { class: "cta" }, next));
    next.focus();
  });
}

// ---------- end of the map ----------

function endScreen(stage: HTMLElement, g: Game, chances: (number | null)[], again: () => void, change: () => void) {
  const won = g.score[0] > g.score[1];
  const graded = g.log.filter((r) => r.grade);
  const cost = graded.reduce((s, r) => s + r.grade!.loss, 0);
  const matched = graded.filter((r) => r.grade!.loss < 0.002).length;
  const worst = graded.slice().sort((a, b) => b.grade!.loss - a.grade!.loss).filter((r) => r.grade!.loss >= 0.005).slice(0, 3);
  const retakes = g.log.filter((r) => r.call === "retake-won" || r.call === "retake-lost");
  const saves = g.log.filter((r) => r.call === "saved").length;
  const mvp = g.us.slice().sort((a, b) => b.kills - a.kills)[0];
  const grade = cost < 0.03 ? "A" : cost < 0.07 ? "B" : cost < 0.12 ? "C" : "D";
  stage.replaceChildren(
    h("section", { class: "block end" },
      h("div", { class: "kicker" }, won ? "Victory" : "Defeat"),
      h("h2", { class: "end-score" }, `${g.score[0]} – ${g.score[1]}`),
      h("p", { class: "big-line" }, won
        ? (cost < 0.05 ? "Clean win, and your buys were sharp." : "A win's a win. The buys were a bit loose, though.")
        : (cost < 0.05 ? "Your calls were good. Sometimes the rounds just don't fall your way." : "Lost it, and the buy menu didn't help.")),
      sparkline(chances),
      h("div", { class: "grid3", style: { marginTop: "16px" } },
        h("div", { class: "end-stat" }, h("span", { class: `grade sm ${grade === "A" ? "" : grade === "B" ? "mid" : "low"}` }, grade),
          h("div", {}, h("b", {}, "Buy grade"), h("div", { class: "small muted" }, `${matched} of ${graded.length} buys matched the solver; the rest cost ${(cost * 100).toFixed(1)}% map chance in total.`))),
        h("div", { class: "end-stat" }, h("div", {}, h("b", {}, "Late calls"),
          h("div", { class: "small muted" }, retakes.length || saves
            ? `${retakes.filter((r) => r.call === "retake-won").length} of ${retakes.length} retakes worked · ${saves} save${saves === 1 ? "" : "s"}`
            : "None this map."))),
        h("div", { class: "end-stat" }, h("div", {}, h("b", {}, `MVP: ${mvp.name}`), h("div", { class: "small muted" }, `${mvp.kills} kills`)))),
      worst.length ? h("div", { style: { marginTop: "14px" } }, h("div", { class: "row-label" }, "Most expensive buys"),
        h("div", { class: "recap" }, ...worst.map((r) => h("div", {},
          h("b", { class: "gold" }, `R${r.round}`),
          h("span", {}, `${r.score[0] - (r.won ? 1 : 0)}–${r.score[1] - (r.won ? 0 : 1)}: you went ${r.grade!.buy === 0 ? "save" : teamBuyName(r.grade!.buy).toLowerCase()}, the solver says ${teamBuyName(r.grade!.best).toLowerCase()}`),
          h("span", { class: "muted small" }, `−${(r.grade!.loss * 100).toFixed(1)}%`))))) : null,
      h("div", { class: "cta" }, h("button", { class: "btn", type: "button", onclick: again }, "Play again"),
        h("button", { class: "btn ghost", type: "button", onclick: change }, "Change settings"))),
    h("details", { class: "nerd block" }, h("summary", {}, "Every round"),
      h("div", { class: "table-scroll" }, h("table", { class: "data" },
        h("thead", {}, h("tr", {}, ...["Round", "Side", "You", "Them", "Odds", "Result", "Call", "Buy cost"].map((t) => h("th", {}, t)))),
        h("tbody", {}, ...g.log.map((r) => h("tr", {},
          h("td", {}, String(r.round)), h("td", {}, r.usAttack ? "Atk" : "Def"),
          h("td", {}, `${r.usBuy} ${k(r.usL)}`), h("td", {}, `${r.themBuy} ${k(r.themL)}`),
          h("td", { class: "r" }, pct(r.pWin)), h("td", {}, r.won ? "Won" : "Lost"),
          h("td", {}, r.call ?? ""), h("td", { class: "r" }, r.grade ? (r.grade.loss < 0.002 ? "—" : `−${(r.grade.loss * 100).toFixed(1)}%`) : "")))))),
    ),
  );
  window.scrollTo({ top: 0 });
}

function sparkline(chances: (number | null)[]): HTMLElement | null {
  const pts = chances.map((c, i) => [i, c] as const).filter((p): p is readonly [number, number] => p[1] !== null);
  if (pts.length < 2) return null;
  const W = 640, H = 120, n = Math.max(chances.length - 1, 1);
  const x = (i: number) => 8 + (i / n) * (W - 16), y = (v: number) => 8 + (1 - v) * (H - 16);
  const d = pts.map(([i, v], j) => `${j ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const svg = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Your map win chance before each round">
    <line x1="8" x2="${W - 8}" y1="${y(0.5)}" y2="${y(0.5)}" stroke="#474747" stroke-dasharray="3 4"/>
    <path d="${d}" fill="none" stroke="#f5c542" stroke-width="2.5" stroke-linejoin="round"/>
    <text x="${W - 10}" y="${y(0.5) - 5}" class="tick" text-anchor="end">50%</text></svg>`;
  return h("div", {}, h("div", { class: "row-label" }, "Your map win chance before each round"), h("div", { html: svg }));
}

