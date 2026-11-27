// Procedural background music: a tiny step sequencer on WebAudio.
// No audio files, so it works offline. Each mood is a tempo, a chord loop and
// a drum/instrument pattern. Mood changes land on the next bar so they stay in time.

import type { Mood } from '../../shared/protocol.ts';
import { audioContext } from './sound.ts';

interface Track {
  bpm: number;
  /** One chord per bar: bass note (MIDI) + chord tones (MIDI). */
  bars: { bass: number; chord: number[] }[];
  kick: number[]; // 16th-note steps within a bar
  snare: number[];
  hat: number[];
  bass: number[];
  stabs: number[]; // short chord hits
  pad: boolean; // long soft chord each bar
  arp: boolean; // bouncy chord-tone arpeggio
  tick: boolean; // clock tick on every beat (thinking music)
}

const C_G_Am_F = [
  { bass: 36, chord: [60, 64, 67] },
  { bass: 43, chord: [59, 62, 67] },
  { bass: 45, chord: [60, 64, 69] },
  { bass: 41, chord: [60, 65, 69] },
];

const TRACKS: Record<Mood, Track> = {
  // Bouncy, sunny loop for the launcher and intros.
  lobby: {
    bpm: 108,
    bars: C_G_Am_F,
    kick: [0, 8],
    snare: [4, 12],
    hat: [2, 6, 10, 14],
    bass: [0, 3, 8, 11, 14],
    stabs: [2, 6, 10, 14],
    pad: false,
    arp: true,
    tick: false,
  },
  // Mellow jazzy sevenths with a clock tick while people type.
  think: {
    bpm: 92,
    bars: [
      { bass: 41, chord: [57, 60, 64, 65] }, // Fmaj7
      { bass: 40, chord: [55, 59, 62, 64] }, // Em7
      { bass: 38, chord: [53, 57, 60, 62] }, // Dm7
      { bass: 36, chord: [52, 55, 59, 60] }, // Cmaj7
    ],
    kick: [0, 10],
    snare: [],
    hat: [4, 12],
    bass: [0, 7, 10],
    stabs: [],
    pad: true,
    arp: false,
    tick: true,
  },
  // Minor key, driving four-on-the-floor for votes and reveals.
  tense: {
    bpm: 118,
    bars: [
      { bass: 45, chord: [57, 60, 64] }, // Am
      { bass: 41, chord: [57, 60, 65] }, // F
      { bass: 48, chord: [55, 60, 64] }, // C
      { bass: 43, chord: [55, 59, 62] }, // G
    ],
    kick: [0, 4, 8, 12],
    snare: [12],
    hat: [2, 6, 10, 14],
    bass: [0, 2, 4, 6, 8, 10, 12, 14],
    stabs: [],
    pad: true,
    arp: false,
    tick: false,
  },
  // Celebration: faster lobby with more drums.
  party: {
    bpm: 128,
    bars: C_G_Am_F,
    kick: [0, 4, 8, 12],
    snare: [4, 12, 15],
    hat: [0, 2, 4, 6, 8, 10, 12, 14],
    bass: [0, 3, 6, 8, 11, 14],
    stabs: [2, 6, 10, 14],
    pad: false,
    arp: true,
    tick: false,
  },
};

const ARP = [0, 1, 2, 1, 0, 2, 1, 2];
const MUSIC_VOLUME = 0.55;
const DUCKED = 0.3; // fraction of volume while the narrator talks

const freq = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

class MusicEngine {
  private out: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private current: Mood | null = null;
  private pending: Mood | null = null;
  private step = 0;
  private nextTime = 0;
  private timer: number | null = null;

  /** Switch moods. null fades to silence. Safe to call repeatedly with the same mood. */
  setMood(mood: Mood | null) {
    const ac = audioContext();
    if (!ac) return;
    this.ensureGraph(ac);
    if (mood === null) {
      this.pending = null;
      this.current = null;
      this.stop();
      return;
    }
    if (this.timer === null) {
      // Start fresh on a downbeat.
      this.current = mood;
      this.pending = mood;
      this.step = 0;
      this.nextTime = ac.currentTime + 0.08;
      this.out!.gain.cancelScheduledValues(ac.currentTime);
      this.out!.gain.setTargetAtTime(MUSIC_VOLUME, ac.currentTime, 0.3);
      this.timer = window.setInterval(() => this.schedule(), 25);
    } else {
      this.pending = mood; // applied at the next bar
    }
  }

  /** Lower the music while someone is speaking. */
  duck(on: boolean) {
    const ac = audioContext();
    if (!ac || !this.duckGain) return;
    this.duckGain.gain.setTargetAtTime(on ? DUCKED : 1, ac.currentTime, on ? 0.08 : 0.5);
  }

  private stop() {
    const ac = audioContext();
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    if (ac && this.out) this.out.gain.setTargetAtTime(0, ac.currentTime, 0.2);
  }

  private ensureGraph(ac: AudioContext) {
    if (this.out) return;
    this.duckGain = ac.createGain();
    this.out = ac.createGain();
    this.out.gain.value = 0;
    this.out.connect(this.duckGain).connect(ac.destination);
    // One second of white noise for drums.
    this.noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  private schedule() {
    const ac = audioContext();
    if (!ac || !this.current) return;
    while (this.nextTime < ac.currentTime + 0.15) {
      if (this.step % 16 === 0 && this.pending && this.pending !== this.current) {
        this.current = this.pending;
        this.step = 0;
      }
      this.playStep(TRACKS[this.current], this.step, this.nextTime);
      this.nextTime += 60 / TRACKS[this.current].bpm / 4;
      this.step++;
    }
  }

  private playStep(t: Track, step: number, at: number) {
    const s = step % 16;
    const bar = t.bars[Math.floor(step / 16) % t.bars.length];
    const sixteenth = 60 / t.bpm / 4;
    if (t.kick.includes(s)) this.kick(at);
    if (t.snare.includes(s)) this.snare(at);
    if (t.hat.includes(s)) this.hat(at, s % 4 === 2 ? 0.07 : 0.04);
    if (t.tick && s % 4 === 0) this.blip(2400, at, 0.025, 0.02);
    if (t.bass.includes(s)) this.note(freq(bar.bass), at, sixteenth * 1.6, 'triangle', 0.32, 900);
    if (t.stabs.includes(s)) for (const n of bar.chord) this.note(freq(n), at, sixteenth * 0.9, 'square', 0.025, 1800);
    if (t.pad && s === 0) for (const n of bar.chord) this.pad(freq(n), at, sixteenth * 16);
    if (t.arp && s % 2 === 0) {
      const n = bar.chord[ARP[(s / 2) % ARP.length] % bar.chord.length] + 12;
      this.note(freq(n), at, sixteenth * 0.8, 'square', 0.022, 2600);
    }
  }

  // ------------------------------------------------------------ instruments

  private env(at: number, peak: number, decay: number, attack = 0.005) {
    const ac = audioContext()!;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    g.connect(this.out!);
    return g;
  }

  private note(f: number, at: number, dur: number, type: OscillatorType, vol: number, cutoff: number) {
    const ac = audioContext()!;
    const osc = ac.createOscillator();
    const lp = ac.createBiquadFilter();
    osc.type = type;
    osc.frequency.value = f;
    lp.type = 'lowpass';
    lp.frequency.value = cutoff;
    osc.connect(lp).connect(this.env(at, vol, dur));
    osc.start(at);
    osc.stop(at + dur + 0.05);
  }

  private pad(f: number, at: number, dur: number) {
    const ac = audioContext()!;
    for (const detune of [-6, 6]) {
      const osc = ac.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f;
      osc.detune.value = detune;
      osc.connect(this.env(at, 0.035, dur * 0.95, dur * 0.25));
      osc.start(at);
      osc.stop(at + dur * 1.25);
    }
  }

  private kick(at: number) {
    const ac = audioContext()!;
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, at);
    osc.frequency.exponentialRampToValueAtTime(42, at + 0.12);
    osc.connect(this.env(at, 0.6, 0.16, 0.002));
    osc.start(at);
    osc.stop(at + 0.25);
  }

  private noiseHit(at: number, type: BiquadFilterType, cutoff: number, vol: number, decay: number) {
    const ac = audioContext()!;
    const src = ac.createBufferSource();
    const f = ac.createBiquadFilter();
    src.buffer = this.noise;
    f.type = type;
    f.frequency.value = cutoff;
    src.connect(f).connect(this.env(at, vol, decay, 0.001));
    src.start(at, Math.random() * 0.5);
    src.stop(at + decay + 0.05);
  }

  private snare(at: number) {
    this.noiseHit(at, 'bandpass', 1800, 0.28, 0.13);
    this.blip(190, at, 0.07, 0.12);
  }

  private hat(at: number, vol: number) {
    this.noiseHit(at, 'highpass', 7500, vol, 0.035);
  }

  private blip(f: number, at: number, dur: number, vol: number) {
    const ac = audioContext()!;
    const osc = ac.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = f;
    osc.connect(this.env(at, vol, dur, 0.002));
    osc.start(at);
    osc.stop(at + dur + 0.05);
  }
}

export const music = new MusicEngine();
