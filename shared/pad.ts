// The phone controller used by real-time games (client/shared/pad.tsx sends it, games read it
// in onInput). Shared so every real-time game, and the practice bots, agree on the shape.

/** What a phone sends ~20 times a second. */
export interface PadInput {
  /** Joystick, each -1..1 */
  x: number;
  y: number;
  /** The hold button (SHOVE, KICK...) is down. */
  s: boolean;
  /** DASH presses so far. A counter, so a lost packet can't lose or repeat a press. */
  d: number;
  /** Hold-button presses so far, so a tap shorter than one server tick still counts. */
  n: number;
}

/** A phone's controller as a game should use it: validated, stick no longer than 1. */
export interface Pad {
  mx: number;
  my: number;
  hold: boolean;
  dashN: number;
  holdN: number;
}

/** Turn whatever a phone sent into a safe Pad, or null if it's junk. Never trust the numbers. */
export function parsePad(raw: unknown): Pad | null {
  const a = raw as Partial<PadInput> | null;
  if (!a || typeof a !== 'object') return null;
  let mx = Number(a.x) || 0;
  let my = Number(a.y) || 0;
  const mag = Math.hypot(mx, my);
  if (!Number.isFinite(mag)) return null;
  if (mag > 1) {
    mx /= mag;
    my /= mag;
  }
  const count = (v: unknown) => {
    const n = Math.floor(Number(v) || 0);
    return Number.isFinite(n) ? n : 0;
  };
  return { mx, my, hold: a.s === true, dashN: count(a.d), holdN: count(a.n) };
}

/**
 * Did a press counter go up since we last looked? A counter that went *down* means the phone's
 * controller restarted (a new round), which is not a press: just catch up.
 */
export const pressed = (now: number, seen: number) => now > seen;
