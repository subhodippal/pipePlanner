// Pipe piece definitions and direction helpers.
// Directions: 0 = North (-z, up on screen), 1 = East (+x), 2 = South (+z), 3 = West (-x).
// A piece's openings are a 4-bit mask (bit d set = open towards direction d).

export const N = 0, E = 1, S = 2, W = 3;
export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];
export const opp = (d) => (d + 2) & 3;
export const has = (mask, d) => (mask >> d) & 1;

export const TYPES = {
  straight: { mask: 0b0101, name: 'Straight', short: 'Straight' },
  elbow:    { mask: 0b0011, name: 'Bend', short: 'Bend' },
  tee:      { mask: 0b0111, name: '3-way', short: '3-way' },
  quad:     { mask: 0b1111, name: '4-way', short: '4-way' },
  cross:    { mask: 0b1111, name: 'Crossover', short: 'Cross' },
  valve:    { mask: 0b0101, name: 'Water lock', short: 'Lock' },
};
export const TYPE_ORDER = ['straight', 'elbow', 'tee', 'quad', 'valve', 'cross'];

/** Rotate a mask clockwise by r quarter turns. */
export function rotMask(mask, r) {
  r &= 3;
  return ((mask << r) | (mask >> (4 - r))) & 15;
}

export const maskOf = (type, rot) => rotMask(TYPES[type].mask, rot);

/** Smallest rotation giving `mask`, or -1 if impossible. */
export function rotationFor(type, mask) {
  for (let r = 0; r < 4; r++) if (maskOf(type, r) === mask) return r;
  return -1;
}

/** Number of distinct rotations of a type (straight: 2, 4-way: 1, …). */
export function rotationCount(type) {
  const seen = new Set();
  for (let r = 0; r < 4; r++) seen.add(maskOf(type, r));
  return seen.size;
}

/** Piece type for a set of openings (used to turn a route into pieces). */
export function typeForMask(mask) {
  const bits = [0, 1, 2, 3].filter((d) => has(mask, d)).length;
  if (bits === 4) return 'quad';
  if (bits === 3) return 'tee';
  if (bits === 2) return mask === 0b0101 || mask === 0b1010 ? 'straight' : 'elbow';
  return null;
}

/**
 * Where water goes after entering a piece through side `inSide`.
 * Returns null if the piece has no opening there (water spills),
 * or [] if it is stopped (a closed water lock).
 * A crossover keeps its two channels separate: water only goes straight through.
 */
export function exitsFor(type, rot, inSide, open = true) {
  const m = maskOf(type, rot);
  if (!has(m, inSide)) return null;
  if (type === 'cross') return [opp(inSide)];
  if (type === 'valve') return open ? [opp(inSide)] : [];
  const out = [];
  for (let d = 0; d < 4; d++) if (d !== inSide && has(m, d)) out.push(d);
  return out;
}

/** Can piece A stand in for piece B at the same orientation? (for hints) */
export function equivalent(a, b) {
  const sameMask = maskOf(a.type, a.rot) === maskOf(b.type, b.rot);
  if (a.type === b.type) return sameMask && (a.type !== 'valve' || (a.open ?? true) === (b.open ?? true));
  const straightish = (p) => p.type === 'straight' || p.type === 'cross' || (p.type === 'valve' && (p.open ?? true));
  if (!straightish(a) || !straightish(b)) return false;
  return a.type === 'cross' || b.type === 'cross' || sameMask;
}

export const key = (x, y) => x + ',' + y;
