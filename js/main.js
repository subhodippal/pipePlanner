// Game controller: UI screens, input, level state, scoring and progress.
import { World } from './scene.js';
import { getLevel, LEVEL_COUNT, tagsFor } from './levels.js';
import { simulateFlow, staticCells, sourcesOf } from './logic.js';
import { TYPES, TYPE_ORDER, maskOf, rotationCount, DX, DY, opp, has, key, equivalent } from './pipes.js';
import { pieceSVG, featureSVG } from './icons.js';
import { sfx, setSound, setMusic, unlockAudio, startFlow, stopFlow, startMotor, stopMotor } from './audio.js';

const $ = (id) => document.getElementById(id);

// ---------- persistence ----------
const store = {
  load(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const progress = Object.assign({ stars: {}, seen: {}, seenHelp: false }, store.load('pipepath.v3.progress', {}));
const settings = Object.assign({ sound: true, music: true, vibrate: true, live: true, hq: !/Mobi|Android/i.test(navigator.userAgent) }, store.load('pipepath.settings', {}));
const saveProgress = () => store.save('pipepath.v3.progress', progress);
const saveSettings = () => store.save('pipepath.settings', settings);
setSound(settings.sound);
setMusic(settings.music);

const vibrate = (ms) => { if (settings.vibrate && navigator.vibrate) try { navigator.vibrate(ms); } catch { /* ignore */ } };
const starsOf = (i) => progress.stars[i] || 0;
const isUnlocked = (i) => i === 0 || starsOf(i - 1) > 0;
const totalStars = () => Object.values(progress.stars).reduce((a, b) => a + b, 0);
const starIcons = (n, cls = '') => [0, 1, 2].map((i) => `<svg class="${i < n ? 'on' : ''} ${cls}"><use href="#i-star"/></svg>`).join('');

// ---------- state ----------
const canvas = $('c');
const world = new World(canvas, { hq: settings.hq });
let level = null, levelIndex = 0, statics = null;
let pieces = new Map();       // key -> handle {x, y, type, rot, locked, open, mesh}
let inv = {};
let selectedType = null;      // tray selection
let selected = null;          // selected placed piece (shows the toolbar)
let undoStack = [];
let busy = false;
let playing = false;
let wasConnected = false;
let tutorialStep = -1;

// ---------- screens ----------
const screens = ['scrMenu', 'scrLevels', 'scrPause', 'scrWin', 'scrSettings', 'scrHelp', 'scrIntro'];
const backStack = [];
const anyScreen = () => screens.some((s) => !$(s).classList.contains('hidden'));
function show(id, push = true) {
  const cur = screens.find((s) => !$(s).classList.contains('hidden'));
  if (push && cur && cur !== id) backStack.push(cur);
  for (const s of screens) $(s).classList.toggle('hidden', s !== id);
  if (id === 'scrLevels') renderLevelGrid();
  if (id === 'scrMenu') renderMenu();
  if (id === 'scrSettings') renderSettings();
  selectPiece(null);
}
function hideScreens() { for (const s of screens) $(s).classList.add('hidden'); backStack.length = 0; }
function back() {
  const prev = backStack.pop();
  if (prev) show(prev, false);
  else if (playing) hideScreens();
  else show('scrMenu', false);
}
document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => { sfx.tap(); back(); }));

function renderMenu() {
  const t = totalStars();
  $('menuStars').innerHTML = t ? `★ ${t} / ${LEVEL_COUNT * 3} stars` : '';
  $('playLabel').textContent = t ? `Play · Level ${firstOpenLevel() + 1}` : 'Play';
}
function firstOpenLevel() {
  for (let i = 0; i < LEVEL_COUNT; i++) if (!starsOf(i) && isUnlocked(i)) return i;
  return LEVEL_COUNT - 1;
}
function renderLevelGrid() {
  const grid = $('levelGrid');
  grid.innerHTML = '';
  $('levelsStars').textContent = `★ ${totalStars()}/${LEVEL_COUNT * 3}`;
  const cur = firstOpenLevel();
  for (let i = 0; i < LEVEL_COUNT; i++) {
    const b = document.createElement('button');
    const st = starsOf(i), open = isUnlocked(i);
    const tags = tagsFor(i);
    b.className = 'lvl' + (open ? '' : ' locked') + (st ? ' done' : '') + (open && i === cur && !st ? ' current' : '');
    b.innerHTML = `<span class="n">${open ? i + 1 : '<svg><use href="#i-lockpad"/></svg>'}</span><span class="s">${starIcons(st)}</span>` + (tags.length && open ? `<span class="tag">${tags.join(' · ')}</span>` : '');
    b.disabled = !open;
    b.setAttribute('aria-label', open ? `Level ${i + 1}, ${st} stars` : `Level ${i + 1}, locked`);
    b.addEventListener('click', () => { sfx.tap(); startLevel(i); });
    grid.appendChild(b);
  }
  requestAnimationFrame(() => grid.querySelector('.current')?.scrollIntoView({ block: 'center' }));
}
function renderSettings() {
  document.querySelectorAll('[data-set]').forEach((el) => { el.checked = !!settings[el.dataset.set]; });
}
document.querySelectorAll('[data-set]').forEach((el) => el.addEventListener('change', () => {
  settings[el.dataset.set] = el.checked;
  saveSettings();
  if (el.dataset.set === 'sound') { setSound(el.checked); syncSoundBtn(); }
  if (el.dataset.set === 'music') setMusic(el.checked);
  if (el.dataset.set === 'live') refreshLive();
}));
$('btnResetProgress').addEventListener('click', () => {
  if (!confirm('Reset all stars and unlocked levels?')) return;
  progress.stars = {}; progress.seen = {};
  saveProgress();
  sfx.remove();
  toast('Progress reset');
});
function syncSoundBtn() { $('btnSound').classList.toggle('muted', !settings.sound); }

// Help: illustrated piece list
$('helpPieces').innerHTML = [
  ['straight', 'Straight', 'Carries water straight through.'],
  ['elbow', 'Bend', 'Turns the water by 90°.'],
  ['tee', '3-way joint', 'Splits the water into two branches.'],
  ['quad', '4-way joint', 'Sends water out of all four sides.'],
  ['valve', 'Water lock', 'Tap to open (green) or close (red). Closed locks stop water without leaking.'],
  ['cross', 'Crossover', 'Two separate channels, one bridging over the other.'],
].map(([t, n, d]) => `<div class="hp">${pieceSVG(t, { open: t !== 'valve' })}<div><b>${n}</b><span>${d}</span></div></div>`).join('');

// ---------- toast ----------
let toastTimer = 0;
function toast(msg, ms = 2400) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// ---------- intros for new mechanics ----------
const INTROS = {
  tee: { icon: 'tee', title: '3-way joint', text: 'Splits the water into <b>two branches</b>. Every branch must end at a tap or a <b>closed water lock</b>, or it leaks.' },
  fixed: { icon: 'fixed', title: 'Fixed pipes', text: 'Pipes with <b>gold bolts</b> are fixed in place. They can\'t be moved or turned, so build your route around them.' },
  valve: { icon: 'valve', title: 'Water lock', text: '<b>Tap</b> a lock to open it (<b style="color:#22b455">green</b>) or close it (<b style="color:#e5483f">red</b>). A closed lock stops the water <b>without leaking</b>. Red locks on your route must be opened!' },
  dual: { icon: 'dual', title: 'Two taps', text: '<b>Both taps</b> need water! Split the flow with a <b>3-way joint</b> and reach them both using as few pipes as you can.' },
  quad: { icon: 'quad', title: '4-way joint', text: 'Sends water out of <b>all four sides</b>. Put a <b>closed water lock</b> on any side you don\'t need.' },
  pumps: { icon: 'dual', title: 'Several pumps', text: 'This level has <b>more than one pump</b>. Every pump must be joined to the pipework or its water spills. Join them all up and fill every tap.' },
  timer: { icon: 'valve', title: 'Planning time', text: 'You have <b>2 minutes</b> to build. Then the pump <b>starts by itself</b> and the water creeps along your pipes <b>very slowly</b>. You can keep building ahead of it, but pipes the water has reached are fixed. If it waits at an open end too long, it spills.' },
  blockers: { icon: 'fixed', title: 'Lakes, forests & movers', text: '<b>Lakes, forests, rocks</b> and things that <b>move</b> (windmills, cogs, crabs) block the way. Plan a route around them. You only get a few pipes, so think short!' },
  cross: { icon: 'cross', title: 'Crossover', text: 'Two <b>separate</b> channels: one goes straight, the other bridges over it. Use it where routes cross, or as a straight pipe.' },
};
function introsFor(l) {
  const out = [];
  if (l.index === 1) out.push('timer');
  if (l.index === 5) out.push('blockers');
  if (l.locked.some((p) => p.type !== 'valve')) out.push('fixed');
  if (l.inventory.tee) out.push('tee');
  if (l.locked.some((p) => p.type === 'valve')) out.push('valve');
  if (l.dual) out.push('dual');
  if (l.sources.length > 1) out.push('pumps');
  if (l.inventory.quad) out.push('quad');
  if (l.inventory.cross) out.push('cross');
  return out.filter((k) => !progress.seen[k]);
}
let introQueue = [];
function nextIntro() {
  const k = introQueue.shift();
  if (!k) { hideScreens(); if (playing) setTimeout(levelToast, 200); return false; }
  const it = INTROS[k];
  $('introIcon').innerHTML = featureSVG(it.icon);
  $('introTitle').textContent = it.title;
  $('introText').innerHTML = it.text;
  progress.seen[k] = true;
  saveProgress();
  show('scrIntro', false);
  return true;
}
$('btnIntroOk').addEventListener('click', () => { sfx.tap(); nextIntro(); });

// ---------- level lifecycle ----------
function startLevel(i) {
  stopLive();
  levelIndex = i;
  level = getLevel(i);
  statics = staticCells(level);
  pieces = new Map();
  inv = { ...level.inventory };
  undoStack = [];
  busy = false;
  document.body.classList.remove('busy');
  wasConnected = false;
  playing = true;
  selected = null;
  world.buildLevel(level);
  for (const p of level.locked) pieces.set(key(p.x, p.y), world.addPiece(p.x, p.y, p.type, p.rot, true, false, p.open !== false));
  selectedType = TYPE_ORDER.find((t) => inv[t] > 0) || null;
  hideScreens();
  $('hud').classList.remove('hidden');
  $('lvlTitle').textContent = `Level ${i + 1}`;
  $('lvlStars').innerHTML = starIcons(starsOf(i));
  $('goalBest').textContent = level.best;
  $('tapChip').classList.toggle('hidden', level.drains.length < 2);
  resetTimer();
  renderTray();
  refreshLive();
  updateInsets();
  selectPiece(null);
  tutorialStep = i === 0 ? 0 : -1;
  sfx.levelStart();
  introQueue = introsFor(level);
  nextIntro();
}
function levelToast() {
  if (levelIndex === 0) toast('Pick a pipe below, then tap a tile next to the pump', 4500);
  else if (level.locked.some((p) => p.type === 'valve' && !p.open && level.solution.some((s) => s.x === p.x && s.y === p.y))) toast('A red water lock blocks the route. Tap it to open!', 3500);
  else if (level.dual || level.sources.length > 1) toast(`${level.sources.length > 1 ? level.sources.length + ' pumps · ' : ''}${level.drains.length} taps · target ${level.best} pipes${level.time ? ' · ' + fmtTime(level.time) : ''}`, 3000);
  else toast(`Level ${levelIndex + 1} · target ${level.best} pipes${level.time ? ' · ' + fmtTime(level.time) : ''}`, 2400);
}

// ---------- planning timer ----------
// When the time runs out the pump starts by itself and the water creeps along slowly.
let timeLeft = 0, timerLast = 0;
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.ceil(s) % 60).padStart(2, '0')}`;
function resetTimer() {
  timeLeft = level.time || 0;
  timerLast = performance.now();
  $('timerChip').classList.toggle('hidden', !timeLeft);
  paintTimer();
}
function paintTimer() {
  if (!level || !level.time) return;
  const chip = $('timerChip');
  $('timerVal').textContent = fmtTime(Math.max(0, timeLeft));
  chip.classList.toggle('low', timeLeft <= 15);
  chip.classList.toggle('crit', timeLeft <= 5);
}
setInterval(() => {
  const now = performance.now();
  const dt = (now - timerLast) / 1000;
  timerLast = now;
  if (!level || !level.time || !playing || busy || flowing || anyScreen() || document.hidden) return;
  const before = timeLeft;
  timeLeft = Math.max(0, timeLeft - Math.min(dt, 1));
  paintTimer();
  if (before > 5 && timeLeft <= 5) { toast('5 seconds left! Then the water starts creeping along', 2200); sfx.error(); }
  if (timeLeft <= 0) {
    startLiveFlow();
  }
}, 250);

function snapshot() {
  const placed = [], valves = {};
  for (const h of pieces.values()) {
    if (!h.locked) placed.push({ x: h.x, y: h.y, type: h.type, rot: h.rot, open: h.open });
    else if (h.type === 'valve') valves[key(h.x, h.y)] = h.open;
  }
  return { placed, valves };
}
function pushUndo() {
  undoStack.push(snapshot());
  if (undoStack.length > 120) undoStack.shift();
}
function restore(snap) {
  selectPiece(null);
  for (const [k, h] of [...pieces]) if (!h.locked) { world.removePiece(h, false); pieces.delete(k); }
  inv = { ...level.inventory };
  for (const p of snap.placed) {
    pieces.set(key(p.x, p.y), world.addPiece(p.x, p.y, p.type, p.rot, false, false, p.open !== false));
    inv[p.type]--;
  }
  for (const [k, open] of Object.entries(snap.valves)) {
    const h = pieces.get(k);
    if (h && h.open !== open) world.setValve(h, open);
  }
  renderTray();
  refreshLive();
}
function undo() {
  if (busy) return;
  if (flowing) { toast('The water is flowing, so there is no undo now'); return; }
  if (!undoStack.length) { toast('Nothing to undo'); return; }
  restore(undoStack.pop());
  sfx.remove();
}
function resetBoard() {
  if (busy) return;
  if (flowing) { toast('The water is flowing, so you can\'t clear the board now'); return; }
  if (!snapshot().placed.length) { toast('The board is already clear'); return; }
  pushUndo();
  const snap = snapshot();
  restore({ placed: [], valves: Object.fromEntries(Object.keys(snap.valves).map((k) => [k, level.locked.find((p) => key(p.x, p.y) === k).open !== false])) });
  sfx.remove();
  toast('Board cleared · Undo brings it back');
}

// ---------- board queries ----------
function cellKind(x, y) {
  if (x < 0 || y < 0 || x >= level.w || y >= level.h) return 'out';
  const s = statics.get(key(x, y));
  if (s) return s.kind;
  return pieces.has(key(x, y)) ? 'pipe' : 'empty';
}
/** How well each side of (x, y) can connect: 1 = something wants water there, -1 = blocked. */
function sideScore(x, y, d) {
  const nx = x + DX[d], ny = y + DY[d];
  const k = cellKind(nx, ny);
  if (k === 'out' || k === 'rock') return -1;
  if (k === 'source') return sourcesOf(level).find((t) => t.x === nx && t.y === ny).dir === opp(d) ? 4 : -1;
  if (k === 'drain') return level.drains.find((t) => t.x === nx && t.y === ny).dir === opp(d) ? 4 : -1;
  if (k === 'pipe') { const h = pieces.get(key(nx, ny)); return has(maskOf(h.type, h.rot), opp(d)) ? 3 : -0.5; }
  return 0;
}
function autoRotation(x, y, type) {
  let best = 0, bestScore = -Infinity;
  const seen = new Set();
  for (let r = 0; r < 4; r++) {
    const m = maskOf(type, r);
    if (seen.has(m)) continue;
    seen.add(m);
    let score = 0;
    for (let d = 0; d < 4; d++) if (has(m, d)) score += sideScore(x, y, d);
    if (score > bestScore) { bestScore = score; best = r; }
  }
  return best;
}
/** A new water lock starts closed when it is capping a pipe end (one side joined, the other open to nothing). */
function autoOpen(x, y, rot) {
  const m = maskOf('valve', rot);
  const sides = [0, 1, 2, 3].filter((d) => has(m, d)).map((d) => sideScore(x, y, d));
  return !(Math.max(...sides) >= 3 && Math.min(...sides) <= 0);
}

// ---------- actions ----------
const canPlace = (x, y) => level && cellKind(x, y) === 'empty';

function place(x, y, type) {
  if (!canPlace(x, y)) return false;
  if (!type || !(inv[type] > 0)) { toast(type ? `No ${TYPES[type].name.toLowerCase()} pieces left` : 'Pick a pipe from the tray first'); sfx.error(); return false; }
  pushUndo();
  const rot = autoRotation(x, y, type);
  const open = type === 'valve' ? autoOpen(x, y, rot) : true;
  const h = world.addPiece(x, y, type, rot, false, true, open);
  pieces.set(key(x, y), h);
  inv[type]--;
  if (selectedType === type && inv[type] === 0) selectedType = TYPE_ORDER.find((t) => inv[t] > 0 && ['straight', 'elbow'].includes(t)) || TYPE_ORDER.find((t) => inv[t] > 0) || null;
  sfx.place(); vibrate(12);
  renderTray(); refreshLive();
  selectPiece(h);
  if (tutorialStep === 0) { tutorialStep = 1; toast('Tap a pipe to turn it. Hold it to take it back', 4000); }
  return true;
}

function rotateAt(x, y, dirSign = 1) {
  const h = pieces.get(key(x, y));
  if (!h) return;
  if (isLocked(h)) { toast(h.locked ? 'Fixed pipes can\'t be turned' : 'The water is already here'); sfx.error(); return; }
  if (rotationCount(h.type) === 1) { toast(`The ${TYPES[h.type].name.toLowerCase()} is the same in every direction`); return; }
  pushUndo();
  world.rotatePiece(h, (h.rot + dirSign + 4) & 3, dirSign);
  sfx.rotate(); vibrate(6);
  refreshLive();
  positionCtx();
}

function toggleValve(h) {
  if (!h || h.type !== 'valve') return;
  pushUndo();
  world.setValve(h, !h.open);
  h.open ? sfx.valveOpen() : sfx.valveClose();
  vibrate(15);
  refreshLive();
  syncCtx();
}

function removeAt(x, y) {
  const k = key(x, y), h = pieces.get(k);
  if (!h) return;
  if (isLocked(h)) { toast(h.locked ? 'Fixed pipes can\'t be removed' : 'The water is already here'); sfx.error(); return; }
  pushUndo();
  world.removePiece(h);
  pieces.delete(k);
  inv[h.type]++;
  if (selected === h) selectPiece(null);
  sfx.remove(); vibrate(20);
  renderTray(); refreshLive();
}

function movePiece(h, x, y) {
  pushUndo();
  pieces.delete(key(h.x, h.y));
  pieces.set(key(x, y), h);
  world.placePieceAt(h, x, y);
  sfx.place();
  refreshLive();
  positionCtx();
}

/** Tapping a piece on the board. */
function tapPiece(h) {
  if (h.type === 'valve') { selectPiece(h); toggleValve(h); return; }
  if (isLocked(h)) { selectPiece(null); toast(h.locked ? 'Fixed pipe: it can\'t be moved or turned' : 'The water is already here'); sfx.error(); return; }
  selectPiece(h);
  rotateAt(h.x, h.y, 1);
}

// ---------- selection toolbar ----------
function selectPiece(h) {
  selected = h || null;
  world.select(selected);
  syncCtx();
}
function syncCtx() {
  const bar = $('ctxBar');
  const h = selected;
  if (!h || busy || !playing || anyScreen()) { bar.classList.add('hidden'); return; }
  const canRot = !isLocked(h) && rotationCount(h.type) > 1;
  $('ctxRotL').classList.toggle('hidden', !canRot);
  $('ctxRotR').classList.toggle('hidden', !canRot);
  $('ctxRemove').classList.toggle('hidden', isLocked(h));
  const v = $('ctxValve');
  v.classList.toggle('hidden', h.type !== 'valve');
  v.classList.toggle('closed', !h.open);
  v.querySelector('span').textContent = h.open ? 'Open' : 'Closed';
  $('ctxName').textContent = (h.locked ? 'Fixed ' : '') + TYPES[h.type].name;
  const visible = canRot || !isLocked(h) || h.type === 'valve';
  bar.classList.toggle('hidden', !visible);
  positionCtx();
}
/** The toolbar sits in a reserved strip just above the controls, centred over the board. */
const CTX_STRIP = 56;
function positionCtx() {
  const bar = $('ctxBar');
  if (bar.classList.contains('hidden')) return;
  const dr = $('dock').getBoundingClientRect();
  const side = dr.top < window.innerHeight * 0.4;
  bar.classList.toggle('vertical', side);
  if (side) { bar.style.left = ''; bar.style.top = ''; return; } // CSS pins it to the left edge
  bar.style.left = window.innerWidth / 2 + 'px';
  bar.style.top = (dr.top - 60) + 'px';
}
const ctxBtn = (id, fn) => $(id).addEventListener('click', (e) => { e.stopPropagation(); unlockAudio(); if (selected && !busy) fn(selected); });
ctxBtn('ctxRotL', (h) => rotateAt(h.x, h.y, -1));
ctxBtn('ctxRotR', (h) => rotateAt(h.x, h.y, 1));
ctxBtn('ctxValve', (h) => toggleValve(h));
ctxBtn('ctxRemove', (h) => removeAt(h.x, h.y));

// ---------- live preview ----------
function refreshLive() {
  if (!level) return;
  const f = simulateFlow(level, pieces, statics);
  world.setLive(pieces.values(), settings.live ? f.cells : new Set());
  $('btnFlow').classList.toggle('ready', f.win);
  const n = f.cells.size;
  const reached = f.reached.filter((t) => t >= 0).length;
  const total = level.drains.length;
  $('goalUsed').textContent = n;
  const liveChip = document.querySelector('.chip.live');
  liveChip.classList.toggle('on', n > 0 && !f.win);
  liveChip.classList.toggle('best', f.win && n <= level.best);
  $('tapCount').textContent = `${reached}/${total}`;
  $('tapChip').classList.toggle('done', reached === total);
  let msg;
  if (f.win) {
    msg = n <= level.best ? `Shortest route! Start the pump` : `Route ready · ${n} pipes (target ${level.best})`;
    if (!wasConnected) {
      sfx.connect();
      if (tutorialStep >= 0 && tutorialStep < 2) { tutorialStep = 2; toast('All joined up! Press Start pump', 4000); }
    }
  } else if (total > 1 && reached) msg = `${reached} of ${total} taps reached`;
  else if (!settings.live) msg = 'Build a route from the pump';
  else msg = n ? `${n} pipe${n > 1 ? 's' : ''} linked to the pump` : (total > 1 ? 'Bring water to both taps' : 'Build a route from the pump to the tap');
  wasConnected = f.win;
  $('status').textContent = msg;
  $('btnUndo').disabled = !undoStack.length;
}

// ---------- tray ----------
function renderTray() {
  const wrap = $('pieces');
  wrap.innerHTML = '';
  for (const t of TYPE_ORDER) {
    if (!level.inventory[t]) continue;
    const b = document.createElement('button');
    b.className = 'piece' + (selectedType === t ? ' sel' : '') + (inv[t] ? '' : ' empty');
    b.dataset.type = t;
    b.setAttribute('aria-label', `${TYPES[t].name}, ${inv[t]} left`);
    b.innerHTML = `<span class="pic">${pieceSVG(t)}</span><span class="nm">${TYPES[t].short}</span><span class="cnt">${inv[t]}</span>`;
    wrap.appendChild(b);
    bindTrayButton(b, t);
  }
}
function selectType(t) {
  if (!(inv[t] > 0)) { toast(`No ${TYPES[t].name.toLowerCase()} pieces left`); sfx.error(); return; }
  selectedType = t;
  sfx.select();
  document.querySelectorAll('.piece').forEach((el) => el.classList.toggle('sel', el.dataset.type === t));
}

// ---------- hint ----------
function hint() {
  if (busy || !level) return;
  selectPiece(null);
  for (const s of level.solution) {
    const h = pieces.get(key(s.x, s.y));
    if (!h) continue;
    if (h.locked) {
      if (h.type === 'valve' && h.open !== (s.open !== false)) {
        world.showHint(s.x, s.y, s.type, s.rot);
        toast(s.open !== false ? 'Open this water lock' : 'Close this water lock');
        sfx.hint(); return;
      }
      continue;
    }
    if (!equivalent(h, s)) {
      world.showHint(s.x, s.y, s.type, s.rot);
      if (h.type === s.type && maskOf(h.type, h.rot) === maskOf(s.type, s.rot)) toast(s.open === false ? 'Close this water lock' : 'Open this water lock');
      else if (h.type === s.type) toast('Turn the highlighted pipe');
      else toast(`Use a ${TYPES[s.type].name.toLowerCase()} here`);
      sfx.hint(); return;
    }
  }
  for (const s of level.solution) {
    if (pieces.has(key(s.x, s.y))) continue;
    world.showHint(s.x, s.y, s.type, s.rot);
    const name = TYPES[s.type].name.toLowerCase();
    toast(inv[s.type] > 0 ? `Place a ${name} here${s.type === 'valve' ? (s.open === false ? ' (closed)' : '') : ''}` : `Place a ${name} here (free one up from elsewhere)`);
    sfx.hint(); return;
  }
  const f = simulateFlow(level, pieces, statics);
  if (f.leaks.length) { world.flash(f.leaks[0].x, f.leaks[0].y); toast('Remove the extra pipes that leak'); }
  else toast('The route is ready. Start the pump!');
}

// ---------- water ----------
/** Is there a live electric box on or next to tile (x, y)? Returns its cell. */
function electricNear(x, y) {
  for (const [ex, ey, kind] of level.rocks) {
    if (kind === 'electric' && Math.abs(ex - x) + Math.abs(ey - y) <= 1) return { x: ex, y: ey };
  }
  return null;
}

function startPump() {
  if (busy || flowing || !level) return;
  busy = true;
  document.body.classList.add('busy');
  selectPiece(null);
  world.setHover(null); world.setGhost(null);
  const f = simulateFlow(level, pieces, statics);
  startMotor();
  setTimeout(() => { if (busy) startFlow(); }, 850);
  let leaked = false, shorted = false;
  world.runWater(f, pieces, () => {
    stopFlow(); stopMotor();
    if (f.win) levelComplete(f.cells.size);
    else {
      world.clearWater();
      busy = false;
      document.body.classList.remove('busy');
      if (!leaked) {
        const missing = f.reached.filter((t) => t < 0).length;
        toast(missing === level.drains.length ? 'The water never reached the tap' : `${missing} tap${missing > 1 ? 's' : ''} still dry`);
        sfx.error();
      }
    }
  }, (type, ev) => {
    if (type === 'tile' && ev.t % 2 === 0) sfx.tick();
    if (type === 'leak') {
      const k = ev.leak;
      const hz = electricNear(k.x + DX[k.dir], k.y + DY[k.dir]);
      if (hz && !shorted) {
        shorted = true;
        world.shortCircuit(hz.x, hz.y);
        sfx.short(); vibrate([80, 40, 120]);
        toast('⚡ Short circuit! Water spilled onto a live electric box', 3400);
      } else if (!leaked) {
        sfx.leak(); vibrate([40, 40, 40]); world.shake();
        if (!shorted) toast('Leak! Every open pipe end must be joined or capped', 3200);
      }
      leaked = true;
    }
    if (type === 'reach') { sfx.splash(); sfx.pour(); vibrate(15); }
  });
}

// ---------- slow live flow ----------
// When the planning time is over the pump starts by itself. The water creeps along the pipes you have
// built and keeps following new ones, so you can still add to the route. Pipes the water has already
// reached are fixed in place. If the water reaches an open end and nobody closes the gap in time, it spills.
const LIVE_SEC_PER_TILE = 1.7; // very slow
const LIVE_GRACE_TILES = 5;    // about 8 s to close a gap
let flowing = false, liveT = -1.2, liveLast = 0, wetKeys = new Set(), liveReached = [], liveNoteAt = 0;
const isLocked = (h) => h.locked || (flowing && wetKeys.has(key(h.x, h.y)));

function startLiveFlow() {
  if (flowing || busy || !level) return;
  flowing = true;
  liveT = -1.2;
  liveLast = performance.now();
  wetKeys = new Set();
  liveReached = level.drains.map(() => false);
  selectPiece(null);
  hideScreens();
  document.body.classList.add('flowing');
  $('btnFlow').disabled = true;
  startMotor(); startFlow();
  toast('Time is up! The pump started. Water creeps along your pipes. Keep building ahead of it!', 4200);
}
function stopLive() {
  if (!flowing) return;
  flowing = false;
  wetKeys = new Set();
  document.body.classList.remove('flowing');
  $('btnFlow').disabled = false;
  stopFlow(); stopMotor();
}
setInterval(() => {
  if (!flowing || !level) return;
  const now = performance.now();
  const dt = Math.min(0.5, (now - liveLast) / 1000);
  liveLast = now;
  if (anyScreen() || document.hidden) return; // paused with the menu
  liveT += dt / LIVE_SEC_PER_TILE;
  const f = simulateFlow(level, pieces, statics);
  world.liveWater(f, pieces, liveT);
  wetKeys = new Set(f.segments.filter((s) => s.t <= liveT).map((s) => key(s.x, s.y)));
  f.reached.forEach((t, i) => {
    if (t >= 0 && liveT >= t + 0.6 && !liveReached[i]) { liveReached[i] = true; world.fillTap(i); sfx.splash(); sfx.pour(); vibrate(15); }
  });
  // gaps: the front waits at an open end for a while, then spills
  let worst = null;
  for (const lk of f.leaks) {
    const wait = liveT - (lk.t + 1);
    if (wait > 0 && (!worst || wait > worst.wait)) worst = { lk, wait };
  }
  if (worst) {
    const left = Math.max(0, LIVE_GRACE_TILES - worst.wait) * LIVE_SEC_PER_TILE;
    $('status').textContent = "Water is waiting at an open end! Fix it in " + Math.ceil(left) + "s";
    if (now - liveNoteAt > 1500) { liveNoteAt = now; world.flash(worst.lk.x, worst.lk.y); sfx.tick(); }
    if (worst.wait >= LIVE_GRACE_TILES) { liveSpill(worst.lk); return; }
  } else {
    const maxReach = Math.max(...f.reached);
    if (f.win && liveT >= maxReach + 1) { stopLive(); levelComplete(f.cells.size); return; }
    $('status').textContent = f.win ? 'Route complete. Water is on its way…' : 'Water is flowing. Keep building ahead of it';
  }
}, 100);
function liveSpill(lk) {
  stopLive();
  busy = true; // no more building while it spills
  document.body.classList.add('busy');
  const hz = electricNear(lk.x + DX[lk.dir], lk.y + DY[lk.dir]);
  if (hz) { world.shortCircuit(hz.x, hz.y); sfx.short(); }
  world.spawnLeak(lk);
  sfx.leak(); vibrate([40, 40, 40]); world.shake();
  toast('The water spilled! Build faster next time', 2800);
  setTimeout(() => startLevel(levelIndex), 2600);
}

function levelComplete(used) {
  busy = true; // also stops the planning timer from restarting the pump
  const best = level.best;
  const stars = used <= best ? 3 : used <= best + 2 ? 2 : 1;
  if (stars > starsOf(levelIndex)) { progress.stars[levelIndex] = stars; saveProgress(); }
  sfx.win(); vibrate([30, 60, 30]);
  world.confetti();
  setTimeout(() => {
    busy = false;
    document.body.classList.remove('busy');
    const last = levelIndex >= LEVEL_COUNT - 1;
    $('winTitle').textContent = last ? 'All levels complete!' : stars === 3 ? 'Perfect route!' : 'Level complete!';
    $('winUsed').textContent = used;
    $('winBest').textContent = best < used ? best : used;
    $('winText').innerHTML = stars === 3
      ? (used < best ? 'Wow, even shorter than our best route!' : 'You found the shortest route.')
      : `Find a route with ${best} pipes for ★★★`;
    const st = $('winStars').children;
    for (let i = 0; i < 3; i++) {
      st[i].className = '';
      if (i < stars) setTimeout(() => { st[i].className = 'on'; sfx.star(i); }, 250 + i * 260);
    }
    $('btnNext').classList.toggle('hidden', last);
    $('retryLabel').textContent = stars < 3 ? 'Try for ★★★' : 'Replay';
    show('scrWin');
  }, 1700);
}

// ---------- input: board + camera ----------
// One finger: tap to place / turn, hold to remove, drag a pipe to move it,
// drag anywhere else to rotate & tilt the view. Two fingers: pinch to zoom,
// twist to rotate, move to pan. Mouse: drag empty space or right-drag to orbit,
// wheel to zoom (over a pipe: turn it), Shift / middle drag to pan.
let down = null, hoverCell = null, orbitDrag = null, gesture = null;
const pointers = new Map();
const LONG_MS = 450, DRAG_PX = 10;

function twoInfo() {
  const [a, b] = [...pointers.values()];
  return { d: Math.hypot(b.x - a.x, b.y - a.y) || 1, a: Math.atan2(b.y - a.y, b.x - a.x), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
}
function cancelDown() {
  if (!down) return;
  clearTimeout(down.timer);
  if (down.dragging) { world.setHover(null); world.placePieceAt(down.h, down.h.x, down.h.y); }
  down = null;
}

canvas.addEventListener('pointerdown', (e) => {
  unlockAudio();
  if (!playing || anyScreen()) return;
  try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) { cancelDown(); orbitDrag = null; gesture = twoInfo(); return; }
  if (pointers.size > 2) return;
  if (e.button === 1 || e.button === 2 || e.shiftKey || busy) {
    orbitDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, pan: e.button === 1 || e.shiftKey, right: e.button === 2 };
    return;
  }
  const cell = world.pickCell(e.clientX, e.clientY);
  const h = cell.inside ? pieces.get(key(cell.x, cell.y)) : null;
  down = { id: e.pointerId, sx: e.clientX, sy: e.clientY, cell, h, dragging: false, longFired: false, timer: 0 };
  if (h && !isLocked(h)) {
    down.timer = setTimeout(() => {
      if (!down || down.dragging) return;
      down.longFired = true;
      removeAt(cell.x, cell.y);
    }, LONG_MS);
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (!playing) return;
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (gesture && pointers.size >= 2) {
    const g = twoInfo();
    world.zoomBy(g.d / gesture.d);
    let da = g.a - gesture.a;
    if (da > Math.PI) da -= Math.PI * 2;
    if (da < -Math.PI) da += Math.PI * 2;
    world.orbit(da, 0);
    world.panBy(g.mx - gesture.mx, g.my - gesture.my);
    gesture = g;
    return;
  }
  if (orbitDrag && orbitDrag.id === e.pointerId) {
    const dx = e.clientX - orbitDrag.x, dy = e.clientY - orbitDrag.y;
    if (Math.hypot(e.clientX - orbitDrag.sx, e.clientY - orbitDrag.sy) > 4) orbitDrag.moved = true;
    if (orbitDrag.pan) world.panBy(dx, dy); else world.orbit(-dx * 0.008, dy * 0.006);
    orbitDrag.x = e.clientX; orbitDrag.y = e.clientY;
    return;
  }
  if (busy) return;
  const cell = world.pickCell(e.clientX, e.clientY);
  if (down && down.id === e.pointerId) {
    const moved = Math.hypot(e.clientX - down.sx, e.clientY - down.sy);
    if (moved > DRAG_PX) clearTimeout(down.timer);
    if (!down.dragging && moved > DRAG_PX && !down.longFired) {
      if (down.h && !isLocked(down.h)) { down.dragging = true; selectPiece(null); sfx.tap(); }
      else {
        // Dragging empty space (or a fixed piece) turns the camera instead.
        orbitDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: down.sx, sy: down.sy, moved: true };
        down = null;
        return;
      }
    }
    if (down.dragging) {
      world.dragPiece(down.h, cell.point);
      const same = cell.inside && cell.x === down.h.x && cell.y === down.h.y;
      world.setHover(cell, cell.inside ? (same || canPlace(cell.x, cell.y) ? 'ok' : 'bad') : null);
    }
    return;
  }
  if (e.pointerType === 'mouse') updateHover(cell);
});

function updateHover(cell) {
  hoverCell = cell;
  if (!cell || !cell.inside) { world.setHover(null); world.setGhost(null); return; }
  const k = cellKind(cell.x, cell.y);
  if (k === 'empty') {
    const ok = selectedType && inv[selectedType] > 0;
    world.setHover(cell, ok ? 'ok' : null);
    world.setGhost(ok ? selectedType : null, ok ? autoRotation(cell.x, cell.y, selectedType) : 0, cell);
  } else {
    world.setGhost(null);
    const h = pieces.get(key(cell.x, cell.y));
    world.setHover(cell, h && (!h.locked || h.type === 'valve') ? 'plain' : null);
  }
}
canvas.addEventListener('pointerleave', () => { if (!down) { world.setHover(null); world.setGhost(null); hoverCell = null; } });

function endBoardPointer(e, cancelled) {
  pointers.delete(e.pointerId);
  if (gesture) { if (pointers.size < 2) gesture = null; return; }
  if (orbitDrag && orbitDrag.id === e.pointerId) {
    const o = orbitDrag; orbitDrag = null;
    // A right-click without dragging removes the pipe under the cursor.
    if (o.right && !o.moved && !cancelled && !busy) { const c = world.pickCell(e.clientX, e.clientY); if (c.inside) removeAt(c.x, c.y); }
    return;
  }
  if (!down || down.id !== e.pointerId) return;
  const d = down;
  down = null;
  clearTimeout(d.timer);
  if (busy) return;
  const cell = world.pickCell(e.clientX, e.clientY);
  if (d.dragging) {
    world.setHover(null);
    const h = d.h;
    if (!cancelled && cell.inside && canPlace(cell.x, cell.y)) { movePiece(h, cell.x, cell.y); selectPiece(h); }
    else if (!cancelled && !cell.inside) { world.placePieceAt(h, h.x, h.y); removeAt(h.x, h.y); }
    else world.placePieceAt(h, h.x, h.y);
    return;
  }
  if (d.longFired || cancelled) return;
  if (!d.cell.inside) { selectPiece(null); return; }
  const { x, y } = d.cell;
  const k = cellKind(x, y);
  if (k === 'pipe') tapPiece(pieces.get(key(x, y)));
  else if (k === 'empty') { if (!place(x, y, selectedType)) selectPiece(null); }
  else {
    selectPiece(null);
    if (k === 'rock') {
      const kind = (level.rocks.find(([rx, ry]) => rx === x && ry === y) || [])[2];
      const MSG = { lake: 'A lake: build around it', forest: 'Dense forest: build around it', boulders: 'Rocky ground: build around it', windmill: 'A windmill is in the way', gear: 'A big cog is in the way', crab: 'A crab lives here. Go around!' };
      if (kind === 'electric') { toast('⚡ Live electric box! Never let water leak next to it'); sfx.spark(0.08); }
      else { toast(MSG[kind] || 'Blocked: build around it'); sfx.error(); }
    }
    else if (k === 'source') toast('The pump. Water comes out where the blue arrow points');
    else if (k === 'drain') toast('A tap. Bring water in where the green arrow points');
  }
  if (e.pointerType === 'mouse') updateHover(cell);
}
canvas.addEventListener('pointerup', (e) => endBoardPointer(e, false));
canvas.addEventListener('pointercancel', (e) => endBoardPointer(e, true));
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  if (!playing) return;
  e.preventDefault();
  const c = world.pickCell(e.clientX, e.clientY);
  if (!busy && c.inside && pieces.has(key(c.x, c.y)) && !e.ctrlKey) rotateAt(c.x, c.y, e.deltaY > 0 ? 1 : -1);
  else world.zoomBy(e.deltaY > 0 ? 0.9 : 1.1);
}, { passive: false });

// View buttons
const viewBtn = (id, fn) => $(id).addEventListener('click', () => { unlockAudio(); sfx.tap(); fn(); });
viewBtn('viewL', () => world.rotateStep(-1));
viewBtn('viewR', () => world.rotateStep(1));
viewBtn('viewReset', () => world.resetView());

// ---------- input: drag from tray ----------
function bindTrayButton(b, type) {
  let st = null;
  b.addEventListener('pointerdown', (e) => {
    unlockAudio();
    if (busy) return;
    st = { id: e.pointerId, sx: e.clientX, sy: e.clientY, active: false };
    try { b.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  b.addEventListener('pointermove', (e) => {
    if (!st || st.id !== e.pointerId) return;
    const dx = e.clientX - st.sx, dy = e.clientY - st.sy;
    // In the scrolling tray, a mostly sideways move is a scroll, not a drag.
    if (!st.active && Math.hypot(dx, dy) > 14) {
      const vertical = Math.abs(dy) > Math.abs(dx) * 0.8;
      if (!vertical && b.parentElement.scrollWidth > b.parentElement.clientWidth) { b.releasePointerCapture?.(e.pointerId); st = null; return; }
      if (!(inv[type] > 0)) { st = null; return; }
      st.active = true;
      selectType(type);
      selectPiece(null);
    }
    if (st.active) {
      const c = world.pickCell(e.clientX, e.clientY);
      const ok = c.inside && canPlace(c.x, c.y);
      world.setHover(c, c.inside ? (ok ? 'ok' : 'bad') : null);
      world.setGhost(ok ? type : null, ok ? autoRotation(c.x, c.y, type) : 0, c);
    }
  });
  const end = (e, cancel) => {
    if (!st || st.id !== e.pointerId) return;
    const s = st; st = null;
    world.setHover(null); world.setGhost(null);
    if (cancel) return;
    if (s.active) {
      const c = world.pickCell(e.clientX, e.clientY);
      if (c.inside && canPlace(c.x, c.y)) place(c.x, c.y, type);
    } else selectType(type);
  };
  b.addEventListener('pointerup', (e) => end(e, false));
  b.addEventListener('pointercancel', (e) => end(e, true));
}

// ---------- buttons ----------
const click = (id, fn) => $(id).addEventListener('click', () => { unlockAudio(); fn(); });
click('btnPlay', () => { sfx.tap(); startLevel(firstOpenLevel()); });
click('btnLevels', () => { sfx.tap(); show('scrLevels'); });
click('btnHelp', () => { sfx.tap(); progress.seenHelp = true; saveProgress(); $('btnHelp').classList.remove('pulse'); show('scrHelp'); });
click('btnSettings', () => { sfx.tap(); show('scrSettings'); });
click('btnMenu', () => { if (busy) return; sfx.tap(); show('scrPause'); });
click('btnSound', () => { settings.sound = !settings.sound; saveSettings(); setSound(settings.sound); syncSoundBtn(); sfx.tap(); });
click('btnResume', () => { sfx.tap(); hideScreens(); });
click('btnRestart', () => { sfx.tap(); startLevel(levelIndex); });
click('btnPauseLevels', () => { sfx.tap(); show('scrLevels'); });
click('btnPauseSettings', () => { sfx.tap(); show('scrSettings'); });
click('btnPauseHelp', () => { sfx.tap(); show('scrHelp'); });
click('btnQuit', () => { sfx.tap(); playing = false; $('hud').classList.add('hidden'); backStack.length = 0; show('scrMenu', false); updateInsets(); });
click('btnNext', () => { sfx.tap(); startLevel(Math.min(LEVEL_COUNT - 1, levelIndex + 1)); });
click('btnRetry', () => { sfx.tap(); startLevel(levelIndex); });
click('btnWinLevels', () => { sfx.tap(); backStack.length = 0; show('scrLevels', false); backStack.push('scrMenu'); });
click('btnUndo', undo);
click('btnReset', resetBoard);
click('btnHint', hint);
click('btnFlow', () => startPump());

// ---------- keyboard ----------
window.addEventListener('keydown', (e) => {
  if (!playing) return;
  if (e.key === 'Escape') { if (anyScreen()) back(); else if (!busy) show('scrPause'); return; }
  if (anyScreen()) return;
  if (busy && !/^(arrow|[qews0=+-])/.test(e.key.toLowerCase())) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
  const k = e.key.toLowerCase();
  const target = hoverCell && hoverCell.inside ? pieces.get(key(hoverCell.x, hoverCell.y)) : selected;
  if (k >= '1' && k <= '6') { const t = TYPE_ORDER.filter((t) => level.inventory[t])[+k - 1]; if (t) selectType(t); }
  else if (k === 'r' && target) rotateAt(target.x, target.y, e.shiftKey ? -1 : 1);
  else if (k === ' ' && target && target.type === 'valve') { e.preventDefault(); toggleValve(target); }
  else if ((k === 'delete' || k === 'backspace' || k === 'x') && target) removeAt(target.x, target.y);
  else if (k === 'enter') { e.preventDefault(); startPump(); }
  else if (k === 'h') hint();
  else if (k === 'arrowleft' || k === 'q') world.orbit(0.12, 0);
  else if (k === 'arrowright' || k === 'e') world.orbit(-0.12, 0);
  else if (k === 'arrowup' || k === 'w') world.orbit(0, 0.08);
  else if (k === 'arrowdown' || k === 's') world.orbit(0, -0.08);
  else if (k === '+' || k === '=') world.zoomBy(1.15);
  else if (k === '-') world.zoomBy(0.87);
  else if (k === '0') world.resetView();
});

// ---------- layout ----------
function updateInsets() {
  if (!playing) { world.setInsets(window.innerHeight * 0.08, window.innerHeight * 0.08, 0); return; }
  const top = $('topbar').getBoundingClientRect().bottom + 30;
  const dr = $('dock').getBoundingClientRect();
  if (dr.top < window.innerHeight * 0.4) world.setInsets(top, 8, window.innerWidth - dr.left + 4); // side panel
  else world.setInsets(top, window.innerHeight - dr.top + CTX_STRIP, 0);
  positionCtx();
}
window.addEventListener('resize', () => requestAnimationFrame(updateInsets));

// ---------- PWA ----------
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; $('btnInstall').classList.remove('hidden'); });
click('btnInstall', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice.catch(() => {});
  deferredPrompt = null;
  $('btnInstall').classList.add('hidden');
});
window.addEventListener('appinstalled', () => $('btnInstall').classList.add('hidden'));
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

// Test hook (only with ?debug in the URL).
if (/[?&]debug/.test(location.search)) {
  window.__pp = {
    world, startLevel, select: selectPiece,
    fill: (n = 999) => { let i = 0; for (const p of level.solution) { if (i >= n) break; if (pieces.has(key(p.x, p.y))) continue; pieces.set(key(p.x, p.y), world.addPiece(p.x, p.y, p.type, p.rot, false, false, p.open !== false)); i++; } refreshLive(); },
    state: () => ({ level, levelIndex, inv, busy, pieces: [...pieces.values()].map(({ x, y, type, rot, locked, open }) => ({ x, y, type, rot, locked, open })) }),
  };
}

// Occasional quiet crackle from the electric boxes while playing.
let lastSpark = 0;
world.onSpark = () => {
  const now = performance.now();
  if (!playing || anyScreen() || now - lastSpark < 1800 || Math.random() < 0.5) return;
  lastSpark = now;
  sfx.spark(0.025);
};

// ---------- boot ----------
syncSoundBtn();
{
  const bgLevel = getLevel(Math.min(firstOpenLevel(), LEVEL_COUNT - 1));
  world.buildLevel(bgLevel);
  for (const p of bgLevel.locked) world.addPiece(p.x, p.y, p.type, p.rot, true, false, p.open !== false);
}
updateInsets();
show('scrMenu', false);
if (!progress.seenHelp) $('btnHelp').classList.add('pulse');
$('loading').classList.add('gone');
setTimeout(() => $('loading').remove(), 600);
