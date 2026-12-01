// Mini golf physics and holes. Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anyMoving, GOLF, makeCourse, powerFor, putt, step, type Course } from './golf.ts';
import { HOLES, type Hole, type Pt } from './golf-holes.ts';

const flat: Hole = { name: 'test', par: 2, tee: [4, 9], cup: [20, 9], outline: [[2, 5], [30, 5], [30, 13], [2, 13]] };

/** Run until everything has stopped (or 30 s). */
function settle(c: Course) {
  for (let t = 0; t < 30 && anyMoving(c); t += 0.1) step(c, 0.1);
}

const angleTo = (b: { x: number; y: number }, [x, y]: Pt) => Math.atan2(y - b.y, x - b.x);

test('a putt at the right pace drops; one far too hard skims over the cup', () => {
  const c = makeCourse(flat, ['a']);
  const b = c.balls[0];
  putt(c, 'a', 0, powerFor(16.3));
  settle(c);
  assert.equal(b.state, 'holed');

  const c2 = makeCourse(flat, ['a']);
  putt(c2, 'a', 0, 1);
  step(c2, 1.2);
  assert.notEqual(c2.balls[0].state, 'holed', 'a full-power putt should not drop');
});

test('walls bounce the ball back and it always comes to rest', () => {
  const c = makeCourse(flat, ['a']);
  const b = c.balls[0];
  putt(c, 'a', -Math.PI / 2 + 0.3, 1); // up into the top wall at an angle
  step(c, 0.6);
  assert.ok(b.vy > 0, 'moving back down after hitting the top wall');
  settle(c);
  assert.equal(b.state, 'still');
  assert.ok(b.x > 2 && b.x < 30 && b.y > 5 && b.y < 13, `inside the walls: ${b.x}, ${b.y}`);
});

test('water costs the stroke and puts you back where you putted from', () => {
  const hole: Hole = { ...flat, water: [{ x: 10, y: 5, w: 4, h: 8 }] };
  const c = makeCourse(hole, ['a']);
  const b = c.balls[0];
  const start = [b.x, b.y];
  putt(c, 'a', 0, 0.6);
  settle(c);
  assert.deepEqual([b.x, b.y], start);
  assert.equal(b.strokes, 1);
  assert.equal(b.splashes, 1);
  assert.equal(b.state, 'still');
});

test('a ball that uses its last stroke without holing is out', () => {
  const c = makeCourse(flat, ['a']);
  const b = c.balls[0];
  for (let i = 0; i < GOLF.maxStrokes; i++) {
    assert.equal(putt(c, 'a', Math.PI, 0.05), true); // tiny putts away from the cup
    settle(c);
  }
  assert.equal(b.state, 'out');
  assert.equal(putt(c, 'a', 0, 0.5), false);
});

test('balls bump each other', () => {
  const c = makeCourse(flat, ['a', 'b']);
  const [a, b] = c.balls;
  b.x = a.x + 3;
  b.y = a.y;
  putt(c, 'a', 0, 0.5);
  settle(c);
  assert.ok(b.x > a.x + 3.5, 'the other ball got knocked along');
});

// Every hole can be played: aim at each waypoint (or the cup), roll it about the right distance.
const ROUTES: Pt[][] = [
  [],
  [[20.5, 13]],
  [[20, 11]],
  [[8, 4], [23, 4]],
  [[9, 5.3], [22.5, 5.3]],
  [[14, 9], [19, 9]],
];

test('every hole can be holed within the stroke limit by sensible putts', () => {
  HOLES.forEach((hole, h) => {
    const c = makeCourse(hole, ['a']);
    const b = c.balls[0];
    const route = [...ROUTES[h]];
    while (b.state === 'still') {
      while (route.length && Math.hypot(route[0][0] - b.x, route[0][1] - b.y) < 1.8) route.shift();
      const target = route[0] ?? hole.cup;
      const dist = Math.hypot(target[0] - b.x, target[1] - b.y);
      putt(c, 'a', angleTo(b, target), powerFor(route.length ? dist : dist + 0.3));
      settle(c);
    }
    assert.equal(b.state, 'holed', `${hole.name}: ${b.state} after ${b.strokes} at ${b.x.toFixed(1)}, ${b.y.toFixed(1)}`);
    assert.ok(b.strokes <= hole.par + 2, `${hole.name} took ${b.strokes}`);
  });
});

test('every hole: tee and cup are inside the course and not inside a block or water', () => {
  const inside = (poly: Pt[], [x, y]: Pt) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  for (const hole of HOLES) {
    for (const p of [hole.tee, hole.cup]) {
      assert.ok(inside(hole.outline, p), `${hole.name}: ${p} outside`);
      for (const b of hole.blocks ?? []) assert.ok(!inside(b, p), `${hole.name}: ${p} in a block`);
      for (const w of hole.water ?? []) assert.ok(!(p[0] >= w.x && p[0] <= w.x + w.w && p[1] >= w.y && p[1] <= w.y + w.h), `${hole.name}: ${p} in water`);
    }
  }
});
