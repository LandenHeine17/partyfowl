import type { ScoreRow, Who } from '../../shared/protocol.ts';
import type { EndView } from '../../server/sdk/base.ts';
export type { ScoreRow, Who };

export type Phase = 'intro' | 'countdown' | 'play' | 'roundEnd' | 'scores' | 'end';

export const POWERS = ['heavy', 'dash', 'mega'] as const;
export type Power = (typeof POWERS)[number];

export const POWER_INFO: Record<Power, { icon: string; name: string }> = {
  heavy: { icon: '🪨', name: 'Heavy' },
  dash: { icon: '⚡', name: 'Super Dash' },
  mega: { icon: '💥', name: 'Mega Shove' },
};

/** Bits of a bird's `flags` in a snapshot. */
export const F = { alive: 1, ghost: 2, dashing: 4, falling: 8, stunned: 16 } as const;

/** Something that just happened, for sounds and particles on the TV. Ids only go up. */
export interface Ev {
  i: number;
  k: 'hit' | 'dash' | 'shove' | 'fall' | 'pick' | 'bump' | 'boo';
  x: number;
  y: number;
  /** hit: how hard. shove: charge 0..1. */
  m?: number;
  /** dash/shove: direction in radians. */
  a?: number;
  /** Index of the bird it happened to (or who did it, for dash/shove/boo). */
  b?: number;
}

/**
 * One frame of the arena, streamed to the TV ~30 times a second with ctx.stream().
 * Kept terse on purpose: it's sent constantly.
 */
export interface Snap {
  /** Which round this is from (the TV ignores leftovers from another round). */
  r: number;
  /** Seconds since the round's GO. */
  t: number;
  /** How much floor is left: 1 = whole map, 0 = nothing. */
  s: number;
  /** Per bird, in the same order as HostView.birds: [x, y, facing, ruffle%, flags, charge 0..1, power (0 none, else index+1), fall 0..1] */
  b: number[][];
  /** Power-ups on the floor: [x, y, power index] */
  p: number[][];
  /** Current angle of each sweeper arm, in map order. */
  a: number[];
  /** Recent events (repeated across a few frames; ignore ids you've already seen). */
  e: Ev[];
}

/** Sent to each phone ~10 times a second: just enough for its buttons. */
export interface PadLive {
  /** 0 alive, 1 falling, 2 ghost */
  s: 0 | 1 | 2;
  /** ruffle % */
  r: number;
  /** Dash (or ghost boo) cooldown: 1 = ready */
  d: number;
  /** Shove charge 0..1 */
  c: number;
  /** Held power: 0 none, else index into POWERS + 1 */
  p: number;
  /** Goes up every time this bird gets hit, so the phone can buzz. */
  h: number;
}

export type { PadInput } from '../../shared/pad.ts';

export interface BirdInfo extends Who {
  wins: number;
}

export interface RoundResult {
  /** null = nobody was left standing */
  winner: Who | null;
  /** Ring-outs each player caused this round. */
  kos: { who: Who; n: number }[];
}

export interface HostView {
  phase: Phase;
  round: number;
  /** Round wins needed to take the match. */
  target: number;
  mapId: string;
  mapName: string;
  /** Birds in this round, in snapshot order. */
  birds: BirdInfo[];
  /** Everyone's round wins, for the HUD. */
  standings: BirdInfo[];
  result: RoundResult | null;
  scores: ScoreRow[];
}

export type PlayerView =
  | { screen: 'wait'; title: string; subtitle?: string }
  | { screen: 'howto' }
  | { screen: 'pad'; round: number; go: boolean }
  | { screen: 'result'; title: string; subtitle: string; good: boolean }
  | EndView;
