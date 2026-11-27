// Drawings travel as strokes (compact, scalable), not images.
// Coordinates are integers on a 0..1000 square canvas.

export interface Stroke {
  c: string; // color
  w: number; // width (canvas units)
  p: number[]; // x0, y0, x1, y1, ...
}

export interface Drawing {
  strokes: Stroke[];
}

export const DRAW_COLORS = ['#1a0b2e', '#ff4d6d', '#ff9f1c', '#ffd60a', '#4ade80', '#22d3ee', '#4361ee', '#b5179e', '#8d5524', '#ffffff'];
export const DRAW_WIDTHS = [6, 14, 30];
const MAX_POINTS = 12_000;
const MAX_STROKES = 400;

/** Validate untrusted drawing data from a phone. Returns null if it's not a drawing. */
export function cleanDrawing(input: unknown): Drawing | null {
  const strokes = (input as Drawing | null)?.strokes;
  if (!Array.isArray(strokes)) return null;
  const out: Stroke[] = [];
  let points = 0;
  for (const s of strokes.slice(0, MAX_STROKES)) {
    if (!s || !Array.isArray(s.p) || typeof s.c !== 'string') continue;
    const c = DRAW_COLORS.includes(s.c) ? s.c : DRAW_COLORS[0];
    const w = DRAW_WIDTHS.includes(s.w) ? s.w : DRAW_WIDTHS[1];
    const p = s.p
      .slice(0, Math.max(0, (MAX_POINTS - points) * 2))
      .map((n) => Math.max(0, Math.min(1000, Math.round(Number(n) || 0))));
    if (p.length % 2) p.pop();
    if (p.length < 2) continue;
    points += p.length / 2;
    out.push({ c, w, p });
  }
  return { strokes: out };
}

export const isBlankDrawing = (d: Drawing | null | undefined) => !d || d.strokes.length === 0;
