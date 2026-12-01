// Voice service: turns text into audio for a host.
// Order: a clip the user recorded for this exact line -> disk cache -> the host's engine -> Kokoro.

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { clampExaggeration, hostInfo, type HostId, type VoiceConfig } from '../../shared/hosts.ts';
import { speakable } from '../../shared/speech.ts';
import { KokoroEngine, kokoroModelDir, type Priority } from './kokoro.ts';

export interface Audio {
  data: Buffer;
  type: string;
  ms: number; // synthesis time (0 on cache hit)
  source: 'recorded' | 'cache' | 'kokoro' | 'chatterbox';
}

const MAX_TEXT = 500;
export const sha1 = (s: string) => createHash('sha1').update(s).digest('hex');

export class VoiceService {
  readonly kokoro: KokoroEngine;
  private inflight = new Map<string, Promise<Audio | null>>();
  /** Extra engines (Chatterbox) can register here later. */
  extraEngines: Partial<Record<string, (text: string, v: VoiceConfig, host: HostId, priority: Priority) => Promise<Buffer | null>>> = {};

  constructor(
    private root: string,
    private voiceFor: (host: HostId) => VoiceConfig,
  ) {
    this.kokoro = new KokoroEngine(kokoroModelDir(root));
  }

  get ready() {
    return this.kokoro.isReady;
  }

  private cacheFile(v: VoiceConfig, text: string) {
    // "-t2": Chatterbox audio made before ALL-CAPS words were lowercased (see unshout) is not reused.
    const variant = `${v.voice}-s${v.speed}${v.exaggeration !== undefined ? `-x${v.exaggeration}` : ''}${v.engine === 'chatterbox' ? '-t2' : ''}`;
    return path.join(this.root, 'voices', 'cache', v.engine, variant, `${sha1(text)}.wav`);
  }

  recordedDir(host: HostId) {
    return path.join(this.root, 'voices', 'recorded', host);
  }

  recordedFile(host: HostId, text: string) {
    return path.join(this.recordedDir(host), `${sha1(speakable(text))}.webm`);
  }

  /** Texts (speakable form) that have a recording for this host. */
  async recordedHashes(host: HostId): Promise<Set<string>> {
    try {
      return new Set((await readdir(this.recordedDir(host))).filter((f) => f.endsWith('.webm')).map((f) => f.slice(0, -5)));
    } catch {
      return new Set();
    }
  }

  async saveRecording(host: HostId, text: string, data: Buffer) {
    await mkdir(this.recordedDir(host), { recursive: true });
    await writeFile(this.recordedFile(host, text), data);
  }

  async deleteRecording(host: HostId, text: string) {
    await rm(this.recordedFile(host, text), { force: true });
  }

  /** A ~30s sample of someone's voice, used by Chatterbox to speak live lines in that voice. */
  referenceFile(host: HostId) {
    return path.join(this.recordedDir(host), 'reference.webm');
  }

  async saveReference(host: HostId, data: Buffer) {
    await mkdir(this.recordedDir(host), { recursive: true });
    await writeFile(this.referenceFile(host), data);
  }

  /**
   * Audio for `text` spoken by `host`. `override` lets the audition page try other voices.
   * Requests for the same line at the same time share one synthesis.
   */
  speak(host: HostId, rawText: string, priority: Priority = 'live', override?: Partial<VoiceConfig>): Promise<Audio | null> {
    const text = speakable(rawText).slice(0, MAX_TEXT);
    if (!text) return Promise.resolve(null);
    const v: VoiceConfig = { ...this.voiceFor(host), ...override };
    if (v.exaggeration !== undefined) v.exaggeration = clampExaggeration(v.exaggeration); // (also names the cache folder)
    const key = `${host}|${v.engine}|${v.voice}|${v.speed}|${v.exaggeration}|${text}`;
    const existing = this.inflight.get(key);
    if (existing) return existing;
    const job = this.produce(host, text, v, priority, !!override).finally(() => this.inflight.delete(key));
    this.inflight.set(key, job);
    return job;
  }

  /** Start synthesizing now so it's ready when the TV asks. */
  warm(host: HostId, text: string) {
    void this.speak(host, text, 'live');
  }

  /**
   * Quietly render lines into the cache at background priority (live lines always go first).
   * Resolves with how many were newly rendered.
   */
  async prerender(host: HostId, texts: string[], onProgress?: (done: number, total: number) => void): Promise<number> {
    let made = 0;
    let done = 0;
    await Promise.all(
      texts.map(async (t) => {
        const a = await this.speak(host, t, 'background');
        if (a && a.source !== 'cache' && a.source !== 'recorded') made++;
        onProgress?.(++done, texts.length);
      }),
    );
    return made;
  }

  private async produce(host: HostId, text: string, v: VoiceConfig, priority: Priority, isAudition: boolean): Promise<Audio | null> {
    // 1. The user's own recording of this exact line.
    if (!isAudition) {
      const rec = this.recordedFile(host, text);
      if (existsSync(rec)) return { data: await readFile(rec), type: 'audio/webm', ms: 0, source: 'recorded' };
    }

    // 2. Cache.
    const file = this.cacheFile(v, text);
    if (existsSync(file)) return { data: await readFile(file), type: 'audio/wav', ms: 0, source: 'cache' };

    // 3. Engine.
    const t = Date.now();
    let data: Buffer | null = null;
    let source: Audio['source'] = 'kokoro';
    const extra = this.extraEngines[v.engine];
    if (extra) {
      data = await extra(text, v, host, priority);
      source = v.engine as Audio['source'];
    }
    if (!data && v.engine !== 'browser') {
      const kv = v.engine === 'kokoro' ? v : hostInfo(host).voice; // fallback voice if another engine failed
      data = await this.kokoro.synth(text, kv.engine === 'kokoro' ? kv.voice : 'am_puck', kv.speed, priority);
      source = 'kokoro';
    }
    if (!data) return null;
    if (source === v.engine) {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, data);
    }
    return { data, type: 'audio/wav', ms: Date.now() - t, source };
  }
}
