// FLOCK OFF, the rules of the arena. Pure: no sockets, no timers, no clocks.
// The server calls step() 30 times a second and snapshot() to tell the TV what to draw.

import { onFloor, shrinkAt, WORLD_H, WORLD_W, type MapDef } from './maps.ts';
import { pressed } from '../../shared/pad.ts';
import { F, POWERS, type Ev, type PadLive, type Power, type Snap } from './types.ts';

export const TICK = 1 / 30;

/** Every number worth tuning lives here. Distances are world units, times are seconds. */
export const TUNE = {
  radius: 0.55,
  speed: 6.2,
  /** How fast a bird reaches the speed it's steering for: normal floor, ice, and while reeling from a hit. */
  grip: 9,
  iceGrip: 2.5,
  stunGrip: 1.2,

  dashSpeed: 18,
  dashTime: 0.18,
  dashCooldown: 1.2,
  /** Speed kept when a dash ends, so you don't skid off the edge. */
  dashBrake: 0.3,
  dashHit: 8,
  dashRuffle: 10,

  /** Hold shove this long for a full charge; it lets go on its own a bit after that. */
  chargeTime: 1,
  maxHold: 1.6,
  chargeSlow: 0.45,
  shoveRange: 1.5,
  shoveArc: 1.15, // radians either side of where you're facing
  shoveHit: [5, 13] as const, // tap .. full charge
  shoveRuffle: [6, 20] as const,
  shoveCooldown: 0.45,

  bumperHit: 9,
  armHit: 6.5,
  armWidth: 0.4,

  /** Off the floor for this long (and not mid-dash) = out. */
  ledgeTime: 0.1,
  fallTime: 0.9,

  ghostSpeed: 5.5,
  booRange: 2.4,
  booHit: 4.5,
  booCooldown: 4,

  heavyResist: 0.4,
  heavySize: 1.3,
  megaPower: 2,
  megaRange: 1.5,
  superDashSpeed: 25,
  superDashCooldown: 0.55,
  powerTime: { heavy: 8, dash: 8, mega: 14 } as Record<Power, number>,
  pickupFirst: 5,
  pickupEvery: [6, 10] as const,
  pickupMax: 2,
  pickupRadius: 0.6,

  /** Fastest a hit can send a bird (units/s). */
  maxKnock: 32,

  /** A ring-out counts for whoever hit you within this long. */
  creditTime: 5,
};

export interface Input {
  mx: number;
  my: number;
  shove: boolean;
  /** Dash presses so far. */
  dashN: number;
  /** Shove presses so far, so a tap shorter than one tick still counts. */
  shoveN: number;
}
const IDLE: Input = { mx: 0, my: 0, shove: false, dashN: 0, shoveN: 0 };


export interface Bird {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  face: number;
  r: number;
  state: 'alive' | 'falling' | 'ghost';
  /** Goes up with every hit; the higher it is, the further you fly. */
  ruffle: number;
  dashT: number;
  dashCd: number;
  dashSeen: number;
  shoveSeen: number;
  charge: number; // seconds the shove has been held (0 = not charging)
  shoveCd: number;
  shoveWas: boolean;
  /** A full hold already let go by itself; wait for the button to come up. */
  shoveSpent: boolean;
  stun: number;
  hazardCd: number;
  offT: number;
  fallT: number;
  booCd: number;
  power: Power | null;
  powerT: number;
  lastHitBy: string | null;
  lastHitT: number;
  hits: number;
}

export interface Sim {
  map: MapDef;
  t: number;
  shrink: number;
  birds: Bird[];
  pickups: { x: number; y: number; kind: Power }[];
  nextPickup: number;
  arms: number[];
  events: (Ev & { t: number })[];
  evId: number;
  /** One bird (or none) is left. The arena keeps moving but nothing more can be won or lost. */
  over: boolean;
  winner: string | null;
  /** Ring-outs credited to each player this round. */
  kos: Map<string, number>;
  rng: () => number;
}

export function createSim(map: MapDef, ids: string[], rng: () => number = Math.random, evId = 0): Sim {
  const spawns = map.spawns.slice(0, Math.max(ids.length, 2));
  const birds = ids.map((id, i): Bird => {
    const [x, y] = spawns[i % spawns.length];
    return {
      id,
      x,
      y,
      vx: 0,
      vy: 0,
      face: Math.atan2(-y, -x), // look at the middle
      r: TUNE.radius,
      state: 'alive',
      ruffle: 0,
      dashT: 0,
      dashCd: 0,
      dashSeen: 0,
      shoveSeen: 0,
      charge: 0,
      shoveCd: 0,
      shoveWas: false,
      shoveSpent: false,
      stun: 0,
      hazardCd: 0,
      offT: 0,
      fallT: 0,
      booCd: 0,
      power: null,
      powerT: 0,
      lastHitBy: null,
      lastHitT: -99,
      hits: 0,
    };
  });
  return {
    map,
    t: 0,
    shrink: 1,
    birds,
    pickups: [],
    nextPickup: TUNE.pickupFirst,
    arms: map.hazards.filter((h) => h.k === 'arm').map(() => 0),
    events: [],
    evId,
    over: false,
    winner: null,
    kos: new Map(),
    rng,
  };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function emit(sim: Sim, k: Ev['k'], x: number, y: number, extra: Partial<Ev> = {}) {
  sim.events.push({ i: ++sim.evId, k, x: +x.toFixed(2), y: +y.toFixed(2), t: sim.t, ...extra });
}

/** Knock a bird in direction (dx, dy). Harder the more ruffled it already is. */
function knock(sim: Sim, b: Bird, dx: number, dy: number, strength: number, ruffle: number, by: string | null) {
  // Capped so even a very ruffled bird can't move more than about a bird-width per tick.
  const k = Math.min(TUNE.maxKnock, strength * (1 + b.ruffle / 100) * (b.power === 'heavy' ? TUNE.heavyResist : 1));
  const n = Math.hypot(dx, dy) || 1;
  b.vx = b.vx * 0.3 + (dx / n) * k;
  b.vy = b.vy * 0.3 + (dy / n) * k;
  b.stun = Math.max(b.stun, Math.min(0.9, 0.25 + k * 0.03));
  b.ruffle = Math.min(999, b.ruffle + ruffle);
  b.dashT = 0;
  b.charge = 0; // a hit interrupts a charging shove
  b.hits++;
  if (by) {
    b.lastHitBy = by;
    b.lastHitT = sim.t;
  }
  emit(sim, 'hit', b.x, b.y, { m: +k.toFixed(1), b: sim.birds.indexOf(b) });
}

function releaseShove(sim: Sim, b: Bird) {
  const p = clamp(b.charge / TUNE.chargeTime, 0, 1);
  const mega = b.power === 'mega';
  const range = TUNE.shoveRange * (mega ? TUNE.megaRange : 1);
  const fx = Math.cos(b.face);
  const fy = Math.sin(b.face);
  for (const o of sim.birds) {
    if (o === b || o.state !== 'alive') continue;
    const dx = o.x - b.x;
    const dy = o.y - b.y;
    const d = Math.hypot(dx, dy) || 0.001;
    if (d > b.r + o.r + range) continue;
    const touching = d < b.r + o.r + 0.25;
    const off = Math.acos(clamp((dx * fx + dy * fy) / d, -1, 1));
    if (!touching && off > TUNE.shoveArc) continue;
    // Mostly away from the shover, nudged toward where they were aiming.
    const nx = dx / d + fx * 0.6;
    const ny = dy / d + fy * 0.6;
    const n = Math.hypot(nx, ny) || 1;
    knock(sim, o, nx / n, ny / n, lerp(TUNE.shoveHit[0], TUNE.shoveHit[1], p) * (mega ? TUNE.megaPower : 1), lerp(TUNE.shoveRuffle[0], TUNE.shoveRuffle[1], p), b.id);
  }
  emit(sim, 'shove', b.x, b.y, { m: +(mega ? 1.5 : p).toFixed(2), a: +b.face.toFixed(2), b: sim.birds.indexOf(b) });
  if (mega) {
    b.power = null;
    b.powerT = 0;
  }
  b.charge = 0;
  b.shoveCd = TUNE.shoveCooldown;
}

function stepGhost(sim: Sim, b: Bird, inp: Input, dt: number) {
  b.vx = lerp(b.vx, inp.mx * TUNE.ghostSpeed, Math.min(1, 6 * dt));
  b.vy = lerp(b.vy, inp.my * TUNE.ghostSpeed, Math.min(1, 6 * dt));
  b.x = clamp(b.x + b.vx * dt, -WORLD_W / 2 + 1, WORLD_W / 2 - 1);
  b.y = clamp(b.y + b.vy * dt, -WORLD_H / 2 + 1, WORLD_H / 2 - 1);
  if (Math.hypot(inp.mx, inp.my) > 0.15) b.face = Math.atan2(inp.my, inp.mx);
  // Either button is BOO.
  const boo = pressed(inp.dashN, b.dashSeen) || pressed(inp.shoveN, b.shoveSeen) || (inp.shove && !b.shoveWas);
  b.dashSeen = inp.dashN;
  b.shoveSeen = inp.shoveN;
  b.shoveWas = inp.shove;
  if (!boo || b.booCd > 0 || sim.over) return;
  b.booCd = TUNE.booCooldown;
  for (const o of sim.birds) {
    if (o.state !== 'alive') continue;
    const dx = o.x - b.x;
    const dy = o.y - b.y;
    const d = Math.hypot(dx, dy) || 0.001;
    // No credit for ghosts: the ring-out still belongs to whoever hit them last.
    if (d < TUNE.booRange + o.r) knock(sim, o, dx / d, dy / d, TUNE.booHit, 2, null);
  }
  emit(sim, 'boo', b.x, b.y, { b: sim.birds.indexOf(b) });
}

function stepAlive(sim: Sim, b: Bird, inp: Input, dt: number) {
  const { map } = sim;
  const mag = Math.hypot(inp.mx, inp.my);
  if (mag > 0.15 && b.dashT <= 0) b.face = Math.atan2(inp.my, inp.mx);

  // Shove: hold to charge, let go to push. After a full hold lets go by itself, release the
  // button before charging again.
  const tapped = pressed(inp.shoveN, b.shoveSeen);
  b.shoveSeen = inp.shoveN;
  const canShove = b.shoveCd <= 0 && b.dashT <= 0 && b.stun <= 0;
  if (tapped) b.shoveSpent = false;
  if (inp.shove && canShove && !b.shoveSpent) {
    b.charge += dt;
    if (b.charge >= TUNE.maxHold) {
      releaseShove(sim, b);
      b.shoveSpent = true;
    }
  } else if (b.charge > 0) releaseShove(sim, b);
  else if (tapped && !inp.shove && canShove) {
    // Pressed and let go between two ticks: still a (tap-strength) shove.
    releaseShove(sim, b);
  }
  if (!inp.shove && !tapped) b.shoveSpent = false;
  b.shoveWas = inp.shove;

  // Dash: a burst in the direction you're facing. You can't be steered (or fall) until it ends.
  const dashPress = pressed(inp.dashN, b.dashSeen);
  b.dashSeen = inp.dashN;
  if (dashPress) {
    if (b.dashCd <= 0 && b.charge <= 0 && b.stun <= 0) {
      const fast = b.power === 'dash';
      const sp = fast ? TUNE.superDashSpeed : TUNE.dashSpeed;
      b.vx = Math.cos(b.face) * sp;
      b.vy = Math.sin(b.face) * sp;
      b.dashT = TUNE.dashTime;
      b.dashCd = fast ? TUNE.superDashCooldown : TUNE.dashCooldown;
      emit(sim, 'dash', b.x, b.y, { a: +b.face.toFixed(2), b: sim.birds.indexOf(b) });
    }
  }

  if (b.dashT <= 0) {
    let icy = !!map.icy;
    for (const h of map.hazards) {
      if (h.k === 'ice' && (b.x - h.x) ** 2 + (b.y - h.y) ** 2 < h.r * h.r) icy = true;
      else if (h.k === 'belt' && Math.abs(b.x - h.x) < h.w && Math.abs(b.y - h.y) < h.h) {
        b.vx += h.dx * dt;
        b.vy += h.dy * dt;
      }
    }
    const top = TUNE.speed * (b.charge > 0 ? TUNE.chargeSlow : 1) * (b.power === 'heavy' ? 0.85 : 1);
    const grip = b.stun > 0 ? TUNE.stunGrip : icy ? TUNE.iceGrip : TUNE.grip;
    const a = Math.min(1, grip * dt);
    b.vx = lerp(b.vx, inp.mx * top, a);
    b.vy = lerp(b.vy, inp.my * top, a);
  }
  b.x += b.vx * dt;
  b.y += b.vy * dt;
}

function collide(sim: Sim) {
  const birds = sim.birds.filter((b) => b.state === 'alive');
  for (let i = 0; i < birds.length; i++) {
    for (let j = i + 1; j < birds.length; j++) {
      const a = birds[i];
      const b = birds[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 0.001;
      const overlap = a.r + b.r - d;
      if (overlap <= 0) continue;
      const nx = dx / d;
      const ny = dy / d;
      // Heavier birds give less ground.
      const ma = a.power === 'heavy' ? 3 : 1;
      const mb = b.power === 'heavy' ? 3 : 1;
      a.x -= nx * overlap * (mb / (ma + mb));
      a.y -= ny * overlap * (mb / (ma + mb));
      b.x += nx * overlap * (ma / (ma + mb));
      b.y += ny * overlap * (ma / (ma + mb));

      const aDash = a.dashT > 0;
      const bDash = b.dashT > 0;
      if (aDash || bDash) {
        // A dash rams whoever it runs into. Two dashes meeting head-on send both flying.
        const dir = (v: Bird, fallbackX: number, fallbackY: number): [number, number] => {
          const s = Math.hypot(v.vx, v.vy);
          return s > 0.01 ? [v.vx / s, v.vy / s] : [fallbackX, fallbackY];
        };
        const [ax, ay] = dir(a, nx, ny);
        const [bx, by] = dir(b, -nx, -ny);
        if (aDash) knock(sim, b, (ax + nx) / 2 || nx, (ay + ny) / 2 || ny, TUNE.dashHit, TUNE.dashRuffle, a.id);
        if (bDash) knock(sim, a, (bx - nx) / 2 || -nx, (by - ny) / 2 || -ny, TUNE.dashHit, TUNE.dashRuffle, b.id);
        if (aDash && !bDash) {
          a.dashT = 0;
          a.vx *= 0.25;
          a.vy *= 0.25;
        }
        if (bDash && !aDash) {
          b.dashT = 0;
          b.vx *= 0.25;
          b.vy *= 0.25;
        }
        continue;
      }
      // Plain bump: share the closing speed.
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

function hazards(sim: Sim, b: Bird) {
  let arm = 0;
  for (const h of sim.map.hazards) {
    if (h.k === 'bumper') {
      const dx = b.x - h.x;
      const dy = b.y - h.y;
      const d = Math.hypot(dx, dy) || 0.001;
      if (d >= h.r + b.r) continue;
      // Always shove them back out, but only "hit" once per touch.
      b.x = h.x + (dx / d) * (h.r + b.r);
      b.y = h.y + (dy / d) * (h.r + b.r);
      if (b.hazardCd <= 0) {
        knock(sim, b, dx / d, dy / d, TUNE.bumperHit, 3, null);
        b.hazardCd = 0.25;
        emit(sim, 'bump', h.x, h.y);
      }
    } else if (h.k === 'arm') {
      const angle = sim.arms[arm++];
      const ex = Math.cos(angle);
      const ey = Math.sin(angle);
      // Closest point on the arm to the bird.
      const along = clamp((b.x - h.x) * ex + (b.y - h.y) * ey, 0, h.len);
      const px = h.x + ex * along;
      const py = h.y + ey * along;
      const d = Math.hypot(b.x - px, b.y - py);
      if (d >= TUNE.armWidth + b.r) continue;
      // Which side of the arm the bird is on (+1 = the side the arm is turning toward).
      const turn = Math.sign(h.speed) || 1;
      const side = Math.sign((b.x - h.x) * -ey + (b.y - h.y) * ex) || turn;
      // Always keep birds out of the arm, like a bumper.
      b.x = px + -ey * side * (TUNE.armWidth + b.r);
      b.y = py + ex * side * (TUNE.armWidth + b.r);
      // Only the arm's leading edge hits; birds behind it are just nudged clear.
      if (side !== turn || b.hazardCd > 0) continue;
      const tx = -ey * side + ex * 0.15;
      const ty = ex * side + ey * 0.15;
      const n = Math.hypot(tx, ty);
      knock(sim, b, tx / n, ty / n, TUNE.armHit, 4, null);
      b.hazardCd = 0.5;
      emit(sim, 'bump', px, py);
    }
  }
}

function pickups(sim: Sim) {
  const { map } = sim;
  sim.pickups = sim.pickups.filter((p) => onFloor(map, sim.shrink, p.x, p.y));
  if (sim.t >= sim.nextPickup && !sim.over) {
    sim.nextPickup = sim.t + lerp(TUNE.pickupEvery[0], TUNE.pickupEvery[1], sim.rng());
    if (sim.pickups.length < TUNE.pickupMax) {
      // Somewhere that will still be floor for a few more seconds, and not inside a bumper.
      const soon = Math.max(0.05, shrinkAt(sim.t + 6) - 0.05);
      for (let tries = 0; tries < 40; tries++) {
        const x = (sim.rng() - 0.5) * (WORLD_W - 4);
        const y = (sim.rng() - 0.5) * (WORLD_H - 3);
        if (!onFloor(map, soon, x, y)) continue;
        if (map.hazards.some((h) => h.k === 'bumper' && Math.hypot(x - h.x, y - h.y) < h.r + 1)) continue;
        sim.pickups.push({ x: +x.toFixed(2), y: +y.toFixed(2), kind: POWERS[Math.floor(sim.rng() * POWERS.length)] });
        break;
      }
    }
  }
  for (const b of sim.birds) {
    if (b.state !== 'alive') continue;
    const i = sim.pickups.findIndex((p) => Math.hypot(p.x - b.x, p.y - b.y) < b.r + TUNE.pickupRadius);
    if (i < 0) continue;
    const [p] = sim.pickups.splice(i, 1);
    b.power = p.kind;
    b.powerT = TUNE.powerTime[p.kind];
    emit(sim, 'pick', p.x, p.y, { b: sim.birds.indexOf(b) });
  }
}

/** Advance the arena by `dt` seconds. `inputs` is each player's latest controller state. */
export function step(sim: Sim, inputs: ReadonlyMap<string, Input>, dt: number = TICK) {
  sim.t += dt;
  if (!sim.over) sim.shrink = shrinkAt(sim.t);
  let arm = 0;
  for (const h of sim.map.hazards) if (h.k === 'arm') sim.arms[arm] = (sim.arms[arm++] + h.speed * dt) % (Math.PI * 2);

  for (const b of sim.birds) {
    const inp = inputs.get(b.id) ?? IDLE;
    if (b.dashT > 0 && b.dashT <= dt) {
      b.vx *= TUNE.dashBrake;
      b.vy *= TUNE.dashBrake;
    }
    b.dashT = Math.max(0, b.dashT - dt);
    b.dashCd = Math.max(0, b.dashCd - dt);
    b.shoveCd = Math.max(0, b.shoveCd - dt);
    b.stun = Math.max(0, b.stun - dt);
    b.hazardCd = Math.max(0, b.hazardCd - dt);
    b.booCd = Math.max(0, b.booCd - dt);
    if (b.power && (b.powerT -= dt) <= 0) b.power = null;
    b.r = TUNE.radius * (b.power === 'heavy' ? TUNE.heavySize : 1);

    if (b.state === 'ghost') stepGhost(sim, b, inp, dt);
    else if (b.state === 'falling') {
      b.fallT += dt;
      b.x += b.vx * dt * 0.4;
      b.y += b.vy * dt * 0.4;
      b.dashSeen = inp.dashN;
      b.shoveSeen = inp.shoveN;
      b.shoveWas = inp.shove;
      if (b.fallT >= TUNE.fallTime) {
        b.state = 'ghost';
        b.vx = b.vy = 0;
        b.booCd = 1.5;
        b.x = clamp(b.x, -WORLD_W / 2 + 1, WORLD_W / 2 - 1);
        b.y = clamp(b.y, -WORLD_H / 2 + 1, WORLD_H / 2 - 1);
      }
    } else stepAlive(sim, b, inp, dt);
  }

  collide(sim);

  for (const b of sim.birds) {
    if (b.state !== 'alive') continue;
    hazards(sim, b);
    // The last bird standing is safe: the round is already decided.
    if (sim.over) continue;
    if (!onFloor(sim.map, sim.shrink, b.x, b.y) && b.dashT <= 0) b.offT += dt;
    else b.offT = 0;
    if (b.offT > TUNE.ledgeTime) {
      b.state = 'falling';
      b.fallT = 0;
      b.charge = 0;
      b.power = null;
      const by = b.lastHitBy && sim.t - b.lastHitT <= TUNE.creditTime && b.lastHitBy !== b.id ? b.lastHitBy : null;
      if (by) sim.kos.set(by, (sim.kos.get(by) ?? 0) + 1);
      emit(sim, 'fall', b.x, b.y, { b: sim.birds.indexOf(b) });
    }
  }

  pickups(sim);

  if (!sim.over) {
    const alive = sim.birds.filter((b) => b.state === 'alive');
    // A last survivor over empty air (mid-dash, or a moment from falling) hasn't survived yet.
    const airborne = alive.length === 1 && !onFloor(sim.map, sim.shrink, alive[0].x, alive[0].y);
    if (alive.length <= 1 && !airborne) {
      sim.over = true;
      sim.winner = alive[0]?.id ?? null;
    }
  }
  // Events ride along in snapshots for a moment, then are forgotten.
  if (sim.events.length && sim.events[0].t < sim.t - 0.5) sim.events = sim.events.filter((e) => e.t >= sim.t - 0.5);
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Everything the TV needs to draw this instant. */
export function snapshot(sim: Sim, round = 0): Snap {
  return {
    r: round,
    t: r2(sim.t),
    s: +sim.shrink.toFixed(3),
    b: sim.birds.map((b) => [
      r2(b.x),
      r2(b.y),
      r2(b.face),
      Math.round(b.ruffle),
      (b.state === 'alive' ? F.alive : 0) | (b.state === 'ghost' ? F.ghost : 0) | (b.state === 'falling' ? F.falling : 0) | (b.dashT > 0 ? F.dashing : 0) | (b.stun > 0 ? F.stunned : 0),
      r2(clamp(b.charge / TUNE.chargeTime, 0, 1)),
      b.power ? POWERS.indexOf(b.power) + 1 : 0,
      r2(clamp(b.fallT / TUNE.fallTime, 0, 1)),
    ]),
    p: sim.pickups.map((p) => [p.x, p.y, POWERS.indexOf(p.kind)]),
    a: sim.arms.map(r2),
    e: sim.events.map(({ t: _t, ...e }) => e),
  };
}

/** What one player's phone needs for its buttons. */
export function padLive(b: Bird): PadLive {
  const ghost = b.state === 'ghost';
  const cd = ghost ? b.booCd / TUNE.booCooldown : b.dashCd / (b.power === 'dash' ? TUNE.superDashCooldown : TUNE.dashCooldown);
  return {
    s: b.state === 'alive' ? 0 : ghost ? 2 : 1,
    r: Math.round(b.ruffle),
    d: r2(1 - clamp(cd, 0, 1)),
    c: r2(clamp(b.charge / TUNE.chargeTime, 0, 1)),
    p: b.power ? POWERS.indexOf(b.power) + 1 : 0,
    h: b.hits,
  };
}
