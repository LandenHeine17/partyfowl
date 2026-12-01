import { useEffect, useRef, useState } from 'react';
import type { PlayerProps } from '../client.ts';
import { EndScreen, useInputBuzz, WaitScreen } from '../../client/shared/phone.tsx';
import { motion, useMotionMode } from '../../client/shared/motion.ts';
import { haptic } from '../../client/shared/sound.ts';
import { Chicken } from '../../client/shared/ui.tsx';
import type { Release } from '../../shared/gestures.ts';
import { PuttPractice } from './golf/Practice.tsx';
import { BatPractice } from './derby/Practice.tsx';
import { FishPractice } from './fishing/Practice.tsx';
import { Meter, releaseHint, useGripSwing } from './grip.tsx';
import { GolfPad } from './golf/Pad.tsx';
import { DerbyPad } from './derby/Pad.tsx';
import { FishPad } from './fishing/Pad.tsx';
import { BOWL, PIN_SPOTS } from './events/bowling.ts';
import { EVENT_INFO, EVENT_ORDER, type Action, type EventId, type PlayerView } from './types.ts';

export function BarnyardGamesPlayer({ view, me, send, input, onLive, room }: PlayerProps<PlayerView>) {
  const act = (a: Action) => send(a);
  useInputBuzz(view.screen, view.screen === 'bowl' || view.screen === 'howto');

  switch (view.screen) {
    case 'intro':
      return (
        <div className="bg-phone">
          <h1 className="pb-phone-title">BARNYARD GAMES</h1>
          <Safety />
          <MotionSetup joinUrl={room.joinUrl} />
          {view.vip ? <Picker onPick={(events) => act({ type: 'pick', events })} /> : <p className="muted">The VIP is picking the events...</p>}
        </div>
      );
    case 'howto':
      return <HowTo event={view.event} joinUrl={room.joinUrl} input={input} />;
    case 'bowl':
      return <BowlPad view={view} act={act} input={input} />;
    case 'golf':
      return <GolfPad view={view} act={act} input={input} />;
    case 'fish':
      return <FishPad view={view} act={act} input={input} onLive={onLive} />;
    case 'fishDone':
      return <WaitScreen color={me.color} title={`${view.total.toFixed(1)} lb`} subtitle="Lines in! Watch the TV." />;
    case 'derby':
      return <DerbyPad view={view} act={act} input={input} />;
    case 'derbyDone':
      return <WaitScreen color={me.color} title={`${view.total} ft`} subtitle="All your pitches are done! Watch the TV." />;
    case 'golfDone':
      return <WaitScreen color={me.color} title={`${view.total} strokes`} subtitle="All done! Watch the TV." />;
    case 'bowlDone':
      return (
        <WaitScreen color={me.color} title={`${view.total} pins`} subtitle="All done! Watch the others finish on the TV." />
      );
    case 'wait':
      return <WaitScreen color={me.color} title={view.title} subtitle={view.subtitle} />;
    case 'result':
      return (
        <div className="center">
          <Chicken color={me.color} size={120} className="bob" />
          <h1 className="fo-result good">{view.title}</h1>
          <p className="muted">{view.subtitle}</p>
        </div>
      );
    case 'end':
      return <EndScreen color={me.color} rank={view.rank} score={view.score} players={view.players} />;
  }
}

function Safety() {
  return (
    <div className="bg-safety">
      <b>🙌 Hold on tight!</b> Use the wrist strap if your case has one, and give yourself room to swing. Gentle swings work fine.
    </div>
  );
}

/** Turn motion on (iPhone needs a tap), or explain why we're on touch controls. */
function MotionSetup({ joinUrl }: { joinUrl: string }) {
  const { mode, reason } = useMotionMode();
  if (mode === 'motion') return <p className="bg-motion on">✅ Motion controls are on</p>;
  if (mode === 'ask')
    return (
      <button className="btn big" onClick={() => void motion.enable()}>
        Turn on motion controls
      </button>
    );
  if (mode === 'checking') return <p className="bg-motion">Checking motion sensors...</p>;
  const secure = joinUrl.startsWith('https://') ? joinUrl.replace(/^https:\/\//, '') : null;
  return (
    <p className="bg-motion">
      👆 Using touch controls.{' '}
      {reason === 'insecure' && secure
        ? `For motion controls, open ${secure} instead.`
        : reason === 'denied'
          ? 'Motion was not allowed. Reload the page to ask again.'
          : reason === 'insecure'
            ? 'Motion controls need the https address.'
            : ''}
    </p>
  );
}

function Picker({ onPick }: { onPick: (e: 'all' | EventId) => void }) {
  const ready = EVENT_ORDER.filter((e) => EVENT_INFO[e].ready);
  // This screen goes away once the server takes the pick. Until then, show it was sent and
  // re-send every few seconds in case the first one went into a connection that had died.
  const [sent, setSent] = useState<'all' | EventId | null>(null);
  useEffect(() => {
    if (!sent) return;
    const t = setInterval(() => onPick(sent), 4000);
    return () => clearInterval(t);
  }, [sent]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (e: 'all' | EventId) => {
    setSent(e);
    onPick(e);
  };
  if (sent) return <p className="bg-motion">Starting {sent === 'all' ? 'all events' : EVENT_INFO[sent].name}...</p>;
  return (
    <div className="bg-picker">
      <p>
        <b>You're the VIP.</b> What are we playing?
      </p>
      {ready.length > 1 && (
        <button className="btn big" onClick={() => pick('all')}>
          🏅 All events
        </button>
      )}
      {EVENT_ORDER.map((e) => (
        <button key={e} className="btn" disabled={!EVENT_INFO[e].ready} onClick={() => pick(e)}>
          {EVENT_INFO[e].emoji} {EVENT_INFO[e].name}
          {!EVENT_INFO[e].ready && <small> (coming soon)</small>}
        </button>
      ))}
    </div>
  );
}

function HowTo({ event, joinUrl, input }: { event: EventId; joinUrl: string; input: (d: unknown) => void }) {
  const info = EVENT_INFO[event];
  const { mode } = useMotionMode();
  return (
    <div className="bg-phone">
      <h1 className="pb-phone-title">
        {info.emoji} {info.name}
      </h1>
      <p className="phone-prompt">{mode === 'motion' ? info.how : info.touch}</p>
      <MotionSetup joinUrl={joinUrl} />
      {mode === 'motion' && (event === 'golf' ? <PuttPractice input={input} /> : event === 'derby' ? <BatPractice input={input} /> : event === 'fishing' ? <FishPractice input={input} /> : <Practice input={input} />)}
    </div>
  );
}

/** Try a swing before it counts, and see what the phone made of it. */
function Practice({ input }: { input: (d: unknown) => void }) {
  const [last, setLast] = useState<Release | null>(null);
  const [raw, setRaw] = useState(false);
  const [, tick] = useState(0);
  // The TV shows your bowler practicing too (standing where you lean).
  const grip = useGripSwing({
    enabled: true,
    onSwing: (g, arm) => input({ pos: Math.max(-1, Math.min(1, motion.lean / 25)), grip: g, arm }),
    onRelease: (r) => {
      setLast(r);
      haptic(r.ok ? 40 : [20, 40, 20]);
    },
  });
  useEffect(() => {
    if (!raw) return;
    const t = setInterval(() => tick((n) => n + 1), 100);
    return () => clearInterval(t);
  }, [raw]);
  const latest = motion.samples.at(-1);
  const ok = last?.ok ? last : null;
  return (
    <div className="bg-practice">
      <p className="muted">Practice swing (doesn't count):</p>
      <div className={`bg-grip-pad ${grip.gripping ? 'gripped' : ''}`} {...grip.handlers}>
        {grip.gripping ? 'Swing back… and let go!' : last && !last.ok ? releaseHint(last.reason) : 'Hold here to grip the ball'}
      </div>
      <Meter label="Power" value={ok?.speed ?? 0} />
      <Meter label="Curve" value={ok ? (ok.twist + 1) / 2 : 0.5} center />
      <Meter label="Aim" value={ok ? (ok.aim + 1) / 2 : 0.5} center />
      <label className="toggle small">
        <input type="checkbox" checked={raw} onChange={(e) => setRaw(e.target.checked)} />
        <span>Show sensor readings</span>
      </label>
      {raw && (
        <pre className="bg-raw">
          {latest
            ? `rot x ${latest.rx.toFixed(0)}  y ${latest.ry.toFixed(0)}  z ${latest.rz.toFixed(0)} °/s\nacc x ${latest.ax.toFixed(1)}  y ${latest.ay.toFixed(1)}  z ${latest.az.toFixed(1)}\nup x ${(latest.gx ?? 0).toFixed(1)}  y ${(latest.gy ?? 0).toFixed(1)}  z ${(latest.gz ?? 0).toFixed(1)}\nlean ${motion.lean.toFixed(0)}°  last ${ok ? `${ok.peak}°/s back ${ok.back}° twist ${ok.twist.toFixed(2)} aim ${ok.aim.toFixed(2)}` : last && !last.ok ? last.reason : '-'}`
            : 'no readings'}
        </pre>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------ bowling

/** Where the ball starts, from leaning the phone: ±25° covers the lane. */
const leanToPos = (deg: number) => Math.max(-1, Math.min(1, deg / 25));

function BowlPad({ view, act, input }: { view: Extract<PlayerView, { screen: 'bowl' }>; act: (a: Action) => void; input: (d: unknown) => void }) {
  const { mode } = useMotionMode();
  const [pos, setPos] = useState(0);

  // Show the TV where we're standing (a few times a second at most).
  const sentPos = useRef({ pos: NaN, at: 0, timer: 0 });
  useEffect(() => {
    const s = sentPos.current;
    if (view.busy || Math.abs(pos - s.pos) < 0.01) return;
    const send = () => {
      s.pos = pos;
      s.at = performance.now();
      s.timer = 0;
      input({ pos });
    };
    clearTimeout(s.timer);
    const wait = 80 - (performance.now() - s.at);
    if (wait <= 0) send();
    else s.timer = window.setTimeout(send, wait);
    return () => clearTimeout(s.timer);
  }, [pos, view.busy]); // eslint-disable-line react-hooks/exhaustive-deps
  const posRef = useRef(pos);
  posRef.current = pos;

  // Buzz on a strike or spare.
  useEffect(() => {
    if (view.label === 'STRIKE!') haptic([80, 60, 220]);
    else if (view.label === 'SPARE!') haptic(150);
  }, [view.revealId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Motion: lean to line up, hold to grip, swing, let go.
  const [hint, setHint] = useState<string | null>(null);
  const hintTimer = useRef(0);
  const grip = useGripSwing({
    enabled: mode === 'motion' && !view.busy,
    onSwing: (g, arm) => {
      clearTimeout(sentPos.current.timer); // a stand-only update mustn't arrive mid-swing
      input({ pos: posRef.current, grip: g, arm });
    },
    onRelease: (r) => {
      clearTimeout(hintTimer.current);
      if (!r.ok) {
        setHint(releaseHint(r.reason));
        hintTimer.current = window.setTimeout(() => setHint(null), 2200);
        haptic([20, 40, 20]);
        return;
      }
      setHint(null);
      haptic(40);
      act({ type: 'throw', pos: posRef.current, aim: r.aim * BOWL.maxAim, speed: r.speed, spin: r.twist * 0.8, motion: true });
    },
  });
  const gripping = useRef(false);
  gripping.current = grip.gripping;
  useEffect(() => () => clearTimeout(hintTimer.current), []);
  useEffect(() => {
    if (mode !== 'motion') return;
    // Where you stand follows the lean, but stays put while you're holding the ball.
    const t = setInterval(() => {
      if (!gripping.current) setPos(leanToPos(motion.lean));
    }, 50);
    return () => clearInterval(t);
  }, [mode]);

  // Touch: drag to position, flick up to roll.
  const lane = useRef<HTMLDivElement>(null);
  const path = useRef<{ x: number; y: number; t: number }[]>([]);
  const onDown = (e: React.PointerEvent) => {
    if (view.busy) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    path.current = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
  };
  const onMove = (e: React.PointerEvent) => {
    if (!path.current.length) return;
    path.current.push({ x: e.clientX, y: e.clientY, t: performance.now() });
    if (mode !== 'motion') {
      const box = lane.current!.getBoundingClientRect();
      const start = path.current[0];
      // Before flicking up, sliding sideways positions the ball.
      if (start.y - e.clientY < 30) setPos(Math.max(-1, Math.min(1, ((e.clientX - box.left) / box.width) * 2 - 1)));
    }
  };
  const onUp = () => {
    const p = path.current;
    path.current = [];
    if (p.length < 3 || view.busy) return;
    const first = p[0];
    const end = p[p.length - 1];
    const recent = p.filter((q) => q.t >= end.t - 120);
    const a = recent[0];
    const vy = (a.y - end.y) / Math.max(16, end.t - a.t); // px per ms, upward
    if (first.y - end.y < 60 || vy < 0.2) return; // not a flick up the lane
    const dx = end.x - first.x;
    const dy = first.y - end.y;
    // Curve: how far the middle of the swipe bowed out from a straight line.
    const mid = p[Math.floor(p.length / 2)];
    const straightX = first.x + dx * ((first.y - mid.y) / dy);
    const bow = (mid.x - straightX) / 60;
    act({
      type: 'throw',
      pos,
      aim: Math.max(-BOWL.maxAim, Math.min(BOWL.maxAim, Math.atan2(dx, dy) * 0.22)),
      speed: Math.max(0, Math.min(1, (vy - 0.3) / 2.2)),
      spin: Math.max(-1, Math.min(1, -bow)),
      motion: false,
    });
    haptic(40);
  };

  return (
    <div className="bg-bowl">
      <div className="bg-bowl-head">
        <span>
          Frame <b>{view.frame + 1}</b>/5 · Roll {view.roll + 1}
        </span>
        <span>
          <b>{view.total}</b> pins
        </span>
      </div>
      {view.busy && (view.label || view.last !== null) && <div className="bg-bowl-label">{view.label ?? `${view.last} down!`}</div>}
      <div
        className="bg-lane"
        ref={lane}
        {...(mode === 'motion'
          ? grip.handlers
          : { onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: () => (path.current = []) })}
      >
        <svg className="bg-pins" viewBox="-2 59.2 4 3.8">
          {PIN_SPOTS.map(([x, y], i) => (
            <circle key={i} cx={x} cy={2 * 60 + 2.6 - y} r={0.26} className={view.standing.includes(i) ? 'up' : 'down'} />
          ))}
        </svg>
        <div className={`bg-ball ${grip.gripping ? 'gripped' : ''}`} style={{ left: `${50 + pos * 40}%` }} />
        <p className={`bg-lane-hint ${hint ? 'warn' : ''}`}>
          {view.busy
            ? 'Rolling...'
            : mode !== 'motion'
              ? 'Slide to move · flick up to roll'
              : grip.gripping
                ? 'Swing back… and let go!'
                : (hint ?? 'Lean to line up · hold anywhere to grip')}
        </p>
      </div>
    </div>
  );
}
