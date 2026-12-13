// Hand-built SVG charts: thin marks, recessive grid, hover tooltips.
import { h, hideTip, moveTip, showTip } from "./ui";

const NS = "http://www.w3.org/2000/svg";
function s(tag: string, attrs: Record<string, any> = {}, ...kids: SVGElement[]): SVGElement {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, String(v));
  e.append(...kids);
  return e;
}

export interface Series { name: string; color: string; values: (number | null)[]; dashed?: boolean }

/** Line chart over integer x (rounds), with a crosshair tooltip. */
export function lineChart(opts: {
  x: number[]; series: Series[]; yMin: number; yMax: number; yTicks: number[]; yFmt: (v: number) => string;
  xLabel?: string; height?: number; tooltip: (i: number) => string; refLine?: number; marks?: { i: number; color: string; label: string }[];
  shade?: { from: number; to: number }[];
}): HTMLElement {
  const W = 760, H = opts.height ?? 260, L = 44, R = 12, T = 12, B = 30;
  const n = opts.x.length;
  const X = (i: number) => L + (n <= 1 ? 0 : (i / (n - 1)) * (W - L - R));
  const Y = (v: number) => T + (1 - (v - opts.yMin) / (opts.yMax - opts.yMin)) * (H - T - B);
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: W >= 700 ? "chart wide" : "chart", role: "img" }) as SVGSVGElement;
  for (const sh of opts.shade ?? [])
    svg.append(s("rect", { x: X(sh.from) - 4, y: T, width: X(sh.to) - X(sh.from) + 8, height: H - T - B, fill: "rgba(255,255,255,0.035)" }));
  for (const t of opts.yTicks) {
    svg.append(s("line", { x1: L, x2: W - R, y1: Y(t), y2: Y(t), stroke: "#303030", "stroke-width": 1 }));
    const lab = s("text", { x: L - 8, y: Y(t) + 4, "text-anchor": "end", class: "tick" });
    lab.textContent = opts.yFmt(t);
    svg.append(lab);
  }
  if (opts.refLine !== undefined)
    svg.append(s("line", { x1: L, x2: W - R, y1: Y(opts.refLine), y2: Y(opts.refLine), stroke: "#474747", "stroke-width": 1, "stroke-dasharray": "3 3" }));
  const step = Math.max(1, Math.ceil(n / 14));
  opts.x.forEach((xv, i) => {
    if (i % step !== 0 && i !== n - 1) return;
    const lab = s("text", { x: X(i), y: H - 10, "text-anchor": "middle", class: "tick" });
    lab.textContent = String(xv);
    svg.append(lab);
  });
  for (const se of opts.series) {
    let d = "";
    se.values.forEach((v, i) => {
      if (v === null || Number.isNaN(v)) return;
      d += `${d === "" || se.values[i - 1] === null ? "M" : "L"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`;
    });
    svg.append(s("path", { d, fill: "none", stroke: se.color, "stroke-width": 2, "stroke-linejoin": "round",
      "stroke-dasharray": se.dashed ? "5 4" : undefined }));
  }
  for (const m of opts.marks ?? []) {
    const se = opts.series[0];
    const v = se.values[m.i];
    if (v === null) continue;
    svg.append(s("circle", { cx: X(m.i), cy: Y(v), r: 4.5, fill: m.color, stroke: "#191919", "stroke-width": 2 }));
  }
  const cross = s("line", { y1: T, y2: H - B, stroke: "#9c9c9c", "stroke-width": 1, visibility: "hidden" });
  const dots = opts.series.map((se) => s("circle", { r: 4, fill: se.color, stroke: "#191919", "stroke-width": 2, visibility: "hidden" }));
  svg.append(cross, ...dots);
  const hit = s("rect", { x: L, y: T, width: W - L - R, height: H - T - B, fill: "transparent" });
  svg.append(hit);
  const at = (e: PointerEvent) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    return Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L - R)) * (n - 1))));
  };
  hit.addEventListener("pointermove", (e) => {
    const i = at(e as PointerEvent);
    cross.setAttribute("x1", String(X(i))); cross.setAttribute("x2", String(X(i))); cross.setAttribute("visibility", "visible");
    opts.series.forEach((se, k) => {
      const v = se.values[i];
      if (v === null) { dots[k].setAttribute("visibility", "hidden"); return; }
      dots[k].setAttribute("cx", String(X(i))); dots[k].setAttribute("cy", String(Y(v))); dots[k].setAttribute("visibility", "visible");
    });
    showTip(e as PointerEvent, opts.tooltip(i));
    moveTip(e as PointerEvent);
  });
  hit.addEventListener("pointerleave", () => { cross.setAttribute("visibility", "hidden"); dots.forEach((d) => d.setAttribute("visibility", "hidden")); hideTip(); });
  const wrap = h("div", { class: "chart-wrap" });
  wrap.append(svg);
  if (opts.xLabel) wrap.append(h("div", { class: "axis-label" }, opts.xLabel));
  return wrap;
}

/** Vertical bars with values on hover; optional second (ghost) series drawn as outlines. */
export function barChart(opts: {
  labels: string[]; values: number[]; color: string; yMax: number; yMin?: number; yTicks: number[]; yFmt: (v: number) => string;
  tooltip: (i: number) => string; height?: number; xLabel?: string; highlight?: number[]; width?: number;
}): HTMLElement {
  const W = opts.width ?? 760, H = opts.height ?? 220, L = 44, R = 12, T = 12, B = 30;
  const y0 = opts.yMin ?? 0;
  const n = opts.values.length;
  const band = (W - L - R) / n;
  const bw = Math.min(42, band * 0.7);
  const Y = (v: number) => T + (1 - (v - y0) / (opts.yMax - y0)) * (H - T - B);
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: W >= 700 ? "chart wide" : "chart", role: "img" });
  for (const t of opts.yTicks) {
    svg.append(s("line", { x1: L, x2: W - R, y1: Y(t), y2: Y(t), stroke: "#303030" }));
    const lab = s("text", { x: L - 8, y: Y(t) + 4, "text-anchor": "end", class: "tick" });
    lab.textContent = opts.yFmt(t);
    svg.append(lab);
  }
  opts.values.forEach((v, i) => {
    const x = L + band * i + (band - bw) / 2;
    // Bars grow from zero (up or down); rounded data end, square at the baseline.
    const base = Y(0), end = Y(v);
    const up = end <= base;
    const hgt = Math.max(1, Math.abs(base - end));
    const r = Math.min(4, bw / 2, hgt);
    const e = up ? base - hgt : base + hgt;
    const d = up
      ? `M${x},${base} L${x},${e + r} Q${x},${e} ${x + r},${e} L${x + bw - r},${e} Q${x + bw},${e} ${x + bw},${e + r} L${x + bw},${base} Z`
      : `M${x},${base} L${x},${e - r} Q${x},${e} ${x + r},${e} L${x + bw - r},${e} Q${x + bw},${e} ${x + bw},${e - r} L${x + bw},${base} Z`;
    const hi = opts.highlight?.includes(i);
    const bar = s("path", { d, fill: opts.color, opacity: opts.highlight && !hi ? 0.45 : 1 });
    svg.append(bar);
    const hit = s("rect", { x: L + band * i, y: T, width: band, height: H - T - B, fill: "transparent" });
    hit.addEventListener("pointerenter", (e) => showTip(e as PointerEvent, opts.tooltip(i)));
    hit.addEventListener("pointermove", (e) => moveTip(e as PointerEvent));
    hit.addEventListener("pointerleave", hideTip);
    svg.append(hit);
    const lab = s("text", { x: L + band * i + band / 2, y: H - 10, "text-anchor": "middle", class: "tick" });
    lab.textContent = opts.labels[i];
    svg.append(lab);
  });
  svg.append(s("line", { x1: L, x2: W - R, y1: Y(0), y2: Y(0), stroke: "#474747" }));
  const wrap = h("div", { class: "chart-wrap" });
  wrap.append(svg);
  if (opts.xLabel) wrap.append(h("div", { class: "axis-label" }, opts.xLabel));
  return wrap;
}

/** Calibration plot: predicted vs real, with the diagonal. */
export function calibration(points: { pred: number; real: number; n: number }[], color: string): HTMLElement {
  const W = 360, H = 300, L = 44, R = 12, T = 12, B = 34;
  const X = (v: number) => L + v * (W - L - R);
  const Y = (v: number) => T + (1 - v) * (H - T - B);
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart small", role: "img" });
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    svg.append(s("line", { x1: L, x2: W - R, y1: Y(t), y2: Y(t), stroke: "#303030" }));
    const a = s("text", { x: L - 6, y: Y(t) + 4, "text-anchor": "end", class: "tick" }); a.textContent = `${t * 100}%`; svg.append(a);
    const b = s("text", { x: X(t), y: H - 14, "text-anchor": "middle", class: "tick" }); b.textContent = `${t * 100}%`; svg.append(b);
  }
  svg.append(s("line", { x1: X(0), y1: Y(0), x2: X(1), y2: Y(1), stroke: "#474747", "stroke-dasharray": "4 4" }));
  let d = "";
  points.forEach((p, i) => (d += `${i ? "L" : "M"}${X(p.pred)},${Y(p.real)}`));
  svg.append(s("path", { d, fill: "none", stroke: color, "stroke-width": 2 }));
  for (const p of points) {
    const c = s("circle", { cx: X(p.pred), cy: Y(p.real), r: 4.5, fill: color, stroke: "#191919", "stroke-width": 2 });
    c.addEventListener("pointerenter", (e) => showTip(e as PointerEvent, `Predicted ${(p.pred * 100).toFixed(1)}%<br>Happened ${(p.real * 100).toFixed(1)}%<br>${p.n.toLocaleString("en-US")} cases`));
    c.addEventListener("pointerleave", hideTip);
    svg.append(c);
  }
  const wrap = h("div", { class: "chart-wrap" });
  wrap.append(svg, h("div", { class: "axis-label" }, "Predicted → (up = happened)"));
  return wrap;
}
