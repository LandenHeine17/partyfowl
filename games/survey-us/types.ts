import type { ScoreRow, Who } from '../../shared/protocol.ts';
import type { EndView } from '../../server/sdk/base.ts';
import type { Hit } from './rules.ts';
export type { Hit, ScoreRow, Who };

export type Phase = 'intro' | 'survey' | 'predict' | 'board' | 'end';

/** One spot on the group's top-5 board. */
export interface Slot {
  rank: number;
  /** Hidden (null) until the reveal reaches it. */
  choice: string | null;
  /** Rank points from everyone's picks. */
  points: number | null;
  /** Who predicted it in exactly this spot... */
  exact: Who[];
  /** ...and who had it in their top 3 but in another spot. */
  near: Who[];
}

/** One player's prediction, shown once the board is fully revealed. */
export interface Prediction {
  who: Who;
  picks: { choice: string; hit: Hit }[];
  points: number;
}

export interface HostView {
  phase: Phase;
  qIndex: number; // 1-based
  qTotal: number;
  question: string;
  choices: string[];
  /** The board (top 5), during 'board'. */
  board: Slot[];
  /** Everyone's predictions, once the #1 spot is revealed. */
  predictions: Prediction[] | null;
  waitingOn: Who[];
  scores: ScoreRow[];
}

export type PlayerView =
  | { screen: 'wait'; title: string; subtitle?: string }
  /** Rank your own top 5 for survey question `index` of `total`. */
  | { screen: 'survey'; question: string; choices: string[]; index: number; total: number; key: string }
  /** Predict the group's top 3. */
  | { screen: 'predict'; question: string; choices: string[]; key: string }
  | { screen: 'result'; title: string; subtitle: string }
  | EndView;

export type Action = { type: 'rank'; picks: string[] } | { type: 'predict'; picks: string[] };
