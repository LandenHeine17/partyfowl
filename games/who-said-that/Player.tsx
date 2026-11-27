import type { PlayerProps } from '../client.ts';
import { ChoiceList, EndScreen, TextPrompt, useInputBuzz, WaitScreen } from '../../client/shared/phone.tsx';
import type { Action, PlayerView } from './types.ts';

export function WhoSaidThatPlayer({ view, me, send, game }: PlayerProps<PlayerView>) {
  const act = (a: Action) => send(a);
  useInputBuzz(view.screen + ('key' in view ? view.key : ''), ['likely', 'write', 'guess'].includes(view.screen));

  switch (view.screen) {
    case 'wait':
      return <WaitScreen color={me.color} title={view.title} subtitle={view.subtitle} />;
    case 'likely':
      return (
        <ChoiceList
          deadline={game.deadline}
          options={view.options.map((o) => ({ id: o.id, label: o.name, color: o.color }))}
          choice={view.choice}
          onChoose={(id) => act({ type: 'vote', player: id })}
        >
          <p className="phone-prompt">Who's most likely to {view.prompt}?</p>
        </ChoiceList>
      );
    case 'write':
      return (
        <TextPrompt key={view.key} deadline={game.deadline} maxLength={70} placeholder="Be honest... ish" onSubmit={(text) => act({ type: 'answer', text })}>
          <p className="phone-prompt">{view.question}</p>
          <p className="muted small">Everyone will try to guess this was you.</p>
        </TextPrompt>
      );
    case 'guess':
      return (
        <ChoiceList
          key={view.key}
          deadline={game.deadline}
          hint="Who said that?"
          options={view.options.map((o) => ({ id: o.id, label: o.name, color: o.color }))}
          choice={view.choice}
          onChoose={(id) => act({ type: 'guess', player: id })}
        >
          <p className="phone-prompt">“{view.answer}”</p>
        </ChoiceList>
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
