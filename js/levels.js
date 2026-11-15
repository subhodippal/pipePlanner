// Deterministic level generator. Every level is built from a fixed seed, so all
// players get the same puzzles, and each one is checked to be solvable by actually
// running the water simulation on the generated solution.
import { DX, DY, opp, rotationFor, typeForMask, maskOf, key } from './pipes.js';
import { findPath, findTree, simulateFlow } from './logic.js';

export const LEVEL_COUNT = 40;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Board size grows as you progress: 8×8 up to 11×12. */
const SIZES = [[8, 8], [9, 9], [9, 10], [10, 10], [10, 11], [11, 11], [11, 12]];

/** What each level contains. Two-tap levels start at level 7 and get more common later. */
export function paramsFor(i) {
  const [w, h] = SIZES[Math.min(SIZES.length - 1, Math.floor(i / 6))];
  const dual = i >= 6 && (i % 3 === 0 || (i >= 28 && i % 2 === 0));
  return {
    w, h, dual,
    quadLock: dual && i % 6 === 3,               // no 3-way: build it from a 4-way + a closed water lock
    rock: Math.min(0.32, (i < 2 ? 0.16 : 0.19) + i * 0.0035),
    electric: i < 2 ? 0 : Math.min(0.3, 0.16 + i * 0.004), // share of obstacles that are live electric boxes
    minTurns: i < 2 ? 1 : i < 6 ? 2 : i < 20 ? 3 : 4,
    minDetour: i < 2 ? 0 : i < 8 ? 2 : i < 20 ? 4 : 6,
    minDist: i < 2 ? 5 : Math.floor((w + h) / 2.6),
    minTree: 9 + Math.floor(i / 6),
    locked: i < 3 ? 0 : i < 12 ? 1 : i < 24 ? 2 : 3,
    lockedValve: i >= 4 && i % 2 === 0,          // a fixed, closed water lock on the route
    decoys: i < 10 ? 0 : i < 22 ? 1 : i < 32 ? 2 : 3,
    extraS: i < 6 ? 3 : i < 14 ? 2 : i < 30 ? 1 : 0,
    extraE: i < 10 ? 2 : 1,
    tees: i < 3 ? 0 : 1,
    quads: i < 8 ? 0 : 1,
    valves: i < 4 ? 0 : 1,
    cross: i < 12 ? 0 : 1,
  };
}

const cache = new Map();
export function getLevel(i) {
  if (!cache.has(i)) cache.set(i, generate(i));
  return cache.get(i);
}

function generate(index) {
  const P = paramsFor(index);
  const { w, h } = P;
  const inb = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
  const man = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

  for (let attempt = 0; attempt < 2500; attempt++) {
    const rng = mulberry32((index + 1) * 7919 + attempt * 104729 + 17);
    const relax = attempt > 1600 ? 3 : attempt > 1000 ? 2 : attempt > 500 ? 1 : 0;
    const pickInt = (n) => Math.floor(rng() * n);
    const choose = (arr) => arr[pickInt(arr.length)];
    const cell = () => ({ x: pickInt(w), y: pickInt(h) });

    const s = cell();
    const drains = [cell()];
    if (P.dual) drains.push(cell());
    if (drains.some((d) => man(s, d) < P.minDist - relax)) continue;
    if (P.dual && man(drains[0], drains[1]) < 4) continue;

    const dirsIn = (c) => [0, 1, 2, 3].filter((k) => inb(c.x + DX[k], c.y + DY[k]));
    s.dir = choose(dirsIn(s));
    drains.forEach((d) => { d.dir = choose(dirsIn(d)); });
    const ends = [s, ...drains];
    const outs = ends.map((e) => ({ x: e.x + DX[e.dir], y: e.y + DY[e.dir] }));
    const all = [...ends, ...outs];
    const ks = all.map((c) => key(c.x, c.y));
    if (new Set(ks).size !== ks.length) continue;

    const reserved = new Set(ks);
    const rocks = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!reserved.has(key(x, y)) && rng() < P.rock) {
        const kind = rng() < P.electric ? 'electric' : ['rock', 'rock', 'crate', 'barrel', 'bush'][Math.floor(rng() * 5)];
        rocks.push([x, y, kind]);
      }
    }
    const level = { index, w, h, source: s, drains, rocks, locked: [], dual: P.dual };

    // ---- Solve: get the openings each route cell needs ----
    let masks;
    if (!P.dual) {
      const path = findPath(level, rng);
      if (!path) continue;
      const L = path.length;
      const turns = path.filter((p) => p.tin !== p.tout).length;
      const manh = man(outs[0], outs[1]) + 1;
      if (turns < P.minTurns - relax) continue;
      if (L - manh < P.minDetour - relax * 2) continue;
      if (new Set(path.map((p) => key(p.x, p.y))).size !== L) continue;
      masks = new Map(path.map((p) => [key(p.x, p.y), (1 << opp(p.tin)) | (1 << p.tout)]));
    } else {
      masks = findTree(level, rng);
      if (!masks || masks.size < P.minTree - relax * 2) continue;
    }

    let solution = [...masks].map(([k, m]) => {
      const [x, y] = k.split(',').map(Number);
      const type = typeForMask(m);
      return { x, y, type, rot: rotationFor(type, m) };
    });
    if (solution.some((p) => !p.type || p.rot < 0)) continue;

    // 4-way + water lock instead of a 3-way junction.
    if (P.quadLock) {
      const tee = solution.find((p) => p.type === 'tee');
      const free = (x, y) => inb(x, y) && !reserved.has(key(x, y)) && !masks.has(key(x, y)) && !rocks.some(([rx, ry]) => rx === x && ry === y);
      const missing = [0, 1, 2, 3].find((d) => !((maskOf('tee', tee.rot) >> d) & 1));
      const vx = tee.x + DX[missing], vy = tee.y + DY[missing];
      if (!free(vx, vy)) continue;
      tee.type = 'quad'; tee.rot = 0;
      solution.push({ x: vx, y: vy, type: 'valve', rot: missing % 2, open: false });
    }

    // Fixed pieces along the route.
    const middle = solution.filter((p) => !ends.some((e) => man(e, p) <= 1) && p.type !== 'tee' && p.type !== 'quad' && p.type !== 'valve');
    const fixed = new Set();
    if (P.lockedValve) {
      const st = middle.filter((p) => p.type === 'straight');
      if (st.length) {
        const p = choose(st);
        p.type = 'valve'; p.open = true; // the solution has it open; it starts closed on the board
        fixed.add(p);
        level.locked.push({ ...p, open: false, locked: true });
      }
    }
    let guard = 0;
    while (middle.length && fixed.size < (P.lockedValve ? 1 : 0) + P.locked && guard++ < 60) {
      const p = choose(middle);
      if (fixed.has(p)) continue;
      fixed.add(p);
      level.locked.push({ ...p, locked: true });
    }

    // Fixed decoy pieces off the route.
    const used = new Set([...reserved, ...rocks.map(([x, y]) => key(x, y)), ...solution.map((p) => key(p.x, p.y))]);
    const freeCells = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!used.has(key(x, y))) freeCells.push({ x, y });
    for (let k = 0; k < P.decoys && freeCells.length; k++) {
      const c = freeCells.splice(pickInt(freeCells.length), 1)[0];
      const type = choose(['straight', 'elbow', 'elbow', 'valve']);
      level.locked.push({ x: c.x, y: c.y, type, rot: pickInt(4), locked: true, open: false });
    }

    // Single-tap levels: the fixed pieces must not change the shortest length.
    if (!P.dual) {
      const check = findPath(level, () => 0);
      if (!check || check.length !== solution.length) continue;
    }

    // Verify by running water through the solution.
    const pieces = new Map(solution.map((p) => [key(p.x, p.y), p]));
    const flow = simulateFlow(level, pieces);
    if (!flow.win || flow.cells.size !== solution.length) continue;

    const need = { straight: 0, elbow: 0, tee: 0, quad: 0, valve: 0, cross: 0 };
    solution.forEach((p) => { if (!fixed.has(p)) need[p.type]++; });
    level.inventory = {
      straight: need.straight + P.extraS,
      elbow: need.elbow + P.extraE,
      tee: P.quadLock ? 0 : need.tee + P.tees,
      quad: need.quad + P.quads,
      valve: need.valve + P.valves,
      cross: P.cross,
    };
    level.best = solution.length;
    level.solution = solution;
    level.params = P;
    return level;
  }
  throw new Error('Could not generate level ' + index);
}
