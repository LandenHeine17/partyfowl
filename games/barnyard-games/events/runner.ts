// What every Barnyard Games event gets from the main game, and what it must provide.

import type { GameContext } from '../../../server/sdk/types.ts';
import type { Who } from '../../../shared/protocol.ts';

export interface EventHost {
  ctx: GameContext;
  /** The players taking part, in roster order. */
  ids: string[];
  who(id: string): Who;
  /** setTimeout that's cleared when the event or game ends. Calls ctx.update() afterwards. */
  later(ms: number, fn: () => void): void;
  /**
   * True during the how-to screen: phones practice and the TV mirrors them, but nothing counts.
   * onInput is called then (to stream poses); onAction is not.
   */
  practicing(): boolean;
  /** The event is over. Rank players best first; `label` is what the TV shows next to them. */
  done(ranking: { id: string; label: string }[]): void;
}

export interface EventRunner {
  /** Play begins (after the how-to). */
  start(): void;
  onAction(id: string, action: unknown): void;
  /** Real-time controller state from a phone (cheap: doesn't push new views). */
  onInput?(id: string, input: unknown): void;
  hostView(): unknown;
  playerView(id: string): unknown;
  /** The VIP pressed Skip during play: wrap up now with the scores so far. */
  finish(): void;
  /** Stop any timers of its own (called when the event ends or the game is torn down). */
  dispose?(): void;
}
