import { useRef, useState } from 'react';
import type { PlayerProps } from '../client.ts';
import type { Drawing } from '../../shared/drawing.ts';
import { DrawPad } from '../../client/shared/draw.tsx';
import { EndScreen, useInputBuzz, WaitScreen } from '../../client/shared/phone.tsx';
import { haptic } from '../../client/shared/sound.ts';
import { AnswerTimer, useBeforeDeadline } from '../../client/shared/ui.tsx';
import type { Action, PlayerView } from './types.ts';

export function PitchMeetingPlayer({ view, me, send, game }: PlayerProps<PlayerView>) {
  const act = (a: Action) => send(a);
  useInputBuzz(view.screen + ('key' in view ? view.key : ''), view.screen === 'create' || view.screen === 'invest');

  switch (view.screen) {
    case 'wait':
      return <WaitScreen color={me.color} title={view.title} subtitle={view.subtitle} />;
    case 'create':
      return <CreateForm key={view.key} problem={view.problem} deadline={game.deadline} onSubmit={(p) => act({ type: 'pitch', ...p })} />;
    case 'invest':
      return <InvestForm key={view.key} view={view} deadline={game.deadline} onSubmit={(split) => act({ type: 'invest', split })} />;
    case 'result':
      return (
        <WaitScreen color={me.color} title="" subtitle={view.subtitle}>
          <h1 className={`fw-result ${view.title !== '$0' ? 'good' : ''}`}>{view.title}</h1>
        </WaitScreen>
      );
    case 'end':
      return <EndScreen color={me.color} rank={view.rank} score={view.score} players={view.players} unit="dollars" />;
  }
}

function CreateForm({ problem, deadline, onSubmit }: { problem: string; deadline: number | null; onSubmit: (p: { name: string; slogan: string; drawing: Drawing }) => void }) {
  const drawing = useRef<Drawing>({ strokes: [] });
  const [name, setName] = useState('');
  const [slogan, setSlogan] = useState('');
  const [strokes, setStrokes] = useState(0);
  const [sent, setSent] = useState(false);
  const send = () => {
    if (sent) return;
    setSent(true);
    onSubmit({ name, slogan, drawing: drawing.current });
  };
  // Time's up: send whatever they have.
  useBeforeDeadline(deadline, () => (strokes || name.trim() || slogan.trim()) && send());
  return (
    <div className="draw-step">
      <AnswerTimer deadline={deadline} />
      <p className="muted">The problem:</p>
      <p className="phone-prompt draw-prompt">{problem}</p>
      <DrawPad
        disabled={sent}
        onChange={(d) => {
          drawing.current = d;
          setStrokes(d.strokes.length);
        }}
      />
      <label className="field">
        <span>Invention name</span>
        <input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="The Sock-o-Matic 3000" />
      </label>
      <label className="field">
        <span>Slogan</span>
        <input value={slogan} maxLength={70} onChange={(e) => setSlogan(e.target.value)} placeholder="Never lose a sock again!" />
      </label>
      <button className="btn big" disabled={sent || !strokes || !name.trim()} onClick={send}>
        {sent ? 'Submitted!' : 'Submit invention'}
      </button>
    </div>
  );
}

function InvestForm({
  view,
  deadline,
  onSubmit,
}: {
  view: Extract<PlayerView, { screen: 'invest' }>;
  deadline: number | null;
  onSubmit: (split: Record<string, number>) => void;
}) {
  const [split, setSplit] = useState<Record<string, number>>({});
  const [sent, setSent] = useState(false);
  const spent = Object.values(split).reduce((a, b) => a + b, 0);
  const left = view.budget - spent;
  const change = (id: string, delta: number) => {
    haptic(15);
    setSplit((s) => {
      const next = Math.max(0, (s[id] ?? 0) + delta);
      if (delta > 0 && left < delta) return s;
      return { ...s, [id]: next };
    });
  };
  const send = () => {
    if (sent) return;
    setSent(true);
    onSubmit(split);
  };
  useBeforeDeadline(deadline, () => spent > 0 && send());
  return (
    <div className="co-vote">
      <AnswerTimer deadline={deadline} />
      <p className="phone-prompt">Invest your ${view.budget.toLocaleString()}</p>
      <p className={`pm-left ${left === 0 ? 'done' : ''}`}>${left.toLocaleString()} left</p>
      {view.pitches.map((p) => (
        <div key={p.id} className="pm-invest-row">
          <div className="pm-invest-info">
            <strong>{p.name}</strong>
            <small>
              “{p.slogan}” · {p.inventor}
            </small>
          </div>
          <div className="pm-invest-ctrl">
            <button className="btn small" disabled={!split[p.id]} onClick={() => change(p.id, -view.step)}>
              −
            </button>
            <span>${(split[p.id] ?? 0).toLocaleString()}</span>
            <button className="btn small" disabled={left < view.step} onClick={() => change(p.id, view.step)}>
              +
            </button>
          </div>
        </div>
      ))}
      <button className="btn big" disabled={sent || spent === 0} onClick={send}>
        {sent ? 'Locked in!' : left > 0 ? `Lock in (keep $${left.toLocaleString()})` : 'Lock in investments'}
      </button>
    </div>
  );
}
