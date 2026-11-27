import { useRef, useState } from 'react';
import type { PlayerProps } from '../client.ts';
import type { Drawing } from '../../shared/drawing.ts';
import { DrawingView, DrawPad } from '../../client/shared/draw.tsx';
import { EndScreen, TextPrompt, useInputBuzz, WaitScreen } from '../../client/shared/phone.tsx';
import { haptic } from '../../client/shared/sound.ts';
import { AnswerTimer, useBeforeDeadline } from '../../client/shared/ui.tsx';
import type { Action, PlayerView } from './types.ts';

export function ScribbleRelayPlayer({ view, me, send, game }: PlayerProps<PlayerView>) {
  const act = (a: Action) => send(a);
  useInputBuzz(view.screen + ('key' in view ? view.key : ''), ['write', 'draw', 'describe'].includes(view.screen));

  switch (view.screen) {
    case 'wait':
      return <WaitScreen color={me.color} title={view.title} subtitle={view.subtitle} />;
    case 'write':
      return (
        <TextPrompt key={view.key} deadline={game.deadline} maxLength={80} multiline placeholder={view.suggestion} submitLabel="Pass it on" onSubmit={(text) => act({ type: 'text', text })}>
          <p className="phone-prompt">Write a silly sentence to draw</p>
          <p className="muted small">
            Stuck? Use the suggestion:{' '}
            <button className="link" type="button" onClick={() => act({ type: 'text', text: view.suggestion })}>
              “{view.suggestion}”
            </button>
          </p>
        </TextPrompt>
      );
    case 'draw':
      return <DrawStep key={view.key} prompt={view.prompt} deadline={game.deadline} onSubmit={(drawing) => act({ type: 'drawing', drawing })} />;
    case 'describe':
      return (
        <TextPrompt key={view.key} deadline={game.deadline} maxLength={80} multiline placeholder="It's obviously a..." submitLabel="Pass it on" onSubmit={(text) => act({ type: 'text', text })}>
          <p className="phone-prompt">What is this?</p>
          <DrawingView drawing={view.drawing} className="phone-drawing" />
        </TextPrompt>
      );
    case 'showcase':
      return (
        <div className="center">
          {view.mine ? (
            <>
              <h2>That's yours! 🙈</h2>
              <p className="muted">Look at the TV</p>
            </>
          ) : (
            <>
              <button
                className={`laugh-btn ${view.laughed ? 'done' : ''}`}
                disabled={!view.canLaugh || view.laughed}
                onClick={() => {
                  haptic(40);
                  act({ type: 'laugh' });
                }}
              >
                😂
              </button>
              <p className="muted">{view.laughed ? 'Laugh sent!' : view.canLaugh ? 'Tap if this one made you laugh' : 'Watch the TV'}</p>
            </>
          )}
        </div>
      );
    case 'end':
      return <EndScreen color={me.color} rank={view.rank} score={view.score} players={view.players} unit="laugh points" />;
  }
}

/** Drawing step: draw, then send. Whatever is drawn is sent automatically when time runs out. */
export function DrawStep({ prompt, deadline, onSubmit, children }: { prompt: string; deadline: number | null; onSubmit: (d: Drawing) => void; children?: React.ReactNode }) {
  const drawing = useRef<Drawing>({ strokes: [] });
  const [sent, setSent] = useState(false);
  const [count, setCount] = useState(0);
  const send = () => {
    if (sent) return;
    setSent(true);
    onSubmit(drawing.current);
  };
  useBeforeDeadline(deadline, () => drawing.current.strokes.length && send());
  return (
    <div className="draw-step">
      <AnswerTimer deadline={deadline} />
      <p className="phone-prompt draw-prompt">{prompt}</p>
      {children}
      <DrawPad
        disabled={sent}
        onChange={(d) => {
          drawing.current = d;
          setCount(d.strokes.length);
        }}
      />
      <button className="btn big" disabled={sent || count === 0} onClick={send}>
        {sent ? 'Sent!' : 'Done drawing'}
      </button>
    </div>
  );
}
