// Arena layouts. Pure data plus the "is this spot still floor?" test, shared by the
// server (rules) and the TV (drawing).
//
// The world is 32 x 18 units with (0, 0) in the middle; a bird is about 1.1 units wide.

export const WORLD_W = 32;
export const WORLD_H = 18;

/** A piece of floor: a circle, or a rectangle given by its center and half-sizes. */
export type Shape = { k: 'c'; x: number; y: number; r: number } | { k: 'r'; x: number; y: number; w: number; h: number };

export type Hazard =
  /** Bounces birds away. */
  | { k: 'bumper'; x: number; y: number; r: number }
  /** Conveyor belt: pushes birds along (dx, dy), in units/s². */
  | { k: 'belt'; x: number; y: number; w: number; h: number; dx: number; dy: number }
  /** Slippery patch. */
  | { k: 'ice'; x: number; y: number; r: number }
  /** Sweeper arm turning around (x, y); speed in radians/s. */
  | { k: 'arm'; x: number; y: number; len: number; speed: number };

export interface MapDef {
  id: string;
  name: string;
  floor: Shape[];
  /** Circular gaps in the floor. They widen as the floor crumbles. */
  holes: { x: number; y: number; r: number }[];
  hazards: Hazard[];
  /** The whole floor is slippery. */
  icy?: boolean;
  /** Starting spots (at least 8). */
  spawns: [number, number][];
  /** Floor colors: top, and the crumbling rim. */
  colors: [string, string];
}

/** 8 spots around a circle, listed so that the first 2, 3 or 4 are spread out (opposite sides first). */
const ring = (r: number, offset = 0): [number, number][] =>
  [0, 4, 2, 6, 1, 5, 3, 7].map((i) => {
    const a = offset + (i / 8) * Math.PI * 2;
    return [+(Math.cos(a) * r).toFixed(2), +(Math.sin(a) * r).toFixed(2)];
  });

export const MAPS: MapDef[] = [
  {
    id: 'barnyard',
    name: 'The Barnyard',
    floor: [{ k: 'c', x: 0, y: 0, r: 8.3 }],
    holes: [],
    hazards: [
      { k: 'bumper', x: 0, y: -3.4, r: 0.85 },
      { k: 'bumper', x: 2.95, y: 1.7, r: 0.85 },
      { k: 'bumper', x: -2.95, y: 1.7, r: 0.85 },
    ],
    spawns: ring(6, Math.PI / 8),
    colors: ['#e9c46a', '#b5651d'],
  },
  {
    id: 'donut',
    name: 'The Donut',
    floor: [{ k: 'c', x: 0, y: 0, r: 8.4 }],
    holes: [{ x: 0, y: 0, r: 2.7 }],
    hazards: [{ k: 'arm', x: 0, y: 0, len: 7.4, speed: 0.75 }],
    spawns: ring(5.8, Math.PI / 8),
    colors: ['#f4a6c0', '#b5446e'],
  },
  {
    id: 'stones',
    name: 'Stepping Stones',
    floor: [
      { k: 'c', x: -9, y: 0, r: 4.4 },
      { k: 'c', x: 9, y: 0, r: 4.4 },
      { k: 'c', x: 0, y: 0, r: 3.4 },
      { k: 'r', x: -4.3, y: 0, w: 1.9, h: 1.15 },
      { k: 'r', x: 4.3, y: 0, w: 1.9, h: 1.15 },
    ],
    holes: [],
    hazards: [
      { k: 'belt', x: -4.3, y: 0, w: 1.9, h: 1.15, dx: 7, dy: 0 },
      { k: 'belt', x: 4.3, y: 0, w: 1.9, h: 1.15, dx: -7, dy: 0 },
      { k: 'bumper', x: 0, y: 0, r: 0.8 },
    ],
    spawns: [
      [-10.6, 0],
      [10.6, 0],
      [0, 2.1],
      [0, -2.1],
      [-8.4, 2.4],
      [8.4, -2.4],
      [-8.4, -2.4],
      [8.4, 2.4],
    ],
    colors: ['#9bd1a5', '#3f7d57'],
  },
  {
    id: 'rink',
    name: 'The Ice Rink',
    floor: [
      { k: 'r', x: 0, y: 0, w: 9, h: 6.6 },
      { k: 'c', x: -9, y: 0, r: 6.6 },
      { k: 'c', x: 9, y: 0, r: 6.6 },
    ],
    holes: [],
    hazards: [
      { k: 'bumper', x: -6, y: 0, r: 0.9 },
      { k: 'bumper', x: 6, y: 0, r: 0.9 },
      { k: 'belt', x: 0, y: 0, w: 1.4, h: 5.4, dx: 0, dy: 6 },
    ],
    icy: true,
    spawns: [
      [-10.5, -3],
      [10.5, 3],
      [-10.5, 3],
      [10.5, -3],
      [-4, -3.6],
      [4, 3.6],
      [-4, 3.6],
      [4, -3.6],
    ],
    colors: ['#bfe9ff', '#5b9bd5'],
  },
];

/**
 * How much floor is left `t` seconds into a round. Whole for a while, then it crumbles
 * steadily, then quickly to nothing so no round can last forever.
 */
export const SHRINK = { start: 14, slowUntil: 40, slowTo: 0.42, gone: 52 };
export function shrinkAt(t: number): number {
  if (t <= SHRINK.start) return 1;
  if (t <= SHRINK.slowUntil) return 1 - ((t - SHRINK.start) / (SHRINK.slowUntil - SHRINK.start)) * (1 - SHRINK.slowTo);
  return Math.max(0, SHRINK.slowTo * (1 - (t - SHRINK.slowUntil) / (SHRINK.gone - SHRINK.slowUntil)));
}

/** Holes grow as the floor shrinks. */
export const holeRadius = (r: number, s: number) => r * (1 + (1 - s) * 0.7);

function inShape(sh: Shape, s: number, x: number, y: number): boolean {
  if (sh.k === 'c') {
    const r = sh.r * s;
    return (x - sh.x) ** 2 + (y - sh.y) ** 2 <= r * r;
  }
  return Math.abs(x - sh.x) <= sh.w * s && Math.abs(y - sh.y) <= sh.h * s;
}

/** Is (x, y) on solid floor when the floor is at size `s`? Each piece shrinks toward its own middle. */
export function onFloor(map: MapDef, s: number, x: number, y: number): boolean {
  if (s <= 0) return false;
  for (const h of map.holes) {
    const r = holeRadius(h.r, s);
    if ((x - h.x) ** 2 + (y - h.y) ** 2 < r * r) return false;
  }
  for (const sh of map.floor) if (inShape(sh, s, x, y)) return true;
  return false;
}
