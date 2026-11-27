// Headless checks of the arena rules. Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAPS, onFloor, shrinkAt } from './maps.ts';
import { createSim, snapshot, step, TICK, TUNE, type Input, type Sim } from './sim.ts';

const barnyard = MAPS.find((m) => m.id === 'barnyard')!;
const idle = (): Input => ({ mx: 0, my: 0, shove: false, dashN: 0, shoveN: 0 });
const run = (sim: Sim, inputs: Map<string, Input>, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / TICK); i++) step(sim, inputs);
};
/** Two birds side by side in the middle of the barnyard (away from the bumpers), a facing b. */
function duel() {
  const sim = createSim(barnyard, ['a', 'b'], () => 0.5);
  const [a, b] = sim.birds;
  Object.assign(a, { x: -0.7, y: 5, face: 0 });
  Object.assign(b, { x: 0.7, y: 5, face: Math.PI });
  return { sim, a, b, inputs: new Map<string, Input>([['a', idle()], ['b', idle()]]) };
}

test('every map: spawns are on the floor and apart from each other', () => {
  for (const map of MAPS) {
    assert.ok(map.spawns.length >= 8, map.id);
    map.spawns.forEach(([x, y], i) => {
      assert.ok(onFloor(map, 1, x, y), `${map.id} spawn ${i} is off the floor`);
      for (const [x2, y2] of map.spawns.slice(i + 1)) assert.ok(Math.hypot(x - x2, y - y2) > 2 * TUNE.radius + 0.5, `${map.id} spawns overlap`);
      for (const h of map.hazards) if (h.k === 'bumper') assert.ok(Math.hypot(x - h.x, y - h.y) > h.r + 1, `${map.id} spawn ${i} is on a bumper`);
    });
  }
});

test('the floor only ever shrinks, and is gone in the end', () => {
  let last = 1;
  for (let t = 0; t <= 60; t += 0.5) {
    const s = shrinkAt(t);
    assert.ok(s <= last + 1e-9);
    last = s;
  }
  assert.equal(shrinkAt(0), 1);
  assert.equal(shrinkAt(60), 0);
});

test('nobody falls just standing at their spawn when the round starts', () => {
  for (const map of MAPS) {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const sim = createSim(map, ids, () => 0.5);
    run(sim, new Map(), 1.5);
    assert.deepEqual(sim.birds.map((b) => b.state), ids.map(() => 'alive'), map.id);
  }
});

test('a shove pushes the bird in front, and a charged one pushes harder', () => {
  const pushed = (hold: number) => {
    const { sim, b, inputs } = duel();
    inputs.get('a')!.shove = true;
    run(sim, inputs, hold);
    inputs.get('a')!.shove = false;
    step(sim, inputs);
    return { speed: Math.hypot(b.vx, b.vy), vx: b.vx, ruffle: b.ruffle };
  };
  const tap = pushed(0.05);
  const full = pushed(1.2);
  assert.ok(tap.vx > 1, 'pushed away from the shover');
  assert.ok(tap.ruffle > 0);
  assert.ok(full.speed > tap.speed * 1.8);
  assert.ok(full.ruffle > tap.ruffle);
});

test('the more ruffled a bird is, the further the same hit sends it', () => {
  const flight = (ruffle: number) => {
    const { sim, b, inputs } = duel();
    b.ruffle = ruffle;
    inputs.get('a')!.shove = true;
    step(sim, inputs);
    inputs.get('a')!.shove = false;
    const x0 = b.x;
    run(sim, inputs, 1);
    return b.x - x0;
  };
  assert.ok(flight(150) > flight(0) * 1.8);
});

test('a dash rams the bird it hits and credits the ring-out', () => {
  const { sim, a, b, inputs } = duel();
  // Put them at the right-hand edge so the ram sends b off.
  Object.assign(a, { x: 6.2, y: 0 });
  Object.assign(b, { x: 7.6, y: 0, ruffle: 120 });
  inputs.get('a')!.dashN = 1;
  run(sim, inputs, 2);
  assert.notEqual(b.state, 'alive');
  assert.equal(sim.kos.get('a'), 1);
  assert.equal(sim.over, true);
  assert.equal(sim.winner, 'a');
});

test('a dash can cross a gap, but stopping over nothing means falling', () => {
  const donut = MAPS.find((m) => m.id === 'donut')!;
  const sim = createSim(donut, ['a', 'b'], () => 0.5);
  const [a] = sim.birds;
  Object.assign(a, { x: -3.2, y: 0, face: 0 }); // just outside the hole, facing across it
  const inputs = new Map<string, Input>([['a', { ...idle(), dashN: 1 }]]);
  step(sim, inputs);
  assert.ok(a.dashT > 0);
  run(sim, inputs, 0.1);
  assert.equal(a.state, 'alive', 'still airborne mid-dash over the hole');
  run(sim, inputs, 1.5);
  assert.equal(a.state, 'ghost', 'the dash ended over the hole');
});

test('walking off the edge makes you a ghost, and ghosts cannot win or be credited', () => {
  const sim = createSim(barnyard, ['a', 'b', 'c'], () => 0.5);
  const inputs = new Map<string, Input>([['a', { ...idle(), mx: 1 }]]);
  Object.assign(sim.birds[0], { x: 7.5, y: 0 });
  run(sim, inputs, 3);
  assert.equal(sim.birds[0].state, 'ghost');
  assert.equal(sim.over, false, 'two birds are still standing');
  assert.equal(sim.kos.size, 0, 'nobody hit them, so nobody gets the ring-out');
  // The ghost boos a survivor: it moves them, but earns nothing.
  const [ghost, b] = sim.birds;
  Object.assign(ghost, { x: b.x - 1, y: b.y, booCd: 0 });
  inputs.set('a', { ...idle(), dashN: 5 });
  step(sim, inputs);
  assert.ok(Math.hypot(b.vx, b.vy) > 1);
  assert.equal(b.lastHitBy, null);
});

test('heavy birds barely budge', () => {
  const speed = (heavy: boolean) => {
    const { sim, b, inputs } = duel();
    if (heavy) Object.assign(b, { power: 'heavy', powerT: 5 });
    inputs.get('a')!.shove = true;
    step(sim, inputs);
    inputs.get('a')!.shove = false;
    step(sim, inputs);
    return Math.hypot(b.vx, b.vy);
  };
  assert.ok(speed(true) < speed(false) * 0.6);
});

test('every round ends by itself, on every map, even if nobody touches their phone', () => {
  for (const map of MAPS) {
    const sim = createSim(map, ['a', 'b', 'c', 'd'], Math.random);
    run(sim, new Map(), 56);
    assert.equal(sim.over, true, map.id);
    assert.ok(sim.birds.filter((b) => b.state === 'alive').length <= 1, map.id);
  }
});

test('random button mashing never produces a broken number', () => {
  for (const map of MAPS) {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const sim = createSim(map, ids, Math.random);
    const inputs = new Map<string, Input>(ids.map((id) => [id, idle()]));
    for (let i = 0; i < 60 / TICK; i++) {
      for (const inp of inputs.values()) {
        if (Math.random() < 0.2) Object.assign(inp, { mx: Math.random() * 2 - 1, my: Math.random() * 2 - 1 });
        if (Math.random() < 0.05) inp.dashN++;
        if (Math.random() < 0.08) inp.shove = !inp.shove;
      }
      step(sim, inputs);
      for (const row of snapshot(sim).b) for (const v of row) assert.ok(Number.isFinite(v), `${map.id}: ${row}`);
    }
    assert.equal(sim.over, true, map.id);
  }
});

test('a controller that restarts its counters (new round) does not trigger a dash or shove', () => {
  const { sim, a, inputs } = duel();
  a.dashSeen = 3;
  a.shoveSeen = 2;
  step(sim, inputs); // phone now says 0 presses
  assert.equal(a.dashT, 0);
  assert.equal(sim.events.some((e) => e.k === 'dash' || e.k === 'shove'), false);
  inputs.get('a')!.dashN = 1; // and its first real press still works
  step(sim, inputs);
  assert.ok(sim.events.some((e) => e.k === 'dash'));
});

test('a shove tap shorter than one tick still shoves', () => {
  const { sim, b, inputs } = duel();
  inputs.get('a')!.shoveN = 1; // pressed and released between ticks: the server only sees the count
  step(sim, inputs);
  assert.ok(b.vx > 1);
});

test('the last survivor mid-dash over empty air does not win until it lands', () => {
  const donut = MAPS.find((m) => m.id === 'donut')!;
  const sim = createSim(donut, ['a', 'b'], () => 0.5);
  const [a, b] = sim.birds;
  Object.assign(b, { state: 'ghost' });
  sim.arms[0] = 0; // keep the sweeper arm (along +x) out of the way
  Object.assign(a, { x: -0.5, y: 2, dashT: 0.15, vx: 5, vy: 0 }); // over the hole, dashing
  step(sim, new Map());
  assert.equal(sim.over, false);
  run(sim, new Map(), 1.5);
  assert.equal(sim.over, true);
  assert.equal(sim.winner, null, 'it fell, so nobody survived');
});

test('the sweeper arm only hits from its leading edge, and never lets a bird through', () => {
  const donut = MAPS.find((m) => m.id === 'donut')!;
  const sim = createSim(donut, ['a', 'b'], () => 0.5);
  const [a] = sim.birds;
  sim.arms[0] = 0; // arm points along +x, turning toward +y
  // Just behind the arm (the -y side): pushed clear, not flung forward through it.
  Object.assign(a, { x: 5, y: -0.6, vx: 0, vy: 0 });
  step(sim, new Map());
  // (The arm turned a little during the step, so "clear of it" is slightly above -0.95.)
  assert.ok(a.y < -0.75 && Math.abs(a.vy) < 1, `behind: y=${a.y} vy=${a.vy}`);
  // In front of it: swept along.
  const sim2 = createSim(donut, ['a', 'b'], () => 0.5);
  sim2.arms[0] = 0;
  Object.assign(sim2.birds[0], { x: 5, y: 0.6, vx: 0, vy: 0 });
  step(sim2, new Map());
  assert.ok(sim2.birds[0].vy > 2);
});

test('two or three players start spread out on every map', () => {
  for (const map of MAPS) {
    const [p, q, r] = map.spawns;
    assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) > 8, `${map.id}: first two spawns too close`);
    assert.ok(Math.hypot(p[0] - r[0], p[1] - r[1]) > 5 && Math.hypot(q[0] - r[0], q[1] - r[1]) > 5, `${map.id}: third spawn too close`);
  }
});
