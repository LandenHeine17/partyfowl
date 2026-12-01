// HTTP endpoints for the narrator voice, the /voices audition page and the /record page.
// Endpoints that change voices or recordings only accept requests from the laptop itself.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { clampExaggeration, HOSTS, type HostId, type VoiceConfig, type VoiceEngine } from '../shared/hosts.ts';
import { speakable } from '../shared/speech.ts';
import type { GameDefinition } from './sdk/types.ts';
import type { Store } from './store.ts';
import { sha1, type VoiceService } from './voice/index.ts';
import { fixedLines } from './voice/lines.ts';
import { sameOrigin, viaTunnel } from './net.ts';

const isHost = (id: unknown): id is HostId => HOSTS.some((h) => h.id === id);
const isLocal = (req: IncomingMessage) => !viaTunnel(req.headers) && /^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress ?? '');
const MAX_UPLOAD = 5 * 1024 * 1024;

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_UPLOAD) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export function isApiRequest(url: string | undefined) {
  return !!url && (url.startsWith('/tts?') || url.startsWith('/api/'));
}

export function apiHandler(opts: {
  voice: VoiceService;
  store: Store;
  games: GameDefinition[];
  engines: () => VoiceEngine[];
  onVoicesChanged: (host: HostId) => void;
}) {
  const { voice, store, games } = opts;

  return async (req: IncomingMessage, res: ServerResponse) => {
    if (!isApiRequest(req.url)) return;
    // Only the TV and the laptop tools use these. Visitors from the internet never need them,
    // and the narrator endpoint costs real CPU/GPU time per request.
    if (viaTunnel(req.headers)) return json(res, 403, { error: 'Not available over the internet' });
    if (!sameOrigin(req.headers)) return json(res, 403, { error: 'Wrong site' });
    const url = new URL(req.url!, 'http://x');
    const q = url.searchParams;
    try {
      // ---- narrator audio: GET /tts?host=hype&text=...  (+ optional engine/voice/speed/exaggeration for auditions)
      if (url.pathname === '/tts') {
        const host = isHost(q.get('host')) ? (q.get('host') as HostId) : 'hype';
        const override: Partial<VoiceConfig> = {};
        if (q.get('engine')) override.engine = q.get('engine') as VoiceEngine;
        if (q.get('voice')) override.voice = q.get('voice')!;
        if (q.get('speed')) override.speed = Number(q.get('speed'));
        if (q.get('exaggeration')) override.exaggeration = Number(q.get('exaggeration'));
        const audio = await voice.speak(host, q.get('text') ?? '', 'live', Object.keys(override).length ? override : undefined);
        if (!audio) return res.writeHead(503).end();
        res
          .writeHead(200, {
            'Content-Type': audio.type,
            'Cache-Control': 'no-store',
            'X-Synth-Ms': String(audio.ms),
            'X-Voice-Source': audio.source,
          })
          .end(audio.data);
        return;
      }

      // ---- audition page data
      if (url.pathname === '/api/voices' && req.method === 'GET') {
        return json(res, 200, {
          ready: voice.ready,
          engines: opts.engines(),
          kokoroVoices: voice.kokoro.voices,
          hosts: HOSTS.map((h) => ({ ...h, current: store.voice(h.id) })),
        });
      }

      const hostMatch = url.pathname.match(/^\/api\/voices\/(\w+)$/);
      if (hostMatch && isHost(hostMatch[1])) {
        if (!isLocal(req)) return json(res, 403, { error: 'Change voices from the laptop' });
        const host = hostMatch[1];
        if (req.method === 'POST') {
          const v = JSON.parse((await readBody(req)).toString()) as VoiceConfig;
          store.saveVoice(host, {
            engine: v.engine,
            voice: String(v.voice),
            speed: Math.min(1.6, Math.max(0.6, Number(v.speed) || 1)),
            ...(v.exaggeration !== undefined ? { exaggeration: clampExaggeration(Number(v.exaggeration)) } : {}),
          });
        } else if (req.method === 'DELETE') store.resetVoice(host);
        opts.onVoicesChanged(host);
        return json(res, 200, { ok: true, current: store.voice(host) });
      }

      // ---- recording page: the fixed lines for a host and which ones are recorded
      if (url.pathname === '/api/lines' && isHost(q.get('host'))) {
        const host = q.get('host') as HostId;
        const recorded = await voice.recordedHashes(host);
        const lines = fixedLines(host, games).map((l) => ({ ...l, recorded: recorded.has(sha1(speakable(l.text))) }));
        return json(res, 200, { host, lines, hasReference: recorded.has('reference') });
      }

      if (url.pathname === '/api/recorded' && isHost(q.get('host'))) {
        if (!isLocal(req)) return json(res, 403, { error: 'Record from the laptop' });
        const host = q.get('host') as HostId;
        const text = q.get('text') ?? '';
        if (req.method === 'POST') {
          const data = await readBody(req);
          if (q.get('reference') === '1') await voice.saveReference(host, data);
          else if (text) await voice.saveRecording(host, text, data);
          else return json(res, 400, { error: 'Missing text' });
          return json(res, 200, { ok: true });
        }
        if (req.method === 'DELETE' && text) {
          await voice.deleteRecording(host, text);
          return json(res, 200, { ok: true });
        }
      }

      json(res, 404, { error: 'Not found' });
    } catch (err) {
      console.error('[api]', err);
      if (!res.headersSent) json(res, 500, { error: 'Server error' });
    }
  };
}
