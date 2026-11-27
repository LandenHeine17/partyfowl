import { useEffect, useRef, useState } from 'react';
import type { PlayerProps } from '../client.ts';
import { EndScreen, useInputBuzz, WaitScreen } from '../../client/shared/phone.tsx';
import { haptic } from '../../client/shared/sound.ts';
import { secondsLeft, useTick } from '../../client/shared/ui.tsx';
import type { Action, PlayerView } from './types.ts';

export function PhoneBrawlPlayer({ view, me, send, game }: PlayerProps<PlayerView>) {
  const act = (a: Action) => send(a);
  useInputBuzz(view.screen, ['countdown'].includes(view.screen));

  switch (view.screen) {
    case 'wait':
      return <WaitScreen color={me.color} title={view.title} subtitle={view.subtitle} />;
    case 'howto':
      return (
        <div className="center">
          <h1 className="pb-phone-title">{view.title}</h1>
          <p className="phone-prompt">{view.how}</p>
          {view.team && <p className={`pb-phone-team t${view.team}`}>You're on team {view.team === 'A' ? 'LEFT ⬅️' : 'RIGHT ➡️'}</p>}
        </div>
      );
    case 'countdown':
      return <PhoneCountdown deadline={game.deadline} />;
    case 'mash':
      return <MashPad view={view} onTaps={(n) => act({ type: 'taps', n })} />;
    case 'egg':
      return <EggPad balanced={view.balanced} onPos={(x, y) => act({ type: 'egg', x, y })} />;
    case 'peck':
      return <PeckPad view={view} onPeck={() => act({ type: 'peck' })} />;
    case 'result':
      return (
        <WaitScreen color={me.color} title="" subtitle={view.subtitle}>
          <h1 className="fw-result good">{view.title}</h1>
        </WaitScreen>
      );
    case 'end':
      return <EndScreen color={me.color} rank={view.rank} score={view.score} players={view.players} />;
  }
}

function PhoneCountdown({ deadline }: { deadline: number | null }) {
  useTick(100);
  return (
    <div className="center">
      <div className="pb-countdown phone">{secondsLeft(deadline) || 'GO!'}</div>
    </div>
  );
}

/** Counts taps locally and sends them in batches every 100 ms. Shakes count as taps where sensors work. */
function useTapBatcher(onTaps: (n: number) => void) {
  const pending = useRef(0);
  const cb = useRef(onTaps);
  cb.current = onTaps;
  useEffect(() => {
    const t = setInterval(() => {
      if (pending.current > 0) {
        cb.current(pending.current);
        pending.current = 0;
      }
    }, 100);
    // Bonus: shaking the phone also counts (only works on HTTPS; harmless otherwise).
    let lastShake = 0;
    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity;
      if (!a) return;
      const mag = Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0);
      if (mag > 22 && Date.now() - lastShake > 120) {
        lastShake = Date.now();
        pending.current++;
      }
    };
    window.addEventListener('devicemotion', onMotion);
    return () => {
      clearInterval(t);
      window.removeEventListener('devicemotion', onMotion);
    };
  }, []);
  return () => {
    pending.current++;
  };
}

function MashPad({ view, onTaps }: { view: Extract<PlayerView, { screen: 'mash' }>; onTaps: (n: number) => void }) {
  const tap = useTapBatcher(onTaps);
  const [count, setCount] = useState(0);
  if (view.done) return <WaitScreen color="#ffd60a" title="🏁 Finished!" subtitle="Wait for the others..." />;
  return (
    <div className="pb-mash-wrap">
      {view.mini === 'race' && (
        <div className="pb-progress">
          <span style={{ width: `${Math.min(1, view.progress) * 100}%` }} />
        </div>
      )}
      {view.team && <p className={`pb-phone-team t${view.team}`}>Team {view.team === 'A' ? 'LEFT ⬅️' : 'RIGHT ➡️'}</p>}
      <button
        className="pb-mash"
        onPointerDown={(e) => {
          e.preventDefault();
          tap();
          setCount((c) => c + 1);
          if (count % 4 === 0) haptic(8);
        }}
      >
        MASH!
        <small>{count}</small>
      </button>
    </div>
  );
}

/**
 * The egg drifts on its own (harder over time); dragging pushes it around.
 * Position is in circle units: inside the circle when x² + y² < 1.
 */
function EggPad({ balanced, onPos }: { balanced: number; onPos: (x: number, y: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const egg = useRef({ x: 0, y: 0, vx: 0, vy: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [, frame] = useState(0);
  const send = useRef(onPos);
  send.current = onPos;

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const t0 = last;
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const e = egg.current;
      const chaos = 1.2 + ((now - t0) / 1000) * 0.12; // gets harder
      e.vx += (Math.random() - 0.5) * chaos * dt * 8 + e.x * 0.6 * dt; // also drifts away from the center
      e.vy += (Math.random() - 0.5) * chaos * dt * 8 + e.y * 0.6 * dt;
      e.vx *= 0.985;
      e.vy *= 0.985;
      e.x = Math.max(-1.6, Math.min(1.6, e.x + e.vx * dt));
      e.y = Math.max(-1.6, Math.min(1.6, e.y + e.vy * dt));
      frame((n) => n + 1);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    const t = setInterval(() => send.current(+egg.current.x.toFixed(3), +egg.current.y.toFixed(3)), 100);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(t);
    };
  }, []);

  const unit = () => (box.current?.clientWidth ?? 300) / 3.2; // px per circle unit
  const e = egg.current;
  const inside = e.x * e.x + e.y * e.y < 1;
  return (
    <div className="pb-egg-wrap">
      <p className="muted">
        Balanced: <b>{balanced.toFixed(1)}s</b>. Drag to push the egg back!
      </p>
      <div
        ref={box}
        className={`pb-egg-pad ${inside ? 'in' : 'out'}`}
        onPointerDown={(ev) => {
          (ev.target as HTMLElement).setPointerCapture?.(ev.pointerId);
          drag.current = { x: ev.clientX, y: ev.clientY };
        }}
        onPointerMove={(ev) => {
          if (!drag.current) return;
          const u = unit();
          egg.current.x = Math.max(-1.6, Math.min(1.6, egg.current.x + (ev.clientX - drag.current.x) / u));
          egg.current.y = Math.max(-1.6, Math.min(1.6, egg.current.y + (ev.clientY - drag.current.y) / u));
          egg.current.vx *= 0.6;
          egg.current.vy *= 0.6;
          drag.current = { x: ev.clientX, y: ev.clientY };
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <div className="pb-egg-zone" />
        <span className="pb-egg big" style={{ left: `${50 + (e.x / 1.6) * 50}%`, top: `${50 + (e.y / 1.6) * 50}%` }}>
          🥚
        </span>
      </div>
    </div>
  );
}

function PeckPad({ view, onPeck }: { view: Extract<PlayerView, { screen: 'peck' }>; onPeck: () => void }) {
  const [tapped, setTapped] = useState(false);
  useEffect(() => setTapped(false), [view.round]);
  useEffect(() => {
    if (view.state === 'go') haptic(80);
  }, [view.state]);
  const label = view.early
    ? 'TOO EARLY! 🙈'
    : view.ms !== null
      ? `${view.ms} ms!`
      : view.state === 'wait'
        ? 'WAIT...'
        : view.state === 'go'
          ? 'PECK!'
          : 'Next round...';
  return (
    <button
      className={`pb-peck-pad ${view.early ? 'early' : view.state}`}
      onPointerDown={(e) => {
        e.preventDefault();
        if (tapped || view.state === 'done') return;
        setTapped(true);
        onPeck();
      }}
    >
      <span>{label}</span>
      <small>Round {view.round} of 3</small>
    </button>
  );
}
