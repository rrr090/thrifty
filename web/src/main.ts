import "./styles/base.css";
import "./styles/pages.css";
import "./styles/match.css";
import { h, hideTip } from "./ui";
import { home } from "./pages/home";
import { advisorPage } from "./pages/advisor";
import { chartPage } from "./pages/chart";
import { findingsPage } from "./pages/findings";
import { teamsPage, teamPage } from "./pages/teams";
import { matchesPage, eventPage, mapPage } from "./pages/matches";
import { methodPage } from "./pages/method";
import { playPage } from "./pages/play";
import { matchPage } from "./pages/captain";
import { circuitPage, hubPage, leaguePage, rolesPage, rulesPage } from "./pages/hub";

type Page = (main: HTMLElement, ...args: string[]) => void | Promise<void>;
const routes: [RegExp, Page, string][] = [
  [/^$/, hubPage, ""],
  [/^match\/(quick|circuit|daily|learn|continue)$/, matchPage, ""],
  [/^captain$/, (m) => matchPage(m, "quick"), ""],
  [/^circuit$/, circuitPage, "circuit"],
  [/^(?:roles|heroes)$/, rolesPage, "roles"],
  [/^league$/, leaguePage, "league"],
  [/^rules$/, rulesPage, "rules"],
  [/^lab$/, home, "lab"],
  [/^play$/, playPage, "lab"],
  [/^(?:coach|advisor)$/, advisorPage, "lab"],
  [/^(?:cheatsheet|chart)$/, chartPage, "lab"],
  [/^(?:takes|findings)$/, findingsPage, "lab"],
  [/^teams$/, teamsPage, "lab"],
  [/^team\/([^/]+)$/, teamPage, "lab"],
  [/^matches$/, matchesPage, "lab"],
  [/^event\/([^/]+)$/, eventPage, "lab"],
  [/^map\/([^/]+)\/(\d+)$/, mapPage, "lab"],
  [/^(?:how|method)$/, methodPage, "lab"],
];
const NAV: [string, string][] = [["", "Play"], ["circuit", "Champions run"], ["league", "Teams"], ["roles", "Roles"], ["rules", "How to play"], ["lab", "Lab"]];

// The shop sign: a swing ticket with the name on it.
const logo = `<svg viewBox="0 0 24 32" aria-hidden="true"><path d="M0 8 L8 0 H24 V32 H8 L0 24 Z" fill="currentColor"/><circle cx="8" cy="16" r="3" fill="#00713d"/></svg>`;

const app = document.getElementById("app")!;
const nav = h("nav", { class: "main" }, ...NAV.map(([k, t], i) => h("a", { href: `#/${k}`, "data-k": k }, h("i", { "aria-hidden": "true" }, String(i + 1)), t)));
const mainEl = h("main");
app.append(
  h("header", { class: "top" }, h("div", { class: "top-in" }, h("a", { href: "#/", class: "brand", html: `${logo}<span>Thrifty</span>` }), nav)),
  mainEl,
  h("footer", {},
    h("p", {}, "Thrifty is a fan-made game by a Valorant fan who likes maths a bit too much. Players, teams, stats and agent pools are from public VCT 2026 data; the maps are the game's own. Not made, endorsed or sponsored by Riot Games. Valorant is a trademark of Riot Games, Inc."),
    h("p", {}, "Round data: the VCT 2021-2026 dataset by Ryan Luong on Kaggle. The solver is a model, not gospel: see How it works for what it can and can't know.")),
);

let token = 0;
async function render() {
  const path = location.hash.replace(/^#\/?/, "").split("?")[0];
  hideTip();
  for (const [re, page, key] of routes) {
    const m = path.match(re);
    if (!m) continue;
    nav.querySelectorAll("a").forEach((a) => a.classList.toggle("on", a.getAttribute("data-k") === key));
    const my = ++token;
    const fresh = h("div");
    mainEl.replaceChildren(fresh);
    window.scrollTo(0, 0);
    try {
      await page(fresh, ...m.slice(1).map(decodeURIComponent));
    } catch (e) {
      if (my === token) fresh.replaceChildren(h("div", { class: "block" }, h("h2", {}, "Something went wrong"), h("p", { class: "muted" }, String(e))));
    }
    return;
  }
  mainEl.replaceChildren(h("div", { class: "block" }, h("h2", {}, "Page not found"), h("a", { href: "#/" }, "Back to the start")));
}
window.addEventListener("hashchange", render);
render();
