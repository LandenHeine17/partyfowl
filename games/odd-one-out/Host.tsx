import type { HostProps } from '../client.ts';
import { Podium, Scoreboard } from '../../client/shared/scoreboard.tsx';
import { Intro, PlayerBadge, StageBanner } from '../../client/shared/stage.tsx';
import { Chicken } from '../../client/shared/ui.tsx';
import type { HostView } from './types.ts';

export function OddOneOutHost({ view, game }: HostProps<HostView>) {
  const kicker = `Round ${view.round} of ${view.totalRounds}`;
  switch (view.phase) {
    case 'intro':
      return (
        <Intro
          title={['ODD ONE', 'OUT']}
          accent="#b5179e"
          rules={[
            <>Everyone gets a secret word... except <em>one player</em> gets a different one. They don't know it!</>,
            <>Take turns giving one-word clues. Don't make it too obvious.</>,
            <>Vote out the odd one. If they're caught, they can still steal the win by guessing your word.</>,
          ]}
        />
      );
    case 'words':
      return <StageBanner kicker={kicker} title="Check your phone for your secret word 🤫" sub="Don't say it out loud!" />;
    case 'clue':
    case 'discuss':
    case 'vote':
      return (
        <div className="stage">
          <p className="kicker">
            {kicker} ·{' '}
            {view.phase === 'clue'
              ? `Clues, pass ${view.pass}`
              : view.phase === 'discuss'
                ? 'Discuss! Who is the odd one?'
                : 'Vote on your phone!'}
          </p>
          <ClueBoard view={view} />
          {view.phase !== 'clue' && <StageBanner waitingOn={view.waitingOn} />}
        </div>
      );
    case 'steal':
    case 'result':
      return (
        <div className="stage">
          <p className="kicker">{kicker}</p>
          {view.oddOne && (
            <div className="ooo-reveal">
              <PlayerBadge who={view.oddOne} size={150} hat={!view.caught || view.stealOk} />
              <div>
                <p className="ooo-label">was the odd one out!</p>
                <p className="ooo-words">
                  Their word: <b>{view.oddWord}</b>
                  {view.crewWord && (
                    <>
                      {' '}
                      · Everyone else: <b>{view.crewWord}</b>
                    </>
                  )}
                </p>
                <p className="ooo-outcome">
                  {!view.caught
                    ? `🏃 Got away! ${view.accused ? `(You accused ${view.accused.name})` : '(Tied vote)'}`
                    : view.phase === 'steal'
                      ? '🕵️ Caught! Now guessing your word to steal the win...'
                      : view.stealOk
                        ? `😱 Stole it! They guessed "${view.stealGuess}"`
                        : `🎉 Caught!${view.stealGuess ? ` They guessed "${view.stealGuess}"` : ''}`}
                </p>
              </div>
            </div>
          )}
          <div className="ooo-votes">
            {view.tally.map((t) => (
              <div key={t.who.id} className="ooo-vote">
                <PlayerBadge who={t.who} size={48} />
                <span>
                  {t.votes} vote{t.votes === 1 ? '' : 's'}
                </span>
              </div>
            ))}
          </div>
          {view.phase === 'steal' && <StageBanner deadline={game.deadline} />}
        </div>
      );
    case 'scores':
      return <Scoreboard rows={view.scores} kicker={`After round ${view.round}`} title="Top Detectives" />;
    case 'end':
      return <Podium rows={view.scores} title={['MASTER', 'DETECTIVE']} />;
  }
}

function ClueBoard({ view }: { view: HostView }) {
  return (
    <div className="ooo-board">
      {view.clueRows.map((row) => (
        <div key={row.who.id} className={`ooo-row ${view.current?.id === row.who.id ? 'active' : ''}`}>
          <div className="ooo-who">
            <Chicken color={row.who.color} size={44} className={view.current?.id === row.who.id ? 'bob' : ''} />
            <span>{row.who.name}</span>
          </div>
          <div className="ooo-clues">
            {row.clues.map((c, i) => (
              <span key={i} className="ooo-clue pop-in">
                {c}
              </span>
            ))}
            {view.current?.id === row.who.id && <span className="ooo-clue typing">…</span>}
          </div>
        </div>
      ))}
    </div>
  );
}
