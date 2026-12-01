// FISHING: the rules. Pure: no sockets or timers. Pond units: a 32 x 18 top-down pond (the
// TV's shape), everyone fishing from the bank along the bottom (y = BANK), casting up into it.
//
//   idle -> cast (bobber flies) -> waiting -> bite (a moment to hook it) -> fight -> caught
//                                                    |                       | snapped / got away
//                                                    v (missed it)           v
//                                                 waiting                   result -> idle
//
// The fight: the fish pulls in runs, then rests. Line tension comes from how fast you reel
// while it pulls. Too much for too long and the line snaps; don't reel at all and it swims
// off. Reel when it rests, ease off when it runs.

export const POND = { w: 32, h: 18 };
export const BANK = 17;

export const FISH = {
  /** Shortest and longest cast, units from the bank. */
  minCast: 3,
  maxCast: 14.5,
  castSecs: 0.8,
  /** Wait for a bite (seconds), longer out deep. */
  biteMin: 2.5,
  biteMax: 8,
  /** Seconds to hook it once it bites. */
  biteWindow: 1.2,
  /** Units of line per reel turn. */
  reelPerTurn: 1.1,
  /** Tension over this for snapSecs snaps the line. */
  snapAt: 0.95,
  snapSecs: 0.5,
  /** The fish is caught when it's this close to the bank. */
  landAt: 0.8,
  /** Further out than this past where it bit, it got away. */
  escapeExtra: 6,
  /** Not reeling at all for this long (seconds), it gets off the hook. */
  slackSecs: 5,
  resultSecs: 2.8,
};

export interface Species {
  name: string;
  /** Pounds. */
  min: number;
  max: number;
  /** How hard it pulls, 0..1. */
  strength: number;
  /** Seconds of fight in it. */
  stamina: number;
}

/** What lives where: shallow water near the bank, deep water far out. */
export const WATERS: { from: number; fish: [Species, number][] }[] = [
  {
    from: 0,
    fish: [
      [{ name: 'Sunfish', min: 0.3, max: 0.8, strength: 0.3, stamina: 4 }, 5],
      [{ name: 'Perch', min: 0.5, max: 1.3, strength: 0.4, stamina: 5 }, 4],
      [{ name: 'Old Boot', min: 0, max: 0, strength: 0.15, stamina: 2 }, 1],
    ],
  },
  {
    from: 6,
    fish: [
      [{ name: 'Bass', min: 1.5, max: 4, strength: 0.6, stamina: 7 }, 5],
      [{ name: 'Catfish', min: 2, max: 6, strength: 0.7, stamina: 8 }, 4],
      [{ name: 'Perch', min: 0.5, max: 1.3, strength: 0.4, stamina: 5 }, 1],
    ],
  },
  {
    from: 10,
    fish: [
      [{ name: 'Pike', min: 4, max: 9, strength: 0.85, stamina: 10 }, 5],
      [{ name: 'Catfish', min: 2, max: 6, strength: 0.7, stamina: 8 }, 3],
      [{ name: 'Golden Carp', min: 8, max: 15, strength: 1, stamina: 12 }, 1],
    ],
  },
];

export type Stage = 'idle' | 'casting' | 'waiting' | 'bite' | 'fight' | 'result';

export interface Line {
  stage: Stage;
  /** Where this player stands on the bank (x). */
  spot: number;
  /** How far out the bobber (or the fish) is, units from the bank. */
  out: number;
  /** Where the cast is headed (for the flight). */
  castTo: number;
  /** Seconds left in this stage (cast flight, wait for bite, bite window, result). */
  timer: number;
  /** The fish on (or nibbling) the line. */
  fish: { species: Species; weight: number; stamina: number; running: boolean; phase: number; hookedAt: number } | null;
  tension: number;
  /** Seconds the tension has been over the limit. */
  strain: number;
  /** Seconds without reeling during a fight. */
  slack: number;
  /** What just happened, for the TV and the phone. */
  result: { kind: 'caught' | 'snapped' | 'escaped' | 'missed'; name: string; weight: number } | null;
  catches: { name: string; weight: number }[];
}

export function newLine(spot: number): Line {
  return { stage: 'idle', spot, out: 0, castTo: 0, timer: 0, fish: null, tension: 0, strain: 0, slack: 0, result: null, catches: [] };
}

export const totalWeight = (l: Line) => Math.round(l.catches.reduce((s, c) => s + c.weight, 0) * 10) / 10;

/** Cast with power 0..1. Only from idle. */
export function cast(l: Line, power: number): boolean {
  if (l.stage !== 'idle') return false;
  l.castTo = FISH.minCast + (FISH.maxCast - FISH.minCast) * Math.max(0, Math.min(1, power));
  l.out = 0;
  l.stage = 'casting';
  l.timer = FISH.castSecs;
  l.result = null;
  return true;
}

/** Hook it: only while it's biting. */
export function hook(l: Line, rand = Math.random): boolean {
  if (l.stage !== 'bite' || !l.fish) return false;
  l.stage = 'fight';
  l.tension = 0.2;
  l.strain = 0;
  l.slack = 0;
  l.fish.running = true;
  l.fish.phase = 0.6 + rand() * 0.8;
  return true;
}

/** Which fish bites out at `out` units. */
export function pickFish(out: number, rand = Math.random): Line['fish'] {
  const water = [...WATERS].reverse().find((w) => out >= w.from) ?? WATERS[0];
  const total = water.fish.reduce((s, [, n]) => s + n, 0);
  let r = rand() * total;
  const [species] = water.fish.find(([, n]) => (r -= n) < 0) ?? water.fish[0];
  const weight = Math.round((species.min + (species.max - species.min) * rand()) * 10) / 10;
  return { species, weight, stamina: species.stamina, running: false, phase: 0, hookedAt: 0 };
}

/**
 * Advance one line by `dt` seconds. `reel` is how fast the player is reeling, in turns per
 * second (0 = not reeling). Returns true if the stage changed (the views need updating).
 */
export function stepLine(l: Line, dt: number, reel: number, rand = Math.random): boolean {
  const before = l.stage;
  const r = Math.max(0, Math.min(4, reel));
  switch (l.stage) {
    case 'casting':
      l.timer -= dt;
      l.out = l.castTo * Math.min(1, 1 - l.timer / FISH.castSecs);
      if (l.timer <= 0) {
        l.out = l.castTo;
        l.stage = 'waiting';
        l.timer = biteWait(l.out, rand);
      }
      break;
    case 'waiting':
      // Reeling an empty line brings the bobber back in, ready to cast again.
      if (r > 0.3) {
        l.out -= r * FISH.reelPerTurn * dt;
        if (l.out <= FISH.landAt) reset(l);
        break;
      }
      l.timer -= dt;
      if (l.timer <= 0) {
        l.fish = pickFish(l.out, rand);
        l.stage = 'bite';
        l.timer = FISH.biteWindow;
      }
      break;
    case 'bite':
      l.timer -= dt;
      if (l.timer <= 0) {
        // Too slow: it's gone, but there are more fish out there.
        l.result = { kind: 'missed', name: l.fish?.species.name ?? '', weight: 0 };
        l.fish = null;
        l.stage = 'waiting';
        l.timer = biteWait(l.out, rand);
      }
      break;
    case 'fight': {
      const f = l.fish!;
      f.hookedAt += dt;
      // Runs and rests; a tired fish runs less.
      f.phase -= dt;
      if (f.phase <= 0) {
        f.running = !f.running && f.stamina > 0 && rand() < 0.35 + 0.6 * (f.stamina / f.species.stamina);
        f.phase = f.running ? 0.8 + rand() * 1.4 : 1 + rand() * 1.4;
      }
      if (f.running) f.stamina = Math.max(0, f.stamina - dt);
      const pull = f.running ? f.species.strength : 0;
      const effort = Math.min(1, r / 2);
      // Tension: reeling against a running fish is what strains the line.
      const target = pull * (0.45 + 0.65 * effort) + 0.22 * effort;
      l.tension += (target - l.tension) * Math.min(1, dt * 4);
      // Line: you reel it in (much slower while it runs), it pulls line out while it runs.
      l.out += (-r * FISH.reelPerTurn * (f.running ? 0.25 : 1) + pull * 1.5) * dt;
      l.strain = l.tension > FISH.snapAt ? l.strain + dt : 0;
      l.slack = r < 0.2 ? l.slack + dt : 0;
      if (l.strain >= FISH.snapSecs) end(l, 'snapped');
      else if (l.out > l.castTo + FISH.escapeExtra || l.slack >= FISH.slackSecs) end(l, 'escaped');
      else if (l.out <= FISH.landAt) {
        l.catches.push({ name: f.species.name, weight: f.weight });
        end(l, 'caught');
      }
      break;
    }
    case 'result':
      l.timer -= dt;
      if (l.timer <= 0) reset(l);
      break;
    case 'idle':
      break;
  }
  return l.stage !== before;
}

function biteWait(out: number, rand: () => number) {
  const deep = Math.min(1, out / FISH.maxCast);
  return FISH.biteMin + (FISH.biteMax - FISH.biteMin) * (0.3 * deep + 0.7 * rand());
}

function end(l: Line, kind: 'caught' | 'snapped' | 'escaped') {
  const f = l.fish!;
  l.result = { kind, name: f.species.name, weight: f.weight };
  l.fish = null;
  l.stage = 'result';
  l.timer = FISH.resultSecs;
  l.tension = 0;
  l.strain = 0;
}

function reset(l: Line) {
  l.stage = 'idle';
  l.out = 0;
  l.fish = null;
  l.tension = 0;
  l.strain = 0;
}
