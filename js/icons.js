// SVG artwork for pipe pieces (tray buttons, help screen, intro cards).
// Each icon is a small tile with a copper-and-glass pipe drawn on it.

const COPPER = '#d9813f', COPPER_DARK = '#a65a24', GLASS = '#bfe8ff', TILE = '#3e5873', TILE_TOP = '#5a7a99';

function pipe(d, extra = '') {
  return `<path d="${d}" stroke="${COPPER}" stroke-width="13" fill="none" ${extra}/>` +
    `<path d="${d}" stroke="${GLASS}" stroke-width="6.5" fill="none" ${extra}/>` +
    `<path d="${d}" stroke="#fff" stroke-opacity=".55" stroke-width="1.6" fill="none" transform="translate(-1.6 -1.6)" ${extra}/>`;
}
const flange = (x, y, vertical) => vertical
  ? `<rect x="${x - 8}" y="${y - 2.5}" width="16" height="5" rx="1.5" fill="${COPPER_DARK}"/>`
  : `<rect x="${x - 2.5}" y="${y - 8}" width="5" height="16" rx="1.5" fill="${COPPER_DARK}"/>`;
const hub = `<circle cx="24" cy="24" r="9.5" fill="${COPPER}" stroke="${COPPER_DARK}" stroke-width="1.5"/><circle cx="24" cy="24" r="5" fill="#c9d3dd"/>`;

const FLANGES = {
  N: flange(24, 5, true), S: flange(24, 43, true), E: flange(43, 24, false), W: flange(5, 24, false),
};

export function pieceSVG(type, { fixed = false, open = true } = {}) {
  let body = '';
  switch (type) {
    case 'straight': body = pipe('M24 3V45') + FLANGES.N + FLANGES.S; break;
    case 'elbow': body = pipe('M24 3V8A16 16 0 0 0 40 24H45') + FLANGES.N + FLANGES.E; break;
    case 'tee': body = pipe('M24 3V45') + pipe('M24 24H45') + hub + FLANGES.N + FLANGES.S + FLANGES.E; break;
    case 'quad': body = pipe('M24 3V45') + pipe('M3 24H45') + hub + FLANGES.N + FLANGES.S + FLANGES.E + FLANGES.W; break;
    case 'cross':
      body = pipe('M24 3V45') +
        '<path d="M3 24H45" stroke="#1d2b3a" stroke-opacity=".45" stroke-width="18" fill="none"/>' +
        pipe('M3 24H45') + FLANGES.N + FLANGES.S + FLANGES.E + FLANGES.W;
      break;
    case 'valve': {
      const c = open ? '#22b455' : '#e5483f';
      body = pipe('M24 3V45') + FLANGES.N + FLANGES.S +
        `<circle cx="24" cy="24" r="10.5" fill="none" stroke="${c}" stroke-width="3.6"/>` +
        `<path d="M14 24H34M24 14V34" stroke="${c}" stroke-width="3"/><circle cx="24" cy="24" r="3" fill="#e6edf3"/>`;
      break;
    }
  }
  const bolts = fixed ? [[7, 7], [41, 7], [7, 41], [41, 41]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2" fill="#f2c14e"/>`).join('') : '';
  return `<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="1.5" y="1.5" width="45" height="45" rx="10" fill="${fixed ? '#2a3038' : TILE}"/>` +
    `<rect x="1.5" y="1.5" width="45" height="45" rx="10" fill="none" stroke="${TILE_TOP}" stroke-width="1.5"/>${body}${bolts}</svg>`;
}

/** Big illustrated icons for intro cards. */
export function featureSVG(kind) {
  if (kind === 'dual') {
    return `<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="1.5" y="1.5" width="45" height="45" rx="10" fill="${TILE}"/>` +
      pipe('M4 24H24') + pipe('M24 24V6') + pipe('M24 24V42') +
      `<circle cx="24" cy="24" r="8" fill="${COPPER}"/>` +
      '<circle cx="38" cy="8" r="6" fill="#f6f8fb"/><circle cx="38" cy="40" r="6" fill="#f6f8fb"/>' +
      '<circle cx="38" cy="8" r="3.5" fill="#2d8bff"/><circle cx="38" cy="40" r="3.5" fill="#2d8bff"/>' +
      `<path d="M24 6h10M24 42h10" stroke="${COPPER}" stroke-width="5"/></svg>`;
  }
  if (kind === 'fixed') return pieceSVG('elbow', { fixed: true });
  if (kind === 'quadlock') {
    return `<svg viewBox="0 0 96 48" aria-hidden="true">${pieceSVG('quad').replace(/^<svg[^>]*>|<\/svg>$/g, '')}` +
      `<g transform="translate(48 0) rotate(90 24 24)">${pieceSVG('valve', { open: false }).replace(/^<svg[^>]*>|<\/svg>$/g, '')}</g></svg>`;
  }
  return pieceSVG(kind, { open: kind !== 'valve' ? true : false });
}
