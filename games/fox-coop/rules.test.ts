// Fox in the Coop rules: votes and who wins. (The ship itself is tested in sim.test.ts.) Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SPACE_COOP } from './map.ts';
import { COOP, eject, foxCount, taskProgress, tally, winner } from './rules.ts';
import { createWorld, henById, type World } from './sim.ts';

/** A world where `fox` is the fox and everyone else is crew. */
function world(ids: string[], fox: string): World {
  const w = createWorld(SPACE_COOP, ids, 0);
  for (const h of w.hens) h.fox = h.id === fox;
  return w;
}
const hen = (w: World, id: string) => henById(w, id)!;

test('one fox, or two from 7 players', () => {
  assert.equal(foxCount(4), 1);
  assert.equal(foxCount(6), 1);
  assert.equal(foxCount(7), 2);
  assert.equal(foxCount(8), 2);
  for (const n of [4, 6, 7, 8]) {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    assert.equal(createWorld(SPACE_COOP, ids, 0).hens.filter((h) => h.fox).length, foxCount(n));
  }
});

test('votes: most votes goes out; a tie or Skip means nobody', () => {
  assert.equal(tally(new Map([['a', 'x'], ['b', 'x'], ['c', 'y']])), 'x');
  assert.equal(tally(new Map([['a', 'x'], ['b', 'y']])), null);
  assert.equal(tally(new Map([['a', 'skip'], ['b', 'skip'], ['c', 'x']])), null);
  assert.equal(tally(new Map()), null);
});

test('who wins: tasks done or all foxes out for the crew; foxes once they match the crew', () => {
  const w = world(['a', 'b', 'c', 'fox'], 'fox');
  assert.equal(winner(w), null);
  for (const c of w.hens) if (!c.fox) for (const t of c.tasks) t.done = true;
  assert.equal(winner(w), 'crew');

  const w2 = world(['a', 'b', 'c', 'fox'], 'fox');
  hen(w2, 'a').alive = false;
  assert.equal(winner(w2), null);
  hen(w2, 'b').alive = false;
  assert.equal(winner(w2), 'foxes', 'one fox, one hen left');

  const w3 = world(['a', 'b', 'c', 'fox'], 'fox');
  eject(w3, 'fox');
  assert.equal(winner(w3), 'crew');
  assert.ok(hen(w3, 'fox').ejected);

  const w4 = world(['a', 'b', 'c', 'fox'], 'fox');
  w4.meltdown = true;
  assert.equal(winner(w4), 'foxes');
});

test('fox tasks never count; crew sent out the hatch (or gone) don’t block the win', () => {
  const w = world(['a', 'b', 'c', 'fox'], 'fox');
  for (const t of hen(w, 'fox').tasks) t.done = true;
  assert.deepEqual(taskProgress(w), { done: 0, total: 3 * COOP.tasksEach });
  for (const id of ['a', 'b']) for (const t of hen(w, id).tasks) t.done = true;
  assert.equal(winner(w), null, 'c still has tasks');
  eject(w, 'c');
  assert.deepEqual(taskProgress(w), { done: 2 * COOP.tasksEach, total: 2 * COOP.tasksEach });
  assert.equal(winner(w), 'crew');
  const w2 = world(['a', 'b', 'c', 'fox'], 'fox');
  for (const id of ['a', 'b']) for (const t of hen(w2, id).tasks) t.done = true;
  assert.equal(winner(w2, (id) => id === 'c'), 'crew');
});
