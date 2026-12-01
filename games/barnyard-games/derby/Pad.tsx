// Home run derby on the phone. Watch the TV; swing as the ball reaches you.
//   Motion: swing the phone like a bat (gently is fine: timing matters, not power).
//   Touch: tap the big BAT button.
// Timing is measured here against the server clock, so network lag doesn't matter.

import { useEffect, useRef, useState } from 'react';
import { serverNow } from '../../../client/shared/connection.ts';
import { motion, useMotionMode } from '../../../client/shared/motion.ts';
import { haptic } from '../../../client/shared/sound.ts';
import { detectBatSwing } from '../../../shared/gestures.ts';
import { useLiveSwing } from './live.ts';
import type { Action, DerbyPhone } from '../types.ts';

/** Swings are listened for from this long before the ball arrives... */
const LISTEN_FROM = 700;
/** ...until this long after. */
const LISTEN_TO = 350;
/** The TV puts its call up this long after contact (derby/Scene.tsx). */
const CALL_DELAY = 250;

export function DerbyPad({ view, act, input }: { view: Extract<DerbyPhone, { screen: 'derby' }>; act: (a: Action) => void; input: (d: unknown) => void }) {
  const { mode } = useMotionMode();
  const p = view.pitch;
  const live = !!p && !view.swung;
  const sent = useRef<number | null>(null); // the pitch we've already swung at
  const kick = useLiveSwing(input, true, mode === 'motion');
  const [hint, setHint] = useState<string | null>(null);

  const swing = (serverT: number, speed: number, viaMotion: boolean) => {
    if (!p || sent.current === p.id) return;
    sent.current = p.id;
    haptic(45);
    act({ type: 'swing', pitchId: p.id, error: Math.round(serverT - p.arriveAt), speed, motion: viaMotion });
  };

  // Motion: listen for a bat swing around the time the ball arrives.
  useEffect(() => {
    if (mode !== 'motion' || !live || !p) return;
    const t = setInterval(() => {
      // Sample times are this phone's clock; convert the window to it.
      const toLocal = (server: number) => performance.now() - (serverNow() - server);
      const s = detectBatSwing(motion.samples, toLocal(p.arriveAt - LISTEN_FROM), toLocal(p.arriveAt + LISTEN_TO));
      if (s) swing(serverNow() - (performance.now() - s.t), s.speed, true);
    }, 25);
    return () => clearInterval(t);
  }, [mode, live, p?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Touch (and a backup in motion mode): tap the button.
  const tap = () => {
    kick(); // the TV batter swings even if the tap is too early to count
    if (!live || !p) return;
    const now = serverNow();
    if (now < p.releaseAt - 200) {
      setHint('⏳ Wait for it!');
      setTimeout(() => setHint(null), 1200);
      return;
    }
    swing(now, 0.6, false);
  };

  // Show the call when the TV does (just after contact), not the instant the server scores it.
  const [, rerender] = useState(0);
  const pending = !!view.last && serverNow() < view.last.at + CALL_DELAY;
  useEffect(() => {
    if (!view.last || !pending) return;
    const t = setTimeout(() => rerender((n) => n + 1), view.last.at + CALL_DELAY - serverNow() + 10);
    return () => clearTimeout(t);
  }, [view.last?.at, pending]); // eslint-disable-line react-hooks/exhaustive-deps
  const [, tick] = useState(0);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => tick((n) => n + 1), 100);
    return () => clearInterval(t);
  }, [live]);
  const last = pending ? null : view.last;
  const counts = view.last?.result === 'homer' || view.last?.result === 'hit';
  const total = pending && counts ? view.total - view.last!.distance : view.total;
  const call = last
    ? last.result === 'homer'
      ? `🎉 HOME RUN! ${last.distance} ft`
      : last.result === 'hit'
        ? `👍 Base hit, ${last.distance} ft`
        : last.result === 'foul'
          ? '↩️ Foul ball'
          : last.timing === 'early'
            ? 'Too early! ⏪'
            : last.timing === 'late'
              ? 'Too late! ⏩'
              : '😬 Strike!'
    : null;
  // Big and simple: what to do right now.
  const now = serverNow();
  const swingNow = live && !!p && now >= p.arriveAt - 300 && now <= p.arriveAt + 250;
  const tip = swingNow ? '💥 SWING!' : '👀 Watch the pitcher…';

  return (
    <div className="dy-pad">
      <div className="bg-bowl-head">
        <span>
          Pitch <b>{Math.max(1, view.n)}</b>/{view.of}
        </span>
        <span>
          <b>{total}</b> ft
        </span>
      </div>
      {call ? (
        <p className={`dy-call ${last?.result}`}>{call}</p>
      ) : (
        <p className={`dy-tip ${swingNow ? 'go' : ''}`}>{tip}</p>
      )}
      <button className={`dy-bat ${live ? '' : 'idle'}`} onPointerDown={tap} disabled={!live}>
        {hint ?? '🏏 BAT'}
      </button>
    </div>
  );
}
