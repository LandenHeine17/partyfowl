import type { GameContext } from './types.ts';

export function shuffle<T>(items: readonly T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/**
 * Collects one submission per expected player and calls `onComplete` once,
 * either when everyone still around has submitted or when `finish()` is called
 * (usually by the phase timer). Players who are "gone" do not hold things up.
 */
export class Collector<T> {
  readonly values = new Map<string, T>();
  private finished = false;

  constructor(
    private ctx: GameContext,
    private expected: () => string[],
    private onComplete: () => void,
  ) {}

  get done() {
    return this.finished;
  }

  isExpected(id: string) {
    return this.expected().includes(id);
  }

  submit(id: string, value: T): boolean {
    if (this.finished || !this.isExpected(id)) return false;
    this.values.set(id, value);
    this.check();
    return true;
  }

  /** Ids that have not submitted yet. */
  waiting(): string[] {
    return this.expected().filter((id) => !this.values.has(id));
  }

  /** Re-evaluate, e.g. after a player became gone. */
  check() {
    if (this.finished) return;
    const all = this.expected().every((id) => this.values.has(id) || this.ctx.isGone(id));
    if (all) this.finish();
  }

  finish() {
    if (this.finished) return;
    this.finished = true;
    this.ctx.clearTimer();
    this.onComplete();
  }
}

/** Trim, collapse whitespace and cap a free-text answer. */
export function cleanText(input: unknown, max: number): string {
  if (typeof input !== 'string') return '';
  return input.replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Loose form of a text for "is this the same answer?" checks. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\b(a|an|the)\b/g, ' ')
    .replace(/\s+/g, '')
    .replace(/s$/, '');
}
