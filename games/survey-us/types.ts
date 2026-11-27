import type { ScoreRow, Who } from '../../shared/protocol.ts';
import type { EndView } from '../../server/sdk/base.ts';
export type { ScoreRow, Who };

export type Phase = 'intro' | 'survey' | 'tally' | 'guess' | 'board' | 'scores' | 'end';

export interface Slot {
  rank: number;
  /** Hidden (null) until found or revealed. */
  label: string | null;
  count: number | null;
  finder: Who | null;
}

export interface FeedItem {
  who: Who;
  text: string;
  hit: number | null; // slot rank, or null for a miss
}

export interface HostView {
  phase: Phase;
  qIndex: number; // 1-based
  qTotal: number;
  question: string;
  slots: Slot[];
  feed: FeedItem[];
  waitingOn: Who[];
  scores: ScoreRow[];
}

export type PlayerView =
  | { screen: 'wait'; title: string; subtitle?: string }
  | { screen: 'survey'; question: string; index: number; total: number; key: string }
  | { screen: 'guess'; question: string; guesses: { text: string; hit: number | null; points: number }[]; left: number; key: string }
  | { screen: 'result'; title: string; subtitle: string }
  | EndView;

export type Action = { type: 'answer'; text: string } | { type: 'guess'; text: string };
