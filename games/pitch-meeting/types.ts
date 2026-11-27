import type { Drawing } from '../../shared/drawing.ts';
import type { ScoreRow, Who } from '../../shared/protocol.ts';
import type { EndView } from '../../server/sdk/base.ts';
export type { ScoreRow, Who };

export type Phase = 'intro' | 'create' | 'present' | 'invest' | 'results' | 'scores' | 'end';

export interface Pitch {
  id: string; // inventor id
  inventor: Who;
  problem: string;
  name: string;
  slogan: string;
  drawing: Drawing;
  raised?: number; // results
  investors?: Who[];
}

export interface HostView {
  phase: Phase;
  round: number;
  totalRounds: number;
  budget: number;
  pitches: Pitch[]; // present: just the current one; invest/results: all
  presentIndex: number;
  waitingOn: Who[];
  scores: ScoreRow[];
}

export type PlayerView =
  | { screen: 'wait'; title: string; subtitle?: string }
  | { screen: 'create'; problem: string; key: string }
  | { screen: 'invest'; budget: number; step: number; pitches: { id: string; name: string; slogan: string; inventor: string }[]; key: string }
  | { screen: 'result'; title: string; subtitle: string }
  | EndView;

export type Action =
  | { type: 'pitch'; name: string; slogan: string; drawing: Drawing }
  | { type: 'invest'; split: Record<string, number> };
