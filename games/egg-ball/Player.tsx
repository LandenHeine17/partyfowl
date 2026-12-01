import { useEffect, useRef, useState } from 'react';
import type { OnLive, PlayerProps } from '../client.ts';
import { EndScreen, useInputBuzz, WaitScreen } from '../../client/shared/phone.tsx';
import { Pad } from '../../client/shared/pad.tsx';
import { haptic } from '../../client/shared/sound.ts';
import { Chicken } from '../../client/shared/ui.tsx';
import { POWER_INFO, POWERS, TEAMS, type PadLive, type PlayerView } from './types.ts';

export function EggBallPlayer({ view, me, input, onLive }: PlayerProps<PlayerView>) {
  useInputBuzz(view.screen, view.screen === 'pad' || view.screen === 'team');

  switch (view.screen) {
    case 'howto':
      return (
        <div className="center fo-howto">
          <h1 className="pb-phone-title">EGG BALL</h1>
          <ul>
            <li>
              <b>Left thumb:</b> drag anywhere to move
            </li>
            <li>
              <b>KICK:</b> tap to pass, hold for a big shot
            </li>
            <li>
              <b>DASH:</b> smack the egg, or knock someone off it
            </li>
          </ul>
          <p className="muted">Turn your phone sideways. Watch the TV, not your phone!</p>
        </div>
      );
    case 'wait':
      return <WaitScreen color={me.color} title={view.title} subtitle={view.subtitle} />;
    case 'team':
      return (
        <div className="center eb-phone-team" style={{ ['--team' as string]: view.color }}>
          <Chicken color={me.color} size={110} className="bob" />
          <p className="muted">You're on</p>
          <h1>{view.name}</h1>
          <p>
            Attack to the <b>{view.side === 'left' ? 'RIGHT ➡️' : '⬅️ LEFT'}</b>
          </p>
          {view.mates.length > 0 && <p className="muted">With {view.mates.join(', ')}</p>}
          {view.handicap && <p className="eb-handicap">Short-handed: you're faster, and your goal is smaller</p>}
        </div>
      );
    case 'pad':
      return <EggPad view={view} name={me.name} color={me.color} input={input} onLive={onLive} />;
    case 'goal':
      return (
        <div className="center">
          <Chicken color={me.color} size={120} hat={view.good} className="bob" />
          <h1 className={`fo-result ${view.good ? 'good' : ''}`}>{view.title}</h1>
          <p className="muted">{view.subtitle}</p>
        </div>
      );
    case 'end':
      return <EndScreen color={me.color} rank={view.rank} score={view.score} players={view.players} />;
  }
}

const IDLE: PadLive = { d: 1, c: 0, p: 0, h: 0, k: 0 };

function EggPad({
  view,
  name,
  color,
  input,
  onLive,
}: {
  view: Extract<PlayerView, { screen: 'pad' }>;
  name: string;
  color: string;
  input: (d: unknown) => void;
  onLive: OnLive;
}) {
  const [live, setLive] = useState<PadLive>(IDLE);
  const hits = useRef(-1);
  useEffect(
    () =>
      onLive((d: PadLive) => {
        if (!d || typeof d.d !== 'number') return;
        if (hits.current >= 0 && d.h > hits.current) haptic(50);
        hits.current = d.h;
        setLive(d);
      }),
    [onLive],
  );
  const power = live.p ? POWER_INFO[POWERS[live.p - 1]] : null;
  const status = (
    <>
      <b>{name}</b>
      <span className="eb-pad-score">
        <i style={{ background: TEAMS[0].color }} />
        {view.score[0]} – {view.score[1]}
        <i style={{ background: TEAMS[1].color }} />
      </span>
      {power && (
        <span className="rt-power">
          {power.icon} {power.name}
        </span>
      )}
      {!view.go && <span>{view.golden ? 'Golden goal!' : 'Get ready...'}</span>}
    </>
  );
  return (
    <div className="eb-pad-wrap" style={{ ['--team' as string]: view.color }}>
      <Pad
        color={color}
        input={input}
        status={status}
        theme={`eb ${live.k ? 'reach' : ''}`}
        landscape="require"
        hold={{ label: 'KICK', hint: 'hold to shoot', fill: live.c }}
        dash={{ label: 'DASH', fill: live.d }}
      />
    </div>
  );
}
