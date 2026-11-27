// /record: record your own voice for a host's fixed lines (on the laptop: microphones
// only work on localhost or HTTPS). Space = record/stop, ↑/↓ = choose a line.

import { useEffect, useRef, useState } from 'react';
import { HOSTS, type HostId } from '../../shared/hosts.ts';
import { audioContext, unlockAudio } from '../shared/sound.ts';
import { Logo } from '../shared/ui.tsx';

interface Line {
  group: string;
  text: string;
  recorded: boolean;
}

const REFERENCE_SCRIPT =
  "Welcome to Party Fowl! I'm your host for tonight, and I have to say, you all look fantastic. " +
  "Grab your phones, join the coop, and get ready to laugh. We've got prompts, we've got lies, we've got a chicken with a party hat. " +
  "Oh! Now THAT is a clean sweep. Incredible. Give it up for the winner! And to everybody else... better luck next time.";

export function RecordPage() {
  const [host, setHost] = useState<HostId>('you');
  const [lines, setLines] = useState<Line[]>([]);
  const [hasReference, setHasReference] = useState(false);
  const [selected, setSelected] = useState(0);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [recording, setRecording] = useState<number | 'reference' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  const load = (h = host) =>
    fetch(`/api/lines?host=${h}`)
      .then((r) => r.json())
      .then((d) => {
        setLines(d.lines);
        setHasReference(d.hasReference);
      });
  useEffect(() => {
    void load(host);
  }, [host]); // eslint-disable-line react-hooks/exhaustive-deps

  const enableMic = async () => {
    unlockAudio();
    try {
      setStream(await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } }));
      setError(null);
    } catch {
      setError("Couldn't open the microphone. Allow mic access, and use this page on the laptop at http://localhost:3000/record.");
    }
  };

  const start = (target: number | 'reference') => {
    if (!stream || recording !== null) return;
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' });
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      const blob = new Blob(chunks, { type: 'audio/webm' });
      const q =
        target === 'reference'
          ? new URLSearchParams({ host, reference: '1' })
          : new URLSearchParams({ host, text: lines[target].text });
      const res = await fetch(`/api/recorded?${q}`, { method: 'POST', body: blob });
      if (!res.ok) setError('Saving failed');
      await load();
      if (target !== 'reference') {
        // jump to the next line that still needs recording
        const nextIdx = lines.findIndex((l, i) => i > target && !l.recorded);
        if (nextIdx >= 0) setSelected(nextIdx);
      }
    };
    rec.start();
    recorder.current = rec;
    setRecording(target);
  };

  const stop = () => {
    recorder.current?.stop();
    recorder.current = null;
    setRecording(null);
  };

  const play = async (text: string) => {
    const ac = audioContext();
    if (!ac) return;
    const res = await fetch(`/tts?${new URLSearchParams({ host, text })}`);
    if (!res.ok) return;
    const src = ac.createBufferSource();
    src.buffer = await ac.decodeAudioData(await res.arrayBuffer());
    src.connect(ac.destination);
    src.start();
  };

  const remove = async (text: string) => {
    await fetch(`/api/recorded?${new URLSearchParams({ host, text })}`, { method: 'DELETE' });
    await load();
  };

  // Keyboard: Space record/stop, arrows move, Enter plays.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'SELECT') return;
      if (e.key === ' ') {
        e.preventDefault();
        if (recording !== null) stop();
        else start(selected);
      } else if (e.key === 'ArrowDown') setSelected((i) => Math.min(lines.length - 1, i + 1));
      else if (e.key === 'ArrowUp') setSelected((i) => Math.max(0, i - 1));
      else if (e.key === 'Enter' && lines[selected]) void play(lines[selected].text);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    listRef.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selected]);

  const done = lines.filter((l) => l.recorded).length;
  let lastGroup = '';

  return (
    <div className="tool-page">
      <header className="tool-header">
        <Logo size="small" />
        <h1>Record Your Voice</h1>
        <a className="btn small" href="/voices">
          🎧 Voice audition
        </a>
      </header>

      <div className="record-top">
        <label className="field">
          <span>Recording lines for</span>
          <select value={host} onChange={(e) => setHost(e.target.value as HostId)}>
            {HOSTS.map((h) => (
              <option key={h.id} value={h.id}>
                {h.emoji} {h.name}
              </option>
            ))}
          </select>
        </label>
        <p className="muted">
          {done} of {lines.length} lines recorded. Lines with player names or answers are always spoken by the backup voice.
          {host === 'you' && ' To make "Your Voice" the host, pick it in the TV settings.'}
        </p>
        {!stream ? (
          <button className="btn" onClick={enableMic}>
            🎙️ Turn on microphone
          </button>
        ) : (
          <p className="notice">
            Mic on. <b>Space</b> starts and stops recording the highlighted line. <b>↑ ↓</b> choose a line. <b>Enter</b> plays it back. Ham it up!
          </p>
        )}
        {error && <p className="error">{error}</p>}
      </div>

      <section className="reference-box">
        <h3>Voice sample {hasReference && '✓'}</h3>
        <p className="muted small">
          Read this aloud (about 30 seconds). Later, the Chatterbox engine can use it to speak names and answers in your voice. Only record voices of
          people who agreed to it.
        </p>
        <blockquote>{REFERENCE_SCRIPT}</blockquote>
        <button
          className={`btn small ${recording === 'reference' ? 'danger' : ''}`}
          disabled={!stream || (recording !== null && recording !== 'reference')}
          onClick={() => (recording === 'reference' ? stop() : start('reference'))}
        >
          {recording === 'reference' ? '■ Stop' : hasReference ? '● Re-record sample' : '● Record sample'}
        </button>
      </section>

      <ol className="record-list" ref={listRef}>
        {lines.map((l, i) => {
          const header = l.group !== lastGroup ? l.group : null;
          lastGroup = l.group;
          return (
            <li key={l.text} className={`${i === selected ? 'selected' : ''} ${l.recorded ? 'done' : ''}`} onClick={() => setSelected(i)}>
              {header && <h4>{header}</h4>}
              <div className="record-row">
                <span className="record-text">{l.text}</span>
                <button
                  className={`btn small ${recording === i ? 'danger pulse' : ''}`}
                  disabled={!stream || (recording !== null && recording !== i)}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (recording === i) stop();
                    else start(i);
                  }}
                >
                  {recording === i ? '■ Stop' : l.recorded ? '● Redo' : '● Rec'}
                </button>
                <button className="btn small" onClick={() => play(l.text)} title="Play (your take, or the backup voice)">
                  ▶
                </button>
                {l.recorded && (
                  <button className="link" onClick={() => remove(l.text)}>
                    delete
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
