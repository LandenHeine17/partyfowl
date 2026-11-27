// Chatterbox (expressive TTS on the GPU) via a Python sidecar: voices/chatterbox_server.py
// running in voices/.venv. Started on first use; it exits by itself when idle.
// Chatterbox reads raw text, so ALL-CAPS words are lowercased first (see unshout).
// Voice identity comes from a reference clip: your recorded sample for the "you" host,
// otherwise a clip of the host's Kokoro voice, so Chatterbox adds energy to that voice.

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { hostInfo, type HostId, type VoiceConfig } from '../../shared/hosts.ts';
import type { VoiceService } from './index.ts';
import type { Priority } from './kokoro.ts';

interface Job {
  text: string;
  v: VoiceConfig;
  host: HostId;
  resolve: (wav: Buffer | null) => void;
}

const PORT = 5123;
const BASE = `http://127.0.0.1:${PORT}`;

export class Chatterbox {
  private proc: ChildProcess | null = null;
  private starting: Promise<boolean> | null = null;
  private python: string;
  // One request at a time (the GPU does one anyway), live lines before background pre-rendering.
  private live: Job[] = [];
  private background: Job[] = [];
  private busy = false;
  private script: string;

  constructor(
    private root: string,
    private voice: VoiceService,
  ) {
    this.python = path.join(root, 'voices', '.venv', 'bin', 'python');
    this.script = path.join(root, 'voices', 'chatterbox_server.py');
  }

  /** Installed? (npm run voices:chatterbox-setup). PARTYFOWL_NO_CHATTERBOX turns it off (Kokoro is used instead). */
  get installed() {
    return !process.env.PARTYFOWL_NO_CHATTERBOX && existsSync(this.python) && existsSync(this.script);
  }

  private async healthy(): Promise<boolean> {
    try {
      return (await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(1500) })).ok;
    } catch {
      return false;
    }
  }

  /** Make sure the sidecar is running (first start loads the model: ~30-60s, longer on first download). */
  private ensure(): Promise<boolean> {
    if (this.starting) return this.starting;
    this.starting = (async () => {
      if (await this.healthy()) return true;
      if (!this.installed) return false;
      console.log('[voice] starting Chatterbox sidecar...');
      const hfHome = path.join(this.root, 'voices', 'models', 'hf');
      // Once the model is downloaded, don't ask Hugging Face for updates on every start
      // (faster, works offline, and no "unauthenticated requests" warning).
      const downloaded = existsSync(path.join(hfHome, 'hub', 'models--ResembleAI--chatterbox', 'snapshots'));
      this.proc = spawn(this.python, [this.script], {
        cwd: this.root,
        env: {
          ...process.env,
          CHATTERBOX_PORT: String(PORT),
          HF_HOME: hfHome,
          ...(downloaded ? { HF_HUB_OFFLINE: '1' } : {}),
        },
        stdio: ['ignore', 'inherit', 'inherit'],
      });
      this.proc.on('exit', () => {
        this.proc = null;
        this.starting = null; // allow a restart on next use
      });
      for (let i = 0; i < 600; i++) {
        if (!this.proc) return false; // crashed
        if (await this.healthy()) return true;
        await new Promise((r) => setTimeout(r, 1000));
      }
      return false;
    })();
    return this.starting;
  }

  /** Reference clip (WAV) that sets whose voice Chatterbox speaks in. */
  private async reference(host: HostId): Promise<string | null> {
    // Your own recorded sample (webm) -> wav via ffmpeg.
    const mine = this.voice.referenceFile(host);
    if (existsSync(mine)) {
      const wav = mine.replace(/\.webm$/, '.wav');
      if (!existsSync(wav)) {
        await new Promise<void>((resolve) => {
          const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', mine, '-ac', '1', '-ar', '24000', wav]);
          ff.on('close', () => resolve());
          ff.on('error', () => resolve());
        });
      }
      if (existsSync(wav)) return wav;
    }
    // Otherwise: the host's Kokoro voice reading its sample script.
    const info = hostInfo(host);
    const kv = info.voice;
    const file = path.join(this.root, 'voices', 'cache', 'refs', `${host}-${kv.voice}.wav`);
    if (!existsSync(file)) {
      const audio = await this.voice.kokoro.synth(info.sample.join(' '), kv.voice, 1, 'live');
      if (!audio) return null;
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, audio);
    }
    return file;
  }

  synth(text: string, v: VoiceConfig, host: HostId, priority: Priority = 'live'): Promise<Buffer | null> {
    return new Promise((resolve) => {
      (priority === 'live' ? this.live : this.background).push({ text, v, host, resolve });
      void this.pump();
    });
  }

  private async pump() {
    if (this.busy) return;
    this.busy = true;
    try {
      let job: Job | undefined;
      while ((job = this.live.shift() ?? this.background.shift())) job.resolve(await this.run(job.text, job.v, job.host));
    } finally {
      this.busy = false;
    }
  }

  private async run(rawText: string, v: VoiceConfig, host: HostId): Promise<Buffer | null> {
    const text = unshout(rawText);
    if (!(await this.ensure())) return null;
    try {
      const ref = await this.reference(host);
      const res = await fetch(`${BASE}/synth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, ref, exaggeration: v.exaggeration ?? 0.6, cfg: 0.4 }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) return null;
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      console.error('[voice] Chatterbox error:', (err as Error).message);
      return null;
    }
  }

  /** Start the sidecar ahead of time (e.g. at boot when a host uses Chatterbox). */
  preload() {
    if (this.installed) void this.ensure();
  }

  stop() {
    this.proc?.kill();
  }
}

/** Real abbreviations, which should still be read letter by letter. */
const ACRONYMS = new Set(['TV', 'DJ', 'AI', 'OK', 'FM', 'AM', 'PM', 'USA', 'UK', 'CEO', 'ID', 'DNA', 'UFO', 'LOL', 'GPS']);

/**
 * Chatterbox reads text directly (no dictionary step), and ALL-CAPS words like "CLUCK" or player
 * names like "NUGGET" sometimes come out spelled ("C... luck"). Lowercase shouted words; the
 * exclamation marks and the exaggeration setting still carry the energy.
 */
export function unshout(text: string): string {
  return text.replace(/\b[A-Z][A-Z']+\b/g, (w) => (ACRONYMS.has(w) ? w : w.toLowerCase()));
}
