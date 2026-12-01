import { useEffect, useState } from 'react';
import { motion } from '../../../client/shared/motion.ts';
import { haptic } from '../../../client/shared/sound.ts';
import { detectBatSwing } from '../../../shared/gestures.ts';
import { Meter } from '../grip.tsx';
import { useLiveSwing } from './live.ts';

/** Derby practice: swing like a bat and see how it registered. */
export function BatPractice({ input }: { input: (d: unknown) => void }) {
  const [last, setLast] = useState<number | null>(null);
  useLiveSwing(input, true, true); // the TV batter swings with you
  useEffect(() => {
    motion.clear();
    let after = performance.now();
    const t = setInterval(() => {
      const s = detectBatSwing(motion.samples, after, performance.now());
      if (s) {
        after = performance.now() + 300;
        setLast(s.speed);
        haptic(40);
      }
    }, 40);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="bg-practice">
      <p className="muted">Practice swing (doesn't count). Gentle is fine: in the game, timing matters most.</p>
      <div className={`gf-swing ${last !== null ? 'ready' : ''}`}>{last === null ? 'Swing your phone like a bat' : 'Swing! ✓ That counts'}</div>
      <Meter label="Speed" value={last ?? 0} />
    </div>
  );
}
