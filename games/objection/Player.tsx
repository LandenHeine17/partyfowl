import type { PlayerProps } from '../client.ts';
import { EndScreen, TextPrompt, useInputBuzz, WaitScreen } from '../../client/shared/phone.tsx';
import { haptic } from '../../client/shared/sound.ts';
import { AnswerTimer } from '../../client/shared/ui.tsx';
import type { Action, PlayerView, Side } from './types.ts';

const ROLE = {
  prosecution: { title: "You're the PROSECUTOR 👉", task: 'Write evidence that proves they did it.', placeholder: 'Exhibit A: ...' },
  defense: { title: "You're the DEFENSE ATTORNEY 🛡️", task: 'Write testimony that proves they are innocent.', placeholder: 'My client could not have...' },
  defendant: { title: "You're ON TRIAL 😱", task: 'Write your alibi. Convince the jury!', placeholder: 'I was actually...' },
} as const;

function RoleBadge({ role }: { role: Side }) {
  return <div className={`ob-role ${role}`}>{ROLE[role].title}</div>;
}

export function ObjectionPlayer({ view, me, send, game }: PlayerProps<PlayerView>) {
  const act = (a: Action) => send(a);
  useInputBuzz(view.screen + ('key' in view ? view.key : ''), ['role', 'write', 'verdict'].includes(view.screen));

  switch (view.screen) {
    case 'wait':
      return (
        <WaitScreen color={me.color} title={view.title} subtitle={view.subtitle}>
          {view.role && <RoleBadge role={view.role} />}
        </WaitScreen>
      );
    case 'role':
      return (
        <div className="center">
          <RoleBadge role={view.role} />
          <p className="phone-prompt">
            {view.role === 'defendant' ? 'You' : view.defendant} {view.role === 'defendant' ? 'are' : 'is'} charged with {view.crime}.
          </p>
          <p className="muted">{ROLE[view.role].task} Keep your role secret!</p>
        </div>
      );
    case 'write':
      return (
        <TextPrompt
          key={view.key}
          deadline={game.deadline}
          maxLength={100}
          multiline
          placeholder={ROLE[view.role].placeholder}
          submitLabel="Submit to the court"
          onSubmit={(text) => act({ type: 'statement', text })}
        >
          <RoleBadge role={view.role} />
          <p className="muted">
            {view.role === 'defendant' ? 'You are' : `${view.defendant} is`} charged with {view.crime}. {ROLE[view.role].task}
          </p>
        </TextPrompt>
      );
    case 'verdict':
      return (
        <div className="co-vote">
          <AnswerTimer deadline={game.deadline} />
          <p className="phone-prompt">
            Is {view.defendant} guilty of {view.crime}?
          </p>
          <div className="ob-verdict-btns">
            {(['guilty', 'innocent'] as const).map((v) => (
              <button
                key={v}
                className={`btn big ${v === 'guilty' ? 'danger' : ''} ${view.verdict === v ? 'chosen' : ''}`}
                onClick={() => {
                  haptic(30);
                  act({ type: 'verdict', verdict: v });
                }}
              >
                {v === 'guilty' ? '🔨 GUILTY' : '🕊️ NOT GUILTY'}
              </button>
            ))}
          </div>
          {view.statements.length > 0 && (
            <>
              <p className="muted">⭐ Best line?</p>
              {view.statements.map((s) => (
                <button key={s.id} className={`btn vote-btn ${view.best === s.id ? 'chosen' : ''}`} onClick={() => act({ type: 'best', id: s.id })}>
                  {s.label}
                </button>
              ))}
            </>
          )}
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
