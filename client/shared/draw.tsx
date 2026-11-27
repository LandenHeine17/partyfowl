// Drawing on phones (DrawPad) and showing drawings on the TV (DrawingView).
// Drawings are strokes on a 0..1000 square, so they look the same at any size.

import { useEffect, useRef, useState } from 'react';
import { DRAW_COLORS, DRAW_WIDTHS, type Drawing, type Stroke } from '../../shared/drawing.ts';

const MAX_POINTS = 11_000;

function paintStroke(ctx: CanvasRenderingContext2D, s: Stroke, scale: number, upTo = s.p.length) {
  ctx.strokeStyle = s.c;
  ctx.fillStyle = s.c;
  ctx.lineWidth = s.w * scale;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const n = Math.min(upTo, s.p.length);
  if (n <= 2) {
    // a dot
    ctx.beginPath();
    ctx.arc(s.p[0] * scale, s.p[1] * scale, (s.w * scale) / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(s.p[0] * scale, s.p[1] * scale);
  for (let i = 2; i < n; i += 2) ctx.lineTo(s.p[i] * scale, s.p[i + 1] * scale);
  ctx.stroke();
}

/** Size a canvas to its CSS box at device resolution. Returns the drawing scale (px per unit). */
function fit(canvas: HTMLCanvasElement): number {
  const size = canvas.clientWidth;
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(size * dpr)) {
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return size / 1000;
}

function paintAll(canvas: HTMLCanvasElement, strokes: Stroke[], pointsBudget = Infinity) {
  const scale = fit(canvas);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 1000 * scale, 1000 * scale);
  let left = pointsBudget;
  for (const s of strokes) {
    if (left <= 0) break;
    paintStroke(ctx, s, scale, Math.min(s.p.length, left * 2));
    left -= s.p.length / 2;
  }
}

/**
 * Shows a drawing. replayMs > 0 animates it stroke by stroke (for the big reveal on the TV).
 */
export function DrawingView({ drawing, replayMs = 0, className = '' }: { drawing: Drawing | null; replayMs?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const strokes = drawing?.strokes ?? [];
    const total = strokes.reduce((n, s) => n + s.p.length / 2, 0);
    let raf = 0;
    if (replayMs > 0 && total > 0) {
      const t0 = performance.now();
      const step = (t: number) => {
        const f = Math.min(1, (t - t0) / replayMs);
        paintAll(canvas, strokes, Math.ceil(total * f));
        if (f < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    } else paintAll(canvas, strokes);
    const onResize = () => paintAll(canvas, strokes);
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, [drawing, replayMs]);
  return <canvas ref={ref} className={`drawing ${className}`} />;
}

/** Finger-drawing pad for phones. Calls onChange with the full drawing after every stroke. */
export function DrawPad({ onChange, disabled = false }: { onChange: (d: Drawing) => void; disabled?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const current = useRef<Stroke | null>(null);
  const [color, setColor] = useState(DRAW_COLORS[0]);
  const [width, setWidth] = useState(DRAW_WIDTHS[1]);
  const [, rerender] = useState(0);

  const points = () => strokes.current.reduce((n, s) => n + s.p.length / 2, 0);
  const redraw = () => ref.current && paintAll(ref.current, strokes.current);
  const emit = () => onChange({ strokes: strokes.current.map((s) => ({ ...s, p: [...s.p] })) });

  useEffect(() => {
    redraw();
    const onResize = () => redraw();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const pos = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * 1000), Math.round(((e.clientY - r.top) / r.height) * 1000)];
  };

  const down = (e: React.PointerEvent) => {
    if (disabled || points() > MAX_POINTS) return;
    e.preventDefault();
    ref.current!.setPointerCapture(e.pointerId);
    const [x, y] = pos(e);
    current.current = { c: color, w: width, p: [x, y] };
    strokes.current.push(current.current);
    redraw();
  };

  const move = (e: React.PointerEvent) => {
    const s = current.current;
    if (!s || points() > MAX_POINTS) return;
    const [x, y] = pos(e);
    const lx = s.p[s.p.length - 2];
    const ly = s.p[s.p.length - 1];
    if (Math.abs(x - lx) + Math.abs(y - ly) < 6) return; // skip tiny moves
    s.p.push(Math.max(0, Math.min(1000, x)), Math.max(0, Math.min(1000, y)));
    // draw just the new segment
    const scale = ref.current!.clientWidth / 1000;
    const ctx = ref.current!.getContext('2d')!;
    paintStroke(ctx, { ...s, p: [lx, ly, s.p[s.p.length - 2], s.p[s.p.length - 1]] }, scale);
  };

  const up = () => {
    if (!current.current) return;
    current.current = null;
    emit();
    rerender((n) => n + 1);
  };

  return (
    <div className="drawpad">
      <canvas
        ref={ref}
        className="drawing drawpad-canvas"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      />
      <div className="drawpad-tools">
        <div className="drawpad-colors">
          {DRAW_COLORS.map((c) => (
            <button key={c} type="button" className={`swatch ${c === color ? 'selected' : ''}`} style={{ background: c }} onClick={() => setColor(c)} />
          ))}
        </div>
        <div className="drawpad-row">
          {DRAW_WIDTHS.map((w) => (
            <button key={w} type="button" className={`brush ${w === width ? 'selected' : ''}`} onClick={() => setWidth(w)}>
              <span style={{ width: w / 2.2 + 4, height: w / 2.2 + 4, background: color }} />
            </button>
          ))}
          <button
            type="button"
            className="btn small"
            disabled={!strokes.current.length}
            onClick={() => {
              strokes.current.pop();
              redraw();
              emit();
              rerender((n) => n + 1);
            }}
          >
            ↶ Undo
          </button>
          <button
            type="button"
            className="btn small danger"
            disabled={!strokes.current.length}
            onClick={() => {
              strokes.current = [];
              redraw();
              emit();
              rerender((n) => n + 1);
            }}
          >
            Clear
          </button>
        </div>
      </div>
    </div>
  );
}
