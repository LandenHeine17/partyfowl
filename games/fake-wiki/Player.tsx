import { useEffect, useState } from 'react';
import type { PlayerProps } from '../client.ts';
import { haptic } from '../../client/shared/sound.ts';
import { AnswerTimer, Chicken, useBeforeDeadline } from '../../client/shared/ui.tsx';
import type { Action, Article, PlayerView } from './types.ts';

export function FakeWikiPlayer({ view, me, send, game }: PlayerProps<PlayerView>) {
  const act = (a: Action) => send(a);
  const needsInput = view.screen === 'write' || view.screen === 'pick';
  const key = needsInput ? `${view.screen}:${view.article.text}` : view.screen;
  useEffect(() => {
    if (needsInput) haptic(60);
  }, [key, needsInput]);

  switch (view.screen) {
    case 'wait':
      return (
        <div className="center">
          <Chicken color={me.color} size={130} className="bob" />
          <h2>{view.title}</h2>
          {view.subtitle && <p className="muted">{view.subtitle}</p>}
        </div>
      );
    case 'write':
      return <LieForm key={view.article.text} view={view} deadline={game.deadline} onSubmit={(text) => act({ type: 'lie', text })} />;
    case 'pick':
      return (
        <div className="co-vote">
          <AnswerTimer deadline={game.deadline} />
          <MiniArticle article={view.article} />
          <p className="muted">Which one is the truth?</p>
          {view.options.map((o) => (
            <button
              key={o.id}
              className={`btn vote-btn ${view.choice === o.id ? 'chosen' : ''}`}
              onClick={() => {
                haptic(25);
                act({ type: 'pick', option: o.id });
              }}
            >
              {o.text}
            </button>
          ))}
          {view.choice && <p className="muted">Locked in. You can still change your mind.</p>}
        </div>
      );
    case 'result':
      return (
        <div className="center">
          <Chicken color={me.color} size={120} className="bob" />
          <h1 className={`fw-result ${view.good ? 'good' : ''}`}>{view.title}</h1>
          <p>{view.subtitle}</p>
        </div>
      );
    case 'end':
      return (
        <div className="center">
          <Chicken color={me.color} size={140} hat={view.rank === 1} className="bob" />
          <h1 className="rank">#{view.rank}</h1>
          <p>
            of {view.players} · {view.score.toLocaleString()} points
          </p>
          <p className="muted">{view.rank === 1 ? 'Master of lies! 🏆' : 'Your secrets are safe with us.'}</p>
        </div>
      );
  }
}

function MiniArticle({ article }: { article: Article }) {
  const [before, after] = article.text.split('___');
  return (
    <div className="fw-mini">
      <strong>{article.topic}</strong>
      <p>
        {before}
        {after !== undefined && <span className="fw-blank">?????</span>}
        {after}
      </p>
    </div>
  );
}

function LieForm({
  view,
  deadline,
  onSubmit,
}: {
  view: Extract<PlayerView, { screen: 'write' }>;
  deadline: number | null;
  onSubmit: (text: string) => void;
}) {
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  // The server bounced our lie for being true: let them try again.
  useEffect(() => {
    if (view.rejections) setSent(false);
  }, [view.rejections]);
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
      <MiniArticle article={view.article} />
      <label className="field">
        <span>Your lie</span>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={view.maxLength}
          placeholder="Something believable..."
          autoComplete="off"
          autoFocus
          enterKeyHint="send"
        />
      </label>
      {view.error && <p className="error">{view.error}</p>}
      <div className="answer-row">
        <span className="muted small">
          {text.length}/{view.maxLength}
        </span>
        <button className="btn" disabled={!text.trim() || sent}>
          {sent ? 'Sending...' : 'Submit lie'}
        </button>
      </div>
    </form>
  );
}
