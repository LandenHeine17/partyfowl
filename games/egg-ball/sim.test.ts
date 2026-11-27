// Headless checks of Egg Ball's rules. Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIELDS, GOAL_HALF, HALF_H, HALF_W } from './fields.ts';
import { createSim, inReach, snapshot, step, TICK, TUNE, type Input, type Options, type Sim } from './sim.ts';

const pitch = FIELDS[0];
const OPTS: Options = { kickTeam: 0, goalHalf: [GOAL_HALF, GOAL_HALF], speedMul: [1, 1] };
const idle = (): Input => ({ mx: 0, my: 0, hold: false, dashN: 0, holdN: 0 });
const run = (sim: Sim, inputs: Map<string, Input>, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / TICK) && !sim.goal; i++) step(sim, inputs);
};
/** Two birds (a on team 0, b on team 1), the egg wherever we put it. */
function duel(opts: Partial<Options> = {}) {
  const sim = createSim(pitch, [{ id: 'a', team: 0 }, { id: 'b', team: 1 }], { ...OPTS, ...opts }, () => 0.5);
  const [a, b] = sim.birds;
  Object.assign(b, { x: 10, y: 6 }); // out of the way unless a test moves it
  return { sim, a, b, inputs: new Map<string, Input>([['a', idle()], ['b', idle()]]) };
}

test('kicking the egg into the right-hand goal scores for team 0', () => {
  const { sim, a, inputs } = duel();
  Object.assign(a, { x: 10, y: 0, face: 0 });
  Object.assign(sim.egg!, { x: 11.1, y: 0 });
  Object.assign(sim.birds[1], { x: -10, y: 0 });
  inputs.get('a')!.holdN = 1; // a tap
  run(sim, inputs, 3);
  assert.deepEqual(sim.goal, { team: 0, scorer: 'a', assist: null, own: false });
});

test('putting it in your own goal scores for the other team, as an own goal', () => {
  const { sim, a, inputs } = duel();
  Object.assign(a, { x: -10, y: 0, face: Math.PI });
  Object.assign(sim.egg!, { x: -11.1, y: 0 });
  inputs.get('a')!.holdN = 1;
  run(sim, inputs, 3);
  assert.equal(sim.goal?.team, 1);
  assert.equal(sim.goal?.own, true);
  assert.equal(sim.goal?.scorer, 'a');
});

test('an assist goes to the teammate who touched it before the scorer', () => {
  const sim = createSim(pitch, [{ id: 'a', team: 0 }, { id: 'c', team: 0 }, { id: 'b', team: 1 }], OPTS, () => 0.5);
  const [a, c, b] = sim.birds;
  Object.assign(b, { x: -12, y: 6 });
  Object.assign(a, { x: 5, y: 0, face: 0 });
  Object.assign(c, { x: 10, y: 3, face: 0 });
  sim.lastTouch = 'a';
  sim.prevTouch = null;
  Object.assign(sim.egg!, { x: 11.1, y: 0 });
  Object.assign(c, { x: 10, y: 0 });
  const inputs = new Map<string, Input>([['c', { ...idle(), holdN: 1 }]]);
  run(sim, inputs, 3);
  assert.deepEqual(sim.goal, { team: 0, scorer: 'c', assist: 'a', own: false });
});

test('a charged kick goes faster than a tap', () => {
  const speed = (hold: number) => {
    const { sim, a, inputs } = duel();
    Object.assign(a, { x: -2, y: 0, face: 0 });
    Object.assign(sim.egg!, { x: -0.8, y: 0 });
    const inp = inputs.get('a')!;
    inp.hold = true;
    inp.holdN = 1;
    for (let i = 0; i < Math.max(1, Math.round(hold / TICK)); i++) step(sim, inputs);
    inp.hold = false;
    step(sim, inputs);
    return Math.hypot(sim.egg!.vx, sim.egg!.vy);
  };
  const tap = speed(0.03);
  const full = speed(1.1);
  assert.ok(tap > 5, `tap ${tap}`);
  assert.ok(full > tap * 2, `full ${full} vs tap ${tap}`);
});

test('a kick only connects when the egg is in front of you and close', () => {
  const { sim, a } = duel();
  Object.assign(a, { x: 0, y: 3, face: 0 });
  Object.assign(sim.egg!, { x: 1.9, y: 3 });
  assert.equal(inReach(sim, a), true);
  a.face = Math.PI; // facing away, not touching
  assert.equal(inReach(sim, a), false);
  Object.assign(a, { face: 0 });
  Object.assign(sim.egg!, { x: 4, y: 3 }); // too far
  assert.equal(inReach(sim, a), false);
});

test('the egg never leaves the pitch except into a goal', () => {
  for (let trial = 0; trial < 40; trial++) {
    const { sim, b } = duel();
    Object.assign(b, { x: 0, y: -7 });
    const a = Math.random() * Math.PI * 2;
    Object.assign(sim.egg!, { x: (Math.random() - 0.5) * 20, y: (Math.random() - 0.5) * 10, vx: Math.cos(a) * 30, vy: Math.sin(a) * 30 });
    for (let i = 0; i < 300 && !sim.goal; i++) {
      step(sim, new Map());
      const e = sim.egg!;
      assert.ok(Math.abs(e.y) <= HALF_H, `y ${e.y}`);
      if (Math.abs(e.x) > HALF_W) assert.ok(Math.abs(e.y) < GOAL_HALF, `behind the line outside the goal: ${e.x}, ${e.y}`);
    }
  }
});

test('hard hits crack the egg; it breaks, a chick runs, and a new egg drops at the center', () => {
  const { sim } = duel();
  Object.assign(sim.egg!, { x: 0, y: 0, crack: 0.95 });
  sim.lastTouch = 'a';
  sim.egg!.vx = 0;
  // One more hard jolt.
  const a = sim.birds[0];
  Object.assign(a, { x: -1.3, y: 0, face: 0, dashT: 0.1, vx: 15, vy: 0 });
  step(sim, new Map());
  assert.equal(sim.egg, null);
  assert.ok(sim.chick);
  assert.equal(sim.lastTouch, null);
  Object.assign(a, { x: -8, y: 4, vx: 0, vy: 0 }); // off the center spot, so the new egg lands untouched
  run(sim, new Map(), TUNE.chickTime + 0.2);
  const fresh = (sim as Sim).egg; // (re-read: TypeScript still thinks it's null from above)
  assert.ok(fresh);
  assert.equal(fresh.x, 0);
  assert.equal(fresh.crack, 0);
});

test('a short-handed team gets faster birds and a narrower goal', () => {
  const fast = duel({ speedMul: [1.16, 1] });
  const slow = duel();
  for (const d of [fast, slow]) {
    Object.assign(d.a, { x: -5, y: -5 });
    d.inputs.set('a', { ...idle(), mx: 1 });
    run(d.sim, d.inputs, 1);
  }
  assert.ok(fast.a.x > slow.a.x + 0.5);
  // A shot well inside the normal goal, but outside a much narrower one, only scores in the normal one.
  const shot = (half: number) => {
    const { sim, inputs } = duel({ goalHalf: [GOAL_HALF, half] });
    Object.assign(sim.egg!, { x: 12, y: 1.7, vx: 20, vy: 0 });
    Object.assign(sim.birds[0], { x: -10 });
    run(sim, inputs, 2);
    return sim.goal?.team ?? null;
  };
  assert.equal(shot(GOAL_HALF), 0);
  assert.equal(shot(GOAL_HALF * 0.4), null);
});

test('the bird nearest its own goal, inside its box, becomes a bigger keeper', () => {
  const { sim, a, b } = duel();
  Object.assign(a, { x: -13, y: 0 });
  Object.assign(b, { x: 0, y: 0 });
  step(sim, new Map());
  assert.equal(a.keeper, true);
  assert.ok(a.r > TUNE.birdR * 1.2);
  assert.equal(b.keeper, false);
});

test('random mashing on every field never produces a broken number', () => {
  for (const field of FIELDS) {
    const players = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id, i) => ({ id, team: (i % 2) as 0 | 1 }));
    const sim = createSim(field, players, OPTS, Math.random);
    const inputs = new Map<string, Input>(players.map((p) => [p.id, idle()]));
    for (let i = 0; i < 60 / TICK; i++) {
      for (const inp of inputs.values()) {
        if (Math.random() < 0.2) Object.assign(inp, { mx: Math.random() * 2 - 1, my: Math.random() * 2 - 1 });
        if (Math.random() < 0.05) inp.dashN++;
        if (Math.random() < 0.08) {
          inp.hold = !inp.hold;
          if (inp.hold) inp.holdN++;
        }
      }
      step(sim, inputs);
      const s = snapshot(sim, 1, sim.t, false);
      for (const row of [...s.b, s.e ?? [], s.c ?? []]) for (const v of row) assert.ok(Number.isFinite(v), `${field.id}: ${row}`);
      if (sim.goal) break;
    }
  }
});

test('an egg that breaks in the same moment it goes in counts as a goal, without crashing', () => {
  const { sim, a } = duel();
  Object.assign(sim.egg!, { x: 14.9, y: 0, crack: 0.97 });
  Object.assign(a, { x: 13.6, y: 0, face: 0, dashT: 0.15, vx: 15, vy: 0 });
  assert.doesNotThrow(() => run(sim, new Map(), 1));
  assert.equal(sim.goal?.team, 0);
});

test('a fast egg never slips through a post into the goal', () => {
  let bad = 0;
  for (let i = 0; i < 4000; i++) {
    const { sim, b } = duel();
    Object.assign(b, { x: -12, y: 6 });
    // Start outside the mouth, near a post, flying fast in a random direction.
    const y = (Math.random() < 0.5 ? -1 : 1) * (GOAL_HALF + 0.65 + Math.random() * 1.5);
    const a = Math.random() * Math.PI * 2;
    Object.assign(sim.egg!, { x: HALF_W - 0.62 - Math.random() * 1.2, y, vx: Math.cos(a) * 30, vy: Math.sin(a) * 30 });
    step(sim, new Map());
    if (sim.goal && Math.abs(y) - 0.62 > GOAL_HALF) bad++;
  }
  assert.equal(bad, 0);
});

test('kicking an egg that is touching your back sends it away from you, not through you', () => {
  const { sim, a, inputs } = duel();
  Object.assign(a, { x: 0, y: 3, face: 0 });
  Object.assign(sim.egg!, { x: -1.1, y: 3 }); // behind, touching
  inputs.get('a')!.holdN = 1;
  step(sim, inputs);
  assert.ok(sim.egg!.vx < -5, `vx ${sim.egg!.vx}`);
});

test("a shot that clips a defender standing in the way is still the shooter's goal", () => {
  const { sim, a, b, inputs } = duel();
  Object.assign(b, { x: 13.2, y: 1.12 }); // defender standing just off the line of the shot
  Object.assign(a, { x: 8.6, y: 0, face: 0 });
  Object.assign(sim.egg!, { x: 9.8, y: 0 });
  inputs.get('a')!.holdN = 1;
  let grazed = false;
  for (let i = 0; i < 90 && !sim.goal; i++) {
    step(sim, inputs);
    if (Math.hypot(sim.egg!.x - b.x, sim.egg!.y - b.y) < b.r + TUNE.eggR + 0.01) grazed = true;
  }
  assert.ok(grazed, 'the shot should touch the defender');
  assert.equal(sim.goal?.team, 0);
  assert.equal(sim.goal?.scorer, 'a');
  assert.equal(sim.goal?.own, false);
});
