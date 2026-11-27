// Reads the host's lines, prompts and answers aloud on the TV.
// Audio comes from the server's neural voice (Kokoro, or your recordings) for the current
// host, run through that host's "microphone" FX chain. Falls back to browser speech.
// Each line starts downloading the moment it's queued, so the next one is ready on time.

import { hostInfo, type HostId, type VoiceFx } from '../../shared/hosts.ts';
import { speakable } from '../../shared/speech.ts';
import { music } from './music.ts';
import { audioContext } from './sound.ts';

interface Item {
  text: string;
  audio: Promise<AudioBuffer | null>;
}

const PREFERRED = [/Google US English/i, /Natural/i, /Neural/i, /Samantha/i, /Aria|Jenny|Guy/i, /Google UK English/i];

function bestBrowserVoice(): SpeechSynthesisVoice | null {
  if (!('speechSynthesis' in window)) return null;
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en'));
  for (const re of PREFERRED) {
    const v = voices.find((x) => re.test(x.name));
    if (v) return v;
  }
  return voices.find((v) => v.lang === 'en-US') ?? voices[0] ?? null;
}

/** A plate-ish reverb impulse response, generated (no files). */
function impulse(ac: AudioContext, seconds = 1.6, decay = 3): AudioBuffer {
  const len = Math.floor(ac.sampleRate * seconds);
  const buf = ac.createBuffer(2, len, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

/** EQ -> compressor -> dry + reverb. Returns the input node to connect sources to. */
function buildChain(ac: AudioContext, fx: VoiceFx): AudioNode {
  const warmth = ac.createBiquadFilter();
  warmth.type = 'lowshelf';
  warmth.frequency.value = 160;
  warmth.gain.value = fx.warmth;

  const presence = ac.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = 3200;
  presence.Q.value = 0.9;
  presence.gain.value = fx.presence;

  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -12 - 18 * fx.compress;
  comp.ratio.value = 1 + 8 * fx.compress;
  comp.attack.value = 0.004;
  comp.release.value = 0.18;

  const makeup = ac.createGain();
  makeup.gain.value = 1.2 + 0.9 * fx.compress;

  const dry = ac.createGain();
  dry.gain.value = 1;
  const wet = ac.createGain();
  wet.gain.value = fx.reverb;
  const verb = ac.createConvolver();
  verb.buffer = impulse(ac);

  warmth.connect(presence).connect(comp).connect(makeup);
  makeup.connect(dry).connect(ac.destination);
  makeup.connect(verb).connect(wet).connect(ac.destination);
  return warmth;
}

class Narrator {
  enabled = true;
  /** The server's neural voice is loaded; otherwise use browser speech. */
  serverReady = false;
  private hostId: HostId = 'hype';
  private chain: AudioNode | null = null;
  private queue: Item[] = [];
  private playing = false;
  private generation = 0;
  private source: AudioBufferSourceNode | null = null;

  constructor() {
    if ('speechSynthesis' in window) speechSynthesis.getVoices(); // starts async voice loading
  }

  get host() {
    return this.hostId;
  }

  set host(id: HostId) {
    if (id === this.hostId) return;
    this.hostId = id;
    this.chain = null; // rebuild with the new host's FX
  }

  /** Speak. interrupt=true cuts off whatever is playing (new host lines do this). */
  say(text: string, interrupt = false) {
    if (!this.enabled) return;
    const line = speakable(text);
    if (!line) return;
    if (interrupt) this.stop();
    this.queue.push({ text: line, audio: this.fetchAudio(line) });
    if (!this.playing) void this.next();
  }

  stop() {
    this.queue = [];
    this.generation++;
    this.playing = false;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    try {
      this.source?.stop();
    } catch {
      /* already stopped */
    }
    this.source = null;
    music.duck(false);
  }

  /** Download + decode a line in this host's voice (null = use browser speech). */
  fetchAudio(text: string, host: HostId = this.hostId, extra = ''): Promise<AudioBuffer | null> {
    const ac = audioContext();
    if (!ac || !this.serverReady) return Promise.resolve(null);
    return fetch(`/tts?host=${host}&text=${encodeURIComponent(text)}${extra}`)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((buf) => (buf ? ac.decodeAudioData(buf) : null))
      .catch(() => null);
  }

  /** Play a decoded buffer through a host's FX chain. Used by the audition page too. */
  play(buffer: AudioBuffer, fx: VoiceFx = hostInfo(this.hostId).fx, chain?: AudioNode): Promise<void> {
    const ac = audioContext()!;
    const input = chain ?? (this.chain ??= buildChain(ac, hostInfo(this.hostId).fx));
    return new Promise((resolve) => {
      const src = ac.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = fx.rate;
      src.connect(input);
      src.onended = () => resolve();
      this.source = src;
      src.start();
    });
  }

  private async next() {
    const item = this.queue.shift();
    if (!item) {
      this.playing = false;
      music.duck(false);
      return;
    }
    this.playing = true;
    music.duck(true);
    const gen = this.generation;
    const buffer = await item.audio;
    if (gen !== this.generation) return; // interrupted while loading
    if (buffer) await this.play(buffer);
    else await this.playBrowser(item.text);
    if (gen !== this.generation) return;
    void this.next();
  }

  private playBrowser(text: string): Promise<void> {
    return new Promise((resolve) => {
      if (!('speechSynthesis' in window)) return resolve();
      const fx = hostInfo(this.hostId).fx;
      const u = new SpeechSynthesisUtterance(text);
      const voice = bestBrowserVoice();
      if (voice) u.voice = voice;
      u.pitch = Math.max(0.5, Math.min(2, fx.rate * 1.1));
      u.rate = 1.05;
      const done = () => {
        clearTimeout(safety);
        resolve();
      };
      u.onend = done;
      u.onerror = done;
      const safety = setTimeout(done, 4000 + text.length * 90); // some engines never fire onend
      speechSynthesis.speak(u);
    });
  }
}

export const narrator = new Narrator();
export { buildChain };
