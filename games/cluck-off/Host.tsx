import { useEffect, useRef } from 'react';
import type { HostProps } from '../client.ts';
import { sfx } from '../../client/shared/sound.ts';
import { BigTimer, Chicken } from '../../client/shared/ui.tsx';
import { Podium, Scoreboard, Waiting } from '../../client/shared/scoreboard.tsx';
import type { Card, HostView, Who } from './types.ts';

export function CluckOffHost({ view, game }: HostProps<HostView>) {
  usePhaseSounds(view);

  switch (view.phase) {
    case 'intro':
      return <Intro loading={view.loadingPrompts} />;
    case 'answer':
      return (
        <Banner
          kicker={`Round ${view.round}${view.round === 2 ? ' · double points' : ''}`}
          title="Answer on your phone!"
          sub="Each of you has 2 prompts"
          waitingOn={view.waitingOn}
          deadline={game.deadline}
        />
      );
    case 'final-answer':
      return (
        <Banner
          kicker="The Final Flap"
          title={view.prompt ?? ''}
          sub="Everyone answers this one"
          waitingOn={view.waitingOn}
          deadline={game.deadline}
          prompt
        />
      );
    case 'vote':
    case 'reveal':
      return <Matchup view={view} />;
    case 'scores':
      return <Scoreboard rows={view.scores} kicker={`After round ${view.round}`} />;
    case 'final-vote':
    case 'final-reveal':
      return <FinalBoard view={view} />;
    case 'end':
      return <Podium rows={view.scores} />;
  }
}

function usePhaseSounds(view: HostView) {
  const key = `${view.phase}:${view.matchup?.index ?? ''}`;
  const prev = useRef('');
  useEffect(() => {
    if (prev.current === key) return;
    prev.current = key;
    if (view.phase === 'reveal' || view.phase === 'final-reveal') sfx.reveal();
    else if (view.phase === 'end') sfx.fanfare();
    else sfx.whoosh();
  }, [key, view.phase]);
}

function Intro({ loading }: { loading: boolean }) {
  return (
    <div className="co-intro">
      <h1 className="co-title">
        CLUCK <span>OFF</span>
      </h1>
      <ol className="co-rules">
        <li>
          <b>1.</b> You get prompts on your phone. Write something funny.
        </li>
        <li>
          <b>2.</b> Two players get each prompt, and their answers face off on the TV.
        </li>
        <li>
          <b>3.</b> Everyone else votes. Sweep the vote for a <em>FOWL PLAY</em> bonus!
        </li>
      </ol>
      {loading && <p className="pulse">Cooking up fresh prompts...</p>}
    </div>
  );
}

function Banner({
  kicker,
  title,
  sub,
  waitingOn,
  deadline,
  prompt,
}: {
  kicker: string;
  title: string;
  sub: string;
  waitingOn: Who[];
  deadline: number | null;
  prompt?: boolean;
}) {
  return (
    <div className="co-banner">
      <p className="kicker">{kicker}</p>
      <h1 className={prompt ? 'prompt' : ''}>{title}</h1>
      <p className="muted">{sub}</p>
      <BigTimer deadline={deadline} />
      <Waiting who={waitingOn} />
    </div>
  );
}


function Matchup({ view }: { view: HostView }) {
  const revealed = view.phase === 'reveal';
  const [a, b] = view.cards;
  return (
    <div className="co-matchup">
      {view.matchup && (
        <p className="kicker">
          Round {view.round} · Matchup {view.matchup.index} of {view.matchup.count}
        </p>
      )}
      <h1 className="prompt">{view.prompt}</h1>
      <div className="versus">
        {a && <AnswerCard card={a} revealed={revealed} side="left" />}
        <div className="vs">VS</div>
        {b && <AnswerCard card={b} revealed={revealed} side="right" />}
      </div>
      {!revealed && <Waiting who={view.waitingOn} />}
    </div>
  );
}

function AnswerCard({ card, revealed, side }: { card: Card; revealed: boolean; side?: 'left' | 'right' }) {
  return (
    <div
      className={`answer-card ${side ?? ''} ${card.blank ? 'blank' : ''} ${revealed && card.winner ? 'winner' : ''}`}
      style={revealed && card.author ? { ['--author' as string]: card.author.color } : undefined}
    >
      <p className="answer-text">{card.text}</p>
      {revealed && card.author && (
        <div className="answer-meta">
          <div className="author">
            <Chicken color={card.author.color} size={44} />
            <span>{card.author.name}</span>
          </div>
          <div className="votes">
            {(card.voters ?? []).map((v) => (
              <Chicken key={v.id} color={v.color} size={30} className="pop-in" />
            ))}
          </div>
          <div className="points">+{card.points ?? 0}</div>
          {card.sweep && <div className="sweep">FOWL PLAY!</div>}
        </div>
      )}
    </div>
  );
}


function FinalBoard({ view }: { view: HostView }) {
  const revealed = view.phase === 'final-reveal';
  return (
    <div className="co-final">
      <p className="kicker">The Final Flap {revealed ? '· results' : '· vote for up to 3'}</p>
      <h1 className="prompt">{view.prompt}</h1>
      <div className={`final-grid n${Math.min(view.cards.length, 8)}`}>
        {view.cards.map((c) => (
          <AnswerCard key={c.id} card={c} revealed={revealed} />
        ))}
      </div>
      {!revealed && <Waiting who={view.waitingOn} />}
    </div>
  );
}

