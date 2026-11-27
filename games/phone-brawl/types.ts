import type { ScoreRow, Who } from '../../shared/protocol.ts';
import type { EndView } from '../../server/sdk/base.ts';
export type { ScoreRow, Who };

export type Mini = 'race' | 'tug' | 'egg' | 'peck';
export type Phase = 'intro' | 'howto' | 'countdown' | 'play' | 'results' | 'scores' | 'end';

export interface Racer {
  who: Who;
  progress: number; // 0..1
  place: number | null;
}

export interface EggState {
  who: Who;
  x: number; // -1.5..1.5, inside the circle when x²+y² < 1
  y: number;
  balanced: number; // seconds inside
}

export interface PeckRow {
  who: Who;
  ms: number | null; // reaction time this round, null = no peck
  early: boolean;
  total: number;
}

export interface HostView {
  phase: Phase;
  mini: Mini;
  miniIndex: number; // 1-based
  miniCount: number;
  racers: Racer[]; // race
  teams: [Who[], Who[]]; // tug
  rope: number; // tug: -1 (team A wins) .. 1 (team B wins)
  eggs: EggState[]; // egg
  peckState: 'wait' | 'go' | 'done'; // peck
  peckRound: number;
  peckRows: PeckRow[];
  results: { who: Who; label: string; points: number }[];
  scores: ScoreRow[];
}

export type PlayerView =
  | { screen: 'wait'; title: string; subtitle?: string }
  | { screen: 'howto'; mini: Mini; title: string; how: string; team?: 'A' | 'B' }
  | { screen: 'countdown'; mini: Mini }
  | { screen: 'mash'; mini: 'race' | 'tug'; team?: 'A' | 'B'; progress: number; done: boolean }
  | { screen: 'egg'; balanced: number }
  | { screen: 'peck'; state: 'wait' | 'go' | 'done'; early: boolean; ms: number | null; round: number }
  | { screen: 'result'; title: string; subtitle: string }
  | EndView;

export type Action = { type: 'taps'; n: number } | { type: 'egg'; x: number; y: number } | { type: 'peck' };
