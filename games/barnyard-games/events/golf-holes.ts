// MINI GOLF: the six holes. Top-down, in "course units" (a 32 x 18 box, which is the TV's
// shape), x to the right, y down. Each hole's outline is a polygon of walls; obstacles are
// extra polygons (solid blocks), posts, and areas (sand, water, slopes).

export type Pt = [number, number];
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Slope extends Rect {
  /** Push on the ball, units/s² (keep it under the green's friction so balls still stop). */
  ax: number;
  ay: number;
}
export interface Hole {
  name: string;
  par: number;
  tee: Pt;
  cup: Pt;
  /** The course edge (closed polygon, walls on every side). */
  outline: Pt[];
  /** Solid blocks inside the course (closed polygons). */
  blocks?: Pt[][];
  /** Round posts. */
  posts?: { x: number; y: number; r: number }[];
  sand?: Rect[];
  water?: Rect[];
  slopes?: Slope[];
  /** A windmill: two blades spinning about (x, y), each `len` long, `speed` rad/s. */
  windmill?: { x: number; y: number; len: number; speed: number };
  /** Bouncy bumper walls (open polylines). */
  bumpers?: Pt[][];
}

export const COURSE = { w: 32, h: 18 };

const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

export const HOLES: Hole[] = [
  {
    name: 'Straight Shot',
    par: 2,
    tee: [5, 9],
    cup: [27, 9],
    outline: rect(2.5, 5.5, 29.5, 12.5),
  },
  {
    name: 'Dogleg',
    par: 3,
    tee: [5, 13],
    cup: [21, 5],
    outline: [
      [2.5, 10],
      [17.5, 10],
      [17.5, 2.5],
      [24.5, 2.5],
      [24.5, 16],
      [2.5, 16],
    ],
    posts: [{ x: 17.5, y: 10, r: 0.6 }],
  },
  {
    name: 'Sand Trap',
    par: 3,
    tee: [5, 11],
    cup: [26.5, 6],
    outline: rect(2.5, 3.5, 29.5, 14.5),
    sand: [
      { x: 12, y: 3.5, w: 7, h: 6.5 },
      { x: 22, y: 9.5, w: 4, h: 5 },
    ],
    posts: [
      { x: 9, y: 7, r: 0.5 },
      { x: 20.5, y: 12, r: 0.5 },
    ],
  },
  {
    name: 'The Hill',
    par: 3,
    tee: [5, 9],
    cup: [26.5, 5],
    outline: rect(2.5, 2.5, 29.5, 15.5),
    slopes: [{ x: 10, y: 2.5, w: 12, h: 13, ax: 0, ay: 1.6 }],
    bumpers: [
      [
        [24, 9],
        [24, 15.5],
      ],
    ],
  },
  {
    name: 'Water Hazard',
    par: 3,
    tee: [5, 12.5],
    cup: [26.5, 12.5],
    outline: rect(2.5, 2.5, 29.5, 15.5),
    water: [{ x: 11, y: 6.5, w: 10, h: 9 }],
    blocks: [rect(11, 2.5, 13, 4.2), rect(19, 2.5, 21, 4.2)],
  },
  {
    name: 'The Windmill',
    par: 4,
    tee: [5, 9],
    cup: [27, 9],
    outline: rect(2.5, 4, 29.5, 14),
    blocks: [rect(15.5, 4, 16.5, 7.7), rect(15.5, 10.3, 16.5, 14)],
    windmill: { x: 16, y: 9, len: 1.5, speed: 1.1 },
    sand: [{ x: 22, y: 4, w: 3, h: 3 }],
  },
];
