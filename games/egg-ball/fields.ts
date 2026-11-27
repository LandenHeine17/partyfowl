// Egg Ball pitches. Pure data shared by the server (rules) and the TV (drawing).
//
// The world is 32 x 18 units with (0, 0) at the center spot. The pitch is walled in at
// x = ±HALF_W and y = ±HALF_H, with a goal in the middle of each end wall. Team 0 defends the
// left goal (x = -HALF_W) and attacks to the right.

export const WORLD_W = 32;
export const WORLD_H = 18;
export const HALF_W = 14.6;
export const HALF_H = 7.9;
/** How deep the goal box is behind the goal line. */
export const GOAL_DEPTH = 1.5;
/** Goal mouth half-width before any handicap or golden goal. */
export const GOAL_HALF = 2.8;
/** The area a team's keeper stands in, measured from its goal line. */
export const BOX = { depth: 4.6, half: 4.6 };

export interface Zone {
  k: 'water' | 'mud';
  x: number;
  y: number;
  r: number;
}

export interface FieldDef {
  id: string;
  name: string;
  zones: Zone[];
  /** Slippery birds and a long-rolling egg. */
  icy?: boolean;
  /** Grass stripes: [light, dark] */
  colors: [string, string];
}

export const FIELDS: FieldDef[] = [
  { id: 'classic', name: 'The Home Pitch', zones: [], colors: ['#7fc96b', '#6db85a'] },
  { id: 'pond', name: 'Duck Pond Park', zones: [{ k: 'water', x: 0, y: 0, r: 2.6 }], colors: ['#86c96e', '#73b75c'] },
  {
    id: 'mud',
    name: 'The Mud Bath',
    zones: [
      { k: 'mud', x: -6.5, y: -3.6, r: 1.9 },
      { k: 'mud', x: 6.5, y: 3.6, r: 1.9 },
      { k: 'mud', x: -6.5, y: 3.6, r: 1.6 },
      { k: 'mud', x: 6.5, y: -3.6, r: 1.6 },
      { k: 'mud', x: 0, y: 5.6, r: 1.5 },
      { k: 'mud', x: 0, y: -5.6, r: 1.5 },
    ],
    colors: ['#9cc36a', '#8ab259'],
  },
  { id: 'ice', name: 'Frozen Farm', zones: [], icy: true, colors: ['#d7f0fb', '#c3e6f6'] },
];

/** The zone a point is in, if any. */
export function zoneAt(field: FieldDef, x: number, y: number): Zone | undefined {
  return field.zones.find((z) => (x - z.x) ** 2 + (y - z.y) ** 2 < z.r * z.r);
}
