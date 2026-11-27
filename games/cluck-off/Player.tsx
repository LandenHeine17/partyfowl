import { useEffect, useState } from 'react';
import type { PlayerProps } from '../client.ts';
import { haptic } from '../../client/shared/sound.ts';
import { AnswerTimer, Chicken, useBeforeDeadline } from '../../client/shared/ui.tsx';
import type { Action, PlayerView } from './types.ts';

export function CluckOffPlayer({ view, me, send, game }: PlayerProps<PlayerView>) {
  const act = (a: Action) => send(a);

  // Buzz when the phone needs input.
  const needsInput = view.screen !== 'wait' && view.screen !== 'end';
  const screenKey = view.screen === 'answer' || view.screen === 'vote' || view.screen === 'multivote' ? `${view.screen}:${view.prompt}` : view.screen;
  useEffect(() => {
    if (needsInput) haptic(60);
  }, [screenKey, needsInput]);

  switch (view.screen) {
    case 'wait':
      return (
        <div className="center">
          <Chicken color={me.color} size={130} className="bob" />
          <h2>{view.title}</h2>
          {view.subtitle && <p className="muted">{view.subtitle}</p>}
        </div>
      );
    case 'answer':
      return <AnswerForm key={view.prompt} view={view} deadline={game.deadline} onSubmit={(text) => act({ type: 'answer', text })} />;
    case 'vote':
      return (
        <div className="co-vote">
          <AnswerTimer deadline={game.deadline} />
          <p className="phone-prompt">{view.prompt}</p>
          <p className="muted">Which is funnier?</p>
          {view.options.map((o) => (
            <button
              key={o.id}
              className={`btn vote-btn ${view.choice === o.id ? 'chosen' : ''}`}
              onClick={() => {
                haptic(25);
                act({ type: 'vote', option: o.id });
              }}
            >
              {o.text}
            </button>
          ))}
          {view.choice && <p className="muted">Vote cast! You can still change it.</p>}
        </div>
      );
    case 'multivote':
      return <MultiVote key={view.prompt} view={view} deadline={game.deadline} onSubmit={(options) => act({ type: 'multivote', options })} />;
    case 'end':
      return (
        <div className="center">
          <Chicken color={me.color} size={140} hat={view.rank === 1} className="bob" />
          <h1 className="rank">#{view.rank}</h1>
          <p>
            of {view.players} · {view.score.toLocaleString()} points
          </p>
          <p className="muted">{view.rank === 1 ? 'TOP CHICKEN! 🏆' : view.rank === view.players ? 'Better luck next time, nugget.' : 'Not bad at all!'}</p>
        </div>
      );
  }
}

function AnswerForm({
  view,
  deadline,
  onSubmit,
}: {
  view: Extract<PlayerView, { screen: 'answer' }>;
  deadline: number | null;
  onSubmit: (text: string) => void;
}) {
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const send = () => {
    if (!text.trim() || sent) return;
    setSent(true);
    onSubmit(text);
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    send();
  };
  useBeforeDeadline(deadline, send); // time's up: send what they typed
  return (
    <form className="co-answer" onSubmit={submit}>
      <AnswerTimer deadline={deadline} />
      {view.total > 1 && (
        <p className="muted">
          Prompt {view.index} of {view.total}
        </p>
      )}
      <p className="phone-prompt">{view.prompt}</p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit(e);
        }}
        maxLength={view.maxLength}
        rows={3}
        placeholder="Type something funny..."
        autoFocus
        enterKeyHint="send"
      />
      <div className="answer-row">
        <span className="muted small">
          {text.length}/{view.maxLength}
        </span>
        <button className="btn" disabled={!text.trim() || sent}>
          {sent ? 'Sending...' : 'Send it'}
        </button>
      </div>
    </form>
  );
}

function MultiVote({
  view,
  deadline,
  onSubmit,
}: {
  view: Extract<PlayerView, { screen: 'multivote' }>;
  deadline: number | null;
  onSubmit: (ids: string[]) => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  useBeforeDeadline(deadline, () => {
    if (!view.locked && picked.length) onSubmit(picked); // time's up: lock in what they picked
  });
  if (view.locked) {
    return (
      <div className="center">
        <h2>Votes locked in!</h2>
        <p className="muted">Eyes on the TV.</p>
      </div>
    );
  }
  const toggle = (id: string) => {
    haptic(20);
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < view.max ? [...p, id] : p));
  };
  return (
    <div className="co-vote">
      <AnswerTimer deadline={deadline} />
      <p className="phone-prompt">{view.prompt}</p>
      <p className="muted">
        Pick up to {view.max} favorites ({picked.length}/{view.max})
      </p>
      {view.options.map((o) => (
        <button key={o.id} className={`btn vote-btn ${picked.includes(o.id) ? 'chosen' : ''}`} onClick={() => toggle(o.id)}>
          {o.text}
        </button>
      ))}
      <button className="btn big" disabled={picked.length === 0} onClick={() => onSubmit(picked)}>
        Lock in votes
      </button>
    </div>
  );
}
