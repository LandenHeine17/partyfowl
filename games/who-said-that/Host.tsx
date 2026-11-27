import type { HostProps } from '../client.ts';
import { Podium, Scoreboard } from '../../client/shared/scoreboard.tsx';
import { Intro, PlayerBadge, StageBanner } from '../../client/shared/stage.tsx';
import { Chicken } from '../../client/shared/ui.tsx';
import type { HostView, Tally } from './types.ts';

export function WhoSaidThatHost({ view, game }: HostProps<HostView>) {
  const kicker = `${view.final ? 'Final round · double points' : `Round ${view.round} of ${view.totalRounds}`}`;
  switch (view.phase) {
    case 'intro':
      return (
        <Intro
          title={['WHO SAID', 'THAT?']}
          accent="#22d3ee"
          rules={[
            <>Vote for the friend who is <em>most likely</em> to do something. Agree with the crowd to score.</>,
            <>Answer personal questions secretly on your phone.</>,
            <>Guess <em>who said that</em>. Fool everyone with your answer for bonus points.</>,
          ]}
        />
      );
    case 'likely-vote':
      return <StageBanner kicker={kicker} title={<>Who's most likely to {view.prompt}?</>} big deadline={game.deadline} waitingOn={view.waitingOn} />;
    case 'likely-reveal':
      return (
        <div className="stage">
          <p className="kicker">Most likely to {view.prompt}</p>
          <div className="wst-winners">
            {view.winners.map((w) => (
              <PlayerBadge key={w.id} who={w} size={150} hat />
            ))}
          </div>
          <VoteBars tally={view.tally} />
        </div>
      );
    case 'said-write':
      return <StageBanner kicker={kicker} title={view.prompt} big sub="Answer secretly on your phone" deadline={game.deadline} waitingOn={view.waitingOn} />;
    case 'said-guess':
    case 'said-reveal':
      return (
        <div className="stage">
          <p className="kicker">
            {view.prompt} · {view.answerIndex} of {view.answerCount}
          </p>
          <div className={`wst-quote ${view.author ? 'revealed' : ''}`}>
            <p>“{view.answer}”</p>
            {view.author ? (
              <div className="wst-author">
                <span>— said</span>
                <PlayerBadge who={view.author} size={70} />
              </div>
            ) : (
              <p className="wst-who">Who said that?</p>
            )}
          </div>
          {view.phase === 'said-reveal' ? <VoteBars tally={view.guesses} correctId={view.author?.id} /> : <StageBanner deadline={game.deadline} waitingOn={view.waitingOn} />}
        </div>
      );
    case 'scores':
      return <Scoreboard rows={view.scores} kicker={`After round ${view.round}`} title="Best Friends Forever?" />;
    case 'end':
      return <Podium rows={view.scores} title={['BEST', 'FRIEND']} />;
  }
}

function VoteBars({ tally, correctId }: { tally: Tally[]; correctId?: string }) {
  if (!tally.length) return <p className="muted">Nobody voted!</p>;
  const max = Math.max(...tally.map((t) => t.votes));
  return (
    <div className="vote-bars">
      {tally.map((t) => (
        <div key={t.who.id} className={`vote-bar ${correctId && t.who.id === correctId ? 'correct' : ''}`}>
          <PlayerBadge who={t.who} size={44} />
          <div className="vote-bar-track">
            <span style={{ width: `${(t.votes / max) * 100}%`, background: t.who.color }} />
          </div>
          <div className="vote-bar-voters">
            {t.voters.map((v) => (
              <Chicken key={v.id} color={v.color} size={28} className="pop-in" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
