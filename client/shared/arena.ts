// Canvas helpers for real-time games on the TV: smoothing between snapshots, the top-down
// chicken, name labels and particles. Used by Flock Off and Egg Ball.
//
// Drawing happens in world units (the canvas is scaled so 1 unit = 1 world unit), with
// (0, 0) in the middle of a WORLD_W x WORLD_H arena.

export const INK = '#1a0b2e';

/** The TV draws this far in the past so there are always two snapshots to blend between. */
export const RENDER_DELAY_MS = 90;

/** Keeps the last few snapshots from ctx.stream() with the time each arrived. */
export class SnapBuffer<S> {
  private list: { at: number; snap: S }[] = [];
  push(snap: S, at = performance.now()) {
    this.list.push({ at, snap });
    if (this.list.length > 12) this.list.shift();
  }
  /**
   * The two snapshots either side of time `at`, and how far between them it is (k: 0..1).
   * `a` is null when there's nothing to blend from; just draw `b`.
   */
  around(at: number): { a: S | null; b: S; k: number } | null {
    const l = this.list;
    if (!l.length) return null;
    let i = l.length - 1;
    while (i > 0 && l[i - 1].at > at) i--;
    const b = l[i];
    const a = l[i - 1];
    if (!a || at >= b.at) return { a: null, b: b.snap, k: 1 };
    return { a: a.snap, b: b.snap, k: Math.max(0, Math.min(1, (at - a.at) / (b.at - a.at || 1))) };
  }
}

export const mix = (x: number, y: number, k: number) => x + (y - x) * k;
/** Blend two angles the short way round. */
export const turn = (x: number, y: number, k: number) => x + Math.atan2(Math.sin(y - x), Math.cos(y - x)) * k;

/**
 * Size the canvas to its box at device resolution and set up world units with (0, 0) in the
 * middle. Returns null if it has no size yet.
 */
export function beginFrame(canvas: HTMLCanvasElement, worldW: number, worldH: number, shake = 0) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(canvas.clientWidth * dpr);
  const h = Math.round(canvas.clientHeight * dpr);
  if (!w || !h) return null;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const scale = Math.min(w / worldW, h / worldH);
  const sx = (Math.random() - 0.5) * shake * scale;
  const sy = (Math.random() - 0.5) * shake * scale;
  ctx.setTransform(scale, 0, 0, scale, w / 2 + sx, h / 2 + sy);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  return ctx;
}

/** Outlined text, centered on (x, y). */
export function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string) {
  ctx.font = `${size}px 'Lilita One', 'Arial Rounded MT Bold', sans-serif`;
  ctx.textAlign = 'center';
  ctx.lineWidth = size * 0.28;
  ctx.strokeStyle = INK;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

export interface ChickenStyle {
  x: number;
  y: number;
  face: number;
  /** Body radius. */
  r: number;
  color: string;
  /** Extra spin (falling). */
  spin?: number;
  /** Shake side to side (stunned). */
  wobble?: boolean;
  /** Speed streaks behind. */
  dashing?: boolean;
  /** A thicker grey outline (a heavy or giant bird). */
  heavy?: boolean;
  /** A colored ring on the ground underneath (team color). */
  ring?: string;
  /** Drop shadow. */
  shadow?: boolean;
  time: number;
}

/** A chicken seen from above: tail, body, wings, head toward where it's facing, beak, comb. */
export function drawChicken(ctx: CanvasRenderingContext2D, c: ChickenStyle) {
  const { x, y, r, color } = c;
  if (c.shadow !== false) {
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.75, r * 1.05, r * 0.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.fill();
  }
  if (c.ring) {
    ctx.beginPath();
    ctx.arc(x, y, r * 1.45, 0, Math.PI * 2);
    ctx.lineWidth = r * 0.32;
    ctx.strokeStyle = c.ring;
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(c.face + (c.spin ?? 0) + (c.wobble ? Math.sin(c.time * 45) * 0.08 : 0));
  if (c.dashing) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.lineWidth = 0.1;
    for (const o of [-0.55, 0, 0.55]) {
      ctx.beginPath();
      ctx.moveTo(-r - 0.2, o * r);
      ctx.lineTo(-r - 1.3, o * r);
      ctx.stroke();
    }
  }
  ctx.lineWidth = c.heavy ? 0.2 : 0.13;
  ctx.strokeStyle = c.heavy ? '#5c677d' : INK;
  // tail feathers
  ctx.beginPath();
  ctx.moveTo(-r * 0.7, -r * 0.55);
  ctx.lineTo(-r * 1.5, 0);
  ctx.lineTo(-r * 0.7, r * 0.55);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.stroke();
  // body
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // wings
  ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(-r * 0.1, side * r * 0.72, r * 0.5, r * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // head
  ctx.beginPath();
  ctx.arc(r * 0.55, 0, r * 0.52, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.stroke();
  // beak
  ctx.beginPath();
  ctx.moveTo(r * 0.98, -r * 0.2);
  ctx.lineTo(r * 1.5, 0);
  ctx.lineTo(r * 0.98, r * 0.2);
  ctx.closePath();
  ctx.fillStyle = '#ff9f1c';
  ctx.fill();
  ctx.stroke();
  // comb
  ctx.beginPath();
  ctx.ellipse(r * 0.42, 0, r * 0.3, r * 0.11, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#e63946';
  ctx.fill();
  // eyes
  ctx.fillStyle = INK;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(r * 0.78, side * r * 0.27, r * 0.09, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ------------------------------------------------------------------------- particles

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
  /** ring = expanding circle, cone = swoosh arc, dot = feather/dust */
  kind: 'dot' | 'ring' | 'cone';
  angle?: number;
}

export class Particles {
  list: Particle[] = [];
  burst(x: number, y: number, n: number, speed: number, color: string, size: number, life: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.8);
      this.add({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life, max: life, color, size, kind: 'dot' });
    }
  }
  ring(x: number, y: number, color: string, size: number, life: number) {
    this.add({ x, y, vx: 0, vy: 0, life, max: life, color, size, kind: 'ring' });
  }
  cone(x: number, y: number, angle: number, color: string, size: number, life: number) {
    this.add({ x, y, vx: 0, vy: 0, life, max: life, color, size, kind: 'cone', angle });
  }
  private add(p: Particle) {
    this.list.push(p);
    if (this.list.length > 400) this.list.splice(0, this.list.length - 400);
  }
  draw(ctx: CanvasRenderingContext2D, dt: number) {
    const list = this.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.life -= dt;
      if (p.life <= 0) {
        list.splice(i, 1);
        continue;
      }
      const k = p.life / p.max; // 1 -> 0
      ctx.globalAlpha = Math.min(1, k * 1.5);
      if (p.kind === 'dot') {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.94;
        p.vy *= 0.94;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.5 + k * 0.5), 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.fill();
      } else if (p.kind === 'ring') {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 - k * 0.8), 0, Math.PI * 2);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 0.14 * k + 0.03;
        ctx.stroke();
      } else {
        const a = p.angle ?? 0;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 0.55 + p.size * (1 - k * 0.6), a - 1.1, a + 1.1);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 0.3 * k + 0.05;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }
}
