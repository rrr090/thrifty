import "./style.css";
import { h, hideTip } from "./ui";
import { home } from "./pages/home";
import { advisorPage } from "./pages/advisor";
import { chartPage } from "./pages/chart";
import { findingsPage } from "./pages/findings";
import { teamsPage, teamPage } from "./pages/teams";
import { matchesPage, eventPage, mapPage } from "./pages/matches";
import { methodPage } from "./pages/method";

type Page = (main: HTMLElement, ...args: string[]) => void | Promise<void>;
const routes: [RegExp, Page, string][] = [
  [/^$/, home, ""],
  [/^advisor$/, advisorPage, "advisor"],
  [/^chart$/, chartPage, "chart"],
  [/^findings$/, findingsPage, "findings"],
  [/^teams$/, teamsPage, "teams"],
  [/^team\/([^/]+)$/, teamPage, "teams"],
  [/^matches$/, matchesPage, "matches"],
  [/^event\/([^/]+)$/, eventPage, "matches"],
  [/^map\/([^/]+)\/(\d+)$/, mapPage, "matches"],
  [/^method$/, methodPage, "method"],
];
const NAV: [string, string][] = [["advisor", "Buy advisor"], ["chart", "Strategy chart"], ["findings", "Findings"],
  ["teams", "Teams"], ["matches", "Matches"], ["method", "Method"]];

const logo = `<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#212121"/><rect x="6" y="18" width="4" height="8" rx="1.5" fill="#1757ac"/><rect x="12" y="13" width="4" height="13" rx="1.5" fill="#257de0"/><rect x="18" y="9" width="4" height="17" rx="1.5" fill="#6aabf1"/><rect x="24" y="5" width="4" height="21" rx="1.5" fill="#b6d5f8"/></svg>`;

const app = document.getElementById("app")!;
const nav = h("nav", { class: "main" }, ...NAV.map(([k, t]) => h("a", { href: `#/${k}`, "data-k": k }, t)));
const mainEl = h("main");
app.append(
  h("header", { class: "top" }, h("div", { class: "top-in" }, h("a", { href: "#/", class: "brand", html: `${logo}<span>Thrifty</span>` }), nav)),
  mainEl,
  h("footer", {},
    h("p", {}, "Thrifty is an independent fan project. It is not made, endorsed or sponsored by Riot Games. Valorant is a trademark of Riot Games, Inc."),
    h("p", {}, "Round data: VCT 2021-2026 dataset by Ryan Luong on Kaggle (compiled from public match pages). All numbers come from a model; see Method for its limits.")),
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
