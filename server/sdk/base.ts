// A base class with the bookkeeping every scored game needs.

import type { ScoreRow, Who } from '../../shared/protocol.ts';
import type { GameContext, GameInstance } from './types.ts';

export interface EndView {
  screen: 'end';
  rank: number;
  score: number;
  players: number;
}

export abstract class BaseGame implements GameInstance {
  protected scores = new Map<string, number>();
  /** Scores at the last markRound(), for "+N this round" deltas. */
  protected before = new Map<string, number>();

  constructor(protected ctx: GameContext) {
    for (const p of ctx.players) this.scores.set(p.id, 0);
  }

  abstract start(): void | Promise<void>;
  abstract onAction(playerId: string, action: unknown): void;
  abstract hostView(): unknown;
  abstract playerView(playerId: string): unknown;

  protected add(id: string, pts: number) {
    if (pts) this.scores.set(id, (this.scores.get(id) ?? 0) + pts);
  }

  protected markRound() {
    this.before = new Map(this.scores);
  }

  protected gained(id: string) {
    return (this.scores.get(id) ?? 0) - (this.before.get(id) ?? 0);
  }

  protected who(id: string): Who {
    const p = this.ctx.player(id);
    return { id, name: p?.name ?? '???', color: p?.color ?? '#888' };
  }

  protected name(id: string) {
    return this.ctx.player(id)?.name ?? '???';
  }

  /** "A", "A and B", "A, B and C" */
  protected names(ids: string[]) {
    const n = ids.map((id) => this.name(id));
    return n.length <= 1 ? (n[0] ?? '') : `${n.slice(0, -1).join(', ')} and ${n.at(-1)}`;
  }

  protected scoreRows(): ScoreRow[] {
    return this.ctx.players
      .map((p) => ({ ...this.who(p.id), score: this.scores.get(p.id) ?? 0, delta: this.gained(p.id) }))
      .sort((a, b) => b.score - a.score);
  }

  protected endView(id: string): EndView {
    const rows = this.scoreRows();
    const mine = this.scores.get(id) ?? 0;
    return { screen: 'end', rank: rows.filter((r) => r.score > mine).length + 1, score: mine, players: rows.length };
  }

  /** Players who are still in the game, in roster order. */
  protected active(): string[] {
    return this.ctx.activeIds();
  }
}
