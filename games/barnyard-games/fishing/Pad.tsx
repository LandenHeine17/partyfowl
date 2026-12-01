// Fishing on the phone. The screen always says what to do next:
//   cast:  motion = hold the screen, swing, let go (like bowling);  touch = swipe up (longer = farther)
//   bite:  motion = yank the phone up;        touch = tap
//   reel:  motion = circles with the phone;   touch = circles with your finger
// While fighting, the tension meter (and the buzzing) tells you when to ease off.

import { useEffect, useRef, useState } from 'react';
import type { OnLive } from '../../client.ts';
import { motion, useMotionMode } from '../../../client/shared/motion.ts';
import { haptic } from '../../../client/shared/sound.ts';
import { detectYank, reelRate } from '../../../shared/gestures.ts';
import { releaseHint, useGripSwing } from '../grip.tsx';
import { castPower, useRod } from './Practice.tsx';
import type { Action, FishingMeLive, FishingPhone } from '../types.ts';

export function FishPad({ view, act, input, onLive }: { view: Extract<FishingPhone, { screen: 'fish' }>; act: (a: Action) => void; input: (d: unknown) => void; onLive: OnLive }) {
  const { mode } = useMotionMode();
  const stage = view.stage;
  const [me, setMe] = useState<FishingMeLive['fishMe']>({ tension: 0, running: false, out: 0 });
  useEffect(() => onLive((d: FishingMeLive) => d?.fishMe && setMe(d.fishMe)), [onLive]);

  // Entering a stage: fresh motion samples (so a reel or a cast can't count twice), and a buzz on a bite.
  const stageSince = useRef(performance.now());
  useEffect(() => {
    stageSince.current = performance.now();
    motion.clear();
    if (stage === 'bite') haptic([140, 60, 140]);
    if (stage === 'result' && view.result?.kind === 'caught') haptic([60, 40, 200]);
    if (stage === 'result' && view.result?.kind === 'snapped') haptic(300);
  }, [stage]); // eslint-disable-line react-hooks/exhaustive-deps

  // What the TV chicken is doing: rod angle while gripping, and a bump per cast / yank.
  const rod = useRod(input);
  const [hint, setHint] = useState<string | null>(null);
  const hintTimer = useRef(0);
  useEffect(() => () => clearTimeout(hintTimer.current), []);
  const yank = () => rod.send({ yank: rod.pose.current.yank + 1 });

  // Motion cast: hold the screen to grip, swing, let go. Only while a cast is allowed.
  const grip = useGripSwing({
    enabled: mode === 'motion' && stage === 'idle' && !view.closing,
    onSwing: (g, arm) => rod.send({ grip: g, arm }),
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
      rod.send({ cast: rod.pose.current.cast + 1 });
      act({ type: 'cast', power: castPower(r.speed), motion: true });
    },
  });

  // Motion: yank to hook.
  const acted = useRef<string | null>(null);
  useEffect(() => {
    if (mode !== 'motion' || stage !== 'bite') return;
    const key = `${stage}:${stageSince.current}`;
    const t = setInterval(() => {
      if (acted.current === key) return;
      if (detectYank(motion.samples, stageSince.current) !== null) {
        acted.current = key;
        haptic(60);
        yank();
        act({ type: 'hook' });
      }
    }, 40);
    return () => clearInterval(t);
  }, [mode, stage]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reeling: circles (phone or finger), sent ~10 times a second while there's a line out.
  const circles = useRef<{ t: number; d: number }[]>([]);
  const lastAngle = useRef<number | null>(null);
  useEffect(() => {
    if (stage !== 'waiting' && stage !== 'fight') return;
    const t = setInterval(() => {
      const now = performance.now();
      let rate: number;
      if (mode === 'motion') rate = reelRate(motion.samples, now);
      else {
        circles.current = circles.current.filter((c) => c.t >= now - 800);
        rate = Math.abs(circles.current.reduce((s, c) => s + c.d, 0)) / (Math.PI * 2) / 0.8;
      }
      rod.send({ reel: Math.round(Math.min(10, rate) * 100) / 100 });
    }, 100);
    return () => {
      clearInterval(t);
      rod.send({ reel: 0 }); // the crank stops on the TV
    };
  }, [stage, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // A buzz that speeds up as the line gets tight.
  useEffect(() => {
    if (stage !== 'fight' || me.tension < 0.6) return;
    const t = setInterval(() => haptic(25), Math.max(120, 500 - me.tension * 400));
    return () => clearInterval(t);
  }, [stage, me.tension > 0.8, me.tension >= 0.6]); // eslint-disable-line react-hooks/exhaustive-deps

  // Touch pad: swipe up to cast, tap to hook, circles to reel.
  const pad = useRef<HTMLDivElement>(null);
  const swipe = useRef<{ id: number; y: number } | null>(null);
  const down = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (stage === 'bite') {
      haptic(60);
      yank();
      act({ type: 'hook' });
      return;
    }
    swipe.current = { id: e.pointerId, y: e.clientY };
    lastAngle.current = null;
  };
  const move = (e: React.PointerEvent) => {
    if (!swipe.current || e.pointerId !== swipe.current.id || !pad.current) return;
    if (stage !== 'waiting' && stage !== 'fight') return;
    const r = pad.current.getBoundingClientRect();
    const a = Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
    if (lastAngle.current !== null) {
      let d = a - lastAngle.current;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      circles.current.push({ t: performance.now(), d });
    }
    lastAngle.current = a;
  };
  const up = (e: React.PointerEvent) => {
    const s = swipe.current;
    if (!s || e.pointerId !== s.id) return;
    swipe.current = null;
    if (stage === 'idle' && !view.closing && pad.current) {
      const dy = s.y - e.clientY;
      if (dy > 40) {
        haptic(40);
        rod.send({ cast: rod.pose.current.cast + 1 });
        act({ type: 'cast', power: Math.min(1, dy / (pad.current.getBoundingClientRect().height * 0.75)), motion: false });
      }
    }
  };

  const touch = mode !== 'motion';
  const r = view.result;
  const said =
    stage === 'result' && r
      ? r.kind === 'caught'
        ? r.weight
          ? `🎣 ${r.name}! ${r.weight} lb`
          : `🥾 An old boot!`
        : r.kind === 'snapped'
          ? 'SNAP! The line broke'
          : 'It got away...'
      : null;
  const ease = stage === 'fight' && (me.tension > 0.75 || me.running);
  const prompt =
    stage === 'idle'
      ? (hint ?? (grip.gripping ? '🎣 Swing back, let go!' : touch ? '👆 Swipe up to cast!' : '👆 Hold, swing, let go!'))
      : stage === 'casting'
        ? '🎣 Splash!'
        : stage === 'waiting'
          ? `⏳ Wait for a bite…${view.result?.kind === 'missed' ? ' Too slow!' : ''}`
          : stage === 'bite'
            ? touch
              ? '📳 BITE! Tap now!'
              : '📳 BITE! Yank up!'
            : stage === 'fight'
              ? ease
                ? '🔴 Too tight! Stop!'
                : '🔄 Reel! Make circles'
              : (said ?? '');

  return (
    <div className="fs-pad">
      <div className="bg-bowl-head">
        <span>
          <b>{view.count}</b> fish
        </span>
        <span>
          <b>{view.total.toFixed(1)}</b> lb
        </span>
      </div>
      <p className={`fs-prompt ${stage}`}>{prompt}</p>
      {stage === 'fight' && (
        <div className="fs-tension">
          <div className={`fs-tension-bar ${me.tension > 0.8 ? 'red' : me.tension > 0.5 ? 'yellow' : ''}`} style={{ width: `${Math.round(Math.min(1, me.tension) * 100)}%` }} />
          <span>{ease ? 'It’s pulling! Ease off!' : 'Line tension'}</span>
        </div>
      )}
      <div
        className={`fs-zone ${stage} ${grip.gripping ? 'gripped' : ''}`}
        ref={pad}
        {...(stage === 'idle' && !touch ? grip.handlers : { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up })}
      >
        {stage === 'idle' && touch && <span>⬆ swipe up ⬆</span>}
        {stage === 'idle' && !touch && <span>{grip.gripping ? '🎣 swing… let go!' : '✋ hold here'}</span>}
        {stage === 'bite' && <span>{touch ? 'TAP!' : 'YANK!'}</span>}
        {stage === 'fight' && touch && <span>⟳ circles here ⟳</span>}
        {stage === 'waiting' && <span>🎣</span>}
        {stage === 'waiting' && <small>Reel in to cast again</small>}
      </div>
    </div>
  );
}
