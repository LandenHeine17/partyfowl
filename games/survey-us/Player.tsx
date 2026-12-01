import type { PlayerProps } from '../client.ts';
import { EndScreen, RankPicker, useInputBuzz, WaitScreen } from '../../client/shared/phone.tsx';
import { PREDICT, RANK } from './rules.ts';
import type { Action, PlayerView } from './types.ts';

export function SurveyUsPlayer({ view, me, send, game }: PlayerProps<PlayerView>) {
  const act = (a: Action) => send(a);
  const asking = view.screen === 'survey' || view.screen === 'predict';
  useInputBuzz(asking ? view.key : view.screen, asking);

  switch (view.screen) {
    case 'wait':
      return <WaitScreen color={me.color} title={view.title} subtitle={view.subtitle} />;
    case 'survey':
      return (
        <RankPicker key={view.key} choices={view.choices} count={RANK} deadline={game.deadline} onLock={(picks) => act({ type: 'rank', picks })}>
          <p className="muted">
            Survey question {view.index} of {view.total}
          </p>
          <p className="phone-prompt">{view.question}</p>
          <p className="su-howto">Tap your top {RANK} in order</p>
        </RankPicker>
      );
    case 'predict':
      return (
        <RankPicker key={view.key} choices={view.choices} count={PREDICT} deadline={game.deadline} onLock={(picks) => act({ type: 'predict', picks })}>
          <p className="phone-prompt">{view.question}</p>
          <p className="su-howto">
            What did the <b>GROUP</b> rank #1, #2 and #3?
          </p>
        </RankPicker>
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
