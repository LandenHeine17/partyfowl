// Bowling event timing: the TV shows the result, pulls back to the bowler, and only then
// does the phone say "ready". Run with: npm test
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { BowlingEvent, RETURN_MS } from './bowling-event.ts';
import type { EventHost } from './runner.ts';
import type { BowlingHost, BowlingPhone } from '../types.ts';

function setup() {
  let updates = 0;
  const ctx = { setTimer() {}, clearTimer() {}, cue() {}, stream() {}, update: () => updates++ };
  const host: EventHost = {
    ctx: ctx as unknown as EventHost['ctx'],
    ids: ['p1'],
    who: (id) => ({ id, name: id.toUpperCase(), color: '#ff0000' }),
    practicing: () => false,
    later: (ms, fn) => {
      setTimeout(() => {
        fn();
        ctx.update();
      }, ms);
    },
    done() {},
  };
  const ev = new BowlingEvent(host);
  ev.start();
  return { ev, updates: () => updates };
}

const throwBall = (ev: BowlingEvent) => ev.onAction('p1', { type: 'throw', pos: 0.2, aim: 0, speed: 0.6, spin: 0, motion: false });
const tv = (ev: BowlingEvent) => (ev.hostView() as BowlingHost).lanes[0];
const phone = (ev: BowlingEvent) => ev.playerView('p1') as Extract<BowlingPhone, { screen: 'bowl' }>;

test('after a roll the TV drops the replay first, then the phone is ready', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  try {
    const { ev, updates } = setup();
    throwBall(ev);
    const replay = tv(ev).replay;
    assert.ok(replay, 'the TV shows the replay');
    assert.equal(phone(ev).busy, true);
    const revealMs = replay.data.secs * 1000;
    const resultMs = revealMs + 1300;

    // The pins fall on the TV: the result is revealed.
    mock.timers.tick(revealMs);
    assert.equal(updates(), 1, 'a view update is pushed at the reveal');
    assert.equal(tv(ev).rolls.length, 1);

    // The result has been up long enough: a view update goes out without the replay.
    mock.timers.tick(resultMs - revealMs);
    assert.equal(updates(), 2, 'a view update is pushed when the TV should pull back');
    assert.equal(tv(ev).replay, null);
    assert.equal(phone(ev).busy, true, 'the phone waits while the camera pulls back');
    assert.equal(phone(ev).label, replay.label, 'the phone still shows the result');

    // A throw now is ignored.
    throwBall(ev);
    assert.equal(tv(ev).rolls.length, 1);

    // The camera is back: another update, and the phone can roll.
    mock.timers.tick(RETURN_MS);
    assert.equal(updates(), 3);
    assert.equal(phone(ev).busy, false);
    throwBall(ev);
    assert.ok(tv(ev).replay, 'the second roll is accepted');
  } finally {
    mock.timers.reset();
  }
});

test("the phone and scorecard don't show the result until the TV pins have fallen", () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  try {
    const { ev } = setup();
    const before = phone(ev);
    throwBall(ev);
    const replay = tv(ev).replay!;
    const p = phone(ev);
    assert.equal(p.busy, true);
    assert.deepEqual(p.standing, before.standing, 'all pins still standing on the phone');
    assert.equal(p.label, null);
    assert.equal(p.last, null);
    assert.equal(p.total, 0);
    assert.equal(tv(ev).rolls.length, 0, 'the TV scorecard waits too');

    mock.timers.tick(replay.data.secs * 1000);
    const after = phone(ev);
    assert.notEqual(after.revealId, p.revealId);
    assert.equal(tv(ev).rolls.length, 1);
    assert.equal(after.last, tv(ev).rolls[0]);
  } finally {
    mock.timers.reset();
  }
});
