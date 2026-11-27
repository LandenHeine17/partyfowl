// Kokoro-82M neural TTS on the CPU (kokoro-js / ONNX), in a worker thread so the
// game server never freezes while it synthesizes. Jobs go to the worker one at a time
// so live lines can jump ahead of background pre-rendering.

import path from 'node:path';
import { Worker } from 'node:worker_threads';

export type Priority = 'live' | 'background';

interface Job {
  text: string;
  voice: string;
  speed: number;
  resolve: (wav: Buffer | null) => void;
}

export class KokoroEngine {
  private worker: Promise<Worker | null> | null = null;
  private ready = false;
  private live: Job[] = [];
  private background: Job[] = [];
  private busy = false;
  private nextId = 1;
  voices: string[] = [];

  constructor(private modelDir: string) {}

  get isReady() {
    return this.ready;
  }

  /** Start the worker and load the model (a few seconds once it's downloaded). */
  load(): Promise<Worker | null> {
    this.worker ??= new Promise((resolve) => {
      const t = Date.now();
      const w = new Worker(new URL('./kokoro-worker.mjs', import.meta.url), { workerData: { modelDir: this.modelDir } });
      w.once('message', (msg) => {
        if (msg.type === 'ready') {
          this.voices = msg.voices;
          this.ready = true;
          console.log(`[voice] Kokoro ready in ${((Date.now() - t) / 1000).toFixed(1)}s (${this.voices.length} voices)`);
          resolve(w);
        } else {
          console.error('[voice] Kokoro failed to load:', msg.error);
          resolve(null);
        }
      });
      w.once('error', (err) => {
        console.error('[voice] Kokoro worker crashed:', err);
        this.ready = false;
        resolve(null);
      });
    });
    return this.worker;
  }

  synth(text: string, voice: string, speed: number, priority: Priority): Promise<Buffer | null> {
    return new Promise((resolve) => {
      (priority === 'live' ? this.live : this.background).push({ text, voice, speed, resolve });
      void this.pump();
    });
  }

  private async pump() {
    if (this.busy) return;
    this.busy = true;
    try {
      const w = await this.load();
      let job: Job | undefined;
      while ((job = this.live.shift() ?? this.background.shift())) {
        if (!w) {
          job.resolve(null);
          continue;
        }
        const voice = this.voices.includes(job.voice) ? job.voice : 'am_puck';
        job.resolve(await this.run(w, job.text, voice, job.speed));
      }
    } finally {
      this.busy = false;
    }
  }

  private run(w: Worker, text: string, voice: string, speed: number): Promise<Buffer | null> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      const onMessage = (msg: { id?: number; wav?: ArrayBuffer; error?: string }) => {
        if (msg.id !== id) return;
        w.off('message', onMessage);
        if (msg.error) console.error('[voice] Kokoro error:', msg.error);
        resolve(msg.wav ? Buffer.from(msg.wav) : null);
      };
      w.on('message', onMessage);
      w.postMessage({ id, text, voice, speed });
    });
  }
}

export const kokoroModelDir = (root: string) => path.join(root, 'voices', 'models');
