// Board rules: water flow simulation and route solvers.
import { DX, DY, opp, exitsFor, key } from './pipes.js';

/** Lookup of static cells: key -> {kind: 'rock' | 'source' | 'drain', idx}. */
export function staticCells(level) {
  const m = new Map();
  for (const [x, y] of level.rocks) m.set(key(x, y), { kind: 'rock' });
  m.set(key(level.source.x, level.source.y), { kind: 'source' });
  level.drains.forEach((d, idx) => m.set(key(d.x, d.y), { kind: 'drain', idx }));
  return m;
}

const inBounds = (level, x, y) => x >= 0 && y >= 0 && x < level.w && y < level.h;

/**
 * Simulate water from the pump through the placed pieces.
 * pieces: Map key -> { type, rot, open }
 * Returns {
 *   segments: [{x, y, inSide, outSide, t}]  water through a piece (outSide -1 = stopped by a closed lock)
 *   leaks:    [{x, y, dir, t}]              water leaving tile (x, y) in direction dir into nothing
 *   reached:  [t | -1] per tap,  cells: Set of piece keys carrying water,  win
 * }
 */
export function simulateFlow(level, pieces, statics = staticCells(level)) {
  const segments = [], leaks = [];
  const cells = new Set();
  const reached = level.drains.map(() => -1);
  const seen = new Set();
  const { source } = level;
  const queue = [{ x: source.x + DX[source.dir], y: source.y + DY[source.dir], inSide: opp(source.dir), t: 0, fx: source.x, fy: source.y }];

  for (let qi = 0; qi < queue.length && qi < 5000; qi++) {
    const s = queue[qi];
    const k = key(s.x, s.y);
    const sk = k + ':' + s.inSide;
    if (seen.has(sk)) continue;
    seen.add(sk);
    const leak = () => leaks.push({ x: s.fx, y: s.fy, dir: opp(s.inSide), t: s.t });

    if (!inBounds(level, s.x, s.y)) { leak(); continue; }
    const st = statics.get(k);
    if (st) {
      if (st.kind === 'drain' && s.inSide === level.drains[st.idx].dir) {
        if (reached[st.idx] < 0) reached[st.idx] = s.t;
      } else leak();
      continue;
    }
    const p = pieces.get(k);
    if (!p) { leak(); continue; }
    const exits = exitsFor(p.type, p.rot, s.inSide, p.open !== false);
    if (!exits) { leak(); continue; }
    cells.add(k);
    if (!exits.length) segments.push({ x: s.x, y: s.y, inSide: s.inSide, outSide: -1, t: s.t });
    for (const d of exits) {
      segments.push({ x: s.x, y: s.y, inSide: s.inSide, outSide: d, t: s.t });
      queue.push({ x: s.x + DX[d], y: s.y + DY[d], inSide: opp(d), t: s.t + 1, fx: s.x, fy: s.y });
    }
  }
  const allReached = reached.every((t) => t >= 0);
  return { segments, leaks, reached, allReached, cells, win: allReached && leaks.length === 0 };
}

/**
 * Shortest pipe route from the pump to a single tap (fewest pieces, then fewest bends).
 * Empty cells can hold a straight or a bend; fixed pieces must be used as they are
 * (a fixed water lock counts as open, since the player can open it).
 * Returns [{x, y, tin, tout}] or null.
 */
export function findPath(level, rng = Math.random, drain = level.drains[0]) {
  const { w, h, source } = level;
  const statics = staticCells(level);
  const locked = new Map();
  for (const p of level.locked || []) locked.set(key(p.x, p.y), p);

  const n = w * h * 4;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  const id = (x, y, t) => ((y * w + x) << 2) | t;

  const sx = source.x + DX[source.dir], sy = source.y + DY[source.dir];
  if (!inBounds(level, sx, sy) || statics.has(key(sx, sy))) return null;
  const startId = id(sx, sy, source.dir);
  dist[startId] = 1000;

  let bestCost = Infinity, bestEnd = -1;
  const open = [startId];

  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (dist[open[i]] < dist[open[bi]]) bi = i;
    const cur = open[bi];
    open[bi] = open[open.length - 1]; open.pop();
    if (done[cur]) continue;
    done[cur] = 1;
    if (dist[cur] >= bestCost) break;

    const t = cur & 3, c = cur >> 2, x = c % w, y = (c / w) | 0;
    const lk = locked.get(key(x, y));
    let exits;
    if (lk) {
      exits = exitsFor(lk.type, lk.rot, opp(t), true);
      if (!exits || exits.length !== 1) continue;
    } else exits = [t, (t + 1) & 3, (t + 3) & 3];

    for (const e of exits) {
      const nx = x + DX[e], ny = y + DY[e];
      const turn = e !== t ? 1 : 0;
      const jitter = rng() * 0.3;
      if (nx === drain.x && ny === drain.y) {
        if (e === opp(drain.dir)) {
          const cost = dist[cur] + turn + jitter;
          if (cost < bestCost) { bestCost = cost; bestEnd = cur; }
        }
        continue;
      }
      if (!inBounds(level, nx, ny) || statics.has(key(nx, ny))) continue;
      const nid = id(nx, ny, e);
      const cost = dist[cur] + 1000 + turn + jitter;
      if (cost < dist[nid]) { dist[nid] = cost; prev[nid] = cur; open.push(nid); }
    }
  }
  if (bestEnd < 0) return null;

  const path = [];
  let cur = bestEnd, tout = opp(drain.dir);
  while (cur >= 0) {
    const t = cur & 3, c = cur >> 2;
    path.push({ x: c % w, y: (c / w) | 0, tin: t, tout });
    tout = t;
    cur = prev[cur];
  }
  path.reverse();
  return path;
}

/**
 * Small pipe network joining the pump to two taps (a Steiner tree on the grid):
 * three branches meeting at one junction cell. Tries many junctions and keeps the smallest.
 * Returns Map key -> mask (openings each cell needs), or null.
 */
export function findTree(level, rng = Math.random) {
  const { w, h, source, drains } = level;
  const statics = staticCells(level);
  const free = (x, y) => inBounds(level, x, y) && !statics.has(key(x, y));
  const idx = (x, y) => y * w + x;
  const ends = [
    { x: source.x + DX[source.dir], y: source.y + DY[source.dir], side: opp(source.dir) },
    ...drains.map((d) => ({ x: d.x + DX[d.dir], y: d.y + DY[d.dir], side: opp(d.dir) })),
  ];
  if (ends.some((e) => !free(e.x, e.y))) return null;

  const bfs = (start, blocked = null) => {
    const dist = new Int32Array(w * h).fill(-1), par = new Int32Array(w * h).fill(-1);
    const q = [idx(start.x, start.y)];
    dist[q[0]] = 0;
    for (let i = 0; i < q.length; i++) {
      const c = q[i], x = c % w, y = (c / w) | 0;
      const dirs = [0, 1, 2, 3].sort(() => rng() - 0.5);
      for (const d of dirs) {
        const nx = x + DX[d], ny = y + DY[d];
        if (!free(nx, ny)) continue;
        const ni = idx(nx, ny);
        if (dist[ni] >= 0 || (blocked && blocked.has(ni))) continue;
        dist[ni] = dist[c] + 1; par[ni] = c; q.push(ni);
      }
    }
    return { dist, par };
  };
  const walk = (b, target) => {
    if (b.dist[target] < 0) return null;
    const out = [];
    for (let c = target; c >= 0; c = b.par[c]) out.push(c);
    return out; // target ... start
  };

  const B = ends.map((e) => bfs(e));
  const cand = [];
  for (let c = 0; c < w * h; c++) {
    const ds = B.map((b) => b.dist[c]);
    if (ds.some((d) => d < 0)) continue;
    cand.push({ c, lb: ds[0] + ds[1] + ds[2] + rng() * 0.5 });
  }
  cand.sort((a, b) => a.lb - b.lb);

  const endIdx = ends.map((e) => idx(e.x, e.y));
  // A branch may only touch another branch's end cell at the junction itself.
  const clean = (p, own, v) => p.every((c) => c === v || !endIdx.some((e, i) => i !== own && e === c));
  let best = null;
  for (const { c: v } of cand.slice(0, 40)) {
    for (const order of [[1, 2], [2, 1]]) {
      const p0 = walk(B[0], v);
      if (!p0 || !clean(p0, 0, v)) continue;
      const used = new Set(p0);
      const blockA = new Set([...used].filter((u) => u !== v));
      endIdx.forEach((e, i) => { if (i !== order[0] && e !== v) blockA.add(e); });
      const bA = bfs(ends[order[0]], blockA);
      const pA = walk(bA, v);
      if (!pA) continue;
      pA.forEach((u) => used.add(u));
      const bB = bfs(ends[order[1]], new Set([...used].filter((u) => u !== v)));
      const pB = walk(bB, v);
      if (!pB) continue;
      pB.forEach((u) => used.add(u));
      if (!best || used.size < best.size) best = { size: used.size, paths: [p0, pA, pB], order };
    }
  }
  if (!best) return null;

  // Openings: along each branch, plus each end's connection to the pump / tap.
  const masks = new Map();
  const add = (c, d) => { const k = key(c % w, (c / w) | 0); masks.set(k, (masks.get(k) || 0) | (1 << d)); };
  const dirTo = (a, b) => {
    const ax = a % w, ay = (a / w) | 0, bx = b % w, by = (b / w) | 0;
    return [0, 1, 2, 3].find((d) => ax + DX[d] === bx && ay + DY[d] === by);
  };
  for (const p of best.paths) {
    for (let i = 0; i + 1 < p.length; i++) { const d = dirTo(p[i], p[i + 1]); add(p[i], d); add(p[i + 1], opp(d)); }
  }
  for (const e of ends) add(idx(e.x, e.y), e.side);
  return masks;
}
