// FOX IN THE COOP, the ship in motion. Pure and browser-safe: no sockets, no timers, every
// function takes the time `now` (ms). The server calls step() 30 times a second during play;
// the phone uses moveHen() to predict its own chicken and the same rules for the how-to.
//
// One joystick walks, one USE button does whatever is nearby (see useContext), and foxes get
// a SNATCH button. Who can see whom is decided here too (visibleTo), so the server only ever
// sends a phone what its chicken could see.

import { pressed, type Pad } from '../../shared/pad.ts';
import { buildGrid, isSolid, los, near, roomAt, type CoopMap, type Grid, type Rect, type Shut, type Station, type Vent } from './map.ts';
import { COOP, foxCount, TASK_KINDS, type CrisisKind, type SabotageKind, type TaskKind } from './rules.ts';
import type { CoopLive, Open, UseCode } from './types.ts';

/** Every number worth tuning. Distances are tiles (world units), speeds are units/s. */
export const TUNE = {
  /** Half the width of a chicken's collision box. */
  radius: 0.35,
  speed: 4.2,
  ghostSpeed: 5,
  vision: 6.5,
  /** Crew vision during lights out. */
  darkVision: 2.3,
  ghostVision: 9,
  snatchRange: 1.4,
  reportRange: 2.2,
  useRange: 1.4,
  /** Walk this far from what you opened (task, cameras, fuse box) and it closes. Also how close doTask needs you. */
  openRange: 2.0,
  ventHopMs: 400,
  /** Stick pushed this far to hop vents. */
  ventStick: 0.7,
  /** Longest step the sim takes at once (a slow tick won't teleport anyone through a wall). */
  maxDt: 0.1,
};

export interface Task {
  id: string;
  kind: TaskKind;
  station: string;
  done: boolean;
}

export interface Hen {
  id: string;
  fox: boolean;
  /** Snatched chickens are ghosts: they walk through walls and can still do tasks, but nothing else. */
  alive: boolean;
  /** Sent out the hatch at a meeting: out of the game. */
  ejected: boolean;
  x: number;
  y: number;
  tasks: Task[];
  buttonUsed: boolean;
  /** Foxes: when they can snatch again. */
  snatchAt: number;
  /** The vent a fox is hiding in. */
  vent: string | null;
  ventHopAt: number;
  open: Open | null;
  /** Where the open thing is (it closes if you walk off). */
  openAt: { x: number; y: number } | null;
  /** Holding a heat station during an overheat (this tick). */
  holding: 'a' | 'b' | null;
  /** Press counters already acted on: USE (hold button) and SNATCH (dash button). */
  seenN: number;
  seenD: number;
}

export interface Feather {
  victim: string;
  x: number;
  y: number;
  room: number;
}

export interface World {
  map: CoopMap;
  grid: Grid;
  hens: Hen[];
  feathers: Feather[];
  /** Rooms slammed shut: room -> until (ms). */
  shut: Map<number, number>;
  sabotage: { kind: CrisisKind; endsAt: number; held: { a: boolean; b: boolean } } | null;
  /** Lights out / overheat cooldown (shared by all foxes). */
  sabotageAt: number;
  doorsAt: number;
  buttonAt: number;
  /** The overheat wasn't fixed in time. */
  meltdown: boolean;
  /** Time of the last step. */
  now: number;
}

/** Something that happened during a step, for the server to act on. */
export type SimEv =
  | { k: 'snatch'; by: string; victim: string }
  | { k: 'report'; by: string; victim: string; room: number }
  | { k: 'button'; by: string }
  | { k: 'fixed'; kind: CrisisKind }
  | { k: 'lightsBack' }
  | { k: 'meltdown' }
  | { k: 'doorsOpen'; room: number };

export interface UseCtx {
  code: UseCode;
  ready: boolean;
  /** Why not, when it isn't ready. */
  why: string | null;
  label: string;
  /** What it acts on: a task id, vent id, feather victim id or station id. */
  target: string | null;
}

const IDLE: Pad = { mx: 0, my: 0, hold: false, dashN: 0, holdN: 0 };

function shuffled<T>(a: readonly T[], rand: () => number): T[] {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * A new game: roles (foxCount of them are foxes), everyone at a spawn around the Bridge table,
 * and 5 tasks each, one of every kind, each at a random station of that kind.
 */
export function createWorld(map: CoopMap, ids: readonly string[], now: number, rand: () => number = Math.random): World {
  const foxes = new Set(shuffled(ids, rand).slice(0, foxCount(ids.length)));
  const hens = ids.map((id, i): Hen => {
    const [x, y] = map.spawns[i % map.spawns.length];
    const tasks = TASK_KINDS.slice(0, COOP.tasksEach).flatMap((kind): Task[] => {
      const options = map.stations.filter((s) => s.kind === 'task' && s.task === kind);
      if (!options.length) return [];
      const s = options[Math.floor(rand() * options.length)];
      return [{ id: `${id}:${kind}`, kind, station: s.id, done: false }];
    });
    return {
      id,
      fox: foxes.has(id),
      alive: true,
      ejected: false,
      x,
      y,
      tasks,
      buttonUsed: false,
      snatchAt: now + COOP.snatchCooldownMs,
      vent: null,
      ventHopAt: 0,
      open: null,
      openAt: null,
      holding: null,
      seenN: 0,
      seenD: 0,
    };
  });
  const w: World = {
    map,
    grid: buildGrid(map),
    hens,
    feathers: [],
    shut: new Map(),
    sabotage: null,
    sabotageAt: 0,
    doorsAt: 0,
    buttonAt: 0,
    meltdown: false,
    now,
  };
  startClocks(w, now);
  return w;
}

/** Cooldowns as at the start of a round of play: foxes wait a bit, the button waits a bit. */
export function startClocks(w: World, now: number) {
  for (const h of w.hens) if (h.fox) h.snatchAt = now + COOP.snatchCooldownMs;
  w.sabotageAt = now + COOP.sabotageCooldownMs / 2;
  w.doorsAt = now + COOP.doorsCooldownMs / 2;
  w.buttonAt = now + COOP.buttonCooldownMs;
  w.now = now;
}

export const henById = (w: World, id: string) => w.hens.find((h) => h.id === id);
export const stationById = (w: World, id: string) => w.map.stations.find((s) => s.id === id);
export const ventById = (w: World, id: string) => w.map.vents.find((v) => v.id === id);
const ghostly = (h: Hen) => !h.alive;

// ------------------------------------------------------------------ movement

/** Would a chicken's box at (x, y) overlap anything solid? */
export function blocked(grid: Grid, shut: Shut, x: number, y: number, ghost = false, r = TUNE.radius): boolean {
  const x0 = Math.floor(x - r);
  const x1 = Math.floor(x + r - 1e-9);
  const y0 = Math.floor(y - r);
  const y1 = Math.floor(y + r - 1e-9);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (isSolid(grid, shut, tx, ty, ghost)) return true;
  return false;
}

/**
 * Walk a chicken by stick (mx, my) for dt seconds. One axis at a time against the tile grid,
 * so you slide along walls instead of sticking to them. Ghosts ignore walls and doors (but not
 * the edge of the map). Exported so the phone can predict its own chicken exactly.
 */
export function moveHen(grid: Grid, shut: Shut, h: { x: number; y: number }, mx: number, my: number, dt: number, ghost = false) {
  const mag = Math.hypot(mx, my);
  if (mag < 0.05 || dt <= 0) return;
  const k = mag > 1 ? 1 / mag : 1;
  const speed = ghost ? TUNE.ghostSpeed : TUNE.speed;
  let dx = mx * k * speed * Math.min(dt, TUNE.maxDt);
  let dy = my * k * speed * Math.min(dt, TUNE.maxDt);
  const r = TUNE.radius;
  // Already stuck in something (a door slammed on you): walk out freely.
  if (blocked(grid, shut, h.x, h.y, ghost)) {
    h.x = Math.max(r, Math.min(grid.w - r, h.x + dx));
    h.y = Math.max(r, Math.min(grid.h - r, h.y + dy));
    return;
  }
  // Short sub-steps so nothing can be skipped over.
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 0.3));
  dx /= n;
  dy /= n;
  for (let i = 0; i < n; i++) {
    if (dx) {
      const nx = h.x + dx;
      if (!blocked(grid, shut, nx, h.y, ghost)) h.x = nx;
      else h.x = dx > 0 ? Math.floor(nx + r) - r - 1e-6 : Math.floor(nx - r) + 1 + r + 1e-6;
    }
    if (dy) {
      const ny = h.y + dy;
      if (!blocked(grid, shut, h.x, ny, ghost)) h.y = ny;
      else h.y = dy > 0 ? Math.floor(ny + r) - r - 1e-6 : Math.floor(ny - r) + 1 + r + 1e-6;
    }
  }
}

/** Shove a chicken out of anything solid it's standing in (after a door slams on it). */
function unstick(w: World, h: Hen) {
  if (ghostly(h) || !blocked(w.grid, w.shut, h.x, h.y)) return;
  const cx = Math.floor(h.x);
  const cy = Math.floor(h.y);
  let best: [number, number] | null = null;
  let bestD = Infinity;
  for (let ty = cy - 4; ty <= cy + 4; ty++)
    for (let tx = cx - 4; tx <= cx + 4; tx++) {
      const x = tx + 0.5;
      const y = ty + 0.5;
      if (blocked(w.grid, w.shut, x, y)) continue;
      const d = (x - h.x) ** 2 + (y - h.y) ** 2;
      if (d < bestD) (bestD = d), (best = [x, y]);
    }
  if (best) [h.x, h.y] = best;
}

// ------------------------------------------------------------------ seeing

/** How far this chicken can see. */
export function visionOf(w: World, h: Hen): number {
  if (h.ejected) return 0;
  if (!h.alive) return TUNE.ghostVision;
  if (!h.fox && w.sabotage?.kind === 'lights') return TUNE.darkVision;
  return TUNE.vision;
}

/**
 * Can `viewer` see `target`? Ghosts see everyone; the living never see ghosts; a fox in a vent
 * is hidden from everyone; otherwise it's within your vision radius and in line of sight.
 */
export function canSee(w: World, viewer: Hen, target: Hen): boolean {
  if (viewer === target || viewer.ejected || target.ejected || target.vent) return false;
  if (!viewer.alive) return true;
  if (!target.alive) return false;
  return near(viewer, target, visionOf(w, viewer)) && los(w.grid, w.shut, viewer.x, viewer.y, target.x, target.y);
}

/** Everyone `id` can see right now. */
export function visibleTo(w: World, id: string): Hen[] {
  const v = henById(w, id);
  return v ? w.hens.filter((h) => canSee(w, v, h)) : [];
}

export function feathersVisibleTo(w: World, id: string): Feather[] {
  const v = henById(w, id);
  if (!v || v.ejected) return [];
  if (!v.alive) return w.feathers;
  const r = visionOf(w, v);
  return w.feathers.filter((f) => near(v, f, r) && los(w.grid, w.shut, v.x, v.y, f.x, f.y));
}

/** Who's on each camera: per camera, [hen index, x, y]. */
export function camFeed(w: World): number[][][] {
  const inside = (r: Rect, h: Hen) => h.x >= r.x && h.x < r.x + r.w && h.y >= r.y && h.y < r.y + r.h;
  return w.map.cams.map((c) =>
    w.hens.flatMap((h, i) => (h.alive && !h.vent && !h.ejected && inside(c.rect, h) ? [[i, round(h.x), round(h.y)]] : [])),
  );
}

export const camsOn = (w: World) => w.hens.some((h) => h.alive && h.open?.kind === 'cams');

// ------------------------------------------------------------------ the USE button

const LABEL: Record<UseCode, string> = {
  hold: 'HOLD',
  report: 'REPORT',
  fix: 'FIX LIGHTS',
  button: 'MEETING',
  cams: 'CAMERAS',
  vent: 'VENT',
  task: 'TASK',
  none: 'USE',
};
const ctx = (code: UseCode, target: string | null = null, why: string | null = null, label = LABEL[code]): UseCtx => ({
  code,
  ready: code !== 'none' && !why,
  why,
  label,
  target,
});

const nearStation = (w: World, h: Hen, kind: Station['kind'], r = TUNE.useRange) => w.map.stations.find((s) => s.kind === kind && near(h, s, r)) ?? null;

/** The nearest reportable feathers, if any. */
function featherInReach(w: World, h: Hen): Feather | null {
  let best: Feather | null = null;
  let bestD = Infinity;
  for (const f of w.feathers) {
    const d = (f.x - h.x) ** 2 + (f.y - h.y) ** 2;
    if (d <= TUNE.reportRange ** 2 && d < bestD && los(w.grid, w.shut, h.x, h.y, f.x, f.y)) (best = f), (bestD = d);
  }
  return best;
}

function taskInReach(w: World, h: Hen): Task | null {
  for (const t of h.tasks) {
    if (t.done) continue;
    const s = stationById(w, t.station);
    if (s && near(h, s, TUNE.useRange)) return t;
  }
  return null;
}

const ventInReach = (w: World, h: Hen): Vent | null => w.map.vents.find((v) => near(h, v, TUNE.useRange)) ?? null;

/**
 * What USE does right now, in priority order: HOLD (overheat station), REPORT (feathers),
 * FIX (fuse box in lights out), MEETING (the button, with why it's not ready), CAMERAS,
 * VENT (foxes), TASK (a fox's are fake). Ghosts can only do tasks.
 */
export function useContext(w: World, id: string, now: number): UseCtx {
  const h = henById(w, id);
  if (!h || h.ejected) return ctx('none', null, 'out of the game');
  if (h.vent) return ctx('vent', h.vent, null, 'EXIT VENT');
  if (!h.alive) {
    const t = taskInReach(w, h);
    return t ? ctx('task', t.id) : ctx('none');
  }
  const s = w.sabotage;
  if (s?.kind === 'overheat') {
    const heat = nearStation(w, h, 'heat');
    if (heat) return ctx('hold', heat.id);
  }
  const f = featherInReach(w, h);
  if (f) return ctx('report', f.victim);
  if (s?.kind === 'lights') {
    const fuse = nearStation(w, h, 'fuse');
    if (fuse) return ctx('fix', fuse.id);
  }
  const button = nearStation(w, h, 'button');
  if (button) {
    const why = h.buttonUsed ? 'already used' : s?.kind === 'overheat' ? 'not during overheat' : now < w.buttonAt ? `ready in ${Math.ceil((w.buttonAt - now) / 1000)}s` : null;
    return ctx('button', button.id, why);
  }
  const cams = nearStation(w, h, 'cams');
  if (cams) return ctx('cams', cams.id);
  if (h.fox) {
    const v = ventInReach(w, h);
    if (v) return ctx('vent', v.id);
  }
  const t = taskInReach(w, h);
  if (t) return ctx('task', t.id);
  return ctx('none');
}

// ------------------------------------------------------------------ snatching

/** Who this fox could snatch (ignoring its cooldown): the nearest living crew in reach and in sight. */
export function snatchTarget(w: World, fox: Hen): Hen | null {
  if (!fox.fox || !fox.alive || fox.vent) return null;
  let best: Hen | null = null;
  let bestD = Infinity;
  for (const h of w.hens) {
    if (h.fox || !h.alive || h.ejected || h.vent) continue;
    const d = (h.x - fox.x) ** 2 + (h.y - fox.y) ** 2;
    if (d <= TUNE.snatchRange ** 2 && d < bestD && los(w.grid, w.shut, fox.x, fox.y, h.x, h.y)) (best = h), (bestD = d);
  }
  return best;
}

/** Snatch, if the fox can. Returns the victim's id. */
export function snatch(w: World, foxId: string, now: number): string | null {
  const fox = henById(w, foxId);
  if (!fox || now < fox.snatchAt) return null;
  const v = snatchTarget(w, fox);
  if (!v) return null;
  v.alive = false;
  v.open = null;
  v.openAt = null;
  v.holding = null;
  w.feathers.push({ victim: v.id, x: v.x, y: v.y, room: roomAt(w.grid, v.x, v.y) });
  fox.snatchAt = now + COOP.snatchCooldownMs;
  return v.id;
}

// ------------------------------------------------------------------ actions (from the phone)

function openThing(h: Hen, open: Open, at: { x: number; y: number }) {
  h.open = open;
  h.openAt = { x: at.x, y: at.y };
}

export function closeOpen(w: World, id: string, kind?: Open['kind']) {
  const h = henById(w, id);
  if (!h || (kind && h.open?.kind !== kind)) return;
  h.open = null;
  h.openAt = null;
}

/** Finished a task minigame. Only near its station. A fox's task "finishes" too, but doesn't count. */
export function doTask(w: World, id: string, taskId: string): boolean {
  const h = henById(w, id);
  const t = h?.tasks.find((x) => x.id === taskId);
  const s = t && stationById(w, t.station);
  if (!h || !t || !s || t.done || h.ejected || h.vent || !near(h, s, TUNE.openRange)) return false;
  t.done = true;
  if (h.open?.kind === 'task') closeOpen(w, id);
  return true;
}

/** Finished the fuse box during lights out. */
export function fixLights(w: World, id: string): boolean {
  const h = henById(w, id);
  const fuse = w.map.stations.find((s) => s.kind === 'fuse');
  if (!h || !h.alive || h.ejected || !fuse || w.sabotage?.kind !== 'lights' || !near(h, fuse, TUNE.openRange)) return false;
  w.sabotage = null;
  for (const o of w.hens) if (o.open?.kind === 'fuse') closeOpen(w, o.id);
  return true;
}

export function canSabotage(w: World, id: string, kind: SabotageKind, now: number, room?: number): boolean {
  const h = henById(w, id);
  if (!h?.fox || !h.alive || h.ejected) return false;
  if (kind === 'doors') {
    const r = room === undefined ? null : w.map.rooms[room];
    return !!r && r.lockable && now >= w.doorsAt && !w.shut.has(r.id);
  }
  return !w.sabotage && now >= w.sabotageAt;
}

/** A fox sabotages: lights out, overheat (both share a cooldown), or slams a room's doors shut. */
export function startSabotage(w: World, id: string, kind: SabotageKind, now: number, room?: number): boolean {
  if (!canSabotage(w, id, kind, now, room)) return false;
  if (kind === 'doors') {
    w.shut.set(room!, now + COOP.doorsMs);
    w.doorsAt = now + COOP.doorsCooldownMs;
    for (const h of w.hens) unstick(w, h);
    return true;
  }
  w.sabotage = { kind, endsAt: now + (kind === 'lights' ? COOP.lightsMs : COOP.overheatMs), held: { a: false, b: false } };
  w.sabotageAt = now + COOP.sabotageCooldownMs;
  return true;
}

/** Press counters as they are now count as seen (call at every play start). */
export function seedPresses(w: World, inputs: ReadonlyMap<string, Pad>) {
  for (const h of w.hens) {
    const p = inputs.get(h.id);
    h.seenN = p?.holdN ?? 0;
    h.seenD = p?.dashN ?? 0;
  }
}

/** After a meeting: everyone back to the Bridge, feathers and doors cleared, timers reset. */
export function afterMeeting(w: World, now: number) {
  w.hens.forEach((h, i) => {
    if (h.ejected) return;
    [h.x, h.y] = w.map.spawns[i % w.map.spawns.length];
    h.vent = null;
    h.open = null;
    h.openAt = null;
    h.holding = null;
  });
  w.feathers = [];
  w.shut.clear();
  w.sabotage = null;
  startClocks(w, now);
}

// ------------------------------------------------------------------ the tick

/** USE was pressed: do whatever useContext says. */
function use(w: World, h: Hen, now: number, evs: SimEv[]) {
  const u = useContext(w, h.id, now);
  if (!u.ready) return;
  switch (u.code) {
    case 'report': {
      const f = w.feathers.find((x) => x.victim === u.target)!;
      evs.push({ k: 'report', by: h.id, victim: f.victim, room: f.room });
      break;
    }
    case 'fix':
      openThing(h, { kind: 'fuse' }, stationById(w, u.target!)!);
      break;
    case 'button':
      h.buttonUsed = true;
      evs.push({ k: 'button', by: h.id });
      break;
    case 'cams':
      openThing(h, { kind: 'cams' }, stationById(w, u.target!)!);
      break;
    case 'vent': {
      if (h.vent) h.vent = null;
      else {
        const v = ventById(w, u.target!)!;
        h.vent = v.id;
        h.x = v.x;
        h.y = v.y;
        h.ventHopAt = now + TUNE.ventHopMs;
        h.open = null;
        h.openAt = null;
      }
      break;
    }
    case 'task': {
      const t = h.tasks.find((x) => x.id === u.target)!;
      openThing(h, { kind: 'task', id: t.id }, stationById(w, t.station)!);
      break;
    }
  }
}

/** In a vent, pushing the stick hops to the linked vent that best matches the direction. */
function ventHop(w: World, h: Hen, p: Pad, now: number) {
  const mag = Math.hypot(p.mx, p.my);
  if (mag < TUNE.ventStick || now < h.ventHopAt) return;
  const here = ventById(w, h.vent!);
  if (!here) return;
  let best: Vent | null = null;
  let bestDot = 0.3;
  for (const id of here.links) {
    const v = ventById(w, id);
    if (!v) continue;
    const d = Math.hypot(v.x - here.x, v.y - here.y) || 1;
    const dot = ((v.x - here.x) * p.mx + (v.y - here.y) * p.my) / (d * mag);
    if (dot > bestDot) (bestDot = dot), (best = v);
  }
  if (!best) return;
  h.vent = best.id;
  h.x = best.x;
  h.y = best.y;
  h.ventHopAt = now + TUNE.ventHopMs;
}

/**
 * One tick. `inputs` are the phones' latest controllers (parsePad); a missing one is hands off.
 * Returns what happened, for the server (a report or button press means: stop and meet).
 */
export function step(w: World, inputs: ReadonlyMap<string, Pad>, now: number): SimEv[] {
  const evs: SimEv[] = [];
  const dt = Math.max(0, Math.min(TUNE.maxDt, (now - w.now) / 1000));
  w.now = now;

  // Timers run out.
  for (const [room, until] of w.shut)
    if (now >= until) {
      w.shut.delete(room);
      evs.push({ k: 'doorsOpen', room });
    }
  const s = w.sabotage;
  if (s && now >= s.endsAt) {
    w.sabotage = null;
    if (s.kind === 'overheat') {
      w.meltdown = true;
      evs.push({ k: 'meltdown' });
    } else evs.push({ k: 'lightsBack' });
  }

  for (const h of w.hens) {
    h.holding = null;
    if (h.ejected) continue;
    const p = inputs.get(h.id) ?? IDLE;
    if (h.vent) ventHop(w, h, p, now);
    else moveHen(w.grid, w.shut, h, p.mx, p.my, dt, ghostly(h));

    // Walked away from what you had open.
    if (h.openAt && !near(h, h.openAt, TUNE.openRange)) closeOpen(w, h.id);
    if (h.open?.kind === 'fuse' && w.sabotage?.kind !== 'lights') closeOpen(w, h.id);

    if (pressed(p.holdN, h.seenN)) use(w, h, now, evs);
    h.seenN = p.holdN;
    if (pressed(p.dashN, h.seenD) && h.fox) {
      const victim = snatch(w, h.id, now);
      if (victim) evs.push({ k: 'snatch', by: h.id, victim });
    }
    h.seenD = p.dashN;

    // Holding a heat station (USE held down, right next to it).
    if (p.hold && h.alive && !h.vent && w.sabotage?.kind === 'overheat') {
      const heat = nearStation(w, h, 'heat');
      if (heat) h.holding = heat.heat ?? null;
    }
  }

  // Overheat: fixed when both stations are held on the same tick.
  const o = w.sabotage;
  if (o?.kind === 'overheat') {
    o.held.a = w.hens.some((h) => h.alive && h.holding === 'a');
    o.held.b = w.hens.some((h) => h.alive && h.holding === 'b');
    if (o.held.a && o.held.b) {
      w.sabotage = null;
      evs.push({ k: 'fixed', kind: 'overheat' });
    }
  }
  return evs;
}

// ------------------------------------------------------------------ phone packets

const round = (n: number) => Math.round(n * 100) / 100;
const fill = (at: number, span: number, now: number) => Math.max(0, Math.min(1, round(1 - (at - now) / span)));

/** The live packet for one phone, minus the session, time and events (the server adds those). */
export function liveFor(w: World, id: string, now: number): Omit<CoopLive, 's' | 't' | 'e'> | null {
  const h = henById(w, id);
  if (!h || h.ejected) return null;
  const index = (o: { id: string } | string) => w.hens.findIndex((x) => x.id === (typeof o === 'string' ? o : o.id));
  const u = useContext(w, id, now);
  const fox = h.fox && h.alive;
  const target = fox ? snatchTarget(w, h) : null;
  const vent = h.vent ? ventById(w, h.vent) : null;
  const s = w.sabotage;
  return {
    x: round(h.x),
    y: round(h.y),
    v: h.vent,
    alive: h.alive,
    o: visibleTo(w, id).map((o) => [index(o), round(o.x), round(o.y), o.alive ? 0 : 1]),
    f: feathersVisibleTo(w, id).map((f) => [index(f.victim), round(f.x), round(f.y)]),
    sh: [...w.shut.keys()],
    vr: visionOf(w, h),
    u: { c: u.code, r: u.ready, l: u.label, w: u.why },
    k: fox ? { f: fill(h.snatchAt, COOP.snatchCooldownMs, now), t: target ? index(target) : -1 } : null,
    sb: fox ? { crisis: s ? 0 : fill(w.sabotageAt, COOP.sabotageCooldownMs, now), doors: fill(w.doorsAt, COOP.doorsCooldownMs, now) } : null,
    vl: vent ? vent.links.flatMap((l) => (ventById(w, l) ? [{ id: l, x: ventById(w, l)!.x, y: ventById(w, l)!.y }] : [])) : null,
    ht: s?.kind === 'overheat' ? [s.held.a, s.held.b] : null,
    op: h.open,
    cam: h.open?.kind === 'cams' && h.alive ? camFeed(w) : null,
  };
}
