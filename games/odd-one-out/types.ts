import type { ScoreRow, Who } from '../../shared/protocol.ts';
import type { EndView } from '../../server/sdk/base.ts';
export type { ScoreRow, Who };

export type Phase = 'intro' | 'words' | 'clue' | 'discuss' | 'vote' | 'steal' | 'result' | 'scores' | 'end';

export interface ClueRow {
  who: Who;
  clues: string[];
}

export interface HostView {
  phase: Phase;
  round: number;
  totalRounds: number;
  clueRows: ClueRow[];
  current: Who | null; // whose turn to give a clue
  pass: number; // clue pass 1 or 2
  waitingOn: Who[];
  tally: { who: Who; votes: number; voters: Who[] }[];
  accused: Who | null;
  // revealed in "steal"/"result":
  oddOne: Who | null;
  crewWord: string | null;
  oddWord: string | null;
  caught: boolean;
  stealGuess: string | null;
  stealOk: boolean;
  scores: ScoreRow[];
}

export type PlayerView =
  | { screen: 'wait'; title: string; subtitle?: string; word?: string }
  | { screen: 'word'; word: string }
  | { screen: 'clue'; word: string; pass: number; error: string | null; rejections: number; key: string }
  | { screen: 'vote'; options: Who[]; choice: string | null; word: string }
  | { screen: 'steal'; myWord: string }
  | { screen: 'result'; title: string; subtitle: string }
  | EndView;

export type Action = { type: 'clue'; text: string } | { type: 'vote'; player: string } | { type: 'steal'; text: string };
