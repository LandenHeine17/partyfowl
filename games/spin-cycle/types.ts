import type { ScoreRow, Who } from '../../shared/protocol.ts';
import type { EndView } from '../../server/sdk/base.ts';
import type { Kind, SlotKind } from './rules.ts';
export type { ScoreRow, Who };

export type Phase = 'intro' | 'question' | 'reveal' | 'place' | 'spin' | 'result' | 'end';

export interface WheelSlot {
  kind: SlotKind;
  owner: Who | null;
  level: number;
  /** What it pays if the wheel lands on it. */
  value: number;
}

/** A question as the phones and TV see it (no answer in it). */
export interface PublicQuestion {
  kind: Kind;
  q: string;
  /** Multiple choice / pick all. */
  options?: string[];
  /** Put in order (shuffled). */
  items?: string[];
  from?: string;
  to?: string;
  unit?: string;
}

export interface SpinView {
  from: number;
  to: number;
  ms: number;
  /** Server time the wheel starts turning. */
  startAt: number;
}

export interface HostView {
  phase: Phase;
  round: number;
  target: number;
  question: PublicQuestion | null;
  /** The answer, from the reveal on. */
  answer: string | null;
  answered: Who[];
  waitingOn: Who[];
  /** Reveal: what everyone answered and the wedges they earned. */
  earned: { who: Who; wedges: number; said: string }[];
  wheel: WheelSlot[];
  /** Where the wheel is resting (in slots), or spinning. */
  pos: number;
  spin: SpinView | null;
  spinner: Who | null;
  outcome: { kind: SlotKind; pays: { who: Who; points: number; why: 'landed' | 'next' | 'steal' }[]; rotten: Who | null; robbed: Who | null } | null;
  scores: ScoreRow[];
}

export type PlayerView =
  | { screen: 'wait'; title: string; subtitle?: string }
  | { screen: 'question'; key: string; question: PublicQuestion }
  | { screen: 'place'; key: string; wheel: WheelSlot[]; left: number; me: string }
  | { screen: 'spin'; key: string }
  | { screen: 'result'; title: string; subtitle: string }
  | EndView;

export type Action =
  | { type: 'answer'; answer: unknown }
  | { type: 'place'; slot: number }
  | { type: 'spin'; strength: number };
