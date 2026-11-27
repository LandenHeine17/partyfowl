// View shapes for Cluck Off, shared by server.ts, Host.tsx and Player.tsx.

export type Phase =
  | 'intro'
  | 'answer'
  | 'vote'
  | 'reveal'
  | 'scores'
  | 'final-answer'
  | 'final-vote'
  | 'final-reveal'
  | 'end';

import type { ScoreRow, Who } from '../../shared/protocol.ts';
export type { ScoreRow, Who };

export interface Card {
  id: string;
  text: string;
  blank: boolean;
  // filled in on reveal:
  author?: Who;
  votes?: number;
  voters?: Who[];
  points?: number;
  winner?: boolean;
  sweep?: boolean;
}

export interface HostView {
  phase: Phase;
  round: number; // 1, 2, 3 (= final)
  loadingPrompts: boolean;
  prompt: string | null;
  cards: Card[];
  matchup: { index: number; count: number } | null;
  waitingOn: Who[];
  scores: ScoreRow[];
}

export type PlayerView =
  | { screen: 'wait'; title: string; subtitle?: string }
  | { screen: 'answer'; prompt: string; index: number; total: number; maxLength: number }
  | { screen: 'vote'; prompt: string; options: { id: string; text: string }[]; choice: string | null }
  | { screen: 'multivote'; prompt: string; options: { id: string; text: string }[]; max: number; locked: boolean }
  | { screen: 'end'; rank: number; score: number; players: number };

export type Action =
  | { type: 'answer'; text: string }
  | { type: 'vote'; option: string }
  | { type: 'multivote'; options: string[] };
