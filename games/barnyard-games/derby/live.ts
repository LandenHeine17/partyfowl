// Live swing pose for the derby: turns the phone's rotation into a 0..1 "how far through the
// swing" value and streams it so the batter on the TV swings with you. Animation only: the
// scoring swing is detected separately in Pad.tsx.

import { useEffect, useRef } from 'react';
import { motion } from '../../../client/shared/motion.ts';
import { BAT, type Sample } from '../../../shared/gestures.ts';

const TICK = 55; // ms: ~18 updates a second
const SPINNING = BAT.start * 0.5; // deg/s: a gentle practice swing still shows
const HOLD = 350; // ms the bat stays round at the end as follow-through
const RETURN_RATE = 3; // per second back to ready

/** The pose after `dt` seconds: it sweeps forward while the phone spins, holds, then relaxes. */
export function stepPose(pose: { v: number; holdUntil: number }, spin: number, now: number, dt: number) {
  if (spin >= SPINNING) {
    const norm = Math.min(1, (spin - SPINNING) / (BAT.full - SPINNING));
    pose.v = Math.min(1, pose.v + dt * (4 + 6 * norm));
    pose.holdUntil = now + HOLD;
  } else if (now > pose.holdUntil) pose.v = Math.max(0, pose.v - dt * RETURN_RATE);
  return pose.v;
}

/** Fastest rotation in the last `ms` of samples. */
function recentSpin(samples: readonly Sample[], now: number, ms: number) {
  let w = 0;
  for (let i = samples.length - 1; i >= 0 && samples[i].t >= now - ms; i--) w = Math.max(w, Math.hypot(samples[i].rx, samples[i].ry, samples[i].rz));
  return w;
}

/** Streams the swing pose while `on`. Returns `kick()` for tap swings (touch mode has no sensors). */
export function useLiveSwing(input: (d: unknown) => void, on: boolean, viaMotion: boolean) {
  const kicked = useRef(0);
  useEffect(() => {
    if (!on) return;
    const pose = { v: 0, holdUntil: 0 };
    let sent = 0;
    let last = performance.now();
    const t = setInterval(() => {
      const now = performance.now();
      const dt = Math.min(0.2, (now - last) / 1000);
      last = now;
      let spin = viaMotion ? recentSpin(motion.samples, now, TICK * 1.5) : 0;
      if (now < kicked.current) spin = Math.max(spin, BAT.start); // a tap swings at a medium pace
      const v = Math.round(stepPose(pose, spin, now, dt) * 100) / 100;
      if (Math.abs(v - sent) >= 0.04 || (v === 0 && sent !== 0)) {
        sent = v;
        input({ swing: v });
      }
    }, TICK);
    return () => clearInterval(t);
  }, [on, viaMotion, input]);
  return () => {
    kicked.current = performance.now() + 160;
  };
}
