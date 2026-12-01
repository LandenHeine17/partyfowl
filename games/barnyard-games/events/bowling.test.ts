// Bowling rules. Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FRAMES, PIN_SPOTS, position, scoreFrames, simulateThrow } from './bowling.ts';

const ALL = PIN_SPOTS.map((_, i) => i);

test('a perfect game (all strikes, 5 frames plus 2 bonus rolls) is 150', () => {
  const rolls = Array(FRAMES + 2).fill(10);
  assert.equal(scoreFrames(rolls).at(-1), 150);
  assert.equal(position(rolls).done, true);
});

test('spares add the next roll, open frames are just their pins', () => {
  // 7/3 spare, then 4 and 2, then three open frames of 3 and 3
  const rolls = [7, 3, 4, 2, 3, 3, 3, 3, 3, 3];
  assert.deepEqual(scoreFrames(rolls), [14, 20, 26, 32, 38]);
  assert.equal(position(rolls).done, true);
});

test('the last frame gives bonus rolls only for a strike or spare', () => {
  const open = [0, 0, 0, 0, 0, 0, 0, 0, 4, 5];
  assert.equal(position(open).done, true);
  const spare = [0, 0, 0, 0, 0, 0, 0, 0, 4, 6];
  assert.equal(position(spare).done, false);
  assert.equal(position([...spare, 7]).done, true);
  assert.equal(scoreFrames([...spare, 7]).at(-1), 17);
});

test('scores that depend on future rolls are not shown yet', () => {
  assert.deepEqual(scoreFrames([10, 3]), [null, null, null, null, null]);
  assert.deepEqual(scoreFrames([10, 3, 4]), [17, 24, null, null, null]);
});

test('position tracks frames and when a fresh rack is set up', () => {
  assert.deepEqual(position([]), { frame: 0, roll: 0, done: false, freshRack: true });
  assert.deepEqual(position([7]), { frame: 0, roll: 1, done: false, freshRack: false });
  assert.deepEqual(position([7, 2]), { frame: 1, roll: 0, done: false, freshRack: true });
  assert.deepEqual(position([10]), { frame: 1, roll: 0, done: false, freshRack: true });
});

test('a hard throw straight at the head pin knocks most pins down', () => {
  let total = 0;
  for (let i = 0; i < 20; i++) total += simulateThrow({ pos: 0, aim: 0, speed: 0.9, spin: 0 }, ALL).knocked.length;
  assert.ok(total / 20 >= 6, `average ${total / 20}`);
});

test('a ball aimed off the lane ends up in the gutter and knocks nothing', () => {
  const r = simulateThrow({ pos: 1, aim: 0.08, speed: 0.5, spin: 1 }, ALL);
  assert.equal(r.gutter, true);
  assert.equal(r.knocked.length, 0);
});

test('spin curves the ball the way it says', () => {
  const end = (spin: number) => {
    const r = simulateThrow({ pos: 0, aim: 0, speed: 0.4, spin }, []);
    return r.replay.ball.find((b) => b[1] >= 55)![0];
  };
  assert.ok(end(0.6) > 0.3, `${end(0.6)}`);
  assert.ok(end(-0.6) < -0.3);
  assert.ok(Math.abs(end(0)) < 0.01);
});

test('only standing pins can be knocked down', () => {
  const r = simulateThrow({ pos: 0, aim: 0, speed: 1, spin: 0 }, [6, 9]); // two corner pins left
  assert.ok(r.knocked.every((id) => id === 6 || id === 9));
});

test('replays are short and well formed', () => {
  const r = simulateThrow({ pos: -0.3, aim: 0.02, speed: 0.7, spin: 0.4 }, ALL);
  assert.ok(r.replay.secs > 1.5 && r.replay.secs < 8);
  assert.equal(r.replay.ball.length, r.replay.pins.length);
  for (const f of r.replay.pins) assert.equal(f.length, 10);
  for (const v of r.replay.ball.flat()) assert.ok(Number.isFinite(v));
});

/** Where to stand so the ball (with this spin and speed) reaches the head pin at board x. */
function standFor(x: number, spin: number, speed: number) {
  const at = (pos: number) => simulateThrow({ pos, aim: 0, speed, spin }, []).replay.ball.find((b) => b[1] >= 60)![0];
  let lo = -1;
  let hi = 1;
  for (let i = 0; i < 25; i++) {
    const m = (lo + hi) / 2;
    if (at(m) < x) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

test('a hook into the pocket strikes far more often than a dead-straight head-on hit', () => {
  const strikes = (th: { pos: number; aim: number; speed: number; spin: number }) => {
    let n = 0;
    for (let i = 0; i < 40; i++) if (simulateThrow(th, ALL).knocked.length === 10) n++;
    return n;
  };
  const pocket = strikes({ pos: standFor(0.25, -0.6, 0.7), aim: 0, speed: 0.7, spin: -0.6 });
  const headOn = strikes({ pos: 0, aim: 0, speed: 0.7, spin: 0 });
  assert.ok(pocket >= 24, `pocket ${pocket}/40`);
  assert.ok(headOn <= 16, `head-on ${headOn}/40`);
});

test('the gentlest roll still reaches the pins, and the ball slows down on the way', () => {
  const r = simulateThrow({ pos: 0, aim: 0, speed: 0, spin: 0 }, []);
  const b = r.replay.ball;
  assert.ok(b.at(-1)![1] > 64, `ended at ${b.at(-1)![1]}`);
  const early = b[3][1] - b[2][1];
  const i = b.filter((p) => p[1] < 58).length - 1; // the last frame before the deck
  const late = b[i][1] - b[i - 1][1];
  assert.ok(late < early, `${early} -> ${late}`);
});

test('pins knocked sideways bounce off the kickbacks instead of vanishing', () => {
  // A light hit on the right: pins fly toward the right wall.
  let bounced = 0;
  for (let i = 0; i < 20; i++) {
    const r = simulateThrow({ pos: standFor(0.8, 0, 0.9), aim: 0, speed: 0.9, spin: 0 }, ALL);
    const wall = 1.75 + 0.45;
    const last = r.replay.pins.at(-1)!;
    if (last.some(([x, y]) => Math.abs(x) <= wall && Math.abs(x) > wall - 0.3 && y > 59)) bounced++;
  }
  assert.ok(bounced > 0, 'no pin ever came to rest against a kickback');
});
