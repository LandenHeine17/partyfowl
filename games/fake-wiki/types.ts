// View shapes for Fake Wiki, shared by server.ts, Host.tsx and Player.tsx.

import type { ScoreRow, Who } from '../../shared/protocol.ts';
export type { ScoreRow, Who };

export type Phase = 'intro' | 'write' | 'pick' | 'reveal' | 'scores' | 'end';

export interface Article {
  topic: string;
  /** Sentence with "___" where the answer goes. */
  text: string;
}

export interface OptionCard {
  id: string;
  text: string;
  // filled in as the reveal reaches this card:
  revealed?: boolean;
  isTruth?: boolean;
  authors?: Who[]; // empty for house lies
  pickers?: Who[];
  points?: number; // points per author (lies) or per picker (truth)
}

export interface HostView {
  phase: Phase;
  question: number;
  totalQuestions: number;
  final: boolean;
  article: Article | null;
  options: OptionCard[];
  /** Which option the reveal is spotlighting right now. */
  spotlight: string | null;
  waitingOn: Who[];
  scores: ScoreRow[];
}

export type PlayerView =
  | { screen: 'wait'; title: string; subtitle?: string }
  | { screen: 'write'; article: Article; error: string | null; rejections: number; maxLength: number }
  | { screen: 'pick'; article: Article; options: { id: string; text: string }[]; choice: string | null }
  | { screen: 'result'; title: string; subtitle: string; good: boolean }
  | { screen: 'end'; rank: number; score: number; players: number };

export type Action = { type: 'lie'; text: string } | { type: 'pick'; option: string };
