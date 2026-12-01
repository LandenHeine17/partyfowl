// /voices: audition voices for each host personality and save the favorites.

import { useEffect, useRef, useState } from 'react';
import { MAX_EXAGGERATION, type HostInfo, type VoiceConfig, type VoiceEngine } from '../../shared/hosts.ts';
import { speakable } from '../../shared/speech.ts';
import { buildChain } from '../shared/narrator.ts';
import { audioContext, unlockAudio } from '../shared/sound.ts';
import { Logo } from '../shared/ui.tsx';

interface HostRow extends HostInfo {
  current: VoiceConfig;
}
interface VoicesInfo {
  ready: boolean;
  engines: VoiceEngine[];
  kokoroVoices: string[];
  hosts: HostRow[];
}

const VOICE_GROUPS: [string, string][] = [
  ['af_', 'American · female'],
  ['am_', 'American · male'],
  ['bf_', 'British · female'],
  ['bm_', 'British · male'],
];

/** Fetch one line with explicit voice settings; returns audio + how long the server took. */
async function synth(host: HostInfo, v: VoiceConfig, text: string): Promise<{ buffer: AudioBuffer; ms: number; source: string } | null> {
  const ac = audioContext();
  if (!ac) return null;
  const q = new URLSearchParams({ host: host.id, text: speakable(text), engine: v.engine, voice: v.voice, speed: String(v.speed) });
  if (v.exaggeration !== undefined) q.set('exaggeration', String(v.exaggeration));
  const res = await fetch(`/tts?${q}`);
  if (!res.ok) return null;
  const ms = Number(res.headers.get('X-Synth-Ms') ?? 0);
  const source = res.headers.get('X-Voice-Source') ?? '';
  return { buffer: await ac.decodeAudioData(await res.arrayBuffer()), ms, source };
}

/** Plays buffers through a host's FX chain, one at a time. stop() cuts it off. */
function usePlayer() {
  const current = useRef<AudioBufferSourceNode | null>(null);
  const token = useRef(0);
  const play = (buffer: AudioBuffer, host: HostInfo) =>
    new Promise<void>((resolve) => {
      const ac = audioContext()!;
      const src = ac.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = host.fx.rate;
      src.connect(buildChain(ac, host.fx));
      src.onended = () => resolve();
      current.current = src;
      src.start();
    });
  const stop = () => {
    token.current++;
    try {
      current.current?.stop();
    } catch {
      /* not playing */
    }
  };
  return { play, stop, token };
}

export function VoicesPage() {
  const [info, setInfo] = useState<VoicesInfo | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [custom, setCustom] = useState('');

  const load = () =>
    fetch('/api/voices')
      .then((r) => r.json())
      .then(setInfo)
      .catch(() => setInfo(null));
  useEffect(() => {
    void load();
    const t = setInterval(() => {
      // poll until the model has loaded
      if (!info?.ready) void load();
    }, 3000);
    return () => clearInterval(t);
  }, [info?.ready]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!unlocked) {
    return (
      <div className="tool-page center-page">
        <Logo />
        <h1>Voice Audition</h1>
        <p className="muted">Pick a voice for each host personality. Your choices are saved for game night.</p>
        <button
          className="btn big"
          onClick={() => {
            unlockAudio();
            setUnlocked(true);
          }}
        >
          🎧 Start (turns on sound)
        </button>
      </div>
    );
  }

  return (
    <div className="tool-page">
      <header className="tool-header">
        <Logo size="small" />
        <h1>Voice Audition</h1>
        <a className="btn small" href="/record">
          🎙️ Record your voice
        </a>
      </header>
      {!info && <p>Loading...</p>}
      {info && !info.ready && <p className="notice">The voice model is still loading (about 30 seconds after the server starts)...</p>}
      <label className="field custom-line">
        <span>Try your own line (optional). Otherwise each host plays its sample script.</span>
        <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="e.g. Give it up for Grandma!" />
      </label>
      <div className="voice-grid">
        {info?.hosts.map((h) => (
          <HostCard key={h.id} host={h} info={info} customLine={custom} onSaved={load} />
        ))}
      </div>
    </div>
  );
}

function HostCard({ host, info, customLine, onSaved }: { host: HostRow; info: VoicesInfo; customLine: string; onSaved: () => void }) {
  const [v, setV] = useState<VoiceConfig>(host.current);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const player = usePlayer();
  const dirty = JSON.stringify(v) !== JSON.stringify(host.current);

  useEffect(() => setV(host.current), [JSON.stringify(host.current)]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Play lines in order, fetching the next one while the current one plays. */
  const playLines = async (texts: string[], config: VoiceConfig = v, label?: (i: number) => string) => {
    player.stop();
    const my = player.token.current;
    setBusy(true);
    let next = synth(host, config, texts[0]);
    for (let i = 0; i < texts.length; i++) {
      const got = await next;
      if (player.token.current !== my) return;
      if (i + 1 < texts.length) next = synth(host, config, texts[i + 1]);
      if (!got) {
        setStatus('No audio. Is the voice model loaded?');
        break;
      }
      setStatus(`${label ? label(i) : `Line ${i + 1}/${texts.length}`} · ${got.source === 'cache' ? 'cached' : `made in ${got.ms} ms`}`);
      await player.play(got.buffer, host);
      if (player.token.current !== my) return;
    }
    setBusy(false);
  };

  const sample = () => playLines(customLine.trim() ? [customLine] : host.sample);

  /** Play the same line in every Kokoro voice, so you can hear the whole cast quickly. */
  const tour = async () => {
    const voices = info.kokoroVoices;
    player.stop();
    const my = player.token.current;
    setBusy(true);
    const line = customLine.trim() || host.sample[0];
    let next = synth(host, { ...v, engine: 'kokoro', voice: voices[0] }, line);
    for (let i = 0; i < voices.length; i++) {
      const got = await next;
      if (player.token.current !== my) return;
      if (i + 1 < voices.length) next = synth(host, { ...v, engine: 'kokoro', voice: voices[i + 1] }, line);
      if (!got) continue;
      setV((cur) => ({ ...cur, engine: 'kokoro', voice: voices[i] }));
      setStatus(`Tour: ${voices[i]} (${i + 1}/${voices.length}). Press Stop to keep this one`);
      await player.play(got.buffer, host);
    }
    setBusy(false);
  };

  const save = async () => {
    const res = await fetch(`/api/voices/${host.id}`, { method: 'POST', body: JSON.stringify(v) });
    setStatus(res.ok ? 'Saved ✓ This voice will be used in games.' : 'Could not save');
    onSaved();
  };

  const reset = async () => {
    await fetch(`/api/voices/${host.id}`, { method: 'DELETE' });
    setStatus('Back to the default voice');
    onSaved();
  };

  return (
    <section className="voice-card">
      <header>
        <span className="host-emoji">{host.emoji}</span>
        <div>
          <h2>{host.name}</h2>
          <p className="muted small">{host.blurb}</p>
        </div>
      </header>

      <div className="voice-controls">
        <label>
          <span>Engine</span>
          <select value={v.engine} onChange={(e) => setV({ ...v, engine: e.target.value as VoiceEngine })}>
            {info.engines.map((e) => (
              <option key={e} value={e}>
                {e === 'kokoro' ? 'Kokoro (neural, local)' : e === 'chatterbox' ? 'Chatterbox (expressive, GPU)' : 'Browser voice'}
              </option>
            ))}
          </select>
        </label>
        {v.engine === 'kokoro' && (
          <label>
            <span>Voice</span>
            <select value={v.voice} onChange={(e) => setV({ ...v, voice: e.target.value })}>
              {VOICE_GROUPS.map(([prefix, label]) => (
                <optgroup key={prefix} label={label}>
                  {info.kokoroVoices
                    .filter((x) => x.startsWith(prefix))
                    .map((x) => (
                      <option key={x} value={x}>
                        {x.slice(3)}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
        )}
        <label>
          <span>Speed {v.speed.toFixed(2)}×</span>
          <input type="range" min={0.7} max={1.4} step={0.02} value={v.speed} onChange={(e) => setV({ ...v, speed: Number(e.target.value) })} />
        </label>
        {v.engine === 'chatterbox' && (
          <label>
            <span>Exaggeration {(v.exaggeration ?? 0.5).toFixed(2)}</span>
            <input
              type="range"
              min={0.25}
              max={MAX_EXAGGERATION}
              step={0.05}
              value={v.exaggeration ?? 0.5}
              onChange={(e) => setV({ ...v, exaggeration: Number(e.target.value) })}
            />
          </label>
        )}
      </div>

      <div className="voice-actions">
        <button className="btn small" disabled={!info.ready} onClick={sample}>
          ▶ Sample
        </button>
        {v.engine === 'kokoro' && (
          <button className="btn small" disabled={!info.ready} onClick={tour}>
            🔁 Voice tour
          </button>
        )}
        {busy && (
          <button
            className="btn small danger"
            onClick={() => {
              player.stop();
              setBusy(false);
            }}
          >
            ■ Stop
          </button>
        )}
        <button className="btn small save" disabled={!dirty} onClick={save}>
          {dirty ? 'Save voice' : 'Saved'}
        </button>
        <button className="link" onClick={reset}>
          reset
        </button>
      </div>
      {status && <p className="voice-status">{status}</p>}
    </section>
  );
}
