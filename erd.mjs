import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const TRIES = 12;
const LNS = 120;
const S = 10, R = 30, FS = 12, LFS = 11;
const COL = {
  page: '#ffffff', panel: '#f5f5f5', panelLine: '#dcdcdc', body: '#ffffff',
  line: '#222222', text: '#333333', key: '#222222', areaFill: '#ececec', areaLine: '#d4d4d4',
};
const CATEGORY_FILL = { master: '#111111', transaction: '#9CA3AF', log: '#FFFFFF' };
const CATEGORY_TEXT = { master: '#FFFFFF', transaction: '#111111', log: '#111111' };
const DEFAULT_LABELS = { master: 'Master', transaction: 'Transaction', log: 'Log', stub: 'Referenced table', dashed: 'Not a DB FK' };
const TABLE_HEADERS = ['Entity', 'Хүснэгт'];

const AR = { ' ': 278, ',': 278, '-': 333, '.': 278, '_': 556, '(': 333, ')': 333, '·': 278, '—': 1000, a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833, n: 556, o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500, A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611 };
const AB = { ' ': 278, ',': 278, '-': 333, '.': 278, '_': 556, '(': 333, ')': 333, '·': 278, '—': 1000, a: 556, b: 611, c: 556, d: 611, e: 556, f: 333, g: 611, h: 611, i: 278, j: 278, k: 556, l: 278, m: 889, n: 611, o: 611, p: 611, q: 611, r: 389, s: 556, t: 333, u: 611, v: 556, w: 778, x: 556, y: 556, z: 500, A: 722, B: 722, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 556, K: 722, L: 611, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611 };
const tw = (s, bold, size = FS) => { let w = 0; for (const ch of s) w += (bold ? AB : AR)[ch] ?? 600; return w * size / 1000; };
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ceil10 = v => Math.ceil(v / 10) * 10;

function makeConfig(layout) {
  const category = new Map();
  for (const [c, names] of Object.entries(layout.categories || {})) for (const n of names) category.set(n, c);
  const fallback = layout.defaultCategory || 'transaction';
  return {
    categoryOf: t => category.get(t) || fallback,
    labels: { ...DEFAULT_LABELS, ...(layout.labels || {}) },
    card: layout.cardinality || {},
    headers: layout.tableHeaders || TABLE_HEADERS,
  };
}

function parse(md, headers) {
  const tables = [];
  let inTable = false, prevPipe = false, module = '';
  for (const raw of md.split(/\r?\n/)) {
    const ln = raw.trim();
    const hm = ln.match(/^##\s+\d+\.\s+.*\((\S+)\s+модуль\)/);
    if (hm) module = hm[1];
    if (!ln.startsWith('|')) { inTable = false; prevPipe = false; continue; }
    const cells = ln.split('|').slice(1, -1).map(s => s.trim());
    if (!prevPipe) { inTable = headers.includes(cells[0]); prevPipe = true; continue; }
    if (!inTable || cells.length < 3 || /^:?-+:?$/.test(cells[0])) continue;
    const name = cells[0].replace(/[`*]/g, '');
    const cols = cells[1].replace(/[`*]/g, '').split(',').map(s => s.trim()).filter(Boolean);
    const pk = [], fks = [], refs = [];
    for (const part of cells[2].replace(/`/g, '').split('·').map(s => s.trim())) {
      let m;
      if ((m = part.match(/^PK\s+\((.+)\)$/)) || (m = part.match(/^PK\s+(\S+)$/))) pk.push(...m[1].split(',').map(s => s.trim()));
      else if ((m = part.match(/^FK(\(төв\))?\s+(.+?)\s*→\s*(\S+)$/))) for (const c of m[2].split(',').map(s => s.trim())) fks.push({ col: c, parent: m[3] });
      else if ((m = part.match(/^IAM\s+(\S+)\s*→\s*(\S+)\s*\(([^)]*)\)$/))) refs.push({ col: m[1], parent: m[2], via: m[3].trim() });
    }
    tables.push({ name, module, cols, pk, fks, refs });
  }
  return tables;
}

function buildModel(tables, universe, minBox, cfg) {
  const byName = new Map(tables.map(t => [t.name, t]));
  const known = new Set(universe.map(t => t.name));
  const warn = [];
  for (const t of tables) {
    for (const c of t.pk) if (!t.cols.includes(c)) warn.push(`${t.name}: PK ${c} not in columns`);
    const pkCols = t.cols.filter(c => t.pk.includes(c));
    t.rows = [...pkCols, ...t.cols.filter(c => !t.pk.includes(c))].map(c => ({ name: c, pk: t.pk.includes(c), fk: 0 }));
    t.npk = pkCols.length;
    let n = 0;
    for (const r of t.rows) if (t.fks.some(f => f.col === r.name)) r.fk = ++n;
    for (const f of [...t.fks, ...t.refs]) if (!t.cols.includes(f.col)) warn.push(`${t.name}: ${f.col} not in columns`);
    for (const r of t.rows) r.key = [r.pk ? 'PK' : '', r.fk ? 'FK' + r.fk : ''].filter(Boolean).join(',');
    t.keyW = Math.max(36, Math.ceil((Math.max(0, ...t.rows.map(r => tw(r.key, true))) + 14) / 2) * 2);
    t.h = R * (t.rows.length + 1);
  }
  const edges = [], stubs = [];
  const stubOf = name => { if (!byName.has(name)) { const st = { name, stub: true, cols: [], rows: [], npk: 0, keyW: 0, h: R, fks: [], refs: [] }; byName.set(name, st); stubs.push(st); } };
  for (const t of tables) {
    for (const f of t.fks) {
      if (!byName.has(f.parent) && known.has(f.parent)) stubOf(f.parent);
      if (!byName.has(f.parent)) { warn.push(`${t.name}.${f.col}: parent ${f.parent} missing`); continue; }
      edges.push({ child: t.name, col: f.col, parent: f.parent, row: t.rows.findIndex(r => r.name === f.col), card: cfg.card[`${t.name}.${f.col}`] || { parent: 'one', child: 'many' }, style: 'solid' });
    }
    for (const f of t.refs) {
      stubOf(f.parent);
      edges.push({ child: t.name, col: f.col, parent: f.parent, row: t.rows.findIndex(r => r.name === f.col), via: f.via, style: 'dashed' });
    }
  }
  const all = [...tables, ...stubs];
  const need = Math.max(...all.map(t => Math.max(t.stub ? 0 : t.keyW + 20 + Math.max(0, ...t.rows.map(r => tw(r.name, false))), tw(t.name, true) + 24)));
  const BW = Math.max(minBox, ceil10(need));
  for (const t of all) t.w = BW;
  return { tables: all, edges, warn, BW };
}

function place(tables, d, BW) {
  const columns = d.columns || [];
  const colx = [80];
  for (let k = 0; k < columns.length - 1; k++) colx.push(colx[k] + BW + ((d.gaps || [])[k] ?? 140));
  const pos = {};
  columns.forEach((col, k) => { for (const [n, y] of Object.entries(col)) pos[n] = [colx[k], +y]; });
  let maxY = 0;
  const auto = [];
  for (const t of tables) {
    if (pos[t.name]) { [t.x, t.y] = pos[t.name]; maxY = Math.max(maxY, t.y + t.h); } else auto.push(t);
  }
  let ax = colx[0], ay = ceil10(maxY + 80) + 5, rowH = 0;
  for (const t of auto) {
    if (ax > colx[colx.length - 1]) { ax = colx[0]; ay += ceil10(rowH + 60); rowH = 0; }
    t.x = ax; t.y = ay; ax += BW + 140; rowH = Math.max(rowH, t.h);
  }
  const wMax = Math.max(...tables.map(t => t.x + t.w)), hMax = Math.max(...tables.map(t => t.y + t.h));
  let area = null;
  if (d.area) {
    const st = tables.filter(t => t.x === colx[d.area.column]);
    if (st.length) {
      const x0 = Math.min(...st.map(t => t.x)) - 30, y0 = Math.min(...st.map(t => t.y)) - 55;
      const x1 = Math.max(...st.map(t => t.x + t.w)) + 30, y1 = Math.max(...st.map(t => t.y + t.h)) + 30;
      area = { x: x0, y: y0, w: x1 - x0, h: y1 - y0, label: d.area.label };
    }
  }
  return { W: ceil10(Math.max(wMax, area ? area.x + area.w : 0) + 80), H: ceil10(hMax + 80), area };
}

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const BEND = 8, CROSS = 50, NEAR = 3;
const DX = [1, -1, 0, 0], DY = [0, 0, 1, -1];

function makeRouter(tables, W, H, extra, area) {
  const GW = Math.floor(W / S) + 1, GH = Math.floor(H / S) + 1, N = GW * GH;
  const owner = new Int16Array(N).fill(-1);
  const blocked = new Uint8Array(N), noV = new Uint8Array(N), noH = new Uint8Array(N);
  if (area) {
    const gx0 = Math.round(area.x / S), gx1 = Math.round((area.x + area.w) / S), gy0 = Math.round(area.y / S), gy1 = Math.round((area.y + area.h) / S);
    for (let gy = gy0; gy <= gy1; gy++) for (const gx of [gx0, gx1]) noV[gy * GW + gx] = 1;
    for (let gx = gx0; gx <= gx1; gx++) for (const gy of [gy0, gy1]) noH[gy * GW + gx] = 1;
  }
  for (const b of extra)
    for (let gy = Math.floor((b.y - 20) / S); gy <= Math.ceil((b.y + b.h + 20) / S); gy++)
      for (let gx = Math.floor((b.x - 20) / S); gx <= Math.ceil((b.x + b.w + 20) / S); gx++)
        if (gx >= 0 && gy >= 0 && gx < GW && gy < GH) blocked[gy * GW + gx] = 1;
  tables.forEach((t, i) => {
    const x0 = t.x - 20, x1 = t.x + t.w + 20, y0 = t.y - 15, y1 = t.y + t.h + 15;
    for (let gy = Math.max(0, Math.floor(y0 / S) + 1); gy <= Math.min(GH - 1, Math.ceil(y1 / S) - 1); gy++)
      for (let gx = Math.max(0, Math.floor(x0 / S) + 1); gx <= Math.min(GW - 1, Math.ceil(x1 / S) - 1); gx++) {
        const n = gy * GW + gx; blocked[n] = 1; owner[n] = owner[n] === -1 ? i : -2;
      }
  });
  for (let k = 0; k < 4; k++) {
    for (let gx = 0; gx < GW; gx++) blocked[k * GW + gx] = blocked[(GH - 1 - k) * GW + gx] = 1;
    for (let gy = 0; gy < GH; gy++) blocked[gy * GW + k] = blocked[gy * GW + GW - 1 - k] = 1;
  }
  return { GW, GH, N, owner, blocked, noV, noH };
}

function portsFor(t, ti, kind, row) {
  const out = [];
  const x0 = t.x, x1 = t.x + t.w, y0 = t.y, y1 = t.y + t.h;
  const sideRows = kind === 'child' ? [row + 1] : Array.from({ length: t.rows.length + 1 }, (_, k) => k);
  for (const k of sideRows) {
    const y = y0 + R * k + R / 2;
    const pref = kind === 'child' ? 0 : (k === 1 || t.stub ? 0 : k === 0 ? 2 : 1 + 0.1 * k);
    out.push({ px: x0, py: y, dir: 1, stub: [[x0 - 10, y], [x0 - 20, y], [x0 - 30, y]], pref, id: `${ti}:L:${k}` });
    out.push({ px: x1, py: y, dir: 0, stub: [[x1 + 10, y], [x1 + 20, y], [x1 + 30, y]], pref, id: `${ti}:R:${k}` });
  }
  if (kind === 'parent') for (let xx = x0 + 10; xx <= x1 - 10; xx += 30) {
    out.push({ px: xx, py: y0, dir: 3, stub: [[xx, y0 - 15], [xx, y0 - 25], [xx, y0 - 35]], pref: 3, id: `${ti}:T:${xx}` });
    out.push({ px: xx, py: y1, dir: 2, stub: [[xx, y1 + 15], [xx, y1 + 25], [xx, y1 + 35]], pref: 3, id: `${ti}:B:${xx}` });
  }
  return out;
}

class Heap {
  constructor() { this.k = []; this.v = []; }
  push(key, val) { const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val); while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = key; v[i] = val; }
  pop() { const k = this.k, v = this.v; const top = v[0]; const lk = k.pop(), lv = v.pop(); const n = k.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = lk; v[i] = lv; } return top; }
  get size() { return this.k.length; }
}

function makeRouting(tables, edges, W, H, extra, area) {
  const idx = new Map(tables.map((t, i) => [t.name, i]));
  const { GW, GH, N, owner, blocked, noV, noH } = makeRouter(tables, W, H, extra, area);
  const g = new Float64Array(N * 4), prev = new Int32Array(N * 4);
  const nodeOf = (x, y) => (x % S || y % S || x < 0 || y < 0 || x >= GW * S || y >= GH * S) ? -1 : (y / S) * GW + x / S;
  const fresh = () => ({ occH: new Uint8Array(N), occV: new Uint8Array(N), hard: new Uint8Array(N), used: new Set() });
  const commit = (st, r) => {
    const { occH, occV, hard } = st;
    for (let i = 0; i < r.nodes.length; i++) {
      const n = r.nodes[i];
      const a = i > 0 ? r.nodes[i - 1] : nodeOf(...r.sp.stub[1]);
      const b = i < r.nodes.length - 1 ? r.nodes[i + 1] : nodeOf(...r.gp.stub[1]);
      if (Math.abs(a - n) === 1 || Math.abs(b - n) === 1) occH[n] = 1;
      if (Math.abs(a - n) === GW || Math.abs(b - n) === GW) occV[n] = 1;
    }
    for (const p of [r.sp, r.gp]) for (const q of p.stub) { const n = nodeOf(...q); if (n >= 0) hard[n] = 1; }
    st.used.add(r.gp.id);
  };
  const routeOne = (st, e) => {
    const { occH, occV, hard, used } = st;
    const stubOk = (p, ti) => p.stub.every(([x, y]) => { const n = nodeOf(x, y); return n >= 0 && !hard[n] && !occH[n] && !occV[n] && (!blocked[n] || owner[n] === ti); });
    const ci = idx.get(e.child), pi = idx.get(e.parent);
    const starts = portsFor(tables[ci], ci, 'child', e.row).filter(p => stubOk(p, ci));
    const goals = portsFor(tables[pi], pi, 'parent').filter(p => !used.has(p.id) && stubOk(p, pi));
    const goalAt = new Map();
    for (const p of goals) { const n = nodeOf(...p.stub[2]); if (!goalAt.has(n)) goalAt.set(n, []); goalAt.get(n).push(p); }
    const gx = goals.map(p => p.stub[2][0] / S), gy = goals.map(p => p.stub[2][1] / S);
    const hfun = n => { const x = n % GW, y = (n / GW) | 0; let m = 1e9; for (let i = 0; i < gx.length; i++) { const d = Math.abs(x - gx[i]) + Math.abs(y - gy[i]); if (d < m) m = d; } return m; };
    g.fill(Infinity); prev.fill(-1);
    const heap = new Heap();
    const startOf = new Map();
    for (const p of starts) {
      const n = nodeOf(...p.stub[2]); const sid = n * 4 + p.dir; const c = 3 + p.pref;
      if (c < g[sid]) { g[sid] = c; startOf.set(sid, p); heap.push(c + hfun(n), sid); }
    }
    const isStubNode = new Set();
    for (const p of [...starts, ...goals]) for (let k = 0; k < 2; k++) isStubNode.add(nodeOf(...p.stub[k]));
    let best = null;
    const term = [];
    while (heap.size) {
      const sid = heap.pop();
      if (sid < 0) { best = term[-sid - 1]; break; }
      const n = sid >> 2, d = sid & 3, gc = g[sid];
      const gl = goalAt.get(n);
      if (gl) for (const p of gl) {
        const din = p.dir ^ 1;
        if (d === (din ^ 1)) continue;
        let c = gc + 3 + p.pref;
        if (d !== din) { if (occH[n] || occV[n]) continue; c += BEND; }
        term.push({ sid, p, c }); heap.push(c, -term.length);
      }
      const x = n % GW, y = (n / GW) | 0;
      for (let nd = 0; nd < 4; nd++) {
        if (nd === (d ^ 1)) continue;
        const xx = x + DX[nd], yy = y + DY[nd];
        if (xx < 0 || yy < 0 || xx >= GW || yy >= GH) continue;
        const m = yy * GW + xx;
        if (blocked[m] || hard[m] || isStubNode.has(m)) continue;
        if (nd < 2 ? noH[m] || noH[n] : noV[m] || noV[n]) continue;
        let c = gc + 1;
        if ((nd >> 1) !== (d >> 1)) { if (occH[n] || occV[n]) continue; c += BEND; }
        if (nd < 2) { if (occH[m]) continue; if (occV[m]) c += CROSS; if ((m >= GW && occH[m - GW]) || (m + GW < N && occH[m + GW])) c += NEAR; }
        else { if (occV[m]) continue; if (occH[m]) c += CROSS; if (occV[m - 1] || occV[m + 1]) c += NEAR; }
        const ms = m * 4 + nd;
        if (c < g[ms]) { g[ms] = c; prev[ms] = sid; heap.push(c + hfun(m), ms); }
      }
    }
    if (!best) return { e, fail: true };
    const nodes = [];
    let sid = best.sid;
    nodes.push(sid >> 2);
    while (prev[sid] >= 0) { sid = prev[sid]; nodes.push(sid >> 2); }
    nodes.reverse();
    const sp = startOf.get(sid), gp = best.p;
    const pts = [[sp.px, sp.py], ...sp.stub.slice(0, 2), ...nodes.map(n => [(n % GW) * S, ((n / GW) | 0) * S]), gp.stub[1], gp.stub[0], [gp.px, gp.py]];
    return { e, nodes, sp, gp, cost: best.c, pts: simplify(pts), childEnd: sp, parentEnd: gp };
  };
  const solve = (order, passes, init, redo) => {
    const res = init ? init.slice() : new Array(edges.length).fill(null);
    const todo = redo || order;
    for (const ei of todo) res[ei] = null;
    const st = fresh();
    res.forEach(r => { if (r && !r.fail) commit(st, r); });
    for (const ei of todo) { const r = routeOne(st, edges[ei]); res[ei] = r; if (!r.fail) commit(st, r); }
    for (let p = 0; p < passes; p++) {
      let changed = 0;
      for (const ei of order) {
        const s2 = fresh();
        res.forEach((r, j) => { if (j !== ei && !r.fail) commit(s2, r); });
        const r = routeOne(s2, edges[ei]);
        if (r.fail) continue;
        if (res[ei].fail || JSON.stringify(r.pts) !== JSON.stringify(res[ei].pts)) changed++;
        res[ei] = r;
      }
      if (!changed) break;
    }
    return res;
  };
  return { solve };
}

function score(results) {
  let s = 0, fails = 0;
  for (const r of results) {
    if (r.fail) { fails++; continue; }
    for (let k = 0; k < r.pts.length - 1; k++) s += (Math.abs(r.pts[k][0] - r.pts[k + 1][0]) + Math.abs(r.pts[k][1] - r.pts[k + 1][1])) / S;
    s += BEND * (r.pts.length - 2) + r.sp.pref + r.gp.pref;
  }
  return { s: s + CROSS * crossings(results).length + fails * 1e5, fails };
}

function simplify(pts) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [out[out.length - 1], pts[i], pts[i + 1]];
    if ((a[0] === b[0] && b[0] === c[0]) || (a[1] === b[1] && b[1] === c[1])) continue;
    out.push(b);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function segments(results) {
  const segs = [];
  results.forEach((r, i) => { if (r.pts) for (let k = 0; k < r.pts.length - 1; k++) segs.push([i, r.pts[k], r.pts[k + 1]]); });
  return segs;
}

function crossings(results) {
  const segs = segments(results);
  const pairs = [];
  for (let a = 0; a < segs.length; a++) for (let b = a + 1; b < segs.length; b++) {
    if (segs[a][0] === segs[b][0]) continue;
    const [, p1, p2] = segs[a], [, q1, q2] = segs[b];
    const ah = p1[1] === p2[1], bh = q1[1] === q2[1];
    if (ah === bh) continue;
    const [h1, h2, v1, v2] = ah ? [p1, p2, q1, q2] : [q1, q2, p1, p2];
    const y = h1[1], x = v1[0];
    if (x > Math.min(h1[0], h2[0]) && x < Math.max(h1[0], h2[0]) && y > Math.min(v1[1], v2[1]) && y < Math.max(v1[1], v2[1])) { const ea = results[segs[a][0]].e, eb = results[segs[b][0]].e; pairs.push(`${ea.child}.${ea.col} x ${eb.child}.${eb.col}`); }
  }
  return pairs;
}

const hit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

function validate(tables, results, labels) {
  const issues = [];
  for (const r of results) {
    if (!r.pts) { issues.push(`unrouted ${r.e.child}.${r.e.col} -> ${r.e.parent}`); continue; }
    for (let k = 0; k < r.pts.length - 1; k++) {
      const [a, b] = [r.pts[k], r.pts[k + 1]];
      const seg = { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]) || 0.01, h: Math.abs(a[1] - b[1]) || 0.01 };
      for (const t of tables) if (hit(seg, t)) issues.push(`${r.e.child}.${r.e.col} crosses box ${t.name}`);
    }
  }
  for (const l of labels) {
    for (const t of tables) if (hit(l.box, t)) issues.push(`label ${l.key} over box ${t.name}`);
    for (const m of labels) if (m !== l && hit(l.box, m.box)) issues.push(`label ${l.key} over label ${m.key}`);
  }
  return issues;
}

function placeLabels(results, tables, extra) {
  const segs = segments(results);
  const boxes = tables.map(t => ({ x: t.x - 6, y: t.y - 6, w: t.w + 12, h: t.h + 12 })).concat(extra);
  const out = [];
  results.forEach((r, i) => {
    if (!r.pts || r.e.style !== 'dashed') return;
    const via = ' · ' + r.e.via;
    const w = tw(r.e.col, true, LFS) + tw(via, false, LFS) + 8, h = 15;
    const hsegs = [];
    for (let k = 0; k < r.pts.length - 1; k++) if (r.pts[k][1] === r.pts[k + 1][1]) hsegs.push([r.pts[k], r.pts[k + 1]]);
    hsegs.sort((a, b) => Math.abs(b[1][0] - b[0][0]) - Math.abs(a[1][0] - a[0][0]));
    let best = null;
    for (const [a, b] of hsegs) {
      const lo = Math.min(a[0], b[0]) + 36, hi = Math.max(a[0], b[0]) - 36;
      if (hi - lo < w) continue;
      for (const [dy, f] of [[-10, 0.5], [-10, 0.3], [-10, 0.7], [10, 0.5], [10, 0.3], [10, 0.7]]) {
        const cx = lo + w / 2 + (hi - lo - w) * f;
        const box = { x: cx - w / 2, y: a[1] + dy - h / 2, w, h };
        if (boxes.some(b2 => hit(box, b2)) || out.some(o => hit(box, o.box))) continue;
        if (segs.some(([j, p, q]) => j !== i && hit(box, { x: Math.min(p[0], q[0]) - 1, y: Math.min(p[1], q[1]) - 1, w: Math.abs(p[0] - q[0]) + 2, h: Math.abs(p[1] - q[1]) + 2 }))) continue;
        best = box; break;
      }
      if (best) break;
    }
    if (!best && hsegs.length) { const [a, b] = hsegs[0]; best = { x: (a[0] + b[0]) / 2 - w / 2, y: a[1] - 10 - h / 2, w, h }; }
    if (best) out.push({ box: best, key: r.e.col, via });
  });
  return out;
}

function marker(px, py, dir, kind) {
  const ux = DX[dir], uy = DY[dir], vx = -uy, vy = ux;
  const P = (t, s) => `${px + ux * t + vx * s} ${py + uy * t + vy * s}`;
  const bar = t => `<path d="M${P(t, 6)} L${P(t, -6)}"/>`;
  const circ = t => `<circle cx="${px + ux * t}" cy="${py + uy * t}" r="4" fill="${COL.panel}"/>`;
  if (kind === 'one') return bar(7) + bar(12);
  if (kind === 'zeroOrOne') return bar(7) + circ(17);
  return `<path d="M${P(0, 6.5)} L${P(11, 0)} L${P(0, -6.5)}"/>` + circ(16);
}

function titleBox(title) { return { x: 32, y: 30, w: tw(title, true, 15), h: 20 }; }

function legendItems(extras, cfg) {
  const items = ['master', 'transaction', 'log'].map(c => ({ kind: 'swatch', c, label: cfg.labels[c] }));
  if (extras) items.push({ kind: 'stub', label: cfg.labels.stub }, { kind: 'dash', label: cfg.labels.dashed });
  return items;
}

function legendBox(W, H, extras, cfg) {
  const items = legendItems(extras, cfg);
  const w = 40 + Math.max(...items.map(i => tw(i.label, false, LFS))), h = items.length * 22 - 8;
  return { x: W - 80 - w, y: H - 60 - h, w, h };
}

function legend(W, H, extras, cfg) {
  const { x: lx, y: ly } = legendBox(W, H, extras, cfg);
  const o = [`<g font-size="${LFS}" fill="${COL.text}">`];
  legendItems(extras, cfg).forEach((it, i) => {
    const yy = ly + i * 22;
    if (it.kind === 'swatch') o.push(`<rect x="${lx + 0.5}" y="${yy + 0.5}" width="24" height="13" rx="2" fill="${CATEGORY_FILL[it.c]}" stroke="${COL.line}"/>`);
    if (it.kind === 'stub') o.push(`<rect x="${lx + 0.5}" y="${yy + 0.5}" width="24" height="13" rx="3" fill="${COL.areaFill}" stroke="${COL.line}"/><text x="${lx + 12.5}" y="${yy + 10}" text-anchor="middle" font-size="8" font-weight="bold" fill="${COL.line}">IAM</text>`);
    if (it.kind === 'dash') o.push(`<path d="M${lx} ${yy + 7.5} H${lx + 24}" stroke="${COL.line}" stroke-dasharray="5 3"/>`);
    o.push(`<text x="${lx + 34}" y="${yy + 10.5}">${esc(it.label)}</text>`);
  });
  o.push(`</g>`);
  return o.join('\n');
}

function render(d, extras, cfg, tables, results, labels, W, H, area) {
  const o = [];
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Helvetica, Arial, sans-serif">`);
  o.push(`<rect width="${W}" height="${H}" fill="${COL.page}"/>`);
  o.push(`<rect x="10.5" y="10.5" width="${W - 21}" height="${H - 21}" rx="16" fill="${COL.panel}" stroke="${COL.panelLine}"/>`);
  o.push(`<text x="32" y="46" font-size="15" font-weight="bold" fill="${COL.text}">${esc(d.title || '')}</text>`);
  if (area) {
    o.push(`<rect x="${area.x + 0.5}" y="${area.y + 0.5}" width="${area.w}" height="${area.h}" rx="10" fill="${COL.areaFill}" stroke="${COL.areaLine}"/>`);
    o.push(`<text x="${area.x + 16}" y="${area.y + 26}" font-size="13" font-weight="bold" fill="${COL.line}">${esc(area.label)}</text>`);
  }
  o.push(`<g transform="translate(0.5 0.5)" fill="none" stroke="${COL.line}" stroke-width="1">`);
  for (const r of results) {
    if (!r.pts) continue;
    const dpath = `M${r.pts.map(p => p.join(' ')).join(' L')}`;
    if (r.e.style === 'dashed') { o.push(`<path d="${dpath}" stroke-dasharray="6 4"/>`); continue; }
    o.push(`<path d="${dpath}"/>`);
    o.push(marker(r.childEnd.px, r.childEnd.py, r.childEnd.dir, r.e.card.child));
    o.push(marker(r.parentEnd.px, r.parentEnd.py, r.parentEnd.dir, r.e.card.parent));
  }
  o.push(`</g>`);
  for (const l of labels) {
    o.push(`<rect x="${l.box.x}" y="${l.box.y}" width="${l.box.w}" height="${l.box.h}" fill="${area && hit(l.box, area) ? COL.areaFill : COL.panel}"/>`);
    o.push(`<text x="${l.box.x + 4}" y="${l.box.y + l.box.h / 2 + LFS * 0.36}" font-size="${LFS}" fill="${COL.line}"><tspan font-weight="bold">${esc(l.key)}</tspan>${esc(l.via)}</text>`);
  }
  for (const t of tables) {
    const { x, y, w, h, keyW } = t;
    const cat = cfg.categoryOf(t.name);
    const fill = CATEGORY_FILL[cat] || CATEGORY_FILL.transaction;
    const ink = CATEGORY_TEXT[cat] || CATEGORY_TEXT.transaction;
    const rad = 4;
    o.push(`<g>`);
    if (t.stub) {
      o.push(`<rect x="${x + 0.5}" y="${y + 0.5}" width="${w}" height="${R}" rx="${rad}" fill="${fill}" stroke="${COL.line}"/>`);
      o.push(`<text x="${x + w / 2}" y="${y + R / 2 + FS * 0.36}" text-anchor="middle" font-size="${FS}" font-weight="bold" fill="${ink}">${esc(t.name)}</text>`);
      o.push(`</g>`);
      continue;
    }
    o.push(`<rect x="${x + 0.5}" y="${y + 0.5}" width="${w}" height="${h}" rx="${rad}" fill="${COL.body}" stroke="${COL.line}"/>`);
    o.push(`<path d="M${x + 0.5} ${y + R + 0.5} V${y + rad + 0.5} Q${x + 0.5} ${y + 0.5} ${x + rad + 0.5} ${y + 0.5} H${x + w - rad + 0.5} Q${x + w + 0.5} ${y + 0.5} ${x + w + 0.5} ${y + rad + 0.5} V${y + R + 0.5} Z" fill="${fill}" stroke="${COL.line}"/>`);
    o.push(`<text x="${x + w / 2}" y="${y + R / 2 + FS * 0.36}" text-anchor="middle" font-size="${FS}" font-weight="bold" fill="${ink}">${esc(t.name)}</text>`);
    if (t.npk > 0 && t.npk < t.rows.length) o.push(`<path d="M${x + 0.5} ${y + R * (t.npk + 1) + 0.5} H${x + w + 0.5}" stroke="${COL.line}"/>`);
    o.push(`<path d="M${x + keyW + 0.5} ${y + R + 0.5} V${y + h + 0.5}" stroke="${COL.line}"/>`);
    t.rows.forEach((r, k) => {
      const cy = y + R * (k + 1) + R / 2 + FS * 0.36;
      if (r.key) o.push(`<text x="${x + keyW / 2}" y="${cy}" text-anchor="middle" font-size="${FS}" font-weight="bold" fill="${COL.key}">${r.key}</text>`);
      o.push(`<text x="${x + keyW + 10}" y="${cy}" font-size="${FS}" fill="${COL.text}">${esc(r.name)}</text>`);
    });
    o.push(`</g>`);
  }
  o.push(legend(W, H, extras, cfg));
  o.push(`</svg>`);
  return o.join('\n') + '\n';
}

function renderDiagram(d, md, cfg) {
  const universe = parse(md, cfg.headers);
  const parsed = d.module ? universe.filter(t => t.module === d.module) : universe;
  if (!parsed.length) throw new Error(`no tables found${d.module ? ` for module ${d.module}` : ''}`);
  const { tables, edges, warn, BW } = buildModel(parsed, universe, d.minBox ?? 240, cfg);
  const extras = edges.some(e => e.style === 'dashed');
  const { W, H: H0, area } = place(tables, d, BW);
  let H = H0;
  const hitsLegend = () => { const l = legendBox(W, H, extras, cfg); return tables.some(t => hit({ x: l.x - 40, y: l.y - 40, w: l.w + 80, h: l.h + 80 }, t)) || (area && hit(l, area)); };
  while (hitsLegend()) H += 60;
  const extra = [legendBox(W, H, extras, cfg), titleBox(d.title || '')];
  if (area) extra.push({ x: area.x + 6, y: area.y + 8, w: tw(area.label, true, 13) + 20, h: 24 });
  const base = edges.map((e, i) => i);
  const byName = new Map(tables.map(t => [t.name, t]));
  const dist = i => { const a = byName.get(edges[i].child), b = byName.get(edges[i].parent); return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); };
  base.sort((a, b) => dist(a) - dist(b));
  const rand = rng(20261218);
  const router = makeRouting(tables, edges, W, H, extra, area);
  let best = null;
  for (let k = 0; k < TRIES; k++) {
    const order = base.slice();
    if (k > 0) for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); if (rand() < 0.5) [order[i], order[j]] = [order[j], order[i]]; }
    const results = router.solve(order, 4);
    const sc = score(results);
    if (!best || sc.s < best.score) best = { results, score: sc.s, fails: sc.fails, k };
  }
  const parents = [...new Set(edges.map(e => e.parent))];
  const lns = edges.length > 12 ? LNS : 30;
  for (let it = 0; it < lns && edges.length; it++) {
    const pick = new Set();
    const p = parents[Math.floor(rand() * parents.length)];
    edges.forEach((e, i) => { if ((e.parent === p || e.child === p) && rand() < 0.8) pick.add(i); });
    const extraN = 1 + Math.floor(rand() * 4);
    for (let k = 0; k < extraN; k++) pick.add(Math.floor(rand() * edges.length));
    const redo = [...pick];
    for (let i = redo.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [redo[i], redo[j]] = [redo[j], redo[i]]; }
    const order = base.slice();
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const results = router.solve(order, 2, best.results, redo);
    const sc = score(results);
    if (sc.s < best.score) best = { results, score: sc.s, fails: sc.fails, k: 'lns' + it };
  }
  const labels = placeLabels(best.results, tables, extra);
  const issues = validate(tables, best.results, labels);
  const unplaced = tables.filter(t => !(d.columns || []).some(c => t.name in c)).map(t => t.name);
  const svg = render(d, extras, cfg, tables, best.results, labels, W, H, area).replace(/\r\n/g, '\n');
  return { svg, info: { tables: parsed.length, stubs: tables.length - parsed.length, edges: edges.length, crossings: crossings(best.results).length, size: [W, H], warn, issues, unplaced } };
}

export function erdSources(layout) {
  return [...new Set((layout.diagrams || []).map(d => d.source).filter(Boolean))];
}

export function renderErds({ sources, layout }, { onError, onInfo } = {}) {
  const cfg = makeConfig(layout);
  const out = {};
  for (const d of layout.diagrams || []) {
    try {
      if (!d.file || !/^[\w.-]+\.svg$/.test(d.file)) throw new Error(`bad file name "${d.file}"`);
      const md = sources[d.source];
      if (md === undefined) throw new Error(`source ${d.source} not provided`);
      const { svg, info } = renderDiagram(d, md, cfg);
      out[d.file] = svg;
      if (onInfo) onInfo(d.file, info);
    } catch (e) {
      if (!onError) throw e;
      onError(d.file, e);
    }
  }
  return out;
}

function cli(argv) {
  const args = argv.slice(2);
  const opt = (name, dflt) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v; };
  const dir = opt('--dir', 'docs/04-architecture/data-model');
  const layoutName = opt('--layout', 'erd-layout.json');
  const repo = args[0];
  if (!repo) {
    console.error('usage: node erd.mjs <repo-dir> [--dir docs/04-architecture/data-model] [--layout erd-layout.json]');
    process.exit(2);
  }
  const base = path.resolve(repo, dir);
  const read = f => fs.readFileSync(path.join(base, f), 'utf8').replace(/^﻿/, '');
  const layout = JSON.parse(read(layoutName));
  const sources = {};
  for (const f of erdSources(layout)) if (fs.existsSync(path.join(base, f))) sources[f] = read(f);
  let failed = 0;
  const files = renderErds({ sources, layout }, {
    onError: (file, e) => { failed++; console.error(`${file}: ${e.message}`); },
    onInfo: (file, info) => console.log(`${file}: ${info.tables} tables, ${info.stubs} stubs, ${info.edges} links, ${info.crossings} crossings, ${info.size.join('x')}${info.unplaced.length ? `, auto-placed: ${info.unplaced.join(', ')}` : ''}${info.warn.length ? `, warnings: ${info.warn.join('; ')}` : ''}${info.issues.length ? `, issues: ${info.issues.join('; ')}` : ''}`),
  });
  for (const [file, svg] of Object.entries(files)) fs.writeFileSync(path.join(base, file), svg);
  console.log(`wrote ${Object.keys(files).length} SVG to ${base}`);
  if (failed) process.exit(1);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href.toLowerCase() === import.meta.url.toLowerCase()) cli(process.argv);
