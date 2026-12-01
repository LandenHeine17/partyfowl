import { useEffect, useRef, useState } from 'react';
import { motion } from '../../../client/shared/motion.ts';
import { haptic } from '../../../client/shared/sound.ts';
import { detectYank, reelRate } from '../../../shared/gestures.ts';
import { Meter, releaseHint, useGripSwing } from '../grip.tsx';
import type { FishInput } from '../types.ts';

/** A good release always casts: a gentle swing is a short cast, not nothing. */
export const castPower = (speed: number) => Math.max(0.25, Math.min(1, 0.25 + 0.75 * speed));

/**
 * The rod pose we keep telling the server (and so the TV chicken). cast/yank are counters:
 * the TV plays each motion once when the number changes. Callers are already throttled.
 */
export function useRod(input: (d: unknown) => void) {
  const pose = useRef<Required<FishInput>>({ reel: 0, grip: false, arm: 0, cast: 0, yank: 0 });
  const inputRef = useRef(input);
  inputRef.current = input;
  const send = (patch: Partial<FishInput> = {}) => {
    Object.assign(pose.current, patch);
    inputRef.current({ ...pose.current });
  };
  return { pose, send };
}

/** Fishing practice (shown on the phone and mirrored on the TV): cast, yank, and reel. */
export function FishPractice({ input }: { input: (d: unknown) => void }) {
  const rod = useRod(input);
  const [cast, setCast] = useState<number | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [reel, setReel] = useState(0);
  const [yanked, setYanked] = useState(false);
  const timers = useRef<number[]>([]);
  const later = (f: () => void, ms: number) => timers.current.push(window.setTimeout(f, ms));

  const grip = useGripSwing({
    enabled: true,
    onSwing: (g, arm) => rod.send({ grip: g, arm }),
    onRelease: (r) => {
      if (!r.ok) {
        setHint(releaseHint(r.reason));
        haptic([20, 40, 20]);
        later(() => setHint(null), 2200);
        return;
      }
      setHint(null);
      setCast(castPower(r.speed));
      haptic(40);
      rod.send({ cast: rod.pose.current.cast + 1 });
    },
  });

  useEffect(() => {
    motion.clear();
    let yankAfter = performance.now();
    const t = setInterval(() => {
      const now = performance.now();
      const rate = reelRate(motion.samples, now);
      setReel(Math.min(1, rate / 3));
      // A sharp yank while not gripping (a cast swing isn't a yank) jerks the TV rod.
      if (!rod.pose.current.grip && now >= yankAfter && detectYank(motion.samples, yankAfter) !== null) {
        yankAfter = now + 800;
        setYanked(true);
        later(() => setYanked(false), 600);
        haptic(60);
        rod.send({ yank: rod.pose.current.yank + 1 });
      }
      // Only chatter at the server when the reel moved (or has just stopped).
      const r = Math.round(Math.min(10, rate) * 100) / 100;
      if (r !== rod.pose.current.reel && (r > 0 || rod.pose.current.reel > 0)) rod.send({ reel: r });
    }, 100);
    return () => {
      clearInterval(t);
      timers.current.forEach(clearTimeout);
      rod.send({ reel: 0, grip: false, arm: 0 });
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="bg-practice">
      <p className="muted">Practice (doesn't count). Watch your chicken on the TV!</p>
      <div className={`bg-grip-pad ${grip.gripping ? 'gripped' : ''}`} {...grip.handlers}>
        {grip.gripping ? '🎣 Swing back… let go!' : (hint ?? '👆 Hold here, swing, let go!')}
      </div>
      <Meter label="Cast" value={cast ?? 0} />
      <p className="muted">{yanked ? '📳 Nice yank!' : '📳 Yank the phone up'}</p>
      <Meter label="Reel" value={reel} />
    </div>
  );
}
