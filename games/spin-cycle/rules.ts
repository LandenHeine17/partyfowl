// SPIN CYCLE rules. Pure: no sockets or timers.
//
// Answer trivia to earn wedges, put them on one big shared wheel, then spin it: whoever owns
// the wedge it lands on scores (and the wedges either side get a little). Wedges stay on the
// wheel all game, so it gets more crowded and the spins swing more as it goes.

export const WHEEL = {
  slots: 20,
  /** A wedge is worth this at each size (place on your own to grow it). */
  levels: [100, 250, 450],
  /** The wedges either side of where it lands pay this share. */
  neighbour: 0.25,
  /** A Steal takes this much from the leader. */
  steal: 300,
  /** Wedges you couldn't place anywhere are banked as this many points each. */
  banked: 50,
  /** First to this many points wins. */
  target: 2500,
};

export type SlotKind = 'normal' | 'golden' | 'steal' | 'rotten';

export interface Slot {
  kind: SlotKind;
  owner: string | null;
  /** 0 = empty, 1..levels.length = wedge size. */
  level: number;
}

/** Where the special slots sit (spread around the wheel). */
const SPECIAL: Partial<Record<number, SlotKind>> = { 4: 'golden', 10: 'steal', 15: 'rotten' };

export function newWheel(): Slot[] {
  return Array.from({ length: WHEEL.slots }, (_, i) => ({ kind: SPECIAL[i] ?? 'normal', owner: null, level: 0 }));
}

/** What a slot pays its owner when the wheel lands on it. */
export function slotValue(s: Slot): number {
  if (!s.level || !s.owner) return 0;
  return WHEEL.levels[s.level - 1] * (s.kind === 'golden' ? 2 : 1);
}

/** Can `id` put a wedge on slot `i`? (Empty, or their own and not yet full size; never Steal or Rotten.) */
export function canPlace(wheel: readonly Slot[], id: string, i: number): boolean {
  const s = wheel[i];
  if (!s || s.kind === 'steal' || s.kind === 'rotten') return false;
  return !s.owner || (s.owner === id && s.level < WHEEL.levels.length);
}

/** Is there anywhere left for `id` to put a wedge? */
export const anywhereToPlace = (wheel: readonly Slot[], id: string) => wheel.some((_, i) => canPlace(wheel, id, i));

export function place(wheel: Slot[], id: string, i: number): boolean {
  if (!canPlace(wheel, id, i)) return false;
  const s = wheel[i];
  s.owner = id;
  s.level++;
  return true;
}

// --------------------------------------------------------------------------- spinning

export interface Spin {
  /** Wheel position before and after, in slots (the pointer points at slot floor(pos) mod slots). */
  from: number;
  to: number;
  ms: number;
  landed: number;
}

/** A spin from position `from` with flick strength 0..1: 2–6 turns plus a random bit. */
export function spinFrom(from: number, strength: number, rand = Math.random): Spin {
  const s = Math.max(0, Math.min(1, strength));
  const to = from + WHEEL.slots * (2 + 4 * s) + rand() * WHEEL.slots;
  return { from, to, ms: Math.round(3500 + 3000 * s), landed: Math.floor(to) % WHEEL.slots };
}

export interface Payout {
  id: string;
  points: number;
  why: 'landed' | 'next' | 'steal';
}

export interface Outcome {
  slot: number;
  kind: SlotKind;
  pays: Payout[];
  /** Rotten egg: this player lost their wedges. */
  rotten: string | null;
  /** Steal: who lost points. */
  robbed: string | null;
}

/**
 * What happens when the wheel lands on `slot` after `spinner` spun it. `scores` is everyone's
 * score before. Changes the wheel for a Rotten Egg (the spinner's wedges are cleared).
 */
export function land(wheel: Slot[], slot: number, spinner: string, scores: ReadonlyMap<string, number>): Outcome {
  const s = wheel[slot];
  const out: Outcome = { slot, kind: s.kind, pays: [], rotten: null, robbed: null };
  if (s.kind === 'rotten') {
    for (const w of wheel) if (w.owner === spinner) [w.owner, w.level] = [null, 0];
    out.rotten = spinner;
    return out;
  }
  if (s.kind === 'steal') {
    // From the leader (or, if the spinner is leading, the next one down).
    const victim = [...scores].filter(([id]) => id !== spinner).sort((a, b) => b[1] - a[1])[0];
    if (victim && victim[1] > 0) {
      const amount = Math.min(WHEEL.steal, victim[1]);
      out.robbed = victim[0];
      out.pays.push({ id: spinner, points: amount, why: 'steal' }, { id: victim[0], points: -amount, why: 'steal' });
    }
    return out;
  }
  if (s.owner) out.pays.push({ id: s.owner, points: slotValue(s), why: 'landed' });
  for (const n of [slot - 1, slot + 1]) {
    const w = wheel[(n + WHEEL.slots) % WHEEL.slots];
    if (w.owner) out.pays.push({ id: w.owner, points: Math.round((slotValue(w) * WHEEL.neighbour) / 5) * 5, why: 'next' });
  }
  return out;
}

// --------------------------------------------------------------------------- questions

export type Kind = 'choice' | 'pickAll' | 'closest' | 'order';

export interface Choice {
  kind: 'choice';
  q: string;
  options: string[];
  answer: number;
}
export interface PickAll {
  kind: 'pickAll';
  q: string;
  options: string[];
  answers: number[];
}
export interface Closest {
  kind: 'closest';
  q: string;
  answer: number;
  unit?: string;
}
export interface Order {
  kind: 'order';
  q: string;
  /** In the right order. */
  items: string[];
  /** e.g. "smallest -> biggest" */
  from: string;
  to: string;
}
export type Question = Choice | PickAll | Closest | Order;

/** Wedges for each player's answer. Answers in the order they came in (for the speed bonus). */
export function wedgesFor(q: Question, answers: readonly { id: string; answer: unknown }[]): Map<string, number> {
  const out = new Map<string, number>(answers.map((a) => [a.id, 0]));
  switch (q.kind) {
    case 'choice': {
      let first = true;
      for (const a of answers) {
        if (a.answer !== q.answer) continue;
        out.set(a.id, first ? 3 : 2);
        first = false;
      }
      break;
    }
    case 'pickAll': {
      const right = new Set(q.answers);
      for (const a of answers) {
        const picks = Array.isArray(a.answer) ? [...new Set(a.answer as number[])] : [];
        const good = picks.filter((p) => right.has(p)).length;
        out.set(a.id, Math.max(0, Math.min(3, good - (picks.length - good))));
      }
      break;
    }
    case 'closest': {
      // Ranked by how far off; ties share. Way off gets nothing: more than 100 years out for a
      // year, otherwise more than half the answer out.
      const isYear = !q.unit && Number.isInteger(q.answer) && q.answer >= 1000 && q.answer <= 2100;
      const limit = isYear ? 100 : Math.max(1, Math.abs(q.answer) * 0.5);
      const off = answers
        .map((a) => ({ id: a.id, d: Math.abs(Number(a.answer) - q.answer) }))
        .filter((x) => Number.isFinite(x.d) && x.d <= limit)
        .sort((a, b) => a.d - b.d);
      let rank = 0;
      off.forEach((x, i) => {
        if (i > 0 && x.d !== off[i - 1].d) rank = i;
        if (rank < 3) out.set(x.id, 3 - rank);
      });
      break;
    }
    case 'order': {
      for (const a of answers) {
        const got = Array.isArray(a.answer) ? (a.answer as unknown[]) : [];
        const right = q.items.filter((it, i) => got[i] === it).length;
        out.set(a.id, Math.min(3, right));
      }
      break;
    }
  }
  return out;
}

/** A phone's answer, cleaned up for this question (null = not a valid answer). */
export function cleanAnswer(q: Question, raw: unknown): unknown {
  switch (q.kind) {
    case 'choice':
      return Number.isInteger(raw) && (raw as number) >= 0 && (raw as number) < q.options.length ? raw : null;
    case 'pickAll':
      return Array.isArray(raw) && raw.every((x) => Number.isInteger(x) && x >= 0 && x < q.options.length) ? [...new Set(raw as number[])] : null;
    case 'closest':
      return typeof raw === 'number' && Number.isFinite(raw) && Math.abs(raw) < 1e9 ? raw : null;
    case 'order':
      return Array.isArray(raw) && raw.length === q.items.length && raw.every((x) => q.items.includes(x as string)) && new Set(raw).size === raw.length ? raw : null;
  }
}

/** The answer in words, for the reveal. */
export function answerText(q: Question): string {
  switch (q.kind) {
    case 'choice':
      return q.options[q.answer];
    case 'pickAll':
      return q.answers.map((i) => q.options[i]).join(', ');
    case 'closest':
      return `${q.answer.toLocaleString('en-US')}${q.unit ? ` ${q.unit}` : ''}`;
    case 'order':
      return q.items.join(' → ');
  }
}
