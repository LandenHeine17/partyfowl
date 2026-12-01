// Shared phone pieces for Barnyard Games: hold-to-grip swing-and-release (bowling, fishing
// casts) and the little meters.

import { useEffect, useRef, useState } from 'react';
import { motion } from '../../client/shared/motion.ts';
import { haptic } from '../../client/shared/sound.ts';
import { readRelease, SwingTracker, type Release } from '../../shared/gestures.ts';

/** What to tell someone whose release didn't count. */
export function releaseHint(reason: Extract<Release, { ok: false }>['reason']) {
  return reason === 'early' ? 'Let go on the way forward!' : 'Swing back, then forward, and let go';
}

/**
 * Hold-to-grip bowling: finger down grips the ball, the phone follows the swing, finger up
 * lets go. Nothing is thrown without letting go, so a backswing can't launch the ball.
 */
export function useGripSwing(opts: { enabled: boolean; onSwing?: (grip: boolean, arm: number) => void; onRelease: (r: Release) => void }) {
  const o = useRef(opts);
  o.current = opts;
  const [gripping, setGripping] = useState(false);
  const cur = useRef<{ id: number; t: number; timer: number } | null>(null);
  const stop = () => {
    if (cur.current) clearInterval(cur.current.timer);
    cur.current = null;
    setGripping(false);
    o.current.onSwing?.(false, 0);
  };
  // Leaving (event over, phone reconnecting) mid-grip: tell the TV the ball was put down.
  useEffect(
    () => () => {
      if (!cur.current) return;
      clearInterval(cur.current.timer);
      cur.current = null;
      o.current.onSwing?.(false, 0);
    },
    [],
  );
  // The page went to the background mid-grip (lock button, notification): drop it, no throw.
  useEffect(() => {
    const onHide = () => {
      if (document.hidden && cur.current) stop();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Turned off mid-grip (e.g. the event ended): drop it without throwing.
  useEffect(() => {
    if (!opts.enabled && cur.current) stop();
  }, [opts.enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  const onPointerDown = (e: React.PointerEvent) => {
    if (!o.current.enabled) return;
    // Still "gripping" from a touch whose lift we never heard about: start over with this one.
    if (cur.current) {
      if (e.pointerId === cur.current.id) return;
      stop();
    }
    e.currentTarget.setPointerCapture?.(e.pointerId);
    motion.clear();
    const tracker = new SwingTracker();
    let sent = 0;
    const timer = window.setInterval(() => {
      if (tracker.feed(motion.samples)) haptic(25); // top of the backswing
      const now = performance.now();
      if (now - sent >= 66) {
        sent = now;
        o.current.onSwing?.(true, Math.round(tracker.angle));
      }
    }, 33);
    cur.current = { id: e.pointerId, t: performance.now(), timer };
    setGripping(true);
    haptic(15);
    o.current.onSwing?.(true, 0);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const g = cur.current;
    if (!g || e.pointerId !== g.id) return;
    const r = readRelease(motion.samples, g.t, performance.now());
    stop();
    o.current.onRelease(r);
  };
  // The browser took the touch away (e.g. a system gesture): no throw.
  const onPointerCancel = (e: React.PointerEvent) => {
    if (!cur.current || e.pointerId !== cur.current.id) return;
    stop();
    o.current.onRelease({ ok: false, reason: 'tap' });
  };
  return { gripping, handlers: { onPointerDown, onPointerUp, onPointerCancel, onLostPointerCapture: onPointerCancel } };
}

export function Meter({ label, value, center = false }: { label: string; value: number; center?: boolean }) {
  return (
    <div className="bg-meter">
      <span>{label}</span>
      <div className={center ? 'center-bar' : ''}>
        <i style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%` }} />
      </div>
    </div>
  );
}
