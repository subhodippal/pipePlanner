// Deterministic level generator. Every level is built from a fixed seed, so all players get the
// same puzzles. A level is made by laying out a working pipe network first (so it can always be
// solved), then the player's stock is cut down to what that network needs plus a few spares,
// and the result is checked by running the water through it.
//
// The 40 levels climb in eight steps of five:
//   1  one pump, one tap, a pond to go around            5  two pumps, two taps whose routes must cross
//   2  fixed pipes you must pass through, locked valves  6  one pump, three taps (4-way joints)
//   3  one pump, two taps (3-way joints)                 7  crossings with a third tap
//   4  two pumps, one or two taps                        8  the full puzzle: tight stock, short timer
import { DX, DY, opp, rotationFor, typeForMask, key } from './pipes.js';
import { simulateFlow } from './logic.js';
import { findNet, findCross } from './logic.js';

export const LEVEL_COUNT = 40;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SIZES = [[7, 7], [8, 8], [8, 9], [9, 9], [9, 10], [10, 10], [10, 11], [11, 12]];

/** What each level contains. */
export function paramsFor(i) {
  const t = Math.floor(i / 5), j = i % 5;
  const [w, h] = SIZES[t];
  const mode = t < 2 ? 'path' : t === 4 || t >= 6 ? 'cross' : 'net';
  const pumps = t === 3 || t === 4 || t >= 5 && (t >= 6 || j >= 3) ? 2 : 1;
  const taps = t < 2 ? 1 : t === 2 ? 2 : t === 3 ? (j < 2 ? 1 : 2) : t === 4 ? 2 : 3;
  const crossN = mode === 'cross' ? (t === 7 && j >= 2 ? 2 : 1) : 0;
  return {
    t, j, w, h, mode, pumps, taps, crossN,
    dual: taps > 1,
    lakes: t < 1 ? 1 : t < 4 ? 2 : 3,
    forests: t < 1 ? (j >= 3 ? 1 : 0) : t < 4 ? 1 : 2,
    fields: t < 2 ? 0 : t < 5 ? 1 : 2,        // rocky ground
    anim: t < 1 ? (j >= 2 ? 1 : 0) : Math.min(5, t + (j >= 3 ? 1 : 0)),
    electric: t < 2 ? 0 : t < 4 ? 1 : 2,
    minPieces: [6, 9, 12, 15, 19, 22, 27, 33][t],
    minDist: Math.max(4, Math.floor((w + h) / 3.2)),
    fixed: [j >= 3 ? 1 : 0, 1 + (j >= 3 ? 1 : 0), 1 + (j >= 2 ? 1 : 0), 2, 2, 2 + (j >= 3 ? 1 : 0), 3, 3 + (j >= 3 ? 1 : 0)][t],
    lockedValve: t >= 1 && j % 2 === 1,
    decoys: [0, 1, 2, 2, 3, 3, 4, 5][t],
    slack: {
      straight: [3, 2, 2, 1, 1, 1, 0, 0][t],
      elbow: [2, 1, 1, 1, 0, 0, 0, 0][t],
      tee: t >= 2 && t <= 4 ? 1 : 0,
      quad: t >= 4 && t !== 7 ? 1 : 0,
      cross: t >= 4 && j >= 3 ? 1 : 0,
    },
  };
}

/** Short labels for the level list. */
export function tagsFor(i) {
  const p = paramsFor(i);
  const out = [];
  if (p.pumps > 1) out.push(`${p.pumps} pumps`);
  if (p.taps > 1) out.push(`${p.taps} taps`);
  if (p.mode === 'cross') out.push('cross');
  return out;
}

const cache = new Map();
export function getLevel(i) {
  if (!cache.has(i)) cache.set(i, generate(i));
  return cache.get(i);
}

// Side 0 = top, 1 = right, 2 = bottom, 3 = left. A tap or pump sits on the edge and faces inward.
const SIDE_DIR = [2, 3, 0, 1];
function edgeCell(side, w, h, rng) {
  const along = (n) => 1 + Math.floor(rng() * (n - 2));
  if (side === 0) return { x: along(w), y: 0, dir: SIDE_DIR[0] };
  if (side === 1) return { x: w - 1, y: along(h), dir: SIDE_DIR[1] };
  if (side === 2) return { x: along(w), y: h - 1, dir: SIDE_DIR[2] };
  return { x: 0, y: along(h), dir: SIDE_DIR[3] };
}

function generate(index) {
  const P = paramsFor(index);
  const { w, h } = P;
  const man = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

  for (let attempt = 0; attempt < 4000; attempt++) {
    const rng = mulberry32((index + 1) * 7919 + attempt * 104729 + 31);
    const relax = attempt > 2800 ? 3 : attempt > 1800 ? 2 : attempt > 900 ? 1 : 0;
    const pickInt = (n) => Math.floor(rng() * n);
    const choose = (arr) => arr[pickInt(arr.length)];
    const shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = pickInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

    // ---- pumps and taps on the edges ----
    let sources, drains, groups; // groups: which terminals share a network (cross levels)
    const flip = pickInt(2), turn = pickInt(4);
    const side = (k) => (k + turn) & 3;
    if (P.mode === 'cross') {
      // pump 1 -> tap 1 runs one way, pump 2 -> tap 2 the other way: they have to cross
      const a = edgeCell(side(3), w, h, rng), b = edgeCell(side(1), w, h, rng);
      const c = edgeCell(side(flip ? 0 : 2), w, h, rng), d = edgeCell(side(flip ? 2 : 0), w, h, rng);
      sources = [a, c];
      drains = [b, d];
      if (P.taps > 2) drains.push(edgeCell(side(flip ? 2 : 0), w, h, rng));
      groups = [[0, 0], [1, 1]]; // [source idx, drain idx]
    } else {
      sources = [];
      for (let k = 0; k < P.pumps; k++) sources.push(edgeCell(side(k === 0 ? 3 : 0), w, h, rng));
      drains = [];
      for (let k = 0; k < P.taps; k++) drains.push(edgeCell(side(k === 0 ? 1 : k === 1 ? 2 : 1), w, h, rng));
      if (P.pumps > 1 && P.taps > 1) { /* two pumps, several taps: one big network */ }
    }
    const ends = [...sources, ...drains];
    const outs = ends.map((e) => ({ x: e.x + DX[e.dir], y: e.y + DY[e.dir] }));
    const reserved = new Set([...ends, ...outs].map((c) => key(c.x, c.y)));
    if (reserved.size !== ends.length * 2) continue;
    // terminals must be well apart
    let tooClose = false;
    for (let a = 0; a < ends.length && !tooClose; a++) for (let b = a + 1; b < ends.length; b++) if (man(ends[a], ends[b]) < P.minDist - relax - 1) { tooClose = true; break; }
    if (tooClose) continue;
    if (P.mode !== 'cross' && man(sources[0], drains[0]) < P.minDist - relax) continue;

    // ---- big obstacle areas ----
    const taken = new Set(reserved);
    const rocks = [];
    const inb = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
    const growBlob = (kind, n) => {
      for (let tries = 0; tries < 30; tries++) {
        const sx = pickInt(w), sy = pickInt(h);
        if (taken.has(key(sx, sy))) continue;
        const cells = [[sx, sy]], set = new Set([key(sx, sy)]);
        let guard = 0;
        while (cells.length < n && guard++ < 80) {
          const [cx, cy] = choose(cells);
          const d = pickInt(4);
          const nx = cx + DX[d], ny = cy + DY[d];
          if (!inb(nx, ny) || taken.has(key(nx, ny)) || set.has(key(nx, ny))) continue;
          cells.push([nx, ny]); set.add(key(nx, ny));
        }
        if (cells.length < Math.min(n, 3)) continue;
        for (const [cx, cy] of cells) { taken.add(key(cx, cy)); rocks.push([cx, cy, kind]); }
        return;
      }
    };
    const area = w * h;
    const cap = Math.floor(area * (0.16 + P.t * 0.025));
    const sizeFor = (base, grow) => base + Math.floor(P.t * grow) + pickInt(2);
    for (let k = 0; k < P.lakes; k++) growBlob('lake', Math.min(sizeFor(4, 0.4), 9));
    for (let k = 0; k < P.forests; k++) growBlob('forest', Math.min(sizeFor(3, 0.25), 6));
    for (let k = 0; k < P.fields; k++) growBlob('boulders', Math.min(sizeFor(2, 0.3), 5));
    if (rocks.length > cap + 4) continue;
    for (let k = 0; k < P.anim; k++) growBlob(choose(['windmill', 'gear', 'crab']), 1);
    for (let k = 0; k < P.electric; k++) growBlob('electric', 1);

    const level = { index, w, h, sources, source: sources[0], drains, rocks, locked: [], dual: P.dual, pumps: P.pumps };

    // ---- the working pipe network ----
    let masks, crossKeys = new Set();
    if (P.mode === 'cross') {
      const net1Terms = [sources[0], drains[0], ...(drains[2] ? [drains[2]] : [])];
      const net1 = findNet(level, rng, net1Terms);
      if (!net1) continue;
      const second = findCross(level, rng, sources[1], drains[1], net1);
      if (!second || second.crossings.size < P.crossN) continue;
      masks = new Map([...net1, ...second.masks]);
      crossKeys = second.crossings;
      if (P.crossN > 1 && second.crossings.size < 2) continue;
    } else {
      masks = findNet(level, rng, ends);
      if (!masks) continue;
    }

    const solution = [];
    for (const [k, m] of masks) {
      const [x, y] = k.split(',').map(Number);
      if (crossKeys.has(k)) { solution.push({ x, y, type: 'cross', rot: 0 }); continue; }
      const type = typeForMask(m);
      if (!type) { solution.length = 0; break; }
      solution.push({ x, y, type, rot: rotationFor(type, m) });
    }
    if (!solution.length || solution.some((p) => p.rot < 0)) continue;
    if (solution.length < P.minPieces - relax * 2) continue;
    if (solution.length > P.minPieces * 2.6 + 12) continue;
    // an open, boring route is not a puzzle: it must bend around something
    const bends = solution.filter((p) => p.type === 'elbow').length;
    if (bends < Math.min(3, 1 + P.t) - relax) continue;

    // ---- fixed pipes: the route has to run through these ----
    const middle = solution.filter((p) => !outs.some((o) => o.x === p.x && o.y === p.y));
    const fixed = new Set();
    if (P.lockedValve) {
      const st = middle.filter((p) => p.type === 'straight');
      if (!st.length) continue;
      const p = choose(st);
      p.type = 'valve'; p.open = true; // open in the solution, closed on the board
      fixed.add(p);
      level.locked.push({ ...p, open: false, locked: true });
    }
    const pool = shuffle(middle.filter((p) => !fixed.has(p) && p.type !== 'valve'));
    // a fixed crossover is the best kind of "you must pass through here"
    const crossP = pool.find((p) => p.type === 'cross');
    const target = P.fixed + (P.lockedValve ? 1 : 0);
    if (crossP && P.t >= 4 && rng() < 0.6) { fixed.add(crossP); level.locked.push({ ...crossP, locked: true }); }
    for (const p of pool) {
      if (fixed.size >= target) break;
      if (fixed.has(p)) continue;
      fixed.add(p);
      level.locked.push({ ...p, locked: true });
    }

    // ---- confusing fixed pipes that are not on the route ----
    const used = new Set([...taken, ...solution.map((p) => key(p.x, p.y))]);
    const free = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!used.has(key(x, y))) free.push({ x, y });
    const decoys = [];
    for (let k = 0; k < P.decoys && free.length; k++) {
      const c = free.splice(pickInt(free.length), 1)[0];
      const type = choose(['straight', 'straight', 'elbow', 'elbow', 'tee', 'valve', ...(P.t >= 4 ? ['cross', 'quad'] : [])]);
      const piece = { x: c.x, y: c.y, type, rot: pickInt(4), locked: true, open: type === 'valve' ? false : undefined };
      level.locked.push(piece);
      decoys.push(piece);
    }

    // ---- check: the intended solution really fills every tap with no leak ----
    const pieces = new Map(solution.map((p) => [key(p.x, p.y), p]));
    for (const d of decoys) pieces.set(key(d.x, d.y), d);
    const flow = simulateFlow(level, pieces);
    if (!flow.win || flow.cells.size !== solution.length) continue;

    // ---- the player's stock: what the route needs, plus a few spares ----
    const need = { straight: 0, elbow: 0, tee: 0, quad: 0, valve: 0, cross: 0 };
    solution.forEach((p) => { if (!fixed.has(p)) need[p.type]++; });
    level.inventory = {
      straight: need.straight + P.slack.straight,
      elbow: need.elbow + P.slack.elbow,
      tee: need.tee + P.slack.tee,
      quad: need.quad + P.slack.quad,
      valve: 0,
      cross: need.cross + P.slack.cross,
    };
    level.best = solution.length;
    level.solution = solution;
    level.params = P;
    // Planning time. When it runs out the pump starts by itself and the water creeps along slowly.
    level.time = 120; // two minutes
    return level;
  }
  throw new Error('Could not generate level ' + index);
}
