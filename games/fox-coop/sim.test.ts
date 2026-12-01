// Headless checks of the Fox in the Coop map and ship rules. Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Pad } from '../../shared/pad.ts';
import { buildGrid, castFog, FLOOR, los, NONE_SHUT, pathTo, PRACTICE_MAP, roomAt, ROOM, SPACE_COOP, type CoopMap } from './map.ts';
import { COOP, TASK_KINDS, taskProgress, winner } from './rules.ts';
import {
  afterMeeting,
  blocked,
  closeOpen,
  createWorld,
  doTask,
  fixLights,
  henById,
  liveFor,
  startSabotage,
  stationById,
  step,
  TUNE,
  useContext,
  ventById,
  visibleTo,
  visionOf,
  type SimEv,
  type World,
} from './sim.ts';

const IDS = ['a', 'b', 'c', 'd', 'fox'];
const idle = (): Pad => ({ mx: 0, my: 0, hold: false, dashN: 0, holdN: 0 });
/** A world where `fox` is the only fox. */
function world(now = 0, ids = IDS, fox = 'fox'): World {
  const w = createWorld(SPACE_COOP, ids, now, () => 0.5);
  for (const h of w.hens) h.fox = h.id === fox;
  return w;
}
const hen = (w: World, id: string) => henById(w, id)!;
const put = (w: World, id: string, x: number, y: number) => Object.assign(hen(w, id), { x, y });
const at = (w: World, id: string, stationId: string) => {
  const s = stationById(w, stationId) ?? ventById(w, stationId)!;
  return put(w, id, s.x, s.y);
};
/** Step for `secs` seconds at 30Hz, collecting events. */
function run(w: World, inputs: Map<string, Pad>, secs: number): SimEv[] {
  const evs: SimEv[] = [];
  for (let i = 0; i < Math.round(secs * 30); i++) evs.push(...step(w, inputs, w.now + 1000 / 30));
  return evs;
}
/** Press a button once (one tick) and return what happened. */
function press(w: World, id: string, button: 'use' | 'snatch', inputs = new Map<string, Pad>()): SimEv[] {
  const p = inputs.get(id) ?? idle();
  inputs.set(id, button === 'use' ? { ...p, holdN: p.holdN + 1 } : { ...p, dashN: p.dashN + 1 });
  return step(w, inputs, w.now + 1000 / 30);
}

// ------------------------------------------------------------------ the map

for (const map of [SPACE_COOP, PRACTICE_MAP]) {
  test(`${map.name}: stations, vents and spawns are on open floor, in the room they say`, () => {
    const g = buildGrid(map);
    const spots: { x: number; y: number; room?: number; what: string }[] = [
      ...map.stations.map((s) => ({ ...s, what: s.id })),
      ...map.vents.map((v) => ({ ...v, what: v.id })),
      ...map.spawns.map(([x, y], i) => ({ x, y, what: `spawn ${i}` })),
    ];
    for (const s of spots) {
      assert.equal(g.cells[Math.floor(s.y) * g.w + Math.floor(s.x)], FLOOR, `${s.what} is not on floor`);
      assert.ok(!blocked(g, NONE_SHUT, s.x, s.y), `${s.what}: a chicken there would be stuck`);
      if (s.room !== undefined) assert.equal(roomAt(g, s.x, s.y), s.room, `${s.what} is not in room ${s.room}`);
    }
  });

  test(`${map.name}: everything can be walked to from the first spawn`, () => {
    const g = buildGrid(map);
    const [sx, sy] = map.spawns[0];
    for (const s of [...map.stations, ...map.vents]) assert.ok(pathTo(g, NONE_SHUT, sx, sy, s.x, s.y), `can't reach ${s.id}`);
    for (const [x, y] of map.spawns) assert.ok(pathTo(g, NONE_SHUT, sx, sy, x, y));
  });

  test(`${map.name}: vent links go both ways`, () => {
    const ids = new Set(map.vents.map((v) => v.id));
    assert.equal(ids.size, map.vents.length, 'vent ids are unique');
    for (const v of map.vents) {
      assert.ok(v.links.length >= 1, v.id);
      for (const l of v.links) {
        assert.ok(ids.has(l), `${v.id} links to missing ${l}`);
        assert.ok(map.vents.find((o) => o.id === l)!.links.includes(v.id), `${l} doesn't link back to ${v.id}`);
      }
    }
  });
}

test('the Space Coop: 8 rooms, 3 vent networks, 4 cameras, 8 spawns on the Bridge, every station kind', () => {
  const m = SPACE_COOP;
  const g = buildGrid(m);
  assert.deepEqual(m.rooms.map((r) => r.name), ['Bridge', 'Lookout', 'Incubator', 'Galley', 'Roost', 'Feed Store', 'Hatch', 'Engine Room']);
  assert.equal(m.vents.length, 9);
  assert.equal(m.cams.length, 4);
  assert.equal(m.spawns.length, 8);
  for (const [x, y] of m.spawns) assert.equal(roomAt(g, x, y), ROOM.bridge);
  for (const kind of TASK_KINDS) assert.ok(m.stations.filter((s) => s.task === kind).length >= 2, `${kind} needs 2+ stations`);
  const one = (k: string) => m.stations.filter((s) => s.kind === k);
  assert.equal(one('button')[0].room, ROOM.bridge);
  assert.equal(one('cams')[0].room, ROOM.lookout);
  assert.equal(one('fuse')[0].room, ROOM.feed);
  const heat = one('heat');
  assert.deepEqual(heat.map((h) => [h.heat, h.room]), [['a', ROOM.incubator], ['b', ROOM.engine]]);
  const route = pathTo(g, NONE_SHUT, heat[0].x, heat[0].y, heat[1].x, heat[1].y)!;
  let len = 0;
  route.reduce(([px, py], [x, y]) => ((len += Math.hypot(x - px, y - py)), [x, y]), [heat[0].x, heat[0].y]);
  assert.ok(len > 40, `the heat stations are far apart (${len.toFixed(1)} tiles walk)`);
  // Hallways are 3 wide.
  for (const h of m.halls) assert.ok(Math.min(h.w, h.h) >= 2 && (h.w >= 3 || h.h >= 3), JSON.stringify(h));
  for (const c of m.cams) assert.equal(roomAt(g, c.rect.x + 1, c.rect.y + 1), -1, `${c.name} watches a hallway`);
});

test('slamming a room shut cuts it off; the Bridge can never be shut', () => {
  const m = SPACE_COOP;
  const g = buildGrid(m);
  const [sx, sy] = m.spawns[0];
  assert.equal(m.rooms[ROOM.bridge].lockable, false);
  assert.deepEqual(m.rooms[ROOM.bridge].doors, []);
  for (const room of m.rooms.filter((r) => r.lockable)) {
    const cx = room.rect.x + 1.5;
    const cy = room.rect.y + 1.5;
    assert.ok(pathTo(g, NONE_SHUT, sx, sy, cx, cy), room.name);
    assert.equal(pathTo(g, new Set([room.id]), sx, sy, cx, cy), null, `${room.name} still reachable with its doors shut`);
    assert.ok(pathTo(g, new Set([room.id]), sx, sy, cx, cy, true), 'ghosts still get in');
    // Doorways are hallway floor just outside the room.
    for (const d of room.doors)
      for (let y = d.y; y < d.y + d.h; y++)
        for (let x = d.x; x < d.x + d.w; x++) {
          assert.equal(g.cells[y * g.w + x], FLOOR);
          assert.equal(g.room[y * g.w + x], -1);
        }
  }
});

test('fog: a polygon around you, cut short by walls', () => {
  const g = buildGrid(SPACE_COOP);
  const poly = castFog(g, NONE_SHUT, 27.5, 12.5, 6.5, 64);
  assert.equal(poly.length, 128);
  for (let i = 0; i < poly.length; i += 2) assert.ok(Math.hypot(poly[i] - 27.5, poly[i + 1] - 12.5) <= 6.5 + 1e-9);
  // Straight up from the Bridge button goes up the hall to the Lookout; up-left hits the wall soon.
  const up = poly[2 * 48 + 1]; // angle 270deg
  assert.ok(12.5 - up > 5, 'sees up the hallway');
  assert.ok(los(g, NONE_SHUT, 28.5, 12.5, 28.5, 6.5));
  assert.ok(!los(g, NONE_SHUT, 23.5, 12.5, 23.5, 6.5), 'wall between Bridge and Lookout');
});

// ------------------------------------------------------------------ moving

test('walls stop chickens, chickens slide along walls, ghosts walk through', () => {
  const w = world();
  put(w, 'a', 22, 12.5);
  run(w, new Map([['a', { ...idle(), mx: -1 }]]), 1);
  assert.ok(Math.abs(hen(w, 'a').x - (21 + TUNE.radius)) < 0.01, `stopped at the wall (${hen(w, 'a').x})`);
  // Diagonal into the wall: slides down it.
  run(w, new Map([['a', { ...idle(), mx: -0.7, my: 0.7 }]]), 0.5);
  assert.ok(hen(w, 'a').y > 13.5, 'slid down the wall');
  assert.ok(hen(w, 'a').x >= 21 + TUNE.radius - 0.01);
  // A ghost goes right through.
  hen(w, 'b').alive = false;
  put(w, 'b', 22, 12.5);
  run(w, new Map([['b', { ...idle(), mx: -1 }]]), 1);
  assert.ok(hen(w, 'b').x < 20, 'ghost walked through the wall');
});

test('nobody can be pushed off the map, even a ghost', () => {
  const w = world();
  hen(w, 'b').alive = false;
  put(w, 'b', 1, 1);
  run(w, new Map([['b', { ...idle(), mx: -1, my: -1 }]]), 2);
  assert.ok(hen(w, 'b').x >= TUNE.radius - 1e-6 && hen(w, 'b').y >= TUNE.radius - 1e-6);
});

// ------------------------------------------------------------------ seeing

test('vision: walls hide chickens, lights out shrinks crew sight only, vents and ghosts hide', () => {
  const w = world(0);
  put(w, 'a', 11.5, 8.5); // Incubator
  put(w, 'b', 11.5, 13.5); // Galley, through the wall
  put(w, 'c', 8.5, 8.5); // Incubator
  put(w, 'fox', 7.5, 7.5);
  put(w, 'd', 40, 30);
  assert.deepEqual(visibleTo(w, 'a').map((h) => h.id).sort(), ['c', 'fox']);
  // Lights out: crew see 2.3 tiles, the fox still sees everything.
  w.sabotage = { kind: 'lights', endsAt: 99_000, held: { a: false, b: false } };
  assert.equal(visionOf(w, hen(w, 'a')), TUNE.darkVision);
  assert.deepEqual(visibleTo(w, 'a').map((h) => h.id), []);
  assert.deepEqual(visibleTo(w, 'fox').map((h) => h.id).sort(), ['a', 'c']);
  w.sabotage = null;
  // A fox in a vent is hidden from everyone.
  hen(w, 'fox').vent = 'v-incubator';
  assert.deepEqual(visibleTo(w, 'a').map((h) => h.id), ['c']);
  hen(w, 'fox').vent = null;
  // Ghosts: the living never see them; they see everyone.
  hen(w, 'c').alive = false;
  assert.deepEqual(visibleTo(w, 'a').map((h) => h.id), ['fox']);
  assert.deepEqual(visibleTo(w, 'c').map((h) => h.id).sort(), ['a', 'b', 'd', 'fox']);
});

// ------------------------------------------------------------------ snatching

test('snatch: in reach and in sight, after the cooldown, never from a vent; the victim becomes a ghost', () => {
  const w = world(0);
  const inputs = new Map<string, Pad>();
  put(w, 'fox', 24.5, 13.5);
  put(w, 'a', 25.5, 13.5);
  assert.deepEqual(press(w, 'fox', 'snatch', inputs), [], 'still cooling down at the start');
  w.now = COOP.snatchCooldownMs;
  // Out of reach.
  put(w, 'a', 27, 13.5);
  assert.deepEqual(press(w, 'fox', 'snatch', inputs), []);
  // From a vent: no.
  put(w, 'a', 25.5, 13.5);
  hen(w, 'fox').vent = 'v-bridge';
  assert.deepEqual(press(w, 'fox', 'snatch', inputs), []);
  hen(w, 'fox').vent = null;
  put(w, 'fox', 24.5, 13.5);
  // Crew can't snatch.
  assert.deepEqual(press(w, 'b', 'snatch', inputs), []);
  const evs = press(w, 'fox', 'snatch', inputs);
  assert.deepEqual(evs, [{ k: 'snatch', by: 'fox', victim: 'a' }]);
  assert.equal(hen(w, 'a').alive, false);
  assert.equal(w.feathers.length, 1);
  assert.equal(w.feathers[0].victim, 'a');
  assert.equal(w.feathers[0].room, ROOM.bridge);
  // Cooldown again.
  put(w, 'b', 25.5, 13.5);
  assert.deepEqual(press(w, 'fox', 'snatch', inputs), []);
  assert.equal(hen(w, 'b').alive, true);
});

test('snatch is a rising edge: holding nothing new does nothing', () => {
  const w = world(COOP.snatchCooldownMs);
  w.now = COOP.snatchCooldownMs * 2;
  put(w, 'fox', 24.5, 13.5);
  put(w, 'a', 25.5, 13.5);
  hen(w, 'fox').seenD = 3;
  const evs = step(w, new Map([['fox', { ...idle(), dashN: 3 }]]), w.now + 33);
  assert.deepEqual(evs, []);
});

// ------------------------------------------------------------------ the USE button

test('USE priority: hold, report, fix, meeting, cameras, vent, task; ghosts only do tasks', () => {
  const w = world(0);
  const now = 100_000;
  w.now = now;
  // Feathers right by the heat station, during an overheat: HOLD wins, then REPORT.
  at(w, 'a', 'heat-a');
  w.feathers.push({ victim: 'b', x: hen(w, 'a').x + 1, y: hen(w, 'a').y, room: ROOM.incubator });
  w.sabotage = { kind: 'overheat', endsAt: now + 10_000, held: { a: false, b: false } };
  assert.equal(useContext(w, 'a', now).code, 'hold');
  w.sabotage = null;
  assert.equal(useContext(w, 'a', now).code, 'report');
  w.feathers = [];
  assert.equal(useContext(w, 'a', now).code, 'none');
  assert.equal(useContext(w, 'a', now).ready, false);
  // Lights out at the fuse box.
  at(w, 'a', 'fuse');
  w.sabotage = { kind: 'lights', endsAt: now + 10_000, held: { a: false, b: false } };
  assert.equal(useContext(w, 'a', now).code, 'fix');
  w.feathers.push({ victim: 'b', x: hen(w, 'a').x, y: hen(w, 'a').y + 1, room: ROOM.feed });
  assert.equal(useContext(w, 'a', now).code, 'report', 'feathers beat the fuse box');
  w.feathers = [];
  w.sabotage = null;
  assert.equal(useContext(w, 'a', now).code, 'none', 'fuse box does nothing with the lights on');
  // Cameras.
  at(w, 'a', 'cams');
  assert.deepEqual([useContext(w, 'a', now).code, useContext(w, 'a', now).ready], ['cams', true]);
  // Vents: foxes only.
  at(w, 'a', 'v-galley');
  at(w, 'fox', 'v-galley');
  assert.equal(useContext(w, 'fox', now).code, 'vent');
  assert.equal(useContext(w, 'a', now).code, 'none');
  hen(w, 'fox').vent = 'v-galley';
  assert.deepEqual([useContext(w, 'fox', now).code, useContext(w, 'fox', now).label], ['vent', 'EXIT VENT']);
  // Your own task (a fox gets its fake ones too).
  const t = hen(w, 'a').tasks[0];
  at(w, 'a', t.station);
  assert.deepEqual([useContext(w, 'a', now).code, useContext(w, 'a', now).target], ['task', t.id]);
  const ft = hen(w, 'fox').tasks[0];
  hen(w, 'fox').vent = null;
  at(w, 'fox', ft.station);
  assert.equal(useContext(w, 'fox', now).code, 'task');
  // Ghosts: tasks, nothing else.
  hen(w, 'a').alive = false;
  assert.equal(useContext(w, 'a', now).code, 'task');
  at(w, 'a', 'cams');
  assert.equal(useContext(w, 'a', now).code, 'none');
  at(w, 'a', 'button');
  assert.equal(useContext(w, 'a', now).code, 'none');
});

test('the big red button: with a reason when it is not ready; once each; not during an overheat', () => {
  const w = world(0);
  at(w, 'a', 'button');
  at(w, 'b', 'button');
  const u = useContext(w, 'a', 8_000);
  assert.deepEqual([u.code, u.ready, u.why], ['button', false, 'ready in 12s']);
  w.now = COOP.buttonCooldownMs;
  assert.equal(useContext(w, 'a', w.now).ready, true);
  const inputs = new Map<string, Pad>();
  w.sabotage = { kind: 'overheat', endsAt: w.now + 30_000, held: { a: false, b: false } };
  assert.equal(useContext(w, 'a', w.now).why, 'not during overheat');
  assert.deepEqual(press(w, 'a', 'use', inputs), [], 'pressing it does nothing then');
  w.sabotage = null;
  assert.deepEqual(press(w, 'a', 'use', inputs), [{ k: 'button', by: 'a' }]);
  assert.equal(useContext(w, 'a', w.now).why, 'already used');
  assert.deepEqual(press(w, 'a', 'use', inputs), []);
  assert.equal(useContext(w, 'b', w.now).ready, true, "b hasn't used theirs");
});

test('REPORT press near feathers reports them', () => {
  const w = world(0);
  put(w, 'a', 24.5, 13.5);
  w.feathers.push({ victim: 'c', x: 25.5, y: 14.5, room: ROOM.bridge });
  assert.deepEqual(press(w, 'a', 'use'), [{ k: 'report', by: 'a', victim: 'c', room: ROOM.bridge }]);
  // Not through a slammed door.
  const w2 = world(0);
  put(w2, 'a', 14.5, 16.5); // hallway, just outside the Galley
  w2.feathers.push({ victim: 'c', x: 12.5, y: 16.5, room: ROOM.galley });
  assert.equal(useContext(w2, 'a', 0).code, 'report');
  w2.shut.set(ROOM.galley, 99_000);
  assert.notEqual(useContext(w2, 'a', 0).code, 'report');
});

// ------------------------------------------------------------------ sabotage

test('overheat: fixed only when both heat stations are held at once; otherwise a meltdown', () => {
  const w = world(0);
  w.now = COOP.sabotageCooldownMs;
  assert.equal(startSabotage(w, 'a', 'overheat', w.now), false, 'crew cannot sabotage');
  assert.ok(startSabotage(w, 'fox', 'overheat', w.now));
  assert.equal(startSabotage(w, 'fox', 'lights', w.now), false, 'one crisis at a time');
  at(w, 'a', 'heat-a');
  at(w, 'b', 'heat-b');
  const holdA = new Map([['a', { ...idle(), hold: true }]]);
  assert.deepEqual(run(w, holdA, 0.2), []);
  assert.deepEqual(w.sabotage!.held, { a: true, b: false });
  // a ghost holding doesn't count
  hen(w, 'c').alive = false;
  at(w, 'c', 'heat-b');
  assert.deepEqual(run(w, new Map([...holdA, ['c', { ...idle(), hold: true }]]), 0.2), []);
  const evs = run(w, new Map([...holdA, ['b', { ...idle(), hold: true }]]), 0.1);
  assert.deepEqual(evs, [{ k: 'fixed', kind: 'overheat' }]);
  assert.equal(w.sabotage, null);

  const w2 = world(0);
  w2.now = COOP.sabotageCooldownMs;
  startSabotage(w2, 'fox', 'overheat', w2.now);
  at(w2, 'a', 'heat-a');
  const evs2 = run(w2, new Map([['a', { ...idle(), hold: true }]]), COOP.overheatMs / 1000 + 0.2);
  assert.deepEqual(evs2, [{ k: 'meltdown' }]);
  assert.equal(winner(w2), 'foxes');
});

test('lights out: crew go dark until someone fixes the fuse box', () => {
  const w = world(0);
  w.now = COOP.sabotageCooldownMs;
  assert.ok(startSabotage(w, 'fox', 'lights', w.now));
  assert.equal(visionOf(w, hen(w, 'a')), TUNE.darkVision);
  assert.equal(visionOf(w, hen(w, 'fox')), TUNE.vision);
  assert.equal(fixLights(w, 'a'), false, 'not at the fuse box');
  at(w, 'a', 'fuse');
  press(w, 'a', 'use');
  assert.deepEqual(hen(w, 'a').open, { kind: 'fuse' });
  assert.ok(fixLights(w, 'a'));
  assert.equal(w.sabotage, null);
  assert.equal(hen(w, 'a').open, null, 'the fuse box closes');
  assert.equal(visionOf(w, hen(w, 'a')), TUNE.vision);
  // Shared cooldown.
  assert.equal(startSabotage(w, 'fox', 'overheat', w.now + 1000), false);
  // On its own it comes back after a while too.
  w.now += COOP.sabotageCooldownMs;
  startSabotage(w, 'fox', 'lights', w.now);
  assert.deepEqual(run(w, new Map(), COOP.lightsMs / 1000 + 0.1), [{ k: 'lightsBack' }]);
});

test('doors: a room slams shut for a while, pushing anyone out of the doorway; not the Bridge', () => {
  const w = world(0);
  w.now = COOP.doorsCooldownMs;
  assert.equal(startSabotage(w, 'fox', 'doors', w.now, ROOM.bridge), false);
  assert.equal(startSabotage(w, 'fox', 'doors', w.now, 99), false);
  put(w, 'a', 13.5, 16.5); // standing in the Galley's east doorway
  put(w, 'b', 11.5, 16.5); // inside the Galley
  assert.ok(startSabotage(w, 'fox', 'doors', w.now, ROOM.galley));
  assert.ok(!blocked(w.grid, w.shut, hen(w, 'a').x, hen(w, 'a').y), 'pushed out of the doorway');
  assert.equal(startSabotage(w, 'fox', 'doors', w.now, ROOM.hatch), false, 'cooldown');
  // b can't walk out east.
  run(w, new Map([['b', { ...idle(), mx: 1 }]]), 1);
  assert.ok(hen(w, 'b').x < 13, 'stuck inside');
  const evs = run(w, new Map(), COOP.doorsMs / 1000);
  assert.deepEqual(evs, [{ k: 'doorsOpen', room: ROOM.galley }]);
  run(w, new Map([['b', { ...idle(), mx: 1 }]]), 1);
  assert.ok(hen(w, 'b').x > 14, 'free again');
});

// ------------------------------------------------------------------ vents

test('vents: foxes only; hop along links with the stick, not too fast; USE to get out', () => {
  const w = world(0);
  at(w, 'a', 'v-roost');
  press(w, 'a', 'use');
  assert.equal(hen(w, 'a').vent, null, 'crew cannot vent');
  at(w, 'fox', 'v-roost');
  const inputs = new Map<string, Pad>();
  press(w, 'fox', 'use', inputs);
  assert.equal(hen(w, 'fox').vent, 'v-roost');
  assert.ok(liveFor(w, 'fox', w.now)!.vl!.map((v) => v.id).sort().join() === 'v-feed,v-lookout');
  // Push left: the Lookout vent (straight west). Not immediately (just went in).
  inputs.set('fox', { ...inputs.get('fox')!, mx: -1, my: 0 });
  run(w, inputs, 0.45);
  assert.equal(hen(w, 'fox').vent, 'v-lookout');
  assert.deepEqual([hen(w, 'fox').x, hen(w, 'fox').y], [ventById(w, 'v-lookout')!.x, ventById(w, 'v-lookout')!.y]);
  // Keep pushing left: nothing more to the west, so it stays.
  run(w, inputs, 0.5);
  assert.equal(hen(w, 'fox').vent, 'v-lookout');
  // Down-right towards the Feed Store vent; at most one hop per 400ms.
  inputs.set('fox', { ...inputs.get('fox')!, mx: 0.9, my: 0.45 });
  run(w, inputs, 0.1);
  const first = hen(w, 'fox').vent;
  assert.notEqual(first, 'v-lookout');
  run(w, inputs, 0.2);
  assert.equal(hen(w, 'fox').vent, first, 'no second hop within 400ms');
  inputs.set('fox', { ...inputs.get('fox')!, mx: 0, my: 0 });
  press(w, 'fox', 'use', inputs);
  assert.equal(hen(w, 'fox').vent, null);
});

// ------------------------------------------------------------------ tasks

test('tasks: one of each kind; only near the station; walking off closes it; fox tasks do not count', () => {
  const w = world(0);
  const a = hen(w, 'a');
  assert.deepEqual(a.tasks.map((t) => t.kind), TASK_KINDS);
  const t = a.tasks[0];
  put(w, 'a', 24.5, 13.5);
  assert.equal(doTask(w, 'a', t.id), false, 'not at the station');
  at(w, 'a', t.station);
  const inputs = new Map<string, Pad>();
  press(w, 'a', 'use', inputs);
  assert.deepEqual(a.open, { kind: 'task', id: t.id });
  // Walk off and it closes.
  inputs.set('a', { ...inputs.get('a')!, mx: 1 });
  run(w, inputs, 1);
  assert.equal(a.open, null);
  at(w, 'a', t.station);
  assert.ok(doTask(w, 'a', t.id));
  assert.equal(doTask(w, 'a', t.id), false, 'only once');
  const f = hen(w, 'fox');
  at(w, 'fox', f.tasks[0].station);
  assert.ok(doTask(w, 'fox', f.tasks[0].id));
  assert.deepEqual(taskProgress(w), { done: 1, total: 4 * COOP.tasksEach });
});

test('cameras: a feed of the hallways only while they are open', () => {
  const w = world(0);
  at(w, 'a', 'cams');
  assert.equal(liveFor(w, 'a', 0)!.cam, null);
  press(w, 'a', 'use');
  put(w, 'b', 20, 26); // South Hall
  put(w, 'fox', 22.5, 19.5);
  hen(w, 'fox').vent = 'v-bridge';
  const cam = liveFor(w, 'a', w.now)!.cam!;
  assert.equal(cam.length, 4);
  assert.deepEqual(cam[3], [[1, 20, 26]]);
  assert.deepEqual([cam[0], cam[1], cam[2]], [[], [], []]);
  // Walking off closes them; so does closing.
  closeOpen(w, 'a', 'cams');
  assert.equal(liveFor(w, 'a', w.now)!.cam, null);
});

test('live packets: crew get no fox tools; foxes get snatch fill and target', () => {
  const w = world(0);
  put(w, 'fox', 24.5, 13.5);
  put(w, 'a', 25.5, 13.5);
  const crew = liveFor(w, 'a', 0)!;
  assert.equal(crew.k, null);
  assert.equal(crew.sb, null);
  const fox = liveFor(w, 'fox', COOP.snatchCooldownMs / 2)!;
  assert.deepEqual(fox.k, { f: 0.5, t: 0 });
  assert.ok(fox.sb);
});

test('after a meeting: everyone back on the Bridge, feathers and doors gone, timers reset', () => {
  const w = world(0);
  w.now = COOP.doorsCooldownMs;
  startSabotage(w, 'fox', 'doors', w.now, ROOM.hatch);
  w.feathers.push({ victim: 'a', x: 5, y: 5, room: ROOM.incubator });
  hen(w, 'a').alive = false;
  put(w, 'b', 40, 26);
  hen(w, 'fox').vent = 'v-engine';
  hen(w, 'c').open = { kind: 'cams' };
  hen(w, 'fox').snatchAt = 0;
  afterMeeting(w, 200_000);
  assert.deepEqual(w.feathers, []);
  assert.equal(w.shut.size, 0);
  assert.equal(w.sabotage, null);
  w.hens.forEach((h, i) => assert.deepEqual([h.x, h.y], SPACE_COOP.spawns[i]));
  assert.equal(hen(w, 'fox').vent, null);
  assert.equal(hen(w, 'c').open, null);
  assert.equal(hen(w, 'fox').snatchAt, 200_000 + COOP.snatchCooldownMs);
  assert.equal(w.buttonAt, 200_000 + COOP.buttonCooldownMs);
});

test('practice map works with the same sim', () => {
  const map: CoopMap = PRACTICE_MAP;
  const w = createWorld(map, ['me', 'dummy'], 0, () => 0.5);
  assert.equal(map.stations.length, 1);
  const me = hen(w, 'me');
  me.tasks = [{ id: 'p', kind: 'pump', station: 'practice-pump', done: false }];
  at(w, 'me', 'practice-pump');
  assert.equal(useContext(w, 'me', 0).code, 'task');
  assert.ok(doTask(w, 'me', 'p'));
});
