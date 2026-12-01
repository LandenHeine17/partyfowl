// SURVEY US rules. Pure: no sockets or timers.
//
// Everyone ranks their top 5 of a question's 10 choices. A #1 pick is worth 5 points to that
// choice, #2 is 4, down to 1 for #5; the group's ranking is the choices by total points.
// Then everyone predicts the group's top 3 in order.

/** Picks each player ranks in the survey. */
export const RANK = 5;
/** Picks each player predicts for the group. */
export const PREDICT = 3;
/** Points for a predicted choice that made the group's top 3... */
export const IN_TOP = 100;
/** ...and this much more if it's in exactly the spot you said. */
export const EXACT_BONUS = 200;

export interface Ranked {
  choice: string;
  /** Rank points from everyone's picks (#1 = RANK points ... #RANK = 1). */
  points: number;
  /** How many people ranked it #1. */
  firsts: number;
  /** How many people ranked it at all. */
  pickers: number;
}

/**
 * The group's ranking of `choices` from everyone's ordered picks. Ties go to the choice with
 * more #1 picks, then more people picking it, then whichever is listed first (so it's stable).
 */
export function rankChoices(choices: readonly string[], picks: readonly (readonly string[])[]): Ranked[] {
  const rows = choices.map((choice, order) => ({ choice, points: 0, firsts: 0, pickers: 0, order }));
  const byChoice = new Map(rows.map((r) => [r.choice, r]));
  for (const list of picks) {
    list.slice(0, RANK).forEach((c, i) => {
      const r = byChoice.get(c);
      if (!r) return;
      r.points += RANK - i;
      r.pickers++;
      if (i === 0) r.firsts++;
    });
  }
  return rows
    .sort((a, b) => b.points - a.points || b.firsts - a.firsts || b.pickers - a.pickers || a.order - b.order)
    .map(({ choice, points, firsts, pickers }) => ({ choice, points, firsts, pickers }));
}

export type Hit = 'exact' | 'in' | 'miss';

/** Score a prediction of the group's top 3 (in order) against the real top 3. */
export function scorePrediction(top: readonly string[], predicted: readonly string[]): { total: number; hits: Hit[] } {
  const top3 = top.slice(0, PREDICT);
  const hits = predicted.slice(0, PREDICT).map((c, i): Hit => (top3[i] === c ? 'exact' : top3.includes(c) ? 'in' : 'miss'));
  const total = hits.reduce((sum, h) => sum + (h === 'exact' ? IN_TOP + EXACT_BONUS : h === 'in' ? IN_TOP : 0), 0);
  return { total, hits };
}

/** A phone's ranking, if it's valid: exactly `n` different choices from `choices`. */
export function cleanRanking(raw: unknown, choices: readonly string[], n: number): string[] | null {
  if (!Array.isArray(raw) || raw.length !== n) return null;
  const set = new Set(choices);
  const out = raw.filter((c): c is string => typeof c === 'string' && set.has(c));
  return out.length === n && new Set(out).size === n ? out : null;
}
