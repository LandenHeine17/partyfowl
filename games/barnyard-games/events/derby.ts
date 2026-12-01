// HOME RUN DERBY: the rules. Pure: no sockets or timers. Times are server ms; distances feet.
//
// Timing is everything: swing as the ball reaches you. On time is a long drive to centre;
// early pulls it, late pushes it the other way; too early or late is a foul or a whiff.
// How hard you swing only adds a little, so nobody needs to swing hard indoors.

export const DERBY = {
  pitches: 15,
  /** Fair and at least this far is a home run. */
  homer: 330,
  /** Timing (ms either side of perfect) for the sweet spot... */
  sweet: 40,
  /** ...and the most you can be off and still hit it at all. */
  reach: 200,
  /** Wider than this (degrees from centre) is foul. */
  foulAngle: 45,
  /**
   * TVs show the picture a little late, so people swing a little after the ball "really"
   * arrives. Perfect timing is this many ms after the arrival time.
   */
  lag: 45,
  windupMs: 1300,
  /** Ball flight shown on the TV before the next pitch. */
  flightMs: 2600,
};

export type PitchKind = 'lob' | 'fast' | 'change';

export interface Pitch {
  id: number;
  kind: PitchKind;
  /** Pitcher starts winding up / lets go / ball reaches the plate (server ms). */
  windupAt: number;
  releaseAt: number;
  arriveAt: number;
}

/** Travel time from the pitcher's hand to the plate, ms. */
const TRAVEL: Record<PitchKind, number> = { lob: 1500, fast: 850, change: 1250 };

/** Pitch number `n` (0-based) starting its windup at `at`. The first few are gentle; then it mixes it up. */
export function planPitch(id: number, n: number, at: number, rand = Math.random): Pitch {
  const kind: PitchKind = n < 3 ? 'lob' : rand() < 0.3 ? 'change' : rand() < 0.5 ? 'lob' : 'fast';
  const releaseAt = at + DERBY.windupMs;
  const jitter = Math.round((rand() - 0.5) * 120);
  return { id, kind, windupAt: at, releaseAt, arriveAt: releaseAt + TRAVEL[kind] + jitter };
}

export type HitResult = 'homer' | 'hit' | 'foul' | 'whiff';

export interface Hit {
  pitchId: number;
  result: HitResult;
  /** Feet (0 for a whiff); fouls fly but don't count. */
  distance: number;
  /** Degrees from straightaway centre field: negative = pulled (left), positive = the other way. */
  angle: number;
  /** When bat met ball (or missed), server ms. */
  at: number;
  /** A swing that missed because of timing: which way it was off (a pitch nobody swung at has none). */
  timing?: 'early' | 'late';
}

/**
 * The hit from a swing `swingMs` after the ball reaches the plate (negative = before) at
 * `speed` 0..1. Perfect is DERBY.lag after it arrives.
 * A gentle swing on time still homers; speed only adds about ±5%.
 */
export function swingResult(pitch: Pitch, swingMs: number, speed: number, rand = Math.random): Hit {
  const at = pitch.arriveAt + swingMs;
  const errorMs = swingMs - DERBY.lag;
  const off = Math.abs(errorMs);
  if (off > DERBY.reach) return { pitchId: pitch.id, result: 'whiff', distance: 0, angle: 0, at, timing: errorMs < 0 ? 'early' : 'late' };
  // Quality 1 = perfect .. 0 = barely touched it.
  const q = off <= DERBY.sweet ? 1 - (off / DERBY.sweet) * 0.12 : 0.88 * (1 - (off - DERBY.sweet) / (DERBY.reach - DERBY.sweet));
  const angle = Math.round((errorMs / DERBY.reach) * 70 + (rand() - 0.5) * 8);
  const distance = Math.round((150 + 300 * q) * (0.95 + 0.1 * Math.max(0, Math.min(1, speed))) + (rand() - 0.5) * 16);
  if (Math.abs(angle) > DERBY.foulAngle) return { pitchId: pitch.id, result: 'foul', distance, angle, at };
  return { pitchId: pitch.id, result: distance >= DERBY.homer ? 'homer' : 'hit', distance, angle, at };
}

/** Score: total distance of fair balls. */
export const derbyTotal = (hits: readonly Hit[]) => hits.reduce((s, h) => s + (h.result === 'homer' || h.result === 'hit' ? h.distance : 0), 0);
