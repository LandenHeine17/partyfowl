// Spin Cycle rules. Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anywhereToPlace, canPlace, cleanAnswer, land, newWheel, place, slotValue, spinFrom, WHEEL, wedgesFor, type Question } from './rules.ts';

const GOLDEN = 4;
const STEAL = 10;
const ROTTEN = 15;

test('wedges: claim an empty slot, grow your own, never take someone else’s', () => {
  const w = newWheel();
  assert.ok(place(w, 'a', 0));
  assert.equal(slotValue(w[0]), 100);
  assert.ok(place(w, 'a', 0));
  assert.ok(place(w, 'a', 0));
  assert.equal(slotValue(w[0]), 450);
  assert.equal(place(w, 'a', 0), false, 'already full size');
  assert.equal(place(w, 'b', 0), false, 'not yours');
  assert.equal(canPlace(w, 'a', STEAL), false);
  assert.equal(canPlace(w, 'a', ROTTEN), false);
  assert.ok(place(w, 'b', GOLDEN));
  assert.equal(slotValue(w[GOLDEN]), 200, 'golden pays double');
});

test('landing pays the owner, and the wedges either side a quarter', () => {
  const w = newWheel();
  place(w, 'a', 7);
  place(w, 'a', 7);
  place(w, 'b', 6);
  place(w, 'c', 8);
  const out = land(w, 7, 'z', new Map());
  assert.deepEqual(out.pays, [
    { id: 'a', points: 250, why: 'landed' },
    { id: 'b', points: 25, why: 'next' },
    { id: 'c', points: 25, why: 'next' },
  ]);
  // Wraps around the ends of the wheel.
  place(w, 'd', WHEEL.slots - 1);
  assert.deepEqual(land(w, 0, 'z', new Map()).pays, [{ id: 'd', points: 25, why: 'next' }]);
});

test('steal takes from the leader (not the spinner); rotten egg clears the spinner’s wedges', () => {
  const w = newWheel();
  const scores = new Map([['a', 900], ['b', 400], ['spinner', 1000]]);
  const s = land(w, STEAL, 'spinner', scores);
  assert.equal(s.robbed, 'a');
  assert.deepEqual(s.pays, [
    { id: 'spinner', points: WHEEL.steal, why: 'steal' },
    { id: 'a', points: -WHEEL.steal, why: 'steal' },
  ]);
  place(w, 'spinner', 1);
  place(w, 'spinner', 2);
  place(w, 'a', 3);
  const r = land(w, ROTTEN, 'spinner', scores);
  assert.equal(r.rotten, 'spinner');
  assert.equal(w[1].owner, null);
  assert.equal(w[3].owner, 'a', 'other players keep theirs');
});

test('a harder flick spins further, and lands where it says', () => {
  for (let i = 0; i < 50; i++) {
    const s = spinFrom(3.5, Math.random());
    assert.equal(s.landed, Math.floor(s.to) % WHEEL.slots);
    assert.ok(s.to - s.from >= WHEEL.slots * 2);
  }
  assert.ok(spinFrom(0, 1, () => 0).to > spinFrom(0, 0, () => 0).to + WHEEL.slots * 3);
});

test('wedges for each kind of question', () => {
  const choice: Question = { kind: 'choice', q: '?', options: ['a', 'b', 'c', 'd'], answer: 2 };
  assert.deepEqual([...wedgesFor(choice, [{ id: 'x', answer: 1 }, { id: 'y', answer: 2 }, { id: 'z', answer: 2 }])], [['x', 0], ['y', 3], ['z', 2]]);

  const pick: Question = { kind: 'pickAll', q: '?', options: ['a', 'b', 'c', 'd', 'e', 'f'], answers: [0, 2, 4] };
  const p = wedgesFor(pick, [{ id: 'all', answer: [0, 2, 4] }, { id: 'mixed', answer: [0, 2, 1] }, { id: 'spray', answer: [0, 1, 2, 3, 4, 5] }]);
  assert.deepEqual([...p], [['all', 3], ['mixed', 1], ['spray', 0]]);

  const closest: Question = { kind: 'closest', q: '?', answer: 206 };
  const c = wedgesFor(closest, [{ id: 'a', answer: 200 }, { id: 'b', answer: 212 }, { id: 'c', answer: 150 }, { id: 'd', answer: 300 }, { id: 'e', answer: 5000 }]);
  assert.deepEqual([...c], [['a', 3], ['b', 3], ['c', 1], ['d', 0], ['e', 0]]);
  // Years: within a century counts; guessing 0 doesn't.
  const year: Question = { kind: 'closest', q: '?', answer: 1969 };
  assert.deepEqual([...wedgesFor(year, [{ id: 'near', answer: 1972 }, { id: 'zero', answer: 0 }, { id: 'far', answer: 1800 }])], [['near', 3], ['zero', 0], ['far', 0]]);

  const order: Question = { kind: 'order', q: '?', items: ['w', 'x', 'y', 'z'], from: 'small', to: 'big' };
  const o = wedgesFor(order, [{ id: 'right', answer: ['w', 'x', 'y', 'z'] }, { id: 'swap', answer: ['x', 'w', 'y', 'z'] }, { id: 'none', answer: ['z', 'y', 'x', 'w'] }]);
  assert.deepEqual([...o], [['right', 3], ['swap', 2], ['none', 0]]);
});

test('answers from phones are checked', () => {
  const order: Question = { kind: 'order', q: '?', items: ['w', 'x', 'y', 'z'], from: 'a', to: 'b' };
  assert.equal(cleanAnswer(order, ['w', 'w', 'y', 'z']), null);
  assert.equal(cleanAnswer({ kind: 'choice', q: '?', options: ['a', 'b'], answer: 0 }, 5), null);
  assert.equal(cleanAnswer({ kind: 'closest', q: '?', answer: 5 }, 'five'), null);
  assert.deepEqual(cleanAnswer({ kind: 'pickAll', q: '?', options: ['a', 'b', 'c'], answers: [0] }, [1, 1, 2]), [1, 2]);
});

test('a game reaches the target in a party-sized number of rounds, for any group size', () => {
  for (const n of [3, 8]) {
    let rounds = 0;
    for (let g = 0; g < 60; g++) rounds += simulate(n);
    const avg = rounds / 60;
    assert.ok(avg >= 10 && avg <= 18, `${n} players: ${avg} rounds`);
  }
});

/** Play a game with random answers and placements; returns how many rounds it took. */
function simulate(n: number) {
  const ids = Array.from({ length: n }, (_, i) => 'p' + i);
  const scores = new Map(ids.map((id) => [id, 0]));
  const wheel = newWheel();
  let pos = 0;
  for (let round = 1; round <= 60; round++) {
    const earned = ids.map((id) => ({ id, w: [0, 1, 1, 2, 2, 3][Math.floor(Math.random() * 6)] }));
    for (const { id, w } of earned) {
      for (let k = 0; k < w; k++) {
        const free = wheel.map((_, i) => i).filter((i) => canPlace(wheel, id, i));
        if (!anywhereToPlace(wheel, id)) scores.set(id, scores.get(id)! + WHEEL.banked);
        else place(wheel, id, free[Math.floor(Math.random() * free.length)]);
      }
    }
    const spinner = [...earned].sort((a, b) => b.w - a.w)[0].id;
    const s = spinFrom(pos, Math.random());
    pos = s.to % WHEEL.slots;
    for (const p of land(wheel, s.landed, spinner, scores).pays) scores.set(p.id, scores.get(p.id)! + p.points);
    if ([...scores.values()].some((v) => v >= WHEEL.target)) return round;
  }
  return 60;
}
