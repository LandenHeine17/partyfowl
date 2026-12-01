// Synth sound effects. No audio files, works offline.
// Browsers only allow audio after a user gesture, so call unlockAudio() from a click.

import type { Sfx } from '../../shared/hosts.ts';

let ac: AudioContext | null = null;
let muted = false;
let noiseBuf: AudioBuffer | null = null;

export function unlockAudio() {
  ac ??= new AudioContext();
  void ac.resume();
}

export function setMuted(m: boolean) {
  muted = m;
}

/** The shared AudioContext (null until unlockAudio() runs from a click). */
export function audioContext(): AudioContext | null {
  return ac;
}

const ready = () => !!ac && !muted && ac.state === 'running';

export function tone(freq: number, dur: number, type: OscillatorType = 'square', vol = 0.1, at = 0, slideTo?: number, attack = 0) {
  if (!ready()) return;
  const t = ac!.currentTime + at;
  const osc = ac!.createOscillator();
  const gain = ac!.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  if (attack) {
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + attack);
  } else gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(ac!.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

export function noise(at: number, dur: number, vol: number, filter: BiquadFilterType, freq: number, q = 1, sweepTo?: number) {
  if (!ready()) return;
  if (!noiseBuf) {
    noiseBuf = ac!.createBuffer(1, ac!.sampleRate * 2, ac!.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = ac!.currentTime + at;
  const src = ac!.createBufferSource();
  const f = ac!.createBiquadFilter();
  const g = ac!.createGain();
  src.buffer = noiseBuf;
  f.type = filter;
  f.frequency.setValueAtTime(freq, t);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
  f.Q.value = q;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(ac!.destination);
  src.start(t, Math.random());
  src.stop(t + dur + 0.05);
}

/**
 * A low rolling rumble that builds over `dur` seconds (louder and brighter as it goes), then
 * stops quickly. For a bowling ball rolling toward the pins.
 */
export function rumble(dur: number, vol = 0.07, fromHz = 120, toHz = 380) {
  if (!ready() || dur <= 0) return;
  dur = Math.max(dur, 0.3);
  if (!noiseBuf) noise(0, 0.01, 0.0001, 'lowpass', 100); // makes the shared noise buffer
  const t = ac!.currentTime;
  const src = ac!.createBufferSource();
  const f = ac!.createBiquadFilter();
  const g = ac!.createGain();
  src.buffer = noiseBuf;
  src.loop = true;
  f.type = 'lowpass';
  f.Q.value = 2;
  f.frequency.setValueAtTime(fromHz, t);
  f.frequency.exponentialRampToValueAtTime(toHz, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol * 0.25, t + 0.15);
  g.gain.exponentialRampToValueAtTime(vol, t + dur);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.12);
  src.connect(f).connect(g).connect(ac!.destination);
  src.start(t, Math.random());
  src.stop(t + dur + 0.15);
}

/**
 * Game-show sound effects. Each takes a start offset (seconds) and returns its
 * length, so a host's cue list (e.g. drumroll then cymbal) can be chained.
 */
const library: Record<Sfx, (at: number) => number> = {
  drumroll(at) {
    for (let i = 0; i < 24; i++) noise(at + i * 0.042, 0.05, 0.05 + (i / 24) * 0.12, 'bandpass', 1800, 0.8);
    return 1.0;
  },
  cymbal(at) {
    noise(at, 1.4, 0.22, 'highpass', 6000);
    tone(90, 0.18, 'sine', 0.35, at, 45); // kick under the crash
    return 0.6;
  },
  applause(at) {
    // lots of tiny claps with a swell
    for (let i = 0; i < 90; i++) {
      const t = at + Math.random() * 2.2;
      const swell = Math.sin((Math.min(t - at, 2.2) / 2.2) * Math.PI);
      noise(t, 0.03, 0.04 + 0.08 * swell, 'bandpass', 1200 + Math.random() * 1600, 1.5);
    }
    return 2.0;
  },
  rimshot(at) {
    noise(at, 0.08, 0.2, 'bandpass', 2000, 1);
    noise(at + 0.18, 0.08, 0.2, 'bandpass', 2000, 1);
    noise(at + 0.36, 0.5, 0.18, 'highpass', 7000); // ba-dum-TSS
    tone(160, 0.1, 'triangle', 0.25, at + 0.18, 120);
    return 0.8;
  },
  slideWhistle(at) {
    tone(500, 0.45, 'sine', 0.16, at, 1600, 0.02);
    return 0.5;
  },
  slideDown(at) {
    tone(1400, 0.55, 'sine', 0.16, at, 350, 0.02);
    return 0.6;
  },
  airhorn(at) {
    // three blasts: BWAMP BWAMP BWAAAAMP (a slightly detuned chord)
    const blasts: [number, number][] = [
      [0, 0.18],
      [0.22, 0.18],
      [0.44, 0.55],
    ];
    for (const [start, dur] of blasts) {
      for (const mult of [1, 1.5, 2.01]) tone(466 * mult, dur, 'sawtooth', 0.05, at + start, 466 * mult * 0.97);
    }
    return 1.0;
  },
  crickets(at) {
    for (let chirp = 0; chirp < 4; chirp++) {
      for (let p = 0; p < 3; p++) tone(4300, 0.025, 'sine', 0.05, at + chirp * 0.45 + p * 0.05);
    }
    return 1.8;
  },
  recordScratch(at) {
    noise(at, 0.18, 0.3, 'bandpass', 900, 3, 2400);
    noise(at + 0.18, 0.22, 0.3, 'bandpass', 2400, 3, 600);
    return 0.45;
  },
  jingle(at) {
    // little "station ID" arpeggio
    [659, 784, 988, 1319].forEach((f, i) => tone(f, 0.25, 'triangle', 0.12, at + i * 0.09));
    tone(1319, 0.6, 'sine', 0.08, at + 0.36);
    return 0.9;
  },
  bawk(at) {
    tone(700, 0.08, 'square', 0.09, at, 420);
    tone(900, 0.12, 'square', 0.09, at + 0.1, 500);
    tone(1100, 0.22, 'sawtooth', 0.07, at + 0.24, 650);
    return 0.5;
  },
  boing(at) {
    tone(180, 0.5, 'triangle', 0.25, at, 520);
    return 0.5;
  },
  sadTrombone(at) {
    [
      [392, 0.3],
      [370, 0.3],
      [349, 0.3],
      [330, 0.9],
    ].forEach(([f, d], i) => tone(f, d, 'sawtooth', 0.06, at + i * 0.32, i === 3 ? f * 0.94 : undefined, 0.03));
    return 1.9;
  },
  fanfare(at) {
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i === 5 ? 0.5 : 0.16, 'triangle', 0.14, at + i * 0.13));
    return 1.1;
  },
  buzz(at) {
    tone(160, 0.35, 'sawtooth', 0.06, at, 110);
    return 0.4;
  },
};

/** Play several effects one after another (e.g. ['drumroll', 'cymbal']). */
export function playSfx(list: Sfx[] | undefined) {
  let at = 0;
  for (const name of list ?? []) at += library[name]?.(at) ?? 0;
}

export const sfx = {
  cluck() {
    tone(620, 0.07, 'square', 0.07, 0, 380);
    tone(820, 0.09, 'square', 0.07, 0.11, 420);
  },
  pop() {
    tone(420, 0.09, 'sine', 0.18, 0, 980);
  },
  tick() {
    tone(1300, 0.035, 'square', 0.035);
  },
  whoosh() {
    tone(180, 0.3, 'sawtooth', 0.04, 0, 900);
  },
  reveal() {
    tone(392, 0.12, 'triangle', 0.14);
    tone(523, 0.12, 'triangle', 0.14, 0.1);
    tone(659, 0.22, 'triangle', 0.14, 0.2);
  },
  fanfare() {
    library.fanfare(0);
  },
  buzz() {
    library.buzz(0);
  },
};

/** Buzz the phone (Android; iPhones ignore it). A number, or a pattern [buzz, pause, buzz...]. */
export function haptic(ms: number | number[] = 40) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* ignore */
  }
}
