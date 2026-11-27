import type { Drawing } from '../../shared/drawing.ts';
import type { ScoreRow, Who } from '../../shared/protocol.ts';
import type { EndView } from '../../server/sdk/base.ts';
export type { ScoreRow, Who };

export type Phase = 'intro' | 'step' | 'showcase' | 'end';
export type StepKind = 'write' | 'draw' | 'describe';

export interface Item {
  type: 'text' | 'drawing';
  author: Who;
  text?: string;
  drawing?: Drawing;
  laughs: number;
}

export interface HostView {
  phase: Phase;
  step: number; // 1-based
  steps: number;
  kind: StepKind;
  waitingOn: Who[];
  chainIndex: number; // 1-based
  chainCount: number;
  owner: Who | null;
  items: Item[]; // current chain, shown so far
  scores: ScoreRow[];
}

export type PlayerView =
  | { screen: 'wait'; title: string; subtitle?: string }
  | { screen: 'write'; suggestion: string; key: string }
  | { screen: 'draw'; prompt: string; key: string }
  | { screen: 'describe'; drawing: Drawing; key: string }
  | { screen: 'showcase'; canLaugh: boolean; laughed: boolean; mine: boolean; key: string }
  | EndView;

export type Action = { type: 'text'; text: string } | { type: 'drawing'; drawing: Drawing } | { type: 'laugh' };
