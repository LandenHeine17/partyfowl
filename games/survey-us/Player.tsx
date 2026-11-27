import type { PlayerProps } from '../client.ts';
import { EndScreen, TextPrompt, useInputBuzz, WaitScreen } from '../../client/shared/phone.tsx';
import type { Action, PlayerView } from './types.ts';

export function SurveyUsPlayer({ view, me, send, game }: PlayerProps<PlayerView>) {
  const act = (a: Action) => send(a);
  useInputBuzz(view.screen === 'survey' ? view.key : view.screen === 'guess' ? `g${view.question}` : view.screen, view.screen === 'survey' || view.screen === 'guess');

  switch (view.screen) {
    case 'wait':
      return <WaitScreen color={me.color} title={view.title} subtitle={view.subtitle} />;
    case 'survey':
      return (
        <TextPrompt key={view.key} deadline={game.deadline} maxLength={40} placeholder="First thing that comes to mind" submitLabel="Next" onSubmit={(text) => act({ type: 'answer', text })}>
          <p className="muted">
            Survey question {view.index} of {view.total}
          </p>
          <p className="phone-prompt">{view.question}</p>
        </TextPrompt>
      );
    case 'guess':
      return (
        <div>
          {view.left > 0 ? (
            <TextPrompt key={view.key} deadline={game.deadline} maxLength={40} placeholder="What did people say?" submitLabel="Guess" onSubmit={(text) => act({ type: 'guess', text })}>
              <p className="phone-prompt">{view.question}</p>
              <p className="muted">{view.left} guess{view.left === 1 ? '' : 'es'} left. What did the group say?</p>
            </TextPrompt>
          ) : (
            <WaitScreen color={me.color} title="Out of guesses!" subtitle="Watch the board..." />
          )}
          <ul className="su-myguesses">
            {view.guesses.map((g) => (
              <li key={g.text} className={g.hit ? 'hit' : 'miss'}>
                {g.hit ? `✓ #${g.hit}` : '✗'} {g.text} {g.points ? <b>+{g.points}</b> : null}
              </li>
            ))}
          </ul>
        </div>
      );
    case 'result':
      return (
        <WaitScreen color={me.color} title="" subtitle={view.subtitle}>
          <h1 className={`fw-result ${view.title !== '+0' ? 'good' : ''}`}>{view.title}</h1>
        </WaitScreen>
      );
    case 'end':
      return <EndScreen color={me.color} rank={view.rank} score={view.score} players={view.players} />;
  }
}
