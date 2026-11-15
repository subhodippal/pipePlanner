// Web Audio synth: every sound is generated in code (no audio files).
// Effects (pipe clank, ratchet, valve, pump motor, water, sparks…), an ocean
// ambience and soft generative background music.
let ctx = null, master = null, sfxBus = null, musicBus = null, verb = null;
let enabled = true, musicOn = true;
let flowNode = null, motorNode = null, ambience = null, musicTimer = 0, noiseBuf = null;

function ac() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.7; master.connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.gain.value = 1; sfxBus.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = 0.0; musicBus.connect(master);
    // Small echo used for sparkle / music tails
    verb = ctx.createDelay(1); verb.delayTime.value = 0.23;
    const fb = ctx.createGain(); fb.gain.value = 0.32;
    const wet = ctx.createGain(); wet.gain.value = 0.35;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
    verb.connect(lp).connect(fb).connect(verb);
    lp.connect(wet).connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export function setSound(on) {
  enabled = on;
  if (!on) { stopFlow(); stopMotor(); }
  if (ctx) sfxBus.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.05);
}
export function setMusic(on) {
  musicOn = on;
  if (!ctx) return;
  musicBus.gain.setTargetAtTime(on ? 0.55 : 0, ctx.currentTime, 0.4);
  if (on) startBackground();
}
export function unlockAudio() {
  if (!ac()) return;
  if (musicOn) startBackground();
}

function tone(freq, dur, { type = 'sine', vol = 0.3, slide = 0, delay = 0, attack = 0.005, music = false, echo = false } = {}) {
  if (!ac() || (!music && !enabled)) return;
  const bus = music ? musicBus : sfxBus;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(bus);
  if (echo) g.connect(verb);
  o.start(t); o.stop(t + dur + 0.05);
}

function noise(dur, { vol = 0.2, freq = 1200, q = 1, type = 'bandpass', delay = 0, sweep = 0, attack = 0.003 } = {}) {
  if (!ac() || !enabled) return;
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(freq * sweep, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(sfxBus);
  src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
}

/** Metallic hit: a few inharmonic partials with fast decay. */
function metal(base, { vol = 0.12, dur = 0.35, delay = 0 } = {}) {
  [1, 1.58, 2.37, 3.11].forEach((m, i) => tone(base * m, dur * (1 - i * 0.15), { type: 'sine', vol: vol / (i + 1), delay, echo: i === 0 }));
}

export const sfx = {
  tap() { tone(700, 0.05, { type: 'triangle', vol: 0.12 }); },
  select() { tone(880, 0.06, { type: 'triangle', vol: 0.1 }); tone(1320, 0.05, { type: 'triangle', vol: 0.06, delay: 0.03 }); },
  /** Pipe set down: whoosh in, clank, thud. */
  place() {
    noise(0.16, { vol: 0.08, freq: 500, sweep: 4, q: 0.8 });
    metal(560, { vol: 0.16, delay: 0.24 });
    tone(110, 0.18, { type: 'sine', vol: 0.4, slide: 0.5, delay: 0.24 });
    noise(0.08, { vol: 0.16, freq: 2400, q: 0.9, delay: 0.24 });
  },
  /** Ratchet clicks while turning a pipe. */
  rotate() {
    for (let i = 0; i < 3; i++) noise(0.025, { vol: 0.14, freq: 3200 + i * 300, q: 4, delay: i * 0.045 });
    metal(900, { vol: 0.05, dur: 0.15, delay: 0.14 });
  },
  remove() { noise(0.28, { vol: 0.12, freq: 600, sweep: 5, q: 1.2 }); tone(500, 0.2, { type: 'sine', vol: 0.12, slide: 2 }); },
  error() { tone(150, 0.16, { type: 'square', vol: 0.06 }); tone(110, 0.2, { type: 'square', vol: 0.05, delay: 0.09 }); },
  hint() { [880, 1175, 1568].forEach((f, i) => tone(f, 0.25, { vol: 0.1, delay: i * 0.07, echo: true })); },
  valveOpen() { tone(900, 0.25, { type: 'sawtooth', vol: 0.025, slide: 1.4 }); metal(420, { vol: 0.1, delay: 0.18 }); noise(0.2, { vol: 0.08, freq: 1800, q: 1.5, delay: 0.2 }); },
  valveClose() { tone(1250, 0.25, { type: 'sawtooth', vol: 0.025, slide: 0.7 }); metal(330, { vol: 0.12, delay: 0.18 }); },
  connect() { [523, 659, 784].forEach((f, i) => tone(f, 0.22, { type: 'triangle', vol: 0.09, delay: i * 0.06, echo: true })); },
  leak() { noise(1.6, { vol: 0.22, freq: 4000, q: 0.6, type: 'highpass', attack: 0.05 }); noise(1.2, { vol: 0.12, freq: 700, q: 0.8 }); },
  splash() { noise(0.5, { vol: 0.22, freq: 900, q: 0.7, sweep: 0.4 }); for (let i = 0; i < 5; i++) tone(rand(500, 1100), 0.08, { vol: 0.05, slide: 1.8, delay: 0.05 + i * 0.06 }); },
  /** Water pouring into a basin: rising resonance as it fills. */
  pour() { noise(1.8, { vol: 0.14, freq: 350, q: 6, sweep: 3, attack: 0.1 }); },
  tick() { tone(rand(300, 520), 0.07, { vol: 0.035, slide: 1.9 }); },
  spark(vol = 0.05) {
    if (!enabled || !ac()) return;
    for (let i = 0; i < 6; i++) noise(0.02 + Math.random() * 0.03, { vol: vol * (0.5 + Math.random()), freq: 5000 + Math.random() * 3000, q: 0.7, type: 'highpass', delay: Math.random() * 0.18 });
    tone(60, 0.25, { type: 'sawtooth', vol: vol * 0.25 });
  },
  short() { for (let i = 0; i < 4; i++) this.spark(0.25); tone(55, 0.6, { type: 'sawtooth', vol: 0.12 }); noise(0.4, { vol: 0.25, freq: 200, q: 0.5, type: 'lowpass' }); },
  win() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.4, { type: 'triangle', vol: 0.16, delay: i * 0.09, echo: true }));
    tone(1568, 0.8, { vol: 0.1, delay: 0.5, echo: true });
  },
  star(i) { tone(880 * Math.pow(1.26, i), 0.3, { type: 'triangle', vol: 0.16, echo: true }); metal(1760 * Math.pow(1.26, i), { vol: 0.03, dur: 0.4 }); },
  levelStart() { [392, 523, 659].forEach((f, i) => tone(f, 0.25, { type: 'triangle', vol: 0.08, delay: i * 0.08, echo: true })); },
};
function rand(a, b) { return a + Math.random() * (b - a); }

/** Pump motor: whirs up, hums while running, winds down. */
export function startMotor() {
  if (!enabled || !ac() || motorNode) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator(); o.type = 'sawtooth';
  o.frequency.setValueAtTime(30, t); o.frequency.exponentialRampToValueAtTime(95, t + 0.9);
  const o2 = ctx.createOscillator(); o2.type = 'square';
  o2.frequency.setValueAtTime(60, t); o2.frequency.exponentialRampToValueAtTime(190, t + 0.9);
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.5);
  const g2 = ctx.createGain(); g2.gain.value = 0.25;
  o.connect(f); o2.connect(g2).connect(f); f.connect(g).connect(sfxBus);
  o.start(); o2.start();
  noise(0.35, { vol: 0.12, freq: 300, q: 1 });
  metal(200, { vol: 0.08 });
  motorNode = { o, o2, g };
}
export function stopMotor() {
  if (!motorNode || !ctx) return;
  const { o, o2, g } = motorNode; motorNode = null;
  const t = ctx.currentTime;
  o.frequency.cancelScheduledValues(t); o2.frequency.cancelScheduledValues(t);
  o.frequency.setValueAtTime(o.frequency.value, t); o.frequency.exponentialRampToValueAtTime(25, t + 1);
  o2.frequency.setValueAtTime(o2.frequency.value, t); o2.frequency.exponentialRampToValueAtTime(50, t + 1);
  g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 1);
  o.stop(t + 1.05); o2.stop(t + 1.05);
}

/** Water rushing through pipes: filtered noise + gurgles + random bubbles. */
export function startFlow() {
  if (!enabled || !ac() || flowNode) return;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 650; f.Q.value = 2;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 380; bp.Q.value = 3;
  const lfo = ctx.createOscillator(), lg = ctx.createGain();
  lfo.frequency.value = 5.5; lg.gain.value = 220;
  lfo.connect(lg).connect(bp.frequency);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.32, ctx.currentTime + 0.4);
  src.connect(f).connect(bp).connect(g).connect(sfxBus);
  src.start(); lfo.start();
  const bubble = setInterval(() => { if (Math.random() < 0.7) tone(rand(250, 700), rand(0.05, 0.1), { vol: rand(0.03, 0.07), slide: rand(1.6, 2.6) }); }, 110);
  flowNode = { src, lfo, g, bubble };
}
export function stopFlow() {
  if (!flowNode || !ctx) return;
  const { src, lfo, g, bubble } = flowNode; flowNode = null;
  clearInterval(bubble);
  const t = ctx.currentTime;
  g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
  src.stop(t + 0.65); lfo.stop(t + 0.65);
}

// ---------- background: ocean ambience + soft generative music ----------
function startBackground() {
  if (!ac() || ambience) return;
  // Ocean: slow swells of low-passed noise
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520;
  const g = ctx.createGain(); g.gain.value = 0.06;
  const lfo = ctx.createOscillator(), lg = ctx.createGain();
  lfo.frequency.value = 0.11; lg.gain.value = 0.05;
  lfo.connect(lg).connect(g.gain);
  src.connect(f).connect(g).connect(musicBus);
  src.start(); lfo.start();
  ambience = { src, lfo };
  musicBus.gain.setTargetAtTime(musicOn ? 0.55 : 0, ctx.currentTime, 0.8);

  // Music: gentle pentatonic plucks over slow chords, with echo
  const scale = [0, 2, 4, 7, 9, 12, 14, 16];
  const chords = [[48, 55, 64], [45, 52, 60], [41, 48, 57], [43, 50, 59]];
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  let step = 0;
  const beat = 0.42;
  const tick = () => {
    if (musicOn && ctx.state === 'running') {
      const bar = Math.floor(step / 8) % chords.length;
      if (step % 8 === 0) for (const n of chords[bar]) tone(mtof(n), beat * 7.5, { type: 'sine', vol: 0.05, attack: 0.6, music: true });
      if (Math.random() < 0.62) {
        const root = chords[bar][0] + 12;
        const n = root + scale[Math.floor(Math.random() * scale.length)];
        tone(mtof(n), 0.6, { type: 'triangle', vol: 0.045, music: true, echo: true });
      }
      if (step % 16 === 12 && Math.random() < 0.5) {
        // A bird chirp now and then
        const b = rand(2200, 3200);
        for (let i = 0; i < 3; i++) tone(b, 0.07, { type: 'sine', vol: 0.02, slide: 1.3, delay: i * 0.11, music: true });
      }
    }
    step++;
  };
  musicTimer = setInterval(tick, beat * 1000);
}
export function stopBackground() {
  if (!ambience) return;
  ambience.src.stop(); ambience.lfo.stop(); ambience = null;
  clearInterval(musicTimer);
}
