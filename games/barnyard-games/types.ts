import type { ScoreRow, Who } from '../../shared/protocol.ts';
import type { EndView } from '../../server/sdk/base.ts';
import type { Replay } from './events/bowling.ts';
import type { Hit, Pitch } from './events/derby.ts';
import type { Line, Stage } from './events/fishing.ts';
export type { ScoreRow, Who };

export type EventId = 'bowling' | 'golf' | 'derby' | 'fishing';

export const EVENT_INFO: Record<EventId, { name: string; emoji: string; how: string; touch: string; ready: boolean }> = {
  bowling: {
    name: 'Bowling',
    emoji: '🎳',
    how: 'Lean your phone to line up. Hold your thumb on the screen to grip the ball, swing back and forward underarm, and lift your thumb to let go. Roll your wrist to curve it.',
    touch: 'Drag the ball left or right, then flick it up the lane. Curve your flick to curve the ball.',
    ready: true,
  },
  fishing: {
    name: 'Fishing',
    emoji: '🎣',
    how: '👆 Hold the screen, swing, let go to cast. 📳 Buzz? Yank up! 🔄 Circles to reel. 🔴 Red line? Stop!',
    touch: '👆 Swipe up to cast. 📳 Bite? Tap! 🔄 Draw circles to reel. 🔴 Red line? Stop!',
    ready: true,
  },
  golf: {
    name: 'Mini Golf',
    emoji: '⛳',
    how: '↔️ Drag to aim. 📱 Hold phone straight up. ✓ Wait for READY. ↩️ Swing back… and through!',
    touch: '↔️ Drag to aim. 👇 Pull down the putter, let go. Farther = harder.',
    ready: true,
  },
  derby: {
    name: 'Home Run Derby',
    emoji: '⚾',
    how: '🏏 Hold phone like a bat. 👀 Watch the ball on TV. 💥 Swing when it reaches you! Timing beats power.',
    touch: '👀 Watch the ball on TV. 👆 Tap BAT when it reaches you!',
    ready: true,
  },
};
export const EVENT_ORDER: EventId[] = ['bowling', 'golf', 'fishing', 'derby'];

export type Phase = 'intro' | 'howto' | 'play' | 'results' | 'end';

/** One player's result in an event, best first. */
export interface EventResult {
  who: Who;
  /** e.g. "112 pins" */
  label: string;
  points: number;
}

// ----------------------------------------------------------------------- bowling

export interface LaneView {
  who: Who;
  /** Pins knocked down by each roll so far. */
  rolls: number[];
  /** Running total per frame (null = not decided yet). */
  frames: (number | null)[];
  /** Spots still standing (what the lane shows when no replay is playing). */
  standing: number[];
  /** Where the bowler stands, -1..1 (live updates come in BowlingLive). */
  stand: number;
  /** The latest throw, while it's being shown. Its id changes with every throw. */
  replay: { id: number; data: Replay; label: string | null } | null;
  done: boolean;
}

export interface BowlingHost {
  lanes: LaneView[];
}

/** One bowler, live from their phone. */
export interface BowlerLive {
  /** Where they stand, -1..1. */
  pos: number;
  /** Holding the ball (finger down, motion controls). */
  grip: boolean;
  /** Arm swing in degrees while gripping: positive = back, negative = forward. */
  arm: number;
}

/** Streamed to the TV as phones move and swing: player id -> bowler. */
export interface BowlingLive {
  lanes: Record<string, BowlerLive>;
}

export type BowlingPhone =
  | {
      screen: 'bowl';
      frame: number;
      roll: number;
      standing: number[];
      busy: boolean;
      total: number;
      label: string | null;
      /** Pins knocked down by the last roll. */
      last: number | null;
      throwId: number;
      /** Bumps when the TV has knocked the pins over and the result can be shown. */
      revealId: number;
    }
  | { screen: 'bowlDone'; total: number };

// -------------------------------------------------------------------------- golf

export type GolfBallState = 'still' | 'moving' | 'holed' | 'out';

export interface GolfHost {
  /** Which hole (0-based) of how many. */
  hole: number;
  holes: number;
  /** Between holes: showing the scorecard. */
  between: boolean;
  players: {
    who: Who;
    state: GolfBallState;
    /** Strokes on this hole. */
    strokes: number;
    /** Score per finished hole. */
    card: number[];
    total: number;
  }[];
}

/** Streamed to the TV ~20 times a second while anything moves (or someone is aiming). */
export interface GolfLive {
  golf: {
    hole: number;
    balls: { id: string; x: number; y: number; s: GolfBallState; splashes: number; aim: number | null }[];
    windmill: number;
  };
}

export type GolfPhone =
  | {
      screen: 'golf';
      hole: number;
      holes: number;
      par: number;
      name: string;
      strokes: number;
      maxStrokes: number;
      total: number;
      state: GolfBallState;
      /** Between holes. */
      between: boolean;
      /** Aim (radians) to start from: at the cup. Changes each time your ball stops (aimKey). */
      aim: number;
      aimKey: number;
    }
  | { screen: 'golfDone'; total: number };

/** Phone -> server while lining up and swinging a putt (motion fields only with motion controls). */
export interface GolfInput {
  aim: number;
  /** PuttTracker state: not upright yet, ready to swing, or swinging. */
  state?: GolferPose['state'];
  /** Putter swing angle in degrees: positive = back, negative = through. */
  arm?: number;
}

/** One golfer, live from their phone, for the chicken drawn at their ball. */
export interface GolferPose {
  state: 'notUpright' | 'ready' | 'swinging' | 'touch';
  arm: number;
}

/** Streamed to the TV as golfers move (also during the how-to practice): player id -> pose. */
export interface GolfPoseLive {
  golfPose: Record<string, GolferPose>;
}

// ------------------------------------------------------------------------- derby

export interface DerbyLane {
  who: Who;
  /** The pitch on its way (or just hit), with its timings in server time. */
  pitch: Pitch | null;
  /** The result of the current pitch, once there is one. */
  last: Hit | null;
  /** Pitch number (1-based) and how many there are. */
  n: number;
  of: number;
  homers: number;
  total: number;
  done: boolean;
}

export interface DerbyHost {
  lanes: DerbyLane[];
}

/** Phone -> server many times a second: how far through a swing the bat is, 0 (ready) .. 1 (follow-through). */
export interface DerbyInput {
  swing: number;
}

/** Streamed to the TV so each batter swings the moment their phone does: player id -> swing 0..1. */
export interface DerbyPoseLive {
  derbyPose: Record<string, number>;
}

export type DerbyPhone =
  | { screen: 'derby'; pitch: Pitch | null; swung: boolean; last: Hit | null; n: number; of: number; total: number }
  | { screen: 'derbyDone'; total: number };

// ----------------------------------------------------------------------- fishing

export type FishResult = Line['result'];

export interface FishingHost {
  lanes: { who: Who; spot: number; total: number; count: number; best: { name: string; weight: number } | null }[];
  /** Time's up: no new casts, fights still on get to finish. */
  closing: boolean;
}

/** Streamed ~15 times a second: everyone's line for the TV, and each phone its own tension. */
export interface FishingLive {
  fishing: { lines: { id: string; spot: number; stage: Stage; out: number; tension: number; running: boolean; result: FishResult }[] };
}
export interface FishingMeLive {
  fishMe: { tension: number; running: boolean; out: number };
}

export type FishingPhone =
  | { screen: 'fish'; stage: Stage; result: FishResult; total: number; count: number; closing: boolean }
  | { screen: 'fishDone'; total: number };

/** Phone -> server ~10 times a second: how fast you're reeling (turns per second), and the rod pose. */
export interface FishInput {
  reel: number;
  /** Holding the screen to cast (motion controls). */
  grip?: boolean;
  /** Rod swing angle in degrees while gripping: positive = back. */
  arm?: number;
  /** Bumps each time the phone casts or yanks, so the TV can play the motion once. */
  cast?: number;
  yank?: number;
}

/** One angler, live from their phone, for the TV chicken's rod. */
export interface AnglerPose {
  grip: boolean;
  arm: number;
  reel: number;
  cast: number;
  yank: number;
}

/** Streamed to the TV as anglers move (also during the how-to practice): player id -> pose. */
export interface FishPoseLive {
  fishPose: Record<string, AnglerPose>;
}

// ------------------------------------------------------------------------- views

export interface HostView {
  phase: Phase;
  /** The events chosen for this game, in order, and which one we're on. */
  events: EventId[];
  index: number;
  event: EventId | null;
  /** Event-specific scene (only the current event's is set). */
  bowling: BowlingHost | null;
  golf: GolfHost | null;
  derby: DerbyHost | null;
  fishing: FishingHost | null;
  results: EventResult[];
  scores: ScoreRow[];
  /** While picking: who the VIP is. */
  vip: Who | null;
}

export type PlayerView =
  | { screen: 'intro'; vip: boolean; picked: boolean }
  | { screen: 'howto'; event: EventId }
  | { screen: 'wait'; title: string; subtitle?: string }
  | { screen: 'result'; title: string; subtitle: string }
  | BowlingPhone
  | GolfPhone
  | DerbyPhone
  | FishingPhone
  | EndView;

export type Action =
  | { type: 'pick'; events: 'all' | EventId }
  | { type: 'throw'; pos: number; aim: number; speed: number; spin: number; motion: boolean }
  | { type: 'putt'; aim: number; power: number; motion: boolean }
  | { type: 'swing'; pitchId: number; error: number; speed: number; motion: boolean }
  | { type: 'cast'; power: number; motion: boolean }
  | { type: 'hook' };

/** Phone -> server, many times a second (input(), not an action). */
export interface BowlInput {
  pos: number;
  grip?: boolean;
  arm?: number;
}
