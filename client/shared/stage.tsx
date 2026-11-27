// TV building blocks shared by games.

import type { ReactNode } from 'react';
import type { Who } from '../../shared/protocol.ts';
import { Waiting } from './scoreboard.tsx';
import { BigTimer, Chicken } from './ui.tsx';

/** Kicker + big title + subtitle, with the countdown and who we're waiting on. */
export function StageBanner({
  kicker,
  title,
  big = false,
  sub,
  deadline,
  waitingOn = [],
  children,
}: {
  kicker?: string;
  title?: ReactNode;
  /** true: title is a big prompt/question; false: an instruction. */
  big?: boolean;
  sub?: ReactNode;
  deadline?: number | null;
  waitingOn?: Who[];
  children?: ReactNode;
}) {
  return (
    <div className="stage">
      {kicker && <p className="kicker">{kicker}</p>}
      {title && <h1 className={big ? 'prompt' : 'stage-title'}>{title}</h1>}
      {sub && <p className="muted stage-sub">{sub}</p>}
      {children}
      {deadline ? <BigTimer deadline={deadline} /> : null}
      <Waiting who={waitingOn} />
    </div>
  );
}

/** Game title + numbered rules, for intros. */
export function Intro({ title, accent, rules }: { title: [string, string]; accent?: string; rules: ReactNode[] }) {
  return (
    <div className="stage">
      <h1 className="game-intro-title" style={accent ? { ['--accent' as string]: accent } : undefined}>
        {title[0]} <span>{title[1]}</span>
      </h1>
      <ol className="co-rules">
        {rules.map((r, i) => (
          <li key={i}>
            <b>{i + 1}.</b> {r}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** A player's chicken with their name underneath. */
export function PlayerBadge({ who, size = 64, hat = false, dim = false }: { who: Who; size?: number; hat?: boolean; dim?: boolean }) {
  return (
    <div className={`player-badge ${dim ? 'dim' : ''}`}>
      <Chicken color={who.color} size={size} hat={hat} />
      <span>{who.name}</span>
    </div>
  );
}
