import type { ScoreRow, Who } from '../../shared/protocol.ts';
import type { EndView } from '../../server/sdk/base.ts';
export type { ScoreRow, Who };

export type Phase = 'intro' | 'charges' | 'write' | 'trial' | 'verdict' | 'ruling' | 'scores' | 'end';
export type Side = 'prosecution' | 'defense' | 'defendant';

export interface Statement {
  id: string;
  side: Side;
  author: Who;
  text: string;
  bestVotes?: number;
}

export interface HostView {
  phase: Phase;
  round: number;
  totalRounds: number;
  defendant: Who | null;
  crime: string;
  prosecution: Who[];
  defense: Who[];
  statements: Statement[]; // trial: shown so far; ruling: all with bestVotes
  current: string | null; // statement being presented
  waitingOn: Who[];
  guiltyVotes: number;
  innocentVotes: number;
  guilty: boolean | null;
  scores: ScoreRow[];
}

export type PlayerView =
  | { screen: 'wait'; title: string; subtitle?: string; role?: Side }
  | { screen: 'role'; role: Side; crime: string; defendant: string }
  | { screen: 'write'; role: Side; crime: string; defendant: string; key: string }
  | { screen: 'verdict'; defendant: string; crime: string; verdict: 'guilty' | 'innocent' | null; statements: { id: string; label: string }[]; best: string | null }
  | { screen: 'result'; title: string; subtitle: string }
  | EndView;

export type Action = { type: 'statement'; text: string } | { type: 'verdict'; verdict: 'guilty' | 'innocent' } | { type: 'best'; id: string };
