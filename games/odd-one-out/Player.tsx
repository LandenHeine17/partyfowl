import type { PlayerProps } from '../client.ts';
import { ChoiceList, EndScreen, TextPrompt, useInputBuzz, WaitScreen } from '../../client/shared/phone.tsx';
import type { Action, PlayerView } from './types.ts';

function SecretWord({ word }: { word: string }) {
  return (
    <div className="ooo-secret">
      <span>Your secret word</span>
      <strong>{word}</strong>
    </div>
  );
}

export function OddOneOutPlayer({ view, me, send, game }: PlayerProps<PlayerView>) {
  const act = (a: Action) => send(a);
  useInputBuzz(view.screen + ('key' in view ? view.key : ''), ['word', 'clue', 'vote', 'steal'].includes(view.screen));

  switch (view.screen) {
    case 'wait':
      return (
        <WaitScreen color={me.color} title={view.title} subtitle={view.subtitle}>
          {view.word && <SecretWord word={view.word} />}
        </WaitScreen>
      );
    case 'word':
      return (
        <div className="center">
          <SecretWord word={view.word} />
          <p className="muted">Memorize it. Don't say it out loud! Don't show anyone!</p>
        </div>
      );
    case 'clue':
      return (
        <TextPrompt
          key={view.key}
          deadline={game.deadline}
          maxLength={24}
          label="Your one-word clue"
          placeholder="Something related..."
          error={view.error}
          rejections={view.rejections}
          submitLabel="Give clue"
          onSubmit={(text) => act({ type: 'clue', text })}
        >
          <SecretWord word={view.word} />
          <p className="phone-prompt">Your turn! (clue {view.pass} of 2)</p>
        </TextPrompt>
      );
    case 'vote':
      return (
        <ChoiceList
          deadline={game.deadline}
          hint="Who is the odd one out?"
          options={view.options.map((o) => ({ id: o.id, label: o.name, color: o.color }))}
          choice={view.choice}
          onChoose={(id) => act({ type: 'vote', player: id })}
        >
          <SecretWord word={view.word} />
        </ChoiceList>
      );
    case 'steal':
      return (
        <TextPrompt
          deadline={game.deadline}
          maxLength={40}
          label="Guess everyone else's word"
          placeholder="Their word was..."
          submitLabel="Steal it!"
          onSubmit={(text) => act({ type: 'steal', text })}
        >
          <p className="phone-prompt">You were the odd one out! 😱</p>
          <p className="muted">Your word was "{view.myWord}". Guess the crew's word to steal the win.</p>
        </TextPrompt>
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
