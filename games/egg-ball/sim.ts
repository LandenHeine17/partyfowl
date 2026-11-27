// EGG BALL, the rules of the pitch. Pure: no sockets, no timers, no clocks.
// One Sim covers one kickoff, until a goal (or the server ends it). The server steps it 30
// times a second and sends snapshot() to the TV.

import { pressed } from '../../shared/pad.ts';
import { BOX, GOAL_DEPTH, HALF_H, HALF_W, zoneAt, type FieldDef } from './fields.ts';
import { F, POWERS, type Ev, type PadLive, type Power, type Snap } from './types.ts';

export const TICK = 1 / 30;

/** Every number worth tuning lives here. Distances are world units, times are seconds. */
export const TUNE = {
  birdR: 0.55,
  speed: 6.4,
  /** How quickly a bird reaches the speed it's steering for. */
  grip: 10,
  iceGrip: 2.4,
  stunGrip: 1.6,
  mudSlow: 0.55,
  waterSlow: 0.5,

  dashSpeed: 15,
  dashTime: 0.18,
  dashCooldown: 1.1,
  /** How hard a dash sends the egg. */
  dashEgg: 17,
  /** How hard a dash knocks an opponent. */
  dashBump: 7.5,

  eggR: 0.62,
  /** Egg weight compared with a bird (lighter = gets pushed around more). */
  eggMass: 0.5,
  /** Rolling slowdown: a share of speed per second, plus a fixed amount (units/s²). */
  eggFriction: 0.75,
  eggDrag: 1.3,
  iceEggFriction: 0.22,
  iceEggDrag: 0.35,
  eggMax: 30,
  wallBounce: 0.72,
  postR: 0.2,

  /** KICK reaches this far beyond touching, within this angle of where you face. */
  kickReach: 0.8,
  kickArc: 1.25,
  /** Tap .. full charge. */
  kickPower: [8, 22] as const,
  superKick: 31,
  chargeTime: 1,
  maxHold: 1.5,
  chargeSlow: 0.55,
  kickCooldown: 0.3,

  /** A change of egg speed above this cracks it. */
  crackHard: 15,
  crackBase: 0.05,
  crackPer: 0.01,
  crackMax: 0.25,
  chickTime: 3,
  chickSpeed: 3.2,

  keeperSize: 1.25,
  giantSize: 1.6,
  speedBoost: 1.35,
  powerTime: { kick: 15, speed: 8, giant: 8 } as Record<Power, number>,
  pickupFirst: 10,
  pickupEvery: [12, 18] as const,
  pickupRadius: 0.6,
};

export interface Input {
  mx: number;
  my: number;
  /** KICK held */
  hold: boolean;
  dashN: number;
  holdN: number;
}
const IDLE: Input = { mx: 0, my: 0, hold: false, dashN: 0, holdN: 0 };

export interface Bird {
  id: string;
  team: 0 | 1;
  x: number;
  y: number;
  vx: number;
  vy: number;
  face: number;
  r: number;
  keeper: boolean;
  dashT: number;
  dashCd: number;
  dashSeen: number;
  holdSeen: number;
  /** Seconds KICK has been held (0 = not charging). */
  charge: number;
  /** A full hold already let go by itself; wait for the button to come up. */
  holdSpent: boolean;
  kickCd: number;
  stun: number;
  power: Power | null;
  powerT: number;
  hits: number;
}

export interface Egg {
  x: number;
  y: number;
  vx: number;
  vy: number;
  crack: number;
  spin: number;
}

export interface Goal {
  /** The team that scored. */
  team: 0 | 1;
  /** Last bird to touch the egg (for an own goal, the unlucky one). */
  scorer: string | null;
  assist: string | null;
  own: boolean;
}

export interface Options {
  /** Team that starts with the egg. */
  kickTeam: 0 | 1;
  /** Goal mouth half-widths: [left goal (team 0 defends), right goal]. */
  goalHalf: [number, number];
  /** Speed multipliers per team (the handicap). */
  speedMul: [number, number];
}

export interface Sim {
  field: FieldDef;
  opts: Options;
  t: number;
  birds: Bird[];
  egg: Egg | null;
  chick: { x: number; y: number; face: number; t: number } | null;
  pickups: { x: number; y: number; kind: Power }[];
  nextPickup: number;
  lastTouch: string | null;
  prevTouch: string | null;
  events: (Ev & { t: number })[];
  evId: number;
  /** Set the moment a goal goes in. Nothing else can be scored after that. */
  goal: Goal | null;
  rng: () => number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Where each team lines up for a kickoff: [distance back from center, y], first spot nearest the ball. */
const FORMATION: [number, number][] = [
  [1.4, 0],
  [5.5, -3.6],
  [5.5, 3.6],
  [10.5, 0],
  [8.5, -5.5],
  [8.5, 5.5],
  [3, -6],
];

export function createSim(field: FieldDef, players: { id: string; team: 0 | 1 }[], opts: Options, rng: () => number = Math.random, evId = 0): Sim {
  const slot = [0, 0];
  const birds = players.map(({ id, team }): Bird => {
    const side = team === 0 ? -1 : 1;
    const [back, y] = FORMATION[slot[team]++ % FORMATION.length];
    // The team without the egg waits further back.
    const dist = team === opts.kickTeam ? back : Math.max(back, 3.6);
    return {
      id,
      team,
      x: side * dist,
      y,
      vx: 0,
      vy: 0,
      face: team === 0 ? 0 : Math.PI,
      r: TUNE.birdR,
      keeper: false,
      dashT: 0,
      dashCd: 0,
      dashSeen: 0,
      holdSeen: 0,
      charge: 0,
      holdSpent: false,
      kickCd: 0,
      stun: 0,
      power: null,
      powerT: 0,
      hits: 0,
    };
  });
  return {
    field,
    opts,
    t: 0,
    birds,
    egg: { x: 0, y: 0, vx: 0, vy: 0, crack: 0, spin: 0 },
    chick: null,
    pickups: [],
    nextPickup: TUNE.pickupFirst,
    lastTouch: null,
    prevTouch: null,
    events: [],
    evId,
    goal: null,
    rng,
  };
}

function emit(sim: Sim, k: Ev['k'], x: number, y: number, extra: Partial<Ev> = {}) {
  sim.events.push({ i: ++sim.evId, k, x: +x.toFixed(2), y: +y.toFixed(2), t: sim.t, ...extra });
}

function touch(sim: Sim, b: Bird) {
  if (sim.lastTouch !== b.id) {
    sim.prevTouch = sim.lastTouch;
    sim.lastTouch = b.id;
  }
}

/** The egg's speed changed by `dv` in one go: hard enough and it cracks. */
function jolt(sim: Sim, dv: number) {
  const egg = sim.egg;
  if (!egg || dv <= TUNE.crackHard) return;
  egg.crack = Math.min(1, egg.crack + Math.min(TUNE.crackMax, TUNE.crackBase + (dv - TUNE.crackHard) * TUNE.crackPer));
  emit(sim, 'crack', egg.x, egg.y, { m: +egg.crack.toFixed(2) });
}

function setEggVel(sim: Sim, vx: number, vy: number, max: number = TUNE.eggMax) {
  const egg = sim.egg!;
  const s = Math.hypot(vx, vy);
  if (s > max) {
    vx *= max / s;
    vy *= max / s;
  }
  jolt(sim, Math.hypot(vx - egg.vx, vy - egg.vy));
  egg.vx = vx;
  egg.vy = vy;
}

/** Is the egg within kicking reach of this bird? */
export function inReach(sim: Sim, b: Bird): boolean {
  const egg = sim.egg;
  if (!egg) return false;
  const dx = egg.x - b.x;
  const dy = egg.y - b.y;
  const d = Math.hypot(dx, dy) || 0.001;
  if (d > b.r + TUNE.eggR + TUNE.kickReach) return false;
  if (d < b.r + TUNE.eggR + 0.15) return true; // touching: any direction works
  const off = Math.acos(clamp((dx * Math.cos(b.face) + dy * Math.sin(b.face)) / d, -1, 1));
  return off <= TUNE.kickArc;
}

function releaseKick(sim: Sim, b: Bird) {
  const p = clamp(b.charge / TUNE.chargeTime, 0, 1);
  b.charge = 0;
  b.kickCd = TUNE.kickCooldown;
  const egg = sim.egg;
  if (!egg || !inReach(sim, b)) {
    emit(sim, 'whiff', b.x, b.y, { a: +b.face.toFixed(2), b: sim.birds.indexOf(b) });
    return;
  }
  // Mostly where you're facing, a bit along the line from you to the egg.
  const dx = egg.x - b.x;
  const dy = egg.y - b.y;
  const d = Math.hypot(dx, dy) || 1;
  // Egg behind or beside you (it's touching, so it's still in reach): it goes straight away from you.
  const inFront = Math.acos(clamp((dx * Math.cos(b.face) + dy * Math.sin(b.face)) / d, -1, 1)) <= TUNE.kickArc;
  const aim = inFront ? 0.75 : 0;
  let ux = Math.cos(b.face) * aim + (dx / d) * (1 - aim);
  let uy = Math.sin(b.face) * aim + (dy / d) * (1 - aim);
  const n = Math.hypot(ux, uy) || 1;
  ux /= n;
  uy /= n;
  const sup = b.power === 'kick';
  const power = sup ? TUNE.superKick : lerp(TUNE.kickPower[0], TUNE.kickPower[1], p);
  // A kick doesn't add to the egg's speed, it replaces it: the egg goes where you kicked it.
  setEggVel(sim, ux * power, uy * power, Math.max(TUNE.eggMax, power));
  touch(sim, b);
  if (sup) {
    b.power = null;
    b.powerT = 0;
  }
  emit(sim, 'kick', egg.x, egg.y, { m: sup ? 1.5 : +p.toFixed(2), a: +Math.atan2(uy, ux).toFixed(2), b: sim.birds.indexOf(b) });
}

function stepBird(sim: Sim, b: Bird, inp: Input, dt: number) {
  const mag = Math.hypot(inp.mx, inp.my);
  if (mag > 0.15 && b.dashT <= 0) b.face = Math.atan2(inp.my, inp.mx);

  // KICK: hold to charge, let go to kick. A tap between two ticks still kicks.
  const tapped = pressed(inp.holdN, b.holdSeen);
  b.holdSeen = inp.holdN;
  const canKick = b.kickCd <= 0 && b.dashT <= 0 && b.stun <= 0;
  if (tapped) b.holdSpent = false;
  if (inp.hold && canKick && !b.holdSpent) {
    b.charge += dt;
    if (b.charge >= TUNE.maxHold) {
      releaseKick(sim, b);
      b.holdSpent = true;
    }
  } else if (b.charge > 0) releaseKick(sim, b);
  else if (tapped && !inp.hold && canKick) releaseKick(sim, b);
  if (!inp.hold && !tapped) b.holdSpent = false;

  // DASH: a burst where you're facing.
  const dashPress = pressed(inp.dashN, b.dashSeen);
  b.dashSeen = inp.dashN;
  if (dashPress && b.dashCd <= 0 && b.charge <= 0 && b.stun <= 0) {
    b.vx = Math.cos(b.face) * TUNE.dashSpeed;
    b.vy = Math.sin(b.face) * TUNE.dashSpeed;
    b.dashT = TUNE.dashTime;
    b.dashCd = TUNE.dashCooldown;
    emit(sim, 'dash', b.x, b.y, { a: +b.face.toFixed(2), b: sim.birds.indexOf(b) });
  }

  if (b.dashT <= 0) {
    const zone = zoneAt(sim.field, b.x, b.y);
    const slow = zone?.k === 'mud' ? TUNE.mudSlow : zone?.k === 'water' ? TUNE.waterSlow : 1;
    const top =
      TUNE.speed *
      sim.opts.speedMul[b.team] *
      slow *
      (b.charge > 0 ? TUNE.chargeSlow : 1) *
      (b.power === 'speed' ? TUNE.speedBoost : 1) *
      (b.power === 'giant' ? 0.9 : 1);
    const grip = b.stun > 0 ? TUNE.stunGrip : sim.field.icy ? TUNE.iceGrip : TUNE.grip;
    const a = Math.min(1, grip * dt);
    b.vx = lerp(b.vx, inp.mx * top, a);
    b.vy = lerp(b.vy, inp.my * top, a);
  }
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  // Walls: birds stay on the pitch (they can't walk into a goal).
  const lx = HALF_W - b.r;
  const ly = HALF_H - b.r;
  if (Math.abs(b.x) > lx) {
    b.x = Math.sign(b.x) * lx;
    b.vx *= -0.3;
  }
  if (Math.abs(b.y) > ly) {
    b.y = Math.sign(b.y) * ly;
    b.vy *= -0.3;
  }
}

const mass = (b: Bird) => (b.power === 'giant' ? 3 : 1) * (b.keeper ? 1.5 : 1);

function birdsCollide(sim: Sim) {
  const birds = sim.birds;
  for (let i = 0; i < birds.length; i++) {
    for (let j = i + 1; j < birds.length; j++) {
      const a = birds[i];
      const b = birds[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const overlap = a.r + b.r - d;
      if (overlap <= 0) continue;
      const nx = d > 1e-6 ? dx / d : 1;
      const ny = d > 1e-6 ? dy / d : 0;
      const ma = mass(a);
      const mb = mass(b);
      a.x -= nx * overlap * (mb / (ma + mb));
      a.y -= ny * overlap * (mb / (ma + mb));
      b.x += nx * overlap * (ma / (ma + mb));
      b.y += ny * overlap * (ma / (ma + mb));
      // A dash knocks an opponent off the ball. Teammates just bump.
      const bump = (from: Bird, to: Bird, sx: number, sy: number) => {
        if (from.dashT <= 0 || from.team === to.team) return false;
        const k = TUNE.dashBump / mass(to);
        to.vx = sx * k;
        to.vy = sy * k;
        to.stun = 0.4;
        to.charge = 0;
        to.dashT = 0;
        to.hits++;
        emit(sim, 'bump', (from.x + to.x) / 2, (from.y + to.y) / 2, { b: sim.birds.indexOf(to) });
        return true;
      };
      const hitB = bump(a, b, nx, ny);
      const hitA = bump(b, a, -nx, -ny);
      if (hitB) {
        a.dashT = 0;
        a.vx *= 0.3;
        a.vy *= 0.3;
      }
      if (hitA) {
        b.dashT = 0;
        b.vx *= 0.3;
        b.vy *= 0.3;
      }
      if (hitA || hitB) continue;
      const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (closing > 0) {
        const push = closing * 0.5;
        a.vx -= nx * push * (mb / (ma + mb)) * 2;
        a.vy -= ny * push * (mb / (ma + mb)) * 2;
        b.vx += nx * push * (ma / (ma + mb)) * 2;
        b.vy += ny * push * (ma / (ma + mb)) * 2;
      }
    }
  }
}

/** Birds bump the egg along; a dashing bird smacks it. */
function eggCollide(sim: Sim) {
  const egg = sim.egg;
  if (!egg) return;
  // Credit for the touch goes to the bird that pushed the egg hardest this tick. An egg that
  // merely bounces off a bird standing in its way doesn't count, so a shot that clips a
  // defender on its way in is still the shooter's goal.
  let pusher: Bird | null = null;
  let push = 1;
  for (const b of sim.birds) {
    const dx = egg.x - b.x;
    const dy = egg.y - b.y;
    const d = Math.hypot(dx, dy);
    const overlap = b.r + TUNE.eggR - d;
    if (overlap <= 0) continue;
    // Exactly on top of each other: pick any direction rather than none.
    const nx = d > 1e-6 ? dx / d : 1;
    const ny = d > 1e-6 ? dy / d : 0;
    const mb = mass(b);
    const me = TUNE.eggMass;
    egg.x += nx * overlap * (mb / (mb + me));
    egg.y += ny * overlap * (mb / (mb + me));
    b.x -= nx * overlap * (me / (mb + me));
    b.y -= ny * overlap * (me / (mb + me));
    const own = b.vx * nx + b.vy * ny; // how hard the bird itself is moving into the egg
    if (b.dashT > 0) {
      if (100 > push) [pusher, push] = [b, 100];
      const s = TUNE.dashEgg;
      setEggVel(sim, nx * s + b.vx * 0.25, ny * s + b.vy * 0.25);
      b.dashT = 0;
      b.vx *= 0.3;
      b.vy *= 0.3;
      emit(sim, 'kick', egg.x, egg.y, { m: 0.8, a: +Math.atan2(ny, nx).toFixed(2), b: sim.birds.indexOf(b) });
      continue;
    }
    if (own > push) [pusher, push] = [b, own];
    const rel = (b.vx - egg.vx) * nx + (b.vy - egg.vy) * ny;
    if (rel <= 0) continue;
    const j = (1.4 * rel) / (1 / mb + 1 / me);
    setEggVel(sim, egg.vx + (nx * j) / me, egg.vy + (ny * j) / me);
    b.vx -= (nx * j) / mb;
    b.vy -= (ny * j) / mb;
    if (rel > 2) emit(sim, 'touch', egg.x, egg.y, { m: +rel.toFixed(1) });
  }
  if (pusher) touch(sim, pusher);
}

/** Move the egg and bounce it off walls, posts and the goal nets. Returns the scoring team, if any. */
function stepEgg(sim: Sim, dt: number): 0 | 1 | null {
  const egg = sim.egg;
  if (!egg) return null;
  const icy = sim.field.icy;
  const fr = icy ? TUNE.iceEggFriction : TUNE.eggFriction;
  const drag = icy ? TUNE.iceEggDrag : TUNE.eggDrag;
  const s = Math.hypot(egg.vx, egg.vy);
  if (s > 0) {
    const ns = Math.max(0, s * Math.exp(-fr * dt) - drag * dt);
    egg.vx *= ns / s;
    egg.vy *= ns / s;
  }
  egg.spin += (Math.hypot(egg.vx, egg.vy) * dt) / TUNE.eggR;
  // Move in small steps (at most 0.3 units each), so a fast egg can't jump into a post or through a wall.
  const steps = Math.max(1, Math.ceil((Math.hypot(egg.vx, egg.vy) * dt) / 0.3));
  for (let i = 0; i < steps; i++) {
    egg.x += (egg.vx * dt) / steps;
    egg.y += (egg.vy * dt) / steps;
    const scored = eggBounds(sim, egg);
    if (scored !== null) return scored;
  }
  return null;
}

/** Bounce the egg off walls, posts and nets. Returns the scoring team if it's now fully in a goal. */
function eggBounds(sim: Sim, egg: Egg): 0 | 1 | null {
  const R = TUNE.eggR;

  const bounce = (axis: 'x' | 'y', limit: number, damp = TUNE.wallBounce) => {
    const v = axis === 'x' ? egg.vx : egg.vy;
    const p = axis === 'x' ? egg.x : egg.y;
    if (Math.abs(p) <= limit) return;
    const hard = Math.abs(v);
    if (axis === 'x') {
      egg.x = Math.sign(p) * limit;
      egg.vx = -v * damp;
    } else {
      egg.y = Math.sign(p) * limit;
      egg.vy = -v * damp;
    }
    // Walls crack the egg too, but gently.
    jolt(sim, hard * (1 + damp) * 0.4);
    if (hard > 3) emit(sim, 'wall', egg.x, egg.y, { m: +hard.toFixed(1) });
  };

  // Posts.
  for (const side of [-1, 1] as const) {
    const gw = sim.opts.goalHalf[side < 0 ? 0 : 1];
    for (const py of [-gw, gw]) {
      const px = side * HALF_W;
      const dx = egg.x - px;
      const dy = egg.y - py;
      const d = Math.hypot(dx, dy);
      if (d >= R + TUNE.postR) continue;
      const nx = d > 1e-6 ? dx / d : -side;
      const ny = d > 1e-6 ? dy / d : 0;
      egg.x = px + nx * (R + TUNE.postR);
      egg.y = py + ny * (R + TUNE.postR);
      const vn = egg.vx * nx + egg.vy * ny;
      if (vn < 0) {
        egg.vx -= (1 + TUNE.wallBounce) * vn * nx;
        egg.vy -= (1 + TUNE.wallBounce) * vn * ny;
        jolt(sim, Math.abs(vn) * (1 + TUNE.wallBounce) * 0.5);
        if (Math.abs(vn) > 3) emit(sim, 'post', px, py, { m: +Math.abs(vn).toFixed(1) });
      }
    }
  }

  bounce('y', HALF_H - R);
  const side = egg.x < 0 ? 0 : 1;
  const gw = sim.opts.goalHalf[side];
  const inMouth = Math.abs(egg.y) < gw;
  if (Math.abs(egg.x) > HALF_W) {
    // Behind the goal line: inside the net.
    if (inMouth) {
      bounce('y', gw - R, 0.3);
      bounce('x', HALF_W + GOAL_DEPTH - R, 0.15);
    } else bounce('x', HALF_W - R);
  } else if (!inMouth) bounce('x', HALF_W - R);

  // A goal once the whole egg is over the line.
  if (Math.abs(egg.x) > HALF_W + R * 0.95 && Math.abs(egg.y) < gw) return side === 0 ? 1 : 0;
  return null;
}

function stepChick(sim: Sim, dt: number) {
  const c = sim.chick;
  if (!c) return;
  c.t -= dt;
  c.face += (sim.rng() - 0.5) * 8 * dt;
  c.x = clamp(c.x + Math.cos(c.face) * TUNE.chickSpeed * dt, -HALF_W + 0.5, HALF_W - 0.5);
  c.y = clamp(c.y + Math.sin(c.face) * TUNE.chickSpeed * dt, -HALF_H + 0.5, HALF_H - 0.5);
  if (Math.abs(c.x) >= HALF_W - 0.5 || Math.abs(c.y) >= HALF_H - 0.5) c.face += Math.PI * 0.8;
  if (c.t <= 0) {
    sim.chick = null;
    sim.egg = { x: 0, y: 0, vx: 0, vy: 0, crack: 0, spin: 0 };
    sim.lastTouch = sim.prevTouch = null;
    emit(sim, 'egg', 0, 0);
  }
}

function pickups(sim: Sim) {
  if (sim.t >= sim.nextPickup && !sim.goal) {
    sim.nextPickup = sim.t + lerp(TUNE.pickupEvery[0], TUNE.pickupEvery[1], sim.rng());
    if (!sim.pickups.length) {
      for (let tries = 0; tries < 30; tries++) {
        const x = (sim.rng() - 0.5) * 14;
        const y = (sim.rng() - 0.5) * 12;
        if (zoneAt(sim.field, x, y)) continue;
        sim.pickups.push({ x: +x.toFixed(2), y: +y.toFixed(2), kind: POWERS[Math.floor(sim.rng() * POWERS.length)] });
        break;
      }
    }
  }
  for (const b of sim.birds) {
    const i = sim.pickups.findIndex((p) => Math.hypot(p.x - b.x, p.y - b.y) < b.r + TUNE.pickupRadius);
    if (i < 0) continue;
    const [p] = sim.pickups.splice(i, 1);
    b.power = p.kind;
    b.powerT = TUNE.powerTime[p.kind];
    emit(sim, 'pick', p.x, p.y, { b: sim.birds.indexOf(b) });
  }
}

/** The bird on each team nearest its own goal, if it's in its box, plays bigger. */
function pickKeepers(sim: Sim) {
  for (const team of [0, 1] as const) {
    const gx = team === 0 ? -HALF_W : HALF_W;
    let best: Bird | null = null;
    let bestD = Infinity;
    for (const b of sim.birds) {
      b.keeper = b.team === team ? false : b.keeper;
      if (b.team !== team || Math.abs(b.x - gx) > BOX.depth || Math.abs(b.y) > BOX.half) continue;
      const d = Math.hypot(b.x - gx, b.y);
      if (d < bestD) [best, bestD] = [b, d];
    }
    if (best) best.keeper = true;
  }
}

/** Advance the pitch by `dt` seconds. `inputs` is each player's latest controller state. */
export function step(sim: Sim, inputs: ReadonlyMap<string, Input>, dt: number = TICK) {
  sim.t += dt;
  pickKeepers(sim);
  for (const b of sim.birds) {
    const inp = inputs.get(b.id) ?? IDLE;
    if (b.dashT > 0 && b.dashT <= dt) {
      b.vx *= 0.3;
      b.vy *= 0.3;
    }
    b.dashT = Math.max(0, b.dashT - dt);
    b.dashCd = Math.max(0, b.dashCd - dt);
    b.kickCd = Math.max(0, b.kickCd - dt);
    b.stun = Math.max(0, b.stun - dt);
    if (b.power && (b.powerT -= dt) <= 0) b.power = null;
    b.r = TUNE.birdR * (b.keeper ? TUNE.keeperSize : 1) * (b.power === 'giant' ? TUNE.giantSize : 1);
    stepBird(sim, b, inp, dt);
  }
  birdsCollide(sim);
  eggCollide(sim);
  const scored = stepEgg(sim, dt);
  stepChick(sim, dt);
  pickups(sim);

  // (A goal on the same tick wins: the egg is already in the net.)
  if (sim.egg && sim.egg.crack >= 1 && !sim.goal && scored === null) {
    // Splat. A chick runs around for a moment, then a new egg drops at the center spot.
    const { x, y } = sim.egg;
    sim.egg = null;
    sim.chick = { x, y, face: sim.rng() * Math.PI * 2, t: TUNE.chickTime };
    sim.lastTouch = sim.prevTouch = null;
    emit(sim, 'break', x, y);
  }

  if (scored !== null && !sim.goal) {
    const last = sim.birds.find((b) => b.id === sim.lastTouch);
    const prev = sim.birds.find((b) => b.id === sim.prevTouch);
    const own = !!last && last.team !== scored;
    sim.goal = {
      team: scored,
      scorer: last?.id ?? null,
      assist: !own && last && prev && prev.team === scored && prev.id !== last.id ? prev.id : null,
      own,
    };
    emit(sim, 'goal', sim.egg?.x ?? 0, sim.egg?.y ?? 0, { m: scored });
  }
  if (sim.events.length && sim.events[0].t < sim.t - 0.5) sim.events = sim.events.filter((e) => e.t >= sim.t - 0.5);
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Everything the TV needs to draw this instant. `clock` is the match clock. */
export function snapshot(sim: Sim, kickoff: number, clock: number, golden: boolean): Snap {
  return {
    r: kickoff,
    t: r2(clock),
    gg: golden ? 1 : 0,
    gw: [r2(sim.opts.goalHalf[0]), r2(sim.opts.goalHalf[1])],
    e: sim.egg ? [r2(sim.egg.x), r2(sim.egg.y), r2(sim.egg.crack), r2(sim.egg.spin % (Math.PI * 2))] : null,
    c: sim.chick ? [r2(sim.chick.x), r2(sim.chick.y), r2(sim.chick.face)] : null,
    b: sim.birds.map((b) => [
      r2(b.x),
      r2(b.y),
      r2(b.face),
      (b.dashT > 0 ? F.dashing : 0) | (b.stun > 0 ? F.stunned : 0) | (b.keeper ? F.keeper : 0),
      r2(clamp(b.charge / TUNE.chargeTime, 0, 1)),
      b.power ? POWERS.indexOf(b.power) + 1 : 0,
      r2(b.r),
    ]),
    p: sim.pickups.map((p) => [p.x, p.y, POWERS.indexOf(p.kind)]),
    v: sim.events.map(({ t: _t, ...e }) => e),
  };
}

/** What one player's phone needs for its buttons. */
export function padLive(sim: Sim, b: Bird): PadLive {
  return {
    d: r2(1 - clamp(b.dashCd / TUNE.dashCooldown, 0, 1)),
    c: r2(clamp(b.charge / TUNE.chargeTime, 0, 1)),
    p: b.power ? POWERS.indexOf(b.power) + 1 : 0,
    h: b.hits,
    k: inReach(sim, b) ? 1 : 0,
  };
}
