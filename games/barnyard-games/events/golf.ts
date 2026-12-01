// MINI GOLF: the physics. Pure: no sockets or timers. Course units (see golf-holes.ts).

import type { Hole, Pt, Rect } from './golf-holes.ts';

export const GOLF = {
  ballR: 0.32,
  cupR: 0.5,
  /** Rolling friction (units/s²) and drag (per second) on the green... */
  friction: 2.4,
  drag: 0.2,
  /** ...and in sand. */
  sandFriction: 16,
  sandDrag: 1.5,
  /** Hardest putt, units/s. */
  maxSpeed: 17,
  /** Slower than this over the cup drops in; faster skims over it. */
  dropSpeed: 6,
  /** Walls keep this much of the speed into them; bumpers give some back. */
  wallBounce: 0.72,
  bumperBounce: 1.15,
  stopSpeed: 0.1,
  maxStrokes: 6,
  dt: 1 / 120,
};

export type BallState = 'still' | 'moving' | 'holed' | 'out';

export interface Ball {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  state: BallState;
  /** Where the last putt was taken from (water sends you back here). */
  restX: number;
  restY: number;
  strokes: number;
  /** Times this ball has landed in water (the TV splashes when it goes up). */
  splashes: number;
}

export interface Course {
  hole: Hole;
  /** Every wall as a segment (outline, blocks), with how bouncy it is. */
  walls: { a: Pt; b: Pt; bounce: number }[];
  /** Windmill angle, radians. */
  windmill: number;
  balls: Ball[];
}

export interface StepEvents {
  holed: string[];
  splashed: string[];
  stopped: string[];
  /** Balls that used their last stroke without holing out. */
  out: string[];
}

const inRect = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/** Set up a hole with everyone's ball on (or around) the tee. */
export function makeCourse(hole: Hole, ids: readonly string[]): Course {
  const walls: Course['walls'] = [];
  const polygon = (pts: Pt[], bounce: number) => pts.forEach((p, i) => walls.push({ a: p, b: pts[(i + 1) % pts.length], bounce }));
  polygon(hole.outline, GOLF.wallBounce);
  for (const b of hole.blocks ?? []) polygon(b, GOLF.wallBounce);
  for (const line of hole.bumpers ?? []) for (let i = 0; i + 1 < line.length; i++) walls.push({ a: line[i], b: line[i + 1], bounce: GOLF.bumperBounce });
  // Tee spots: a little cluster so the balls don't start on top of each other.
  const spots = teeSpots(hole.tee, ids.length);
  return {
    hole,
    walls,
    windmill: 0,
    balls: ids.map((id, i) => ({ id, x: spots[i][0], y: spots[i][1], vx: 0, vy: 0, state: 'still', restX: spots[i][0], restY: spots[i][1], strokes: 0, splashes: 0 })),
  };
}

export function teeSpots([tx, ty]: Pt, n: number): Pt[] {
  const gap = GOLF.ballR * 2.6;
  return Array.from({ length: n }, (_, i): Pt => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const rows = Math.ceil(n / 2);
    return [tx - (col - 0.5 * Math.min(1, n - 1)) * gap, ty + (row - (rows - 1) / 2) * gap];
  });
}

/** Putt: aim in radians (0 = to the right, π/2 = down the screen), power 0..1. */
export function putt(c: Course, id: string, aim: number, power: number): boolean {
  const b = c.balls.find((x) => x.id === id);
  if (!b || b.state !== 'still' || b.strokes >= GOLF.maxStrokes) return false;
  const speed = 0.6 + (GOLF.maxSpeed - 0.6) * Math.max(0, Math.min(1, power));
  b.restX = b.x;
  b.restY = b.y;
  b.vx = Math.cos(aim) * speed;
  b.vy = Math.sin(aim) * speed;
  b.state = 'moving';
  b.strokes++;
  return true;
}

/** The power that rolls about `dist` units on the green (for bots, tests and aim hints). */
export function powerFor(dist: number): number {
  const a = GOLF.friction;
  const k = GOLF.drag;
  // Stopping distance from speed v: v/k - (a/k²)·ln(1 + k·v/a). Find v by bisection.
  const d = (v: number) => v / k - (a / (k * k)) * Math.log(1 + (k * v) / a);
  let lo = 0;
  let hi = GOLF.maxSpeed;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (d(m) < dist) lo = m;
    else hi = m;
  }
  return Math.max(0, Math.min(1, (lo - 0.6) / (GOLF.maxSpeed - 0.6)));
}

export const anyMoving = (c: Course) => c.balls.some((b) => b.state === 'moving');

/** Advance `secs` (in fixed steps). */
export function step(c: Course, secs: number): StepEvents {
  const ev: StepEvents = { holed: [], splashed: [], stopped: [], out: [] };
  const n = Math.max(1, Math.round(secs / GOLF.dt));
  for (let i = 0; i < n; i++) tick(c, ev);
  return ev;
}

function tick(c: Course, ev: StepEvents) {
  const dt = GOLF.dt;
  const { hole } = c;
  const wm = hole.windmill;
  if (wm) c.windmill = (c.windmill + wm.speed * dt) % (Math.PI * 2);
  const blades = wm
    ? [0, 1].map((k) => {
        const a = c.windmill + k * Math.PI; // two blades: when they lie flat, there's a lane each side
        return { a: [wm.x, wm.y] as Pt, b: [wm.x + Math.cos(a) * wm.len, wm.y + Math.sin(a) * wm.len] as Pt, bounce: GOLF.wallBounce, spin: wm.speed };
      })
    : [];

  // A blade sweeping into a ball that's sitting still knocks it along.
  for (const b of c.balls) if (b.state === 'still') for (const bl of blades) bounceOffSegment(b, bl.a, bl.b, bl.bounce, bl.spin, 1, wm);

  for (const b of c.balls) {
    if (b.state !== 'moving') continue;
    // Forces: slopes push, the green (or sand) slows it down.
    for (const s of hole.slopes ?? []) {
      if (inRect(s, b.x, b.y)) {
        b.vx += s.ax * dt;
        b.vy += s.ay * dt;
      }
    }
    const sand = (hole.sand ?? []).some((r) => inRect(r, b.x, b.y));
    const speed = Math.hypot(b.vx, b.vy);
    if (speed > 0) {
      const slow = ((sand ? GOLF.sandFriction : GOLF.friction) + (sand ? GOLF.sandDrag : GOLF.drag) * speed) * dt;
      const ns = Math.max(0, speed - slow);
      b.vx *= ns / speed;
      b.vy *= ns / speed;
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    // Walls, bumpers, posts, windmill blades.
    for (const w of c.walls) bounceOffSegment(b, w.a, w.b, w.bounce, 0, 0);
    for (const bl of blades) {
      // The blade moves: push the ball with it.
      bounceOffSegment(b, bl.a, bl.b, bl.bounce, bl.spin, 1, wm);
    }
    for (const p of hole.posts ?? []) bounceOffPost(b, p.x, p.y, p.r);

    // Water: back to where you putted from, and it cost you the stroke.
    if ((hole.water ?? []).some((r) => inRect(r, b.x, b.y))) {
      b.x = b.restX;
      b.y = b.restY;
      b.vx = b.vy = 0;
      b.splashes++;
      ev.splashed.push(b.id);
      settle(b, ev);
      continue;
    }

    // The cup: slow enough drops in; too fast skims over (and gets nudged by the rim).
    const dx = b.x - hole.cup[0];
    const dy = b.y - hole.cup[1];
    const d = Math.hypot(dx, dy);
    if (d < GOLF.cupR) {
      const s = Math.hypot(b.vx, b.vy);
      if (s < GOLF.dropSpeed || (d < GOLF.cupR * 0.35 && s < GOLF.dropSpeed * 1.5)) {
        b.state = 'holed';
        b.x = hole.cup[0];
        b.y = hole.cup[1];
        b.vx = b.vy = 0;
        ev.holed.push(b.id);
        continue;
      }
      // Lip: bent sideways, away from the middle (never slowed into dropping).
      const ux = b.vx / s;
      const uy = b.vy / s;
      const along = (d ? dx / d : 0) * ux + (d ? dy / d : 0) * uy;
      const px = (d ? dx / d : 0) - along * ux;
      const py = (d ? dy / d : 0) - along * uy;
      b.vx += px * s * 0.04;
      b.vy += py * s * 0.04;
    }

    if (Math.hypot(b.vx, b.vy) < GOLF.stopSpeed && !onSlope(hole, b)) settle(b, ev);
  }

  // Balls bump into each other.
  for (let i = 0; i < c.balls.length; i++) {
    for (let j = i + 1; j < c.balls.length; j++) {
      const a = c.balls[i];
      const b = c.balls[j];
      if (a.state === 'holed' || b.state === 'holed' || a.state === 'out' || b.state === 'out') continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const overlap = GOLF.ballR * 2 - d;
      if (overlap <= 0 || d === 0) continue;
      const nx = dx / d;
      const ny = dy / d;
      a.x -= (nx * overlap) / 2;
      a.y -= (ny * overlap) / 2;
      b.x += (nx * overlap) / 2;
      b.y += (ny * overlap) / 2;
      const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (rel <= 0) continue;
      const j2 = rel * 0.92; // nearly elastic, equal weights
      a.vx -= j2 * nx;
      a.vy -= j2 * ny;
      b.vx += j2 * nx;
      b.vy += j2 * ny;
      for (const x of [a, b]) if (x.state === 'still' && Math.hypot(x.vx, x.vy) > GOLF.stopSpeed) x.state = 'moving';
    }
  }
}

/** Stop the ball; if that was its last stroke, it's out. */
function settle(b: Ball, ev: StepEvents) {
  b.vx = b.vy = 0;
  b.state = b.strokes >= GOLF.maxStrokes ? 'out' : 'still';
  (b.state === 'out' ? ev.out : ev.stopped).push(b.id);
}

/** A slope strong enough to roll a still ball keeps it moving (ours aren't, so this is just a guard). */
function onSlope(hole: Hole, b: Ball) {
  return (hole.slopes ?? []).some((s) => inRect(s, b.x, b.y) && Math.hypot(s.ax, s.ay) > GOLF.friction);
}

function bounceOffSegment(b: Ball, a: Pt, c: Pt, bounce: number, spin: number, moving: number, pivot?: { x: number; y: number }) {
  const ex = c[0] - a[0];
  const ey = c[1] - a[1];
  const len2 = ex * ex + ey * ey;
  const t = len2 ? Math.max(0, Math.min(1, ((b.x - a[0]) * ex + (b.y - a[1]) * ey) / len2)) : 0;
  const px = a[0] + ex * t;
  const py = a[1] + ey * t;
  const dx = b.x - px;
  const dy = b.y - py;
  const d = Math.hypot(dx, dy);
  if (d >= GOLF.ballR || d === 0) return;
  const nx = dx / d;
  const ny = dy / d;
  b.x = px + nx * GOLF.ballR;
  b.y = py + ny * GOLF.ballR;
  // A moving wall (windmill blade): bounce relative to the blade's own speed there.
  let wx = 0;
  let wy = 0;
  if (moving && pivot) {
    wx = -spin * (py - pivot.y);
    wy = spin * (px - pivot.x);
  }
  const rvx = b.vx - wx;
  const rvy = b.vy - wy;
  const vn = rvx * nx + rvy * ny;
  if (vn >= 0) return;
  b.vx = wx + rvx - (1 + bounce) * vn * nx;
  b.vy = wy + rvy - (1 + bounce) * vn * ny;
  if (moving && b.state === 'still') b.state = 'moving';
}

function bounceOffPost(b: Ball, x: number, y: number, r: number) {
  const dx = b.x - x;
  const dy = b.y - y;
  const d = Math.hypot(dx, dy);
  const min = r + GOLF.ballR;
  if (d >= min || d === 0) return;
  const nx = dx / d;
  const ny = dy / d;
  b.x = x + nx * min;
  b.y = y + ny * min;
  const vn = b.vx * nx + b.vy * ny;
  if (vn < 0) {
    b.vx -= (1 + GOLF.wallBounce) * vn * nx;
    b.vy -= (1 + GOLF.wallBounce) * vn * ny;
  }
}
