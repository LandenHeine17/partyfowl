import type { ScoreRow, Who } from '../../shared/protocol.ts';
import type { EndView } from '../../server/sdk/base.ts';
export type { ScoreRow, Who };

export type Phase = 'intro' | 'likely-vote' | 'likely-reveal' | 'said-write' | 'said-guess' | 'said-reveal' | 'scores' | 'end';

export interface Tally {
  who: Who;
  votes: number;
  voters: Who[];
}

export interface HostView {
  phase: Phase;
  round: number;
  totalRounds: number;
  final: boolean;
  /** "survive a zombie apocalypse" or "What's your most useless talent?" */
  prompt: string;
  waitingOn: Who[];
  scores: ScoreRow[];
  tally: Tally[]; // likely-reveal
  winners: Who[]; // likely-reveal
  answer: string | null; // said-guess / said-reveal
  answerIndex: number;
  answerCount: number;
  author: Who | null; // said-reveal
  guesses: Tally[]; // said-reveal: who got guessed, by whom
}

export type PlayerView =
  | { screen: 'wait'; title: string; subtitle?: string }
  | { screen: 'likely'; prompt: string; options: Who[]; choice: string | null }
  | { screen: 'write'; question: string; key: string }
  | { screen: 'guess'; answer: string; options: Who[]; choice: string | null; key: string }
  | { screen: 'result'; title: string; subtitle: string }
  | EndView;

export type Action = { type: 'vote'; player: string } | { type: 'answer'; text: string } | { type: 'guess'; player: string };
