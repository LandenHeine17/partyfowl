import { useEffect, useRef, useState } from 'react';
import type { OnLive, PlayerProps } from '../client.ts';
import { EndScreen, useInputBuzz, WaitScreen } from '../../client/shared/phone.tsx';
import { haptic } from '../../client/shared/sound.ts';
import { Chicken } from '../../client/shared/ui.tsx';
import { Pad } from '../../client/shared/pad.tsx';
import { POWER_INFO, POWERS, type PadLive, type PlayerView } from './types.ts';

export function FlockOffPlayer({ view, me, input, onLive }: PlayerProps<PlayerView>) {
  useInputBuzz(view.screen, view.screen === 'pad');

  switch (view.screen) {
    case 'wait':
      return <WaitScreen color={me.color} title={view.title} subtitle={view.subtitle} />;
    case 'howto':
      return (
        <div className="center fo-howto">
          <h1 className="pb-phone-title">FLOCK OFF</h1>
          <ul>
            <li>
              <b>Left thumb:</b> drag anywhere to move
            </li>
            <li>
              <b>DASH:</b> ram into someone
            </li>
            <li>
              <b>SHOVE:</b> tap to push, hold to charge
            </li>
          </ul>
          <p className="muted">Turn your phone sideways. Watch the TV, not your phone!</p>
        </div>
      );
    case 'pad':
      return <FlockPad key={view.round} go={view.go} color={me.color} name={me.name} input={input} onLive={onLive} />;
    case 'result':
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

const IDLE_LIVE: PadLive = { s: 0, r: 0, d: 1, c: 0, p: 0, h: 0 };

/** Flock Off's buttons and status strip on the shared controller. */
function FlockPad({ go, color, name, input, onLive }: { go: boolean; color: string; name: string; input: (d: unknown) => void; onLive: OnLive }) {
  const [live, setLive] = useState<PadLive>(IDLE_LIVE);
  // Button state from the server (ruffle, cooldowns, ghost). Buzz when we get hit.
  const hits = useRef(-1);
  useEffect(
    () =>
      onLive((d: PadLive) => {
        if (!d || typeof d.r !== 'number') return;
        if (hits.current >= 0 && d.h > hits.current) haptic(d.s === 0 ? 40 : 90);
        hits.current = d.h;
        setLive(d);
      }),
    [onLive],
  );

  const ghost = live.s === 2;
  const power = live.p ? POWER_INFO[POWERS[live.p - 1]] : null;
  const hot = Math.min(1, live.r / 150);
  const status = (
    <>
      <b>{name}</b>
      {ghost ? (
        <span>👻 You're a ghost. BOO the survivors!</span>
      ) : live.s === 1 ? (
        <span>Aaaaah!</span>
      ) : (
        <>
          <span className="fo-ruffle" style={{ color: `hsl(${48 - hot * 48} 100% ${92 - hot * 30}%)` }}>
            {live.r}%
          </span>
          {power && (
            <span className="rt-power">
              {power.icon} {power.name}
            </span>
          )}
          {!go && <span>Get ready...</span>}
        </>
      )}
    </>
  );
  return (
    <Pad
      color={color}
      input={input}
      status={status}
      theme={ghost ? 'ghost' : undefined}
      landscape="require"
      hold={ghost ? { label: 'BOO!', fill: live.d } : { label: 'SHOVE', hint: 'hold to charge', fill: live.c }}
      dash={{ label: ghost ? 'BOO!' : 'DASH', fill: live.d }}
    />
  );
}
