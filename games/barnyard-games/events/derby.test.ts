// Home run derby rules. Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DERBY, derbyTotal, planPitch, swingResult } from './derby.ts';

const half = () => 0.5; // no randomness
const pitch = planPitch(1, 0, 0, half);
/** Swing `e` ms from perfect. */
const at = (e: number) => DERBY.lag + e;

test('a swing right on time is a long home run to centre, even a gentle one', () => {
  const h = swingResult(pitch, at(0), 0, half);
  assert.equal(h.result, 'homer');
  assert.ok(h.distance >= 420, `${h.distance}`);
  assert.ok(Math.abs(h.angle) < 5);
  assert.ok(swingResult(pitch, at(0), 1, half).distance > h.distance, 'swinging harder adds a little');
  assert.ok(swingResult(pitch, at(0), 1, half).distance < h.distance * 1.15, '...only a little');
});

test('early pulls it, late goes the other way, and the sweet spot is about ±40 ms', () => {
  const early = swingResult(pitch, at(-60), 0.5, half);
  const late = swingResult(pitch, at(60), 0.5, half);
  assert.ok(early.angle < -10 && late.angle > 10, `${early.angle} ${late.angle}`);
  assert.equal(swingResult(pitch, at(-35), 0.5, half).result, 'homer');
  assert.equal(swingResult(pitch, at(35), 0.5, half).result, 'homer');
});

test('farther off is a shorter hit, then a foul, then a whiff', () => {
  const d = (e: number) => swingResult(pitch, at(e), 0.5, half);
  assert.ok(d(100).distance < d(50).distance);
  assert.equal(d(100).result, 'hit');
  assert.equal(d(-170).result, 'foul');
  assert.equal(d(250).result, 'whiff');
  assert.equal(d(250).distance, 0);
});

test('a mistimed whiff says which way it was off; fair hits and fouls carry no call', () => {
  assert.equal(swingResult(pitch, at(-250), 0.5, half).timing, 'early');
  assert.equal(swingResult(pitch, at(250), 0.5, half).timing, 'late');
  assert.equal(swingResult(pitch, at(-170), 0.5, half).timing, undefined);
  assert.equal(swingResult(pitch, at(0), 0.5, half).timing, undefined);
});

test('the score is the total of fair balls only', () => {
  const hits = [swingResult(pitch, at(0), 0.5, half), swingResult(pitch, at(-170), 0.5, half), swingResult(pitch, at(400), 0.5, half)];
  assert.equal(derbyTotal(hits), hits[0].distance);
});

test('pitches: gentle at first, then a mix; the ball always arrives after the windup', () => {
  for (let n = 0; n < DERBY.pitches; n++) {
    const p = planPitch(n, n, 1000);
    assert.equal(p.releaseAt - p.windupAt, DERBY.windupMs);
    assert.ok(p.arriveAt - p.releaseAt >= 700 && p.arriveAt - p.releaseAt <= 1600);
    if (n < 3) assert.equal(p.kind, 'lob');
  }
});
