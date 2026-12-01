// Fishing rules. Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cast, FISH, hook, newLine, pickFish, stepLine, totalWeight, WATERS, type Line } from './fishing.ts';

const DT = 0.05;

/** A seeded random number generator, so the fights are repeatable. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

/** Cast, wait for the bite, hook it. */
function hooked(power: number, rand: () => number): Line {
  const l = newLine(10);
  cast(l, power);
  for (let t = 0; t < 30 && l.stage !== 'bite'; t += DT) stepLine(l, DT, 0, rand);
  assert.equal(l.stage, 'bite');
  assert.ok(hook(l, rand));
  return l;
}

/** Fight until it's over, reeling `reel(line)` turns per second. */
function fight(l: Line, reel: (l: Line) => number, rand: () => number) {
  for (let t = 0; t < 120 && l.stage === 'fight'; t += DT) stepLine(l, DT, reel(l), rand);
  return l.result?.kind;
}

/** A sensible angler: reel hard while it rests, ease right off while it runs. */
const sensible = (l: Line) => (l.fish?.running ? 0.6 : 2.5);

test('a sensible angler lands fish of every size', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const rand = seeded(seed);
    const l = hooked(seed % 3 === 0 ? 1 : 0.5, rand);
    assert.equal(fight(l, sensible, rand), 'caught', `seed ${seed}: ${l.fish?.species.name ?? l.result?.name}`);
  }
});

test('cranking flat out against a big fish snaps the line', () => {
  let snaps = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const rand = seeded(seed);
    const l = hooked(1, rand);
    if (fight(l, () => 4, rand) === 'snapped') snaps++;
  }
  assert.ok(snaps >= 8, `${snaps}/10`);
});

test('not reeling at all lets it swim off', () => {
  const rand = seeded(3);
  assert.equal(fight(hooked(0.7, rand), () => 0, rand), 'escaped');
});

test('too slow to hook: it gets away, and you are still waiting for the next one', () => {
  const rand = seeded(5);
  const l = newLine(10);
  cast(l, 0.5);
  for (let t = 0; t < 30 && l.stage !== 'bite'; t += DT) stepLine(l, DT, 0, rand);
  for (let t = 0; t < FISH.biteWindow + 0.1; t += DT) stepLine(l, DT, 0, rand);
  assert.equal(l.stage, 'waiting');
  assert.equal(l.result?.kind, 'missed');
});

test('reeling an empty line brings the bobber back to cast again', () => {
  const l = newLine(10);
  cast(l, 1);
  for (let t = 0; t < 1; t += DT) stepLine(l, DT, 0);
  assert.equal(l.stage, 'waiting');
  for (let t = 0; t < 10 && l.stage === 'waiting'; t += DT) stepLine(l, DT, 2);
  assert.equal(l.stage, 'idle');
});

test('deep water has bigger fish', () => {
  const avg = (out: number) => {
    const rand = seeded(9);
    let s = 0;
    for (let i = 0; i < 200; i++) s += pickFish(out, rand)!.weight;
    return s / 200;
  };
  assert.ok(avg(12) > avg(7) && avg(7) > avg(3) * 2, `${avg(3)} ${avg(7)} ${avg(12)}`);
  assert.equal(WATERS.length, 3);
});

test('catches add up', () => {
  const l = newLine(5);
  l.catches.push({ name: 'Bass', weight: 2.3 }, { name: 'Pike', weight: 5.15 });
  assert.equal(totalWeight(l), 7.5);
});
