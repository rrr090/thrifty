// The game's front pages: title screen, circuit ladder, hero gallery, how to play.
import { face, heroCard, mapCard, rewardFor, stars, teamBadge } from "../game/cards";
import { HERO, HEROES, portrait, ULT_TEXT } from "../game/heroes";
import { dailyNumber, dailySetup, loadMatch, loadProgress, resetProgress, restartCircuit, today } from "../game/progress";
import { ATK_TACTICS, CIRCUIT, DEF_TACTICS, MAP, MAPS, SWING } from "../game/world";
import { h, link } from "../ui";

export function hubPage(main: HTMLElement) {
  const prog = loadProgress();
  const saved = loadMatch();
  const date = today();
  const daily = dailySetup(date);
  const doneToday = prog.daily[date];
  const next = CIRCUIT[prog.stage];

  const lineup = ["kestrel", "pixel", "juno", "mako", "brick"];
  main.append(
    h("section", { class: "title" },
      h("div", { class: "title-art" }, ...lineup.map((id, i) => h("div", { class: `ta ta${i}`, html: portrait(id) }))),
      h("div", { class: "title-copy" },
        h("div", { class: "kicker" }, "A tactical captain game"),
        h("h1", { class: "title-h" }, "You call the shots."),
        h("p", { class: "big-line" }, "Lead five heroes through a full map. Every round you decide who buys what, which site to hit, when to pop ults, and whether to throw it all into a retake. The other captain buys like a solved game built from thousands of real pro rounds."),
        h("div", { class: "cta" },
          saved ? link("#/match/continue", `Continue: ${saved.g.score[0]}–${saved.g.score[1]} vs ${saved.g.team.name}`, "btn") : null,
          link(next ? "#/match/circuit" : "#/circuit", next ? (prog.stage ? `Circuit: match ${prog.stage + 1}` : "Start the circuit") : "Circuit champion!", saved ? "btn ghost" : "btn"),
          link("#/match/quick", "Quick map", "btn ghost")))),
    h("div", { class: "modes" },
      h("a", { class: "mode", href: next ? "#/match/circuit" : "#/circuit" },
        h("div", { class: "mode-k" }, "Circuit"),
        h("h3", {}, next ? `Next: ${next.name}` : "Champion"),
        h("p", {}, "Six teams, each with their own habits. Beat them in order to unlock new heroes."),
        h("div", { class: "ladder-mini" }, ...CIRCUIT.map((t, i) => h("span", { class: `lm${i < prog.stage ? " done" : i === prog.stage ? " now" : ""}`, title: t.name, style: { background: i <= prog.stage ? t.color : undefined } }, t.tag)))),
      h("a", { class: "mode", href: "#/match/daily" },
        h("div", { class: "mode-k" }, `Daily #${dailyNumber(date)}`),
        h("h3", {}, doneToday ? `Today: ${doneToday.score[0]}–${doneToday.score[1]}` : "Today's map"),
        h("p", {}, `Everyone gets the same squad, opponent and seed. Today: ${MAP[daily.map].name} vs ${daily.team.name}.`),
        h("div", { class: "mini-faces" }, ...daily.heroes.map((id) => face(id, "face sm")))),
      h("a", { class: "mode", href: "#/match/quick" },
        h("div", { class: "mode-k" }, "Quick map"),
        h("h3", {}, "Pick anything"),
        h("p", {}, "Any opponent, any map, any skill level. Good for trying out a new hero."),
        h("div", { class: "small muted" }, `Record: ${prog.record.w} W · ${prog.record.l} L`))),
    h("section", { class: "block how3" },
      h("h2", {}, "How a round works"),
      h("div", { class: "steps" },
        h("div", {}, h("b", {}, "Buy"), h("p", { class: "small muted" }, "Each hero has their own bank. Buy rifles, force with SMGs, or save. Rich teammates can drop guns for poor ones.")),
        h("div", {}, h("b", {}, "Call the plan"), h("p", { class: "small muted" }, "Hit A, hit B, split, or play slow. On defense: stack a site, spread out, or push mid. Guess their plan and you get the edge.")),
        h("div", {}, h("b", {}, "Watch and react"), h("p", { class: "small muted" }, "Watch the round play out on the map. If it goes wrong, you decide: retake or save the guns."))),
      h("p", { class: "small muted", style: { margin: "12px 0 0" } }, link("#/rules", "Full rules"), " · ", link("#/heroes", "Meet the heroes"))),
    h("section", { class: "block lab-teaser" },
      h("div", {}, h("div", { class: "kicker" }, "The Lab"),
        h("p", { style: { margin: 0 } }, "The game runs on a real model of the Valorant economy, solved from VCT pro rounds 2021–2026. Curious how pros actually buy? The Lab has the data.")),
      link("#/lab", "Open the Lab →", "btn ghost sm")),
  );
}

export function circuitPage(main: HTMLElement) {
  const prog = loadProgress();
  let confirmReset = false;
  const reset = h("button", { type: "button", class: "btn ghost sm" }, "Reset all progress") as HTMLButtonElement;
  reset.addEventListener("click", () => {
    if (!confirmReset) { confirmReset = true; reset.textContent = "Sure? Click again to wipe heroes and record"; return; }
    resetProgress(); location.hash = "#/";
  });
  main.append(
    h("div", { class: "kicker" }, "Circuit"),
    h("h1", {}, prog.stage >= CIRCUIT.length ? "You're the champion." : "Six teams. One trophy."),
    h("p", { class: "big-line" }, "Beat each team in order. Every win unlocks a new hero. Lose and you replay the same team until you get past them."),
    h("div", { class: "ladder" }, ...CIRCUIT.map((t, i) => {
      const done = i < prog.stage, now = i === prog.stage;
      return h("div", { class: `rung${done ? " done" : now ? " now" : " later"}` },
        h("div", { class: "rung-n" }, String(i + 1)),
        teamBadge(t, true),
        h("div", { class: "rung-body" },
          h("div", { class: "rung-name" }, h("b", {}, t.name), stars(t.difficulty), h("span", { class: "small muted" }, MAPS[i % MAPS.length].name)),
          h("div", { class: "small muted" }, t.report),
          h("div", { class: "mini-faces" }, ...t.heroes.map((id) => face(id, "face xs")))),
        t.reward ? h("div", { class: "rung-reward" }, face(t.reward, `face md${done ? "" : " dim"}`), h("span", { class: "small" }, done ? `${HERO[t.reward].name} unlocked` : `Unlocks ${HERO[t.reward].name}`)) : null,
        now ? link("#/match/circuit", "Play", "btn sm") : done ? h("span", { class: "badge-good" }, "Beaten") : null);
    })),
    h("div", { class: "cta" },
      prog.stage >= CIRCUIT.length ? h("button", { type: "button", class: "btn", onclick: () => { restartCircuit(); location.hash = "#/match/circuit"; } }, "Run it back (keep your heroes)") : null,
      reset),
    h("p", { class: "small muted" }, `Titles won: ${prog.titles} · All-time record: ${prog.record.w} W · ${prog.record.l} L`),
  );
}

export function heroesPage(main: HTMLElement) {
  const prog = loadProgress();
  main.append(
    h("div", { class: "kicker" }, "Heroes"),
    h("h1", {}, "Twelve heroes, all different."),
    h("p", { class: "big-line" }, "Aim makes a hero's gear count for more. Passives are always on. Ults charge with kills, deaths and plants, and you choose when to use them in the buy phase."),
    h("div", { class: "hero-gallery" }, ...HEROES.map((x) => {
      const locked = !prog.unlocked.includes(x.id);
      return heroCard(x.id, { full: true, locked, lockNote: locked ? `Beat ${rewardFor(x.id)?.name} in the circuit to unlock` : undefined });
    })),
    h("section", { class: "block" }, h("h2", {}, "Ults"),
      h("div", { class: "kv" }, ...Object.entries(ULT_TEXT).flatMap(([kind, text]) => [
        h("dt", {}, HEROES.filter((x) => x.ult.kind === kind).map((x) => x.ult.name).join(", ")), h("dd", {}, text)]))),
  );
}

export function rulesPage(main: HTMLElement) {
  const cell = (v: number) => h("td", { class: "r sw", style: { background: v > 0 ? `rgba(231,102,36,${Math.abs(v) * 0.9})` : v < 0 ? `rgba(51,140,237,${Math.abs(v) * 0.9})` : undefined } }, v > 0 ? `+${v.toFixed(2)}` : v.toFixed(2));
  main.append(
    h("div", { class: "kicker" }, "How to play"),
    h("h1", {}, "The rules"),
    h("section", { class: "block" }, h("h2", {}, "Winning"),
      h("p", {}, "First to 13 rounds. At 12–12 you go to overtime: everyone gets 5,000 each round and you have to win by two. Sides swap after round 12, and money resets for the second pistol round.")),
    h("section", { class: "block" }, h("h2", {}, "Money"),
      h("ul", { class: "rules" },
        h("li", {}, "Every hero has their own bank, like in the real game: 3,000 for a round win; 1,900 / 2,400 / 2,900 loss bonus for 1 / 2 / 3+ losses in a row; 200 per kill; 300 to every attacker when the spike goes down; 9,000 cap."),
        h("li", {}, "Heroes who survive a lost round get 1,000 instead of the loss bonus, but keep their gun and shield. Winners keep their stuff too and pick guns up off the floor."),
        h("li", {}, "A teammate can buy someone's gun for them (a drop). Shields and abilities you pay for yourself."),
        h("li", {}, "Who wins a round comes from a round model trained on pro VCT rounds: it looks at what both teams spent. Aim, passives and ults make your gear count for more."))),
    h("section", { class: "block" }, h("h2", {}, "Plans"),
      h("p", {}, "Before each round you pick a plan, and so do they. Some plans beat others. Orange means good for the attackers, blue means good for the defenders. No plan wins every time, so mix it up: some teams watch your habits and counter the plan you run most."),
      h("div", { class: "table-scroll" }, h("table", { class: "data swing" },
        h("thead", {}, h("tr", {}, h("th", {}, "Attack ↓  Defense →"), ...DEF_TACTICS.map((d) => h("th", { class: "r" }, d)))),
        h("tbody", {}, ...ATK_TACTICS.map((a, i) => h("tr", {}, h("th", {}, a), ...SWING[i].map(cell)))))),
      h("p", { class: "small muted" }, "The numbers are a change in the round's log-odds. +0.45 turns a 50% round into about 61%.")),
    h("section", { class: "block" }, h("h2", {}, "Ults, momentum and timeouts"),
      h("ul", { class: "rules" },
        h("li", {}, "Every kill, death and plant gives a hero one ult point. When the bar is full you can use the ult in the buy phase. The enemy uses theirs on rounds where they buy, and you can see when theirs are ready."),
        h("li", {}, "Winning rounds builds momentum (up to ▲▲▲), and losing them tilts your team (down to ▼▼▼). Each step is a small edge or penalty in every fight."),
        h("li", {}, "You get two timeouts per half and one in overtime. A timeout clears tilt and gives you a small boost."))),
    h("section", { class: "block" }, h("h2", {}, "Late calls"),
      h("p", {}, "When a round is going wrong and some of your heroes are still alive, you choose: retake (all in, and if it fails they die and lose their guns) or save (lose the round but keep the guns for next round). Clutch heroes make retakes more likely to work.")),
    h("section", { class: "block" }, h("h2", {}, "Maps"),
      h("div", { class: "maps" }, ...MAPS.map((m) => mapCard(m)))),
    h("p", { class: "small muted" }, "Want the real-world maths behind the buy advice? ", link("#/lab", "It's in the Lab.")),
  );
}
