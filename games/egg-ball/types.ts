import type { ScoreRow, Who } from '../../shared/protocol.ts';
import type { EndView } from '../../server/sdk/base.ts';
export type { ScoreRow, Who };

export type Phase = 'intro' | 'teams' | 'kickoff' | 'play' | 'goal' | 'end';

export const POWERS = ['kick', 'speed', 'giant'] as const;
export type Power = (typeof POWERS)[number];
export const POWER_INFO: Record<Power, { icon: string; name: string }> = {
  kick: { icon: '💥', name: 'Super Kick' },
  speed: { icon: '⚡', name: 'Speed' },
  giant: { icon: '🦖', name: 'Giant' },
};

export const TEAMS = [
  { name: 'Team Yolk', color: '#ffb703' },
  { name: 'Team Shell', color: '#8ecae6' },
] as const;

/** Bits of a bird's flags in a snapshot. */
export const F = { dashing: 1, stunned: 2, keeper: 4 } as const;

/** Something that just happened, for sounds and particles on the TV. Ids only go up. */
export interface Ev {
  i: number;
  k: 'kick' | 'dash' | 'bump' | 'touch' | 'wall' | 'post' | 'crack' | 'break' | 'egg' | 'goal' | 'pick' | 'whiff';
  x: number;
  y: number;
  /** kick: power 0..1+. crack: how cracked now. goal: scoring team. */
  m?: number;
  /** Direction in radians. */
  a?: number;
  /** Index of the bird involved. */
  b?: number;
}

/** One frame of the pitch, streamed to the TV ~30 times a second. */
export interface Snap {
  /** Kickoff number; the TV ignores leftovers from a previous kickoff. */
  r: number;
  /** Match clock: seconds of play so far. */
  t: number;
  /** Golden goal: 1 */
  gg: number;
  /** Goal mouth half-widths: [left goal, right goal]. */
  gw: [number, number];
  /** The egg: [x, y, crack 0..1, spin angle], or null while the chick is out. */
  e: number[] | null;
  /** The chick, while the egg is broken: [x, y, facing] */
  c: number[] | null;
  /** Per bird, in HostView.birds order: [x, y, facing, flags, charge 0..1, power (0 none, else index+1), radius] */
  b: number[][];
  /** Power-ups on the field: [x, y, power index] */
  p: number[][];
  /** Recent events. */
  v: Ev[];
}

/** Sent to each phone ~10 times a second. */
export interface PadLive {
  /** DASH cooldown, 1 = ready */
  d: number;
  /** KICK charge 0..1 */
  c: number;
  /** Held power: 0 none, else index into POWERS + 1 */
  p: number;
  /** Goes up every time this bird gets bumped, so the phone can buzz. */
  h: number;
  /** Is the egg in kicking reach right now? */
  k: 0 | 1;
}

export interface TeamInfo {
  name: string;
  color: string;
  players: Who[];
  score: number;
}

export interface GoalInfo {
  /** The team that scored. */
  team: 0 | 1;
  scorer: Who | null;
  assist: Who | null;
  own: boolean;
}

export interface BirdInfo extends Who {
  team: 0 | 1;
}

export interface HostView {
  phase: Phase;
  kickoff: number;
  fieldId: string;
  fieldName: string;
  teams: [TeamInfo, TeamInfo];
  birds: BirdInfo[];
  /** Goals needed to win. */
  target: number;
  /** Seconds before golden goal. */
  clockLimit: number;
  golden: boolean;
  /** Who is short-handed (gets the handicap), or null if even. */
  handicap: 0 | 1 | null;
  lastGoal: GoalInfo | null;
  /** 0 or 1 = that team won, null = draw (only at the end). */
  winner: 0 | 1 | null;
  scores: ScoreRow[];
}

export type PlayerView =
  | { screen: 'howto' }
  | { screen: 'wait'; title: string; subtitle?: string }
  | { screen: 'team'; team: 0 | 1; name: string; color: string; side: 'left' | 'right'; mates: string[]; handicap: boolean }
  | { screen: 'pad'; team: 0 | 1; color: string; score: [number, number]; go: boolean; golden: boolean }
  | { screen: 'goal'; title: string; subtitle: string; good: boolean }
  | EndView;
