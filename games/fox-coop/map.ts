// FOX IN THE COOP, the ship. Pure data plus grid helpers, shared by the server (sim.ts), the
// phones (fog, prediction, drawing), the TV and the practice bots. No Node imports.
//
// The map is a tile grid, 1 world unit per tile, (0, 0) at the top-left corner. Everything is
// wall except the floor carved out of room and hallway rectangles. A tile (tx, ty) covers
// x in [tx, tx + 1), y in [ty, ty + 1); its center is (tx + 0.5, ty + 0.5).

import type { TaskKind } from './rules.ts';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Room {
  id: number;
  name: string;
  rect: Rect;
  /** Doorway tiles (hallway tiles touching the room). They block while the room is slammed shut. */
  doors: Rect[];
  /** Can a fox slam this room's doors? (Not the Bridge: everyone has to be able to get to the button.) */
  lockable: boolean;
}

export type StationKind = 'task' | 'button' | 'cams' | 'fuse' | 'heat';

export interface Station {
  id: string;
  kind: StationKind;
  /** task stations: which kind of task is done here. */
  task?: TaskKind;
  /** heat stations: which of the two. */
  heat?: 'a' | 'b';
  /** World position (a tile center). */
  x: number;
  y: number;
  room: number;
}

export interface Vent {
  id: string;
  x: number;
  y: number;
  room: number;
  /** Vents you can hop to from this one (always both ways). */
  links: string[];
}

/** A hallway watched by a security camera. */
export interface Camera {
  id: number;
  name: string;
  rect: Rect;
}

export interface CoopMap {
  id: string;
  name: string;
  w: number;
  h: number;
  rooms: Room[];
  halls: Rect[];
  /** Tables and crates: solid, but low (you can see over them). */
  blocks: Rect[];
  stations: Station[];
  vents: Vent[];
  cams: Camera[];
  /** Starting spots, world positions (at least 8 on the real map). */
  spawns: [number, number][];
}

/** Tile contents. */
export const WALL = 0;
export const FLOOR = 1;
export const BLOCK = 2;

export interface Grid {
  w: number;
  h: number;
  cells: Uint8Array;
  /** Room whose doorway this tile is, or -1. */
  door: Int16Array;
  /** Room this tile is inside, or -1 (hallways and walls). */
  room: Int16Array;
}

/** Rooms that are shut right now: anything with has(roomId) (a Set, or a Map of room -> until). */
export interface Shut {
  has(room: number): boolean;
}
export const NONE_SHUT: Shut = { has: () => false };

const at = (tx: number, ty: number): [number, number] => [tx + 0.5, ty + 0.5];
const R = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

// ------------------------------------------------------------------ the Space Coop
//
//   +-----------+         +------------+         +-----------+
//   | Incubator |=========|  Lookout   |=========|   Roost   |
//   +-----------+         +------------+         +-----------+
//        ||                     ||                     ||
//   +-----------+       +--------------+         +-----------+
//   |  Galley   |=======|    Bridge    |=========| Feed Store|
//   +-----------+       +--------------+         +-----------+
//        ||                     ||                     ||
//   +-----------+               ||               +-----------+
//   |   Hatch   |==============================  |Engine Room|
//   +-----------+                                +-----------+

const ROOM_DEFS: Omit<Room, 'id'>[] = [
  { name: 'Bridge', rect: R(21, 11, 14, 10), doors: [], lockable: false },
  { name: 'Lookout', rect: R(22, 2, 12, 7), doors: [R(21, 5, 1, 3), R(34, 5, 1, 3), R(27, 9, 3, 1)], lockable: true },
  { name: 'Incubator', rect: R(2, 2, 11, 8), doors: [R(13, 5, 1, 3), R(6, 10, 3, 1)], lockable: true },
  { name: 'Galley', rect: R(2, 12, 11, 8), doors: [R(6, 11, 3, 1), R(13, 15, 1, 3), R(6, 20, 3, 1)], lockable: true },
  { name: 'Roost', rect: R(43, 2, 11, 8), doors: [R(42, 5, 1, 3), R(47, 10, 3, 1)], lockable: true },
  { name: 'Feed Store', rect: R(43, 12, 11, 8), doors: [R(47, 11, 3, 1), R(42, 15, 1, 3), R(47, 20, 3, 1)], lockable: true },
  { name: 'Hatch', rect: R(2, 22, 11, 8), doors: [R(6, 21, 3, 1), R(13, 25, 1, 3)], lockable: true },
  { name: 'Engine Room', rect: R(43, 22, 11, 8), doors: [R(47, 21, 3, 1), R(42, 25, 1, 3)], lockable: true },
];
export const ROOM = { bridge: 0, lookout: 1, incubator: 2, galley: 3, roost: 4, feed: 5, hatch: 6, engine: 7 } as const;

function station(id: string, kind: StationKind, tx: number, ty: number, room: number, extra: Partial<Station> = {}): Station {
  const [x, y] = at(tx, ty);
  return { id, kind, x, y, room, ...extra };
}
const task = (id: string, kind: TaskKind, tx: number, ty: number, room: number) => station(id, 'task', tx, ty, room, { task: kind });

/** Vents in fully linked networks: every vent in a network links to every other. */
function ventNetworks(nets: [string, number, number, number][][]): Vent[] {
  const out: Vent[] = [];
  for (const net of nets) {
    const ids = net.map(([id]) => id);
    for (const [id, tx, ty, room] of net) {
      const [x, y] = at(tx, ty);
      out.push({ id, x, y, room, links: ids.filter((o) => o !== id) });
    }
  }
  return out;
}

export const SPACE_COOP: CoopMap = {
  id: 'space-coop',
  name: 'The Space Coop',
  w: 56,
  h: 32,
  rooms: ROOM_DEFS.map((r, id) => ({ ...r, id })),
  halls: [
    R(13, 5, 9, 3), // Incubator - Lookout
    R(34, 5, 9, 3), // Lookout - Roost
    R(13, 15, 8, 3), // Galley - Bridge
    R(35, 15, 8, 3), // Bridge - Feed Store
    R(13, 25, 30, 3), // Hatch - Engine Room (the long south hall)
    R(6, 10, 3, 2), // Incubator - Galley
    R(6, 20, 3, 2), // Galley - Hatch
    R(47, 10, 3, 2), // Roost - Feed Store
    R(47, 20, 3, 2), // Feed Store - Engine Room
    R(27, 9, 3, 2), // Lookout - Bridge
    R(27, 21, 3, 4), // Bridge - south hall
  ],
  blocks: [
    R(26, 15, 4, 2), // the Bridge table
    R(5, 15, 3, 2), // Galley table
    R(49, 13, 2, 2), // feed sacks
    R(45, 24, 2, 2), // engine block
    R(30, 4, 2, 2), // Lookout console
  ],
  stations: [
    station('button', 'button', 27, 13, ROOM.bridge),
    station('cams', 'cams', 33, 3, ROOM.lookout),
    station('fuse', 'fuse', 53, 16, ROOM.feed),
    station('heat-a', 'heat', 3, 3, ROOM.incubator, { heat: 'a' }),
    station('heat-b', 'heat', 52, 28, ROOM.engine, { heat: 'b' }),
    task('wires-galley', 'wires', 3, 18, ROOM.galley),
    task('wires-engine', 'wires', 44, 23, ROOM.engine),
    task('wires-roost', 'wires', 52, 7, ROOM.roost),
    task('swipe-hatch', 'swipe', 3, 23, ROOM.hatch),
    task('swipe-lookout', 'swipe', 23, 7, ROOM.lookout),
    task('swipe-feed', 'swipe', 44, 18, ROOM.feed),
    task('pattern-incubator', 'pattern', 11, 8, ROOM.incubator),
    task('pattern-roost', 'pattern', 44, 3, ROOM.roost),
    task('pump-engine', 'pump', 48, 28, ROOM.engine),
    task('pump-galley', 'pump', 11, 13, ROOM.galley),
    task('eggs-incubator', 'eggs', 8, 3, ROOM.incubator),
    task('eggs-hatch', 'eggs', 11, 28, ROOM.hatch),
    task('eggs-roost', 'eggs', 48, 8, ROOM.roost),
  ],
  vents: ventNetworks([
    [
      ['v-incubator', 4, 8, ROOM.incubator],
      ['v-galley', 10, 18, ROOM.galley],
      ['v-hatch', 9, 23, ROOM.hatch],
    ],
    [
      ['v-lookout', 24, 3, ROOM.lookout],
      ['v-roost', 52, 3, ROOM.roost],
      ['v-feed', 52, 18, ROOM.feed],
    ],
    [
      ['v-bridge', 22, 19, ROOM.bridge],
      ['v-south', 35, 26, -1],
      ['v-engine', 52, 23, ROOM.engine],
    ],
  ]),
  cams: [
    { id: 0, name: 'Upper West', rect: R(13, 5, 9, 3) },
    { id: 1, name: 'Upper East', rect: R(34, 5, 9, 3) },
    { id: 2, name: 'East Hall', rect: R(35, 15, 8, 3) },
    { id: 3, name: 'South Hall', rect: R(13, 25, 30, 3) },
  ],
  spawns: [at(24, 13), at(31, 13), at(24, 16), at(31, 16), at(24, 19), at(31, 19), at(26, 18), at(29, 18)],
};

/** A small room for the phone's how-to step: one task, a vent pair, a dummy to snatch. */
export const PRACTICE_MAP: CoopMap = {
  id: 'practice',
  name: 'Practice Room',
  w: 14,
  h: 8,
  rooms: [{ id: 0, name: 'Practice Room', rect: R(1, 1, 12, 6), doors: [], lockable: false }],
  halls: [],
  blocks: [R(6, 3, 2, 2)],
  stations: [task('practice-pump', 'pump', 11, 2, 0)],
  vents: ventNetworks([
    [
      ['v-a', 2, 5, 0],
      ['v-b', 11, 5, 0],
    ],
  ]),
  cams: [],
  spawns: [at(3, 2), at(9, 5)],
};

// ------------------------------------------------------------------ grid helpers

export function buildGrid(map: CoopMap): Grid {
  const n = map.w * map.h;
  const g: Grid = { w: map.w, h: map.h, cells: new Uint8Array(n), door: new Int16Array(n).fill(-1), room: new Int16Array(n).fill(-1) };
  const fill = (r: Rect, fn: (i: number) => void) => {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (x >= 0 && y >= 0 && x < map.w && y < map.h) fn(y * map.w + x);
  };
  for (const h of map.halls) fill(h, (i) => (g.cells[i] = FLOOR));
  for (const room of map.rooms) {
    fill(room.rect, (i) => ((g.cells[i] = FLOOR), (g.room[i] = room.id)));
    for (const d of room.doors) fill(d, (i) => (g.door[i] = room.id));
  }
  for (const b of map.blocks) fill(b, (i) => (g.cells[i] = BLOCK));
  return g;
}

/** Can't walk into this tile? Ghosts walk through anything but the edge of the map. */
export function isSolid(grid: Grid, shut: Shut, tx: number, ty: number, ghost = false): boolean {
  if (tx < 0 || ty < 0 || tx >= grid.w || ty >= grid.h) return true;
  if (ghost) return false;
  const i = ty * grid.w + tx;
  if (grid.cells[i] !== FLOOR) return true;
  const d = grid.door[i];
  return d >= 0 && shut.has(d);
}

/** Does this tile block sight? (Walls and shut doors do; tables and crates don't.) */
export function isOpaque(grid: Grid, shut: Shut, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= grid.w || ty >= grid.h) return true;
  const i = ty * grid.w + tx;
  if (grid.cells[i] === WALL) return true;
  const d = grid.door[i];
  return d >= 0 && shut.has(d);
}

/** The room a world position is in, or -1 in a hallway. */
export function roomAt(grid: Grid, x: number, y: number): number {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= grid.w || ty >= grid.h) return -1;
  return grid.room[ty * grid.w + tx];
}

/**
 * How far a ray from (x, y) in direction (dx, dy) (unit length) travels before it hits an
 * opaque tile, up to `max`. Grid DDA: steps tile by tile, so it never skips a corner.
 */
export function rayDist(grid: Grid, shut: Shut, x: number, y: number, dx: number, dy: number, max: number): number {
  let tx = Math.floor(x);
  let ty = Math.floor(y);
  if (isOpaque(grid, shut, tx, ty)) return 0;
  const sx = dx > 0 ? 1 : -1;
  const sy = dy > 0 ? 1 : -1;
  const ddx = dx === 0 ? Infinity : Math.abs(1 / dx);
  const ddy = dy === 0 ? Infinity : Math.abs(1 / dy);
  let nx = dx === 0 ? Infinity : (dx > 0 ? tx + 1 - x : x - tx) * ddx;
  let ny = dy === 0 ? Infinity : (dy > 0 ? ty + 1 - y : y - ty) * ddy;
  for (;;) {
    let d: number;
    if (nx < ny) {
      d = nx;
      tx += sx;
      nx += ddx;
    } else {
      d = ny;
      ty += sy;
      ny += ddy;
    }
    if (d >= max) return max;
    if (isOpaque(grid, shut, tx, ty)) return d;
  }
}

/** Can you see from one point to another? */
export function los(grid: Grid, shut: Shut, x0: number, y0: number, x1: number, y1: number): boolean {
  const d = Math.hypot(x1 - x0, y1 - y0);
  if (d < 1e-6) return !isOpaque(grid, shut, Math.floor(x0), Math.floor(y0));
  return rayDist(grid, shut, x0, y0, (x1 - x0) / d, (y1 - y0) / d, d) >= d - 1e-6;
}

/**
 * What you can see from (x, y) within radius r: a polygon, as a flat [x0, y0, x1, y1, ...]
 * list of world positions, one point per ray. The phone fills everything outside it with fog.
 */
export function castFog(grid: Grid, shut: Shut, x: number, y: number, r: number, rays = 96): number[] {
  const out: number[] = [];
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const d = rayDist(grid, shut, x, y, dx, dy, r);
    out.push(x + dx * d, y + dy * d);
  }
  return out;
}

/**
 * A walking route from one world position to another: tile centers to head for in turn
 * (corners only, and the exact goal last), or null if there's no way there. BFS over tiles.
 */
export function pathTo(grid: Grid, shut: Shut, fx: number, fy: number, gx: number, gy: number, ghost = false): [number, number][] | null {
  const W = grid.w;
  const start = Math.floor(fy) * W + Math.floor(fx);
  const goal = Math.floor(gy) * W + Math.floor(gx);
  const gtx = goal % W;
  const gty = Math.floor(goal / W);
  if (isSolid(grid, shut, gtx, gty, ghost)) return null;
  if (start === goal) return [[gx, gy]];
  const prev = new Int32Array(W * grid.h).fill(-1);
  prev[start] = start;
  const queue = [start];
  for (let qi = 0; qi < queue.length; qi++) {
    const c = queue[qi];
    if (c === goal) break;
    const cx = c % W;
    const cy = (c - cx) / W;
    for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const x = cx + ox;
      const y = cy + oy;
      if (isSolid(grid, shut, x, y, ghost)) continue;
      const n = y * W + x;
      if (prev[n] !== -1) continue;
      prev[n] = c;
      queue.push(n);
    }
  }
  if (prev[goal] === -1) return null;
  const tiles: number[] = [];
  for (let c = goal; c !== start; c = prev[c]) tiles.unshift(c);
  // Keep only the turns.
  const pts: [number, number][] = [];
  for (let i = 0; i < tiles.length - 1; i++) {
    const a = i ? tiles[i - 1] : start;
    const b = tiles[i];
    const c = tiles[i + 1];
    if (b - a !== c - b) pts.push([(b % W) + 0.5, Math.floor(b / W) + 0.5]);
  }
  pts.push([gx, gy]);
  return pts;
}

/** Within r of each other? */
export const near = (a: { x: number; y: number }, b: { x: number; y: number }, r: number) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= r * r;

/** Every doorway tile of a room, as tile indexes. */
export function doorTiles(grid: Grid, room: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < grid.door.length; i++) if (grid.door[i] === room) out.push(i);
  return out;
}
