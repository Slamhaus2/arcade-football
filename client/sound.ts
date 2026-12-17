// Sound effects, all synthesised with WebAudio (no sample files): hike call,
// whistle, hits, kicks, throws, catches, cuts, and a crowd that swells on big plays.
// The browser only lets audio start after a click or key press, so the context is
// created on the first one. M mutes (remembered between visits).

const MUTE_KEY = 'arcade-football-mute';

let ctx: AudioContext | null = null;
let master: GainNode;
let crowdGain: GainNode;
let noiseBuf: AudioBuffer;
let muted = localStorage.getItem(MUTE_KEY) === '1';
let crowdBase = 0.05;
let excite = 0; // 0..1, decays; drives the crowd roar (and the stands bouncing)

function start() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return;
  }
  ctx = new AudioContext();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.8;
  master.connect(ctx.destination);

  // two seconds of white noise, reused by every noisy sound
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

  // the crowd: looping noise through a low band, plus a slow wobble so it breathes
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 700;
  band.Q.value = 0.6;
  const low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.value = 1800;
  crowdGain = ctx.createGain();
  crowdGain.gain.value = 0;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.23;
  const lfoAmt = ctx.createGain();
  lfoAmt.gain.value = 120;
  lfo.connect(lfoAmt).connect(band.frequency);
  lfo.start();
  src.connect(band).connect(low).connect(crowdGain).connect(master);
  src.start();
}

for (const ev of ['pointerdown', 'keydown'] as const) window.addEventListener(ev, start, { capture: true });
window.addEventListener('keydown', (e) => {
  // in a game only: on the title screen letters type the join code (it has a SOUND button)
  if (e.code === 'KeyM' && document.body.classList.contains('ingame')) toggleMute();
});

export function toggleMute() {
  start();
  muted = !muted;
  localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  if (ctx) master.gain.setTargetAtTime(muted ? 0 : 0.8, ctx.currentTime, 0.02);
  return muted;
}

/** Gamepad presses don't count as a user gesture everywhere; try anyway. */
export function poke() {
  if (!ctx || ctx.state === 'suspended') start();
}

export function isMuted() {
  return muted;
}

// ---------------------------------------------------------------- building blocks

function env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

function tone(type: OscillatorType, f0: number, f1: number, peak: number, attack: number, decay: number, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + attack + decay);
  const g = ctx.createGain();
  env(g, t, peak, attack, decay);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + attack + decay + 0.05);
}

function noise(filter: BiquadFilterType, f0: number, f1: number, q: number, peak: number, attack: number, decay: number, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  s.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter();
  f.type = filter;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(f1, t + attack + decay);
  const g = ctx.createGain();
  env(g, t, peak, attack, decay);
  s.connect(f).connect(g).connect(master);
  s.start(t, Math.random() * 1.5);
  s.stop(t + attack + decay + 0.05);
}

// ---------------------------------------------------------------- the sounds

export const sfx = {
  /** "HUT!": a barked vowel (two formants over a buzzy pulse) */
  hike() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(110, t + 0.16);
    const g = ctx.createGain();
    env(g, t, 0.5, 0.01, 0.15);
    for (const [f, q] of [[650, 6], [1100, 8]]) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f;
      bp.Q.value = q;
      o.connect(bp).connect(g);
    }
    g.connect(master);
    o.start(t);
    o.stop(t + 0.2);
    noise('highpass', 3000, 3000, 0.7, 0.15, 0.005, 0.04); // the "H"
  },
  whistle() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.frequency.value = 2900;
    const trill = ctx.createOscillator();
    trill.frequency.value = 32;
    const amt = ctx.createGain();
    amt.gain.value = 140;
    trill.connect(amt).connect(o.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
    g.gain.setValueAtTime(0.16, t + 0.32);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    o.connect(g).connect(master);
    o.start(t);
    trill.start(t);
    o.stop(t + 0.45);
    trill.stop(t + 0.45);
    noise('bandpass', 2900, 2900, 3, 0.05, 0.02, 0.38); // breath
  },
  /** pads and bodies hitting the turf */
  hit(big = false) {
    tone('sine', big ? 130 : 110, 40, big ? 0.9 : 0.6, 0.004, big ? 0.3 : 0.18);
    noise('lowpass', 1400, 200, 0.8, big ? 0.7 : 0.4, 0.003, big ? 0.22 : 0.12);
    if (big) noise('bandpass', 900, 500, 2, 0.3, 0.003, 0.08, 0.02); // pad crack
  },
  /** linemen meeting at the snap */
  clack() {
    noise('bandpass', 1100, 700, 3, 0.25, 0.002, 0.05);
    tone('square', 220, 160, 0.05, 0.002, 0.04);
  },
  kick() {
    tone('sine', 170, 60, 0.9, 0.002, 0.14);
    noise('bandpass', 600, 300, 1.5, 0.5, 0.002, 0.06);
  },
  throw() {
    noise('bandpass', 400, 2200, 2, 0.18, 0.08, 0.12);
  },
  catch() {
    noise('bandpass', 1500, 900, 2.5, 0.45, 0.002, 0.06);
    tone('sine', 300, 200, 0.2, 0.002, 0.05);
  },
  /** cleats biting the turf on a juke or spin */
  cut() {
    tone('triangle', 1400, 2600, 0.08, 0.01, 0.08);
    noise('highpass', 2500, 2500, 0.7, 0.15, 0.003, 0.07);
  },
  /** menu and meter clicks */
  blip(high = false) {
    tone('square', high ? 990 : 660, high ? 990 : 660, 0.06, 0.002, 0.05);
  },
  /** two-tone stadium horn (touchdown) */
  horn() {
    for (const f of [233, 294]) {
      if (!ctx) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 900;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.05);
      g.gain.setValueAtTime(0.12, t + 1.1);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
      o.connect(lp).connect(g).connect(master);
      o.start(t);
      o.stop(t + 1.55);
    }
  },
  /** crowd reaction: 0..1 how big */
  cheer(amount: number) {
    excite = Math.min(1, Math.max(excite, amount));
  },
  /** the crowd groans (a missed kick, a penalty on the home crowd's darlings) */
  groan() {
    noise('lowpass', 700, 250, 1, 0.25, 0.15, 0.9);
  },

  // ---------------------------------------------------------------- items
  /** a pistol: a sharp crack with a low thump under it, and a slap back off the stands */
  gunshot() {
    noise('highpass', 1800, 900, 0.7, 0.9, 0.001, 0.07);
    noise('lowpass', 2200, 300, 0.8, 0.8, 0.001, 0.16);
    tone('square', 180, 45, 0.35, 0.001, 0.12);
    noise('bandpass', 900, 500, 1, 0.12, 0.01, 0.2, 0.18); // echo
  },
  /** a miss: the bullet whining off into the crowd */
  ricochet() {
    tone('sine', 2600, 900, 0.12, 0.005, 0.35, 0.05);
  },
  /** a wet thud: the hit, the gore */
  splat(big = false) {
    noise('lowpass', 900, 120, 1.5, big ? 0.9 : 0.6, 0.002, big ? 0.35 : 0.2);
    tone('sine', 90, 35, big ? 0.7 : 0.4, 0.002, 0.2);
  },
  /** a mine going up */
  boom() {
    noise('lowpass', 1500, 60, 0.7, 1.0, 0.002, 1.1);
    tone('sine', 70, 25, 1.0, 0.003, 0.7);
    noise('bandpass', 2500, 800, 1, 0.4, 0.002, 0.15);
  },
  /** the smoke bomb: a pop, then a long hiss */
  hiss() {
    tone('square', 400, 120, 0.25, 0.002, 0.06);
    noise('highpass', 3000, 1800, 0.5, 0.25, 0.05, 1.6);
  },
  /** a mine plonked down: a clunk and an arming beep */
  plonk() {
    noise('bandpass', 500, 300, 2, 0.35, 0.002, 0.08);
    tone('square', 1320, 1320, 0.05, 0.002, 0.06, 0.15);
  },
  /** buying something */
  kaching() {
    tone('square', 1568, 1568, 0.06, 0.002, 0.08);
    tone('square', 2093, 2093, 0.06, 0.002, 0.25, 0.08);
    noise('highpass', 5000, 5000, 1, 0.08, 0.002, 0.1, 0.08);
  },
  /** getting on a mount: each has its own noise */
  mount(kind: string) {
    if (!ctx) return;
    if (kind === 'bike') {
      // a two-stroke rev: a buzzy sawtooth swooping up and down
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(55, t);
      o.frequency.exponentialRampToValueAtTime(150, t + 0.35);
      o.frequency.exponentialRampToValueAtTime(95, t + 0.7);
      o.frequency.exponentialRampToValueAtTime(130, t + 1.6);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 900;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.05);
      g.gain.setValueAtTime(0.16, t + 1.3);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
      o.connect(lp).connect(g).connect(master);
      o.start(t);
      o.stop(t + 1.85);
    } else if (kind === 'pig') {
      // two oinks: nasal buzz through a couple of formants
      for (const d of [0, 0.22]) {
        if (!ctx) return;
        const t = ctx.currentTime + d;
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(190, t);
        o.frequency.exponentialRampToValueAtTime(130, t + 0.16);
        const g = ctx.createGain();
        env(g, t, 0.35, 0.01, 0.15);
        for (const [f, q] of [[480, 5], [1250, 6]]) {
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = f;
          bp.Q.value = q;
          o.connect(bp).connect(g);
        }
        g.connect(master);
        o.start(t);
        o.stop(t + 0.2);
      }
    } else if (kind === 'skate') {
      noise('bandpass', 300, 260, 3, 0.3, 0.05, 1.2); // wheels on turf (it's arcade)
      tone('triangle', 140, 140, 0.06, 0.05, 1.0);
    } else {
      this.hike(); // "HUP!" and up he goes
    }
  },
  /** grease glugging out, or sticky gloves: a wet squelch */
  squelch() {
    tone('sine', 220, 70, 0.3, 0.005, 0.18);
    noise('lowpass', 700, 200, 3, 0.35, 0.01, 0.2);
    tone('sine', 300, 120, 0.15, 0.005, 0.12, 0.12);
  },
  /** someone going down on the grease: a whoop and a thud */
  slip() {
    tone('square', 500, 1200, 0.08, 0.005, 0.15);
    noise('lowpass', 900, 150, 1, 0.5, 0.002, 0.2, 0.18);
  },
  /** decoys splitting off, and popping when they're tagged */
  poof(big = false) {
    noise('bandpass', big ? 1800 : 2400, 600, 1.2, big ? 0.35 : 0.22, 0.005, big ? 0.35 : 0.18);
    tone('triangle', big ? 300 : 600, big ? 900 : 1400, 0.08, 0.005, 0.12);
  },
  /** the lasso: a whirl over his head, then the throw */
  whirl() {
    for (const d of [0, 0.09, 0.18]) noise('bandpass', 900, 1600, 2, 0.12, 0.02, 0.07, d);
  },
  /** the lasso cinching tight */
  snag() {
    noise('highpass', 2000, 800, 1, 0.3, 0.002, 0.08);
    tone('sine', 140, 70, 0.3, 0.003, 0.15);
  },
  /** a bullet or a blast off the body armour */
  clang() {
    tone('square', 1900, 1700, 0.12, 0.001, 0.25);
    tone('square', 2650, 2400, 0.08, 0.001, 0.2);
    this.ricochet();
  },
  /** a bodyguard turning up: a deep "HUH" */
  guard() {
    tone('sawtooth', 110, 80, 0.25, 0.01, 0.25);
    noise('lowpass', 600, 200, 1, 0.2, 0.01, 0.2);
  },
  /** hopping off (or being knocked off) */
  dismount() {
    noise('lowpass', 1200, 300, 1, 0.25, 0.003, 0.1);
  },
};

/** Call every frame. `live` raises the crowd's murmur while a play is on. */
export function updateCrowd(dt: number, live: boolean) {
  excite = Math.max(0, excite - dt * 0.25);
  if (!ctx) return;
  crowdBase += ((live ? 0.09 : 0.05) - crowdBase) * Math.min(1, dt * 2);
  crowdGain.gain.setTargetAtTime(crowdBase + excite * 0.45, ctx.currentTime, 0.12);
}

/** How fired up the crowd is right now (0..1); the stands bounce with it. */
export function crowdExcitement() {
  return excite;
}
