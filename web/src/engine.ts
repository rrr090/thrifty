// The solved game in the browser: a line-for-line port of thrifty/solver.py.
// It reads the solved map values for the next score (data/adv/<strength>/tNN.bin)
// and solves the 4x4 buy game for any situation, exactly like the Python side.
// tests/engine.test.ts checks it against Python on hundreds of real states.

export interface Strength { delta: number; label: string; pre_map: number; ot: number; pistols: Record<string, number> }
export interface Model {
  grid: { DB: number; DC: number; NB: number; NC: number; NZ: number };
  targets: number[][];            // [attacking][buy]
  buys: string[];
  pistol: { L: number; R: number; p_att: number };
  rules: { win: number; loss: number[]; survivor: number; kill: number; plant: number; cap: number; soft_start: number; soft_k: number };
  tiers: number[];
  win: { step: number; max: number; n: number; p: number[] };
  scen: number[][][][][];          // [w_att][t_w][t_l][m][k_w,k_l,planted,s_l,rho_w,rho_l]
  pistol_scen: number[][][];
  strengths: Strength[];
}

export interface Situation {
  a: number; b: number;            // score of A (first-half attackers) and B
  bankA: number; gearA: number; bankB: number; gearB: number;
  streakA: number; streakB: number; // losses in a row before this round
}

export interface Advice {
  value: number;                    // P(A wins map), both playing the equilibrium
  Q: number[][];                    // Q[i][j] = P(A wins map) | A buys i, B buys j
  x: number[]; y: number[];         // equilibrium mixes of A and B
  LA: number[]; LB: number[];       // loadout each buy gives
  RA: number[]; RB: number[];       // credits left after each buy
  aAttacks: boolean;
}

type Table = Uint16Array | null;

export class Engine {
  m: Model;
  base: string;
  private files = new Map<string, Promise<Uint16Array>>();
  private nodeSize: number;
  private winP: Float64Array;
  private Z_A = [1, 2, 0, 0];
  private Z_B = [0, 0, 1, 2];

  constructor(model: Model, base: string) {
    this.m = model;
    this.base = base;
    const g = model.grid;
    this.nodeSize = g.NB * g.NC * g.NB * g.NC * g.NZ;
    this.winP = Float64Array.from(model.win.p);
  }

  static async load(base = "./data/"): Promise<Engine> {
    const model = await (await fetch(base + "model.json")).json();
    return new Engine(model, base);
  }

  /** Raw uint16 values for every score with t rounds played. */
  file(strength: number, t: number): Promise<Uint16Array> {
    const key = `${strength}/${t}`;
    let p = this.files.get(key);
    if (!p) {
      const name = `${this.base}adv/${strength}/t${String(t).padStart(2, "0")}.bin`;
      // Raw little-endian uint16 (.bin); hosts that can't serve .bin get the same bytes as base64 JSON.
      p = fetch(name).then(async (r) => {
        if (r.ok && !(r.headers.get("content-type") ?? "").includes("text/html")) return new Uint16Array(await r.arrayBuffer());
        const alt = name.replace(/\.bin$/, ".json");
        const j = await fetch(alt);
        if (!j.ok) throw new Error(`missing ${name}`);
        const bytes = Uint8Array.from(atob((await j.json()).b64), (c) => c.charCodeAt(0));
        return new Uint16Array(bytes.buffer);
      });
      this.files.set(key, p);
    }
    return p;
  }

  /** Feed a file directly (used by tests in Node). */
  provide(strength: number, t: number, data: Uint16Array) {
    this.files.set(`${strength}/${t}`, Promise.resolve(data));
  }

  /** (table or null, constant) for score a:b */
  async node(strength: number, a: number, b: number): Promise<[Table, number]> {
    const s = this.m.strengths[strength];
    if (a >= 13) return [null, 1];
    if (b >= 13) return [null, 0];
    if (a === 12 && b === 12) return [null, s.ot];
    const t = a + b;
    if (t === 0 || t === 12) return [null, s.pistols[`${a}_${b}`]];
    const data = await this.file(strength, t);
    const first = Math.max(0, t - 12);
    const off = (a - first) * this.nodeSize;
    return [data.subarray(off, off + this.nodeSize), 0];
  }

  pAttack(lAtt: number, lDef: number, delta: number): number {
    const { step, max, n } = this.m.win;
    const fa = Math.min(Math.max(lAtt, 0), max) / step;
    const fd = Math.min(Math.max(lDef, 0), max) / step;
    const i = Math.min(Math.floor(fa), n - 2);
    const j = Math.min(Math.floor(fd), n - 2);
    const u = fa - i, v = fd - j;
    const P = this.winP;
    let p = (1 - u) * (1 - v) * P[i * n + j] + u * (1 - v) * P[(i + 1) * n + j]
      + (1 - u) * v * P[i * n + j + 1] + u * v * P[(i + 1) * n + j + 1];
    if (delta !== 0) p = 1 / (1 + Math.exp(-(Math.log(p / (1 - p)) + delta)));
    return p;
  }

  tier(L: number): number {
    let t = 0;
    for (const e of this.m.tiers) if (L >= e) t++;
    return t;
  }

  cap(x: number): number {
    const over = Math.max(0, x - this.m.rules.soft_start);
    return Math.min(x - this.m.rules.soft_k * over * over, 45000);
  }

  interp(V: Uint16Array, ba: number, ca: number, bb: number, cb: number, z: number): number {
    const { DB, DC, NB, NC, NZ } = this.m.grid;
    const bmax = (NB - 1) * DB, cmax = (NC - 1) * DC;
    const fa = Math.min(Math.max(ba, 0), bmax) / DB;
    const ga = Math.min(Math.max(ca, 0), cmax) / DC;
    const fb = Math.min(Math.max(bb, 0), bmax) / DB;
    const gb = Math.min(Math.max(cb, 0), cmax) / DC;
    const i0 = Math.min(Math.floor(fa), NB - 2), j0 = Math.min(Math.floor(ga), NC - 2);
    const k0 = Math.min(Math.floor(fb), NB - 2), l0 = Math.min(Math.floor(gb), NC - 2);
    const ui = fa - i0, uj = ga - j0, uk = fb - k0, ul = gb - l0;
    let s = 0;
    for (let di = 0; di < 2; di++) {
      const wi = di ? ui : 1 - ui;
      for (let dj = 0; dj < 2; dj++) {
        const wj = dj ? uj : 1 - uj;
        for (let dk = 0; dk < 2; dk++) {
          const wk = dk ? uk : 1 - uk;
          for (let dl = 0; dl < 2; dl++) {
            const wl = dl ? ul : 1 - ul;
            const idx = ((((i0 + di) * NC + (j0 + dj)) * NB + (k0 + dk)) * NC + (l0 + dl)) * NZ + z;
            s += wi * wj * wk * wl * V[idx];
          }
        }
      }
    }
    return s / 65535;
  }

  static loadout(bank: number, gear: number, target: number): [number, number] {
    const L = Math.max(gear, Math.min(gear + bank, target));
    return [L, bank - (L - gear)];
  }

  static zIndex(streakA: number, streakB: number): number {
    if (streakA > 0) return streakA === 1 ? 0 : 1;
    if (streakB > 0) return streakB === 1 ? 2 : 3;
    return 2;
  }

  /** Solve the buy game for one situation. Returns null for pistol rounds and overtime. */
  async advise(st: Situation, strength = 1): Promise<Advice | null> {
    const total = st.a + st.b;
    if (total === 0 || total === 12 || total >= 24) return null;
    const aAtt = total < 12 ? 1 : 0;
    const delta = this.m.strengths[strength].delta;
    const [Vw, cw] = await this.node(strength, st.a + 1, st.b);
    const [Vl, cl] = await this.node(strength, st.a, st.b + 1);
    const nextW = (ba: number, ca: number, bb: number, cb: number, z: number) => (Vw ? this.interp(Vw, ba, ca, bb, cb, z) : cw);
    const nextL = (ba: number, ca: number, bb: number, cb: number, z: number) => (Vl ? this.interp(Vl, ba, ca, bb, cb, z) : cl);
    const z = Engine.zIndex(st.streakA, st.streakB);
    const sA = this.Z_A[z], sB = this.Z_B[z];
    const zaWin = Math.min(sB + 1, 2) === 1 ? 2 : 3;
    const zbWin = Math.min(sA + 1, 2) === 1 ? 0 : 1;
    const LOSS = this.m.rules.loss;
    const LA: number[] = [], RA: number[] = [], LB: number[] = [], RB: number[] = [];
    for (let i = 0; i < 4; i++) {
      [LA[i], RA[i]] = Engine.loadout(st.bankA, st.gearA, this.m.targets[aAtt][i]);
      [LB[i], RB[i]] = Engine.loadout(st.bankB, st.gearB, this.m.targets[1 - aAtt][i]);
    }
    const Q = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);
    const scen = this.m.scen;
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        if (i > 0 && LA[i] === LA[i - 1]) { Q[i][j] = Q[i - 1][j]; continue; }
        if (j > 0 && LB[j] === LB[j - 1]) { Q[i][j] = Q[i][j - 1]; continue; }
        const la = LA[i], lb = LB[j], ra = RA[i], rb = RB[j];
        const p = aAtt ? this.pAttack(la, lb, delta) : 1 - this.pAttack(lb, la, -delta);
        const ta = this.tier(la), tb = this.tier(lb);
        let vw = 0;
        const cellW = scen[aAtt][ta][tb];
        for (const sc of cellW) {
          const nbA = this.cap(ra + 15000 + 200 * sc[0] + (aAtt ? 1500 * sc[2] : 0));
          const nbB = this.cap(rb + sc[3] * 1000 + (5 - sc[3]) * LOSS[sB] + 200 * sc[1] + (aAtt ? 0 : 1500 * sc[2]));
          vw += nextW(nbA, sc[4] * la, nbB, sc[5] * lb, zaWin);
        }
        let vl = 0;
        const cellL = scen[1 - aAtt][tb][ta];
        for (const sc of cellL) {
          const nbB = this.cap(rb + 15000 + 200 * sc[0] + (aAtt ? 0 : 1500 * sc[2]));
          const nbA = this.cap(ra + sc[3] * 1000 + (5 - sc[3]) * LOSS[sA] + 200 * sc[1] + (aAtt ? 1500 * sc[2] : 0));
          vl += nextL(nbA, sc[5] * la, nbB, sc[4] * lb, zbWin);
        }
        Q[i][j] = p * vw / cellW.length + (1 - p) * vl / cellL.length;
      }
    }
    const { value, x, y } = solveGame(Q);
    return { value, Q, x, y, LA, LB, RA, RB, aAttacks: aAtt === 1 };
  }
}

// ---------- 4x4 zero-sum matrix game (row player maximises) ----------

function solveSq(M: number[][], rhs: number[]): number[] | null {
  const k = rhs.length;
  const A = M.map((r) => r.slice());
  const b = rhs.slice();
  for (let c = 0; c < k; c++) {
    let piv = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    if (Math.abs(A[piv][c]) < 1e-12) return null;
    if (piv !== c) { [A[c], A[piv]] = [A[piv], A[c]]; [b[c], b[piv]] = [b[piv], b[c]]; }
    for (let r = c + 1; r < k; r++) {
      const f = A[r][c] / A[c][c];
      for (let t = c; t < k; t++) A[r][t] -= f * A[c][t];
      b[r] -= f * b[c];
    }
  }
  const x = new Array(k).fill(0);
  for (let r = k - 1; r >= 0; r--) {
    let s = b[r];
    for (let t = r + 1; t < k; t++) s -= A[r][t] * x[t];
    x[r] = s / A[r][r];
  }
  return x;
}

function popcount(v: number) { let c = 0; while (v) { c += v & 1; v >>= 1; } return c; }

export function solveGame(Q: number[][]): { value: number; x: number[]; y: number[] } {
  const n = 4;
  const rows: number[] = [], cols: number[] = [];
  for (let i = 0; i < n; i++) if (!rows.some((r) => Q[r].every((v, j) => v === Q[i][j]))) rows.push(i);
  for (let j = 0; j < n; j++) if (!cols.some((c) => Q.every((row) => row[c] === row[j]))) cols.push(j);
  const x = [0, 0, 0, 0], y = [0, 0, 0, 0];
  let bestLo = -1, bi = 0;
  rows.forEach((r, a) => { const lo = Math.min(...cols.map((c) => Q[r][c])); if (lo > bestLo) { bestLo = lo; bi = a; } });
  let bestHi = 2, bj = 0;
  cols.forEach((c, k) => { const hi = Math.max(...rows.map((r) => Q[r][c])); if (hi < bestHi) { bestHi = hi; bj = k; } });
  if (bestHi - bestLo <= 1e-12) { x[rows[bi]] = 1; y[cols[bj]] = 1; return { value: bestLo, x, y }; }
  const eps = 1e-9;
  for (let k = 2; k <= Math.min(rows.length, cols.length); k++) {
    for (let mi = 1; mi < 1 << rows.length; mi++) {
      if (popcount(mi) !== k) continue;
      for (let mj = 1; mj < 1 << cols.length; mj++) {
        if (popcount(mj) !== k) continue;
        const I = rows.filter((_, a) => (mi >> a) & 1);
        const J = cols.filter((_, c) => (mj >> c) & 1);
        const M: number[][] = [], rhs = new Array(k + 1).fill(0);
        for (let a = 0; a < k; a++) M.push([...J.map((c) => Q[I[a]][c]), -1]);
        M.push([...new Array(k).fill(1), 0]);
        rhs[k] = 1;
        const sol = solveSq(M, rhs);
        if (!sol || sol.slice(0, k).some((v) => v < -eps)) continue;
        const v = sol[k];
        const M2: number[][] = [];
        for (let c = 0; c < k; c++) M2.push([...I.map((r) => Q[r][J[c]]), -1]);
        M2.push([...new Array(k).fill(1), 0]);
        const sol2 = solveSq(M2, rhs);
        if (!sol2 || sol2.slice(0, k).some((v2) => v2 < -eps) || Math.abs(sol2[k] - v) > 1e-7) continue;
        let good = true;
        for (let a = 0; a < n && good; a++) { let s = 0; for (let c = 0; c < k; c++) s += Q[a][J[c]] * sol[c]; if (s > v + 1e-8) good = false; }
        for (let c = 0; c < n && good; c++) { let s = 0; for (let a = 0; a < k; a++) s += Q[I[a]][c] * sol2[a]; if (s < v - 1e-8) good = false; }
        if (!good) continue;
        J.forEach((c, t) => (y[c] = Math.max(sol[t], 0)));
        I.forEach((r, t) => (x[r] = Math.max(sol2[t], 0)));
        const sx = x.reduce((p, q) => p + q, 0), sy = y.reduce((p, q) => p + q, 0);
        return { value: v, x: x.map((t) => t / sx), y: y.map((t) => t / sy) };
      }
    }
  }
  // Regret matching fallback.
  const rx = [0, 0, 0, 0], ry = [0, 0, 0, 0], sx = [0, 0, 0, 0], sy = [0, 0, 0, 0];
  let xi = [0.25, 0.25, 0.25, 0.25], yi = [0.25, 0.25, 0.25, 0.25];
  for (let it = 0; it < 20000; it++) {
    const ur = Q.map((row) => row.reduce((s, q, j) => s + q * yi[j], 0));
    const uc = [0, 1, 2, 3].map((j) => Q.reduce((s, row, i) => s + row[j] * xi[i], 0));
    const val = xi.reduce((s, p, i) => s + p * ur[i], 0);
    for (let a = 0; a < n; a++) { rx[a] = Math.max(rx[a] + ur[a] - val, 0); ry[a] = Math.max(ry[a] + val - uc[a], 0); }
    const tx = rx.reduce((p, q) => p + q, 0), ty = ry.reduce((p, q) => p + q, 0);
    xi = tx > 0 ? rx.map((v) => v / tx) : [0.25, 0.25, 0.25, 0.25];
    yi = ty > 0 ? ry.map((v) => v / ty) : [0.25, 0.25, 0.25, 0.25];
    for (let a = 0; a < n; a++) { sx[a] += xi[a] * (it + 1); sy[a] += yi[a] * (it + 1); }
  }
  const tx = sx.reduce((p, q) => p + q, 0), ty = sy.reduce((p, q) => p + q, 0);
  const X = sx.map((v) => v / tx), Y = sy.map((v) => v / ty);
  let value = 0;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) value += X[i] * Q[i][j] * Y[j];
  return { value, x: X, y: Y };
}
