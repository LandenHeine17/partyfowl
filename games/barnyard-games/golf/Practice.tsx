import { useState } from 'react';
import { haptic } from '../../../client/shared/sound.ts';
import { Meter } from '../grip.tsx';
import { SwingBox, useGolfSender, usePutting } from './Pad.tsx';

/** Golf practice: hold upright, swing, see how hard it would have been. The TV golfer mirrors it. */
export function PuttPractice({ input }: { input: (d: unknown) => void }) {
  const [last, setLast] = useState<number | null>(null);
  // No aim in practice: just the pose (the server turns it into the TV's golfer).
  const sender = useGolfSender(input);
  const { stroke, live, hint } = usePutting(true, 0, sender, (p) => {
    setLast(p);
    haptic(30);
  });
  return (
    <div className="bg-practice">
      <p className="muted">Practice putt (doesn't count):</p>
      <SwingBox stroke={stroke} live={live} hint={hint} />
      <Meter label="Last putt" value={last ?? 0} />
    </div>
  );
}
