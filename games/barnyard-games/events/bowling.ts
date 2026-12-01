// BOWLING: the rules. Pure: no sockets or timers.
//
// Units are feet, roughly real ones. x runs across the lane (0 = middle), y down the lane
// from the foul line (0) to the head pin (60). Every player has their own lane; a throw is
// simulated instantly and recorded as frames the TV plays back.

export const LANE = {
  half: 1.75, // the lane is 3.5 ft wide; past that is the gutter
  gutter: 0.45,
  headPin: 60,
  end: 64, // the back of the pin deck
  pinR: 0.2,
  ballR: 0.36,
};

/** Standard 10-pin triangle, 1 ft apart, head pin first. */
export const PIN_SPOTS: [number, number][] = (() => {
  const spots: [number, number][] = [];
  const rowGap = Math.sqrt(3) / 2; // 0.866 ft between rows
  for (let row = 0; row < 4; row++) {
    for (let i = 0; i <= row; i++) spots.push([(i - row / 2) * 1, LANE.headPin + row * rowGap]);
  }
  return spots;
})();

export interface Throw {
  /** Where you stand, -1 (left edge) .. 1 (right edge) */
  pos: number;
  /** Aim angle in radians (0 = straight down the lane); small, up to ±BOWL.maxAim */
  aim: number;
  /** 0..1 */
  speed: number;
  /** Hook: -1 curves left .. 1 curves right */
  spin: number;
}

export const BOWL = {
  minSpeed: 13, // ft/s for the gentlest roll that still reaches the pins
  maxSpeed: 30,
  /** Sideways pull from spin, ft/s², once the ball is off the oil (see simulateThrow). */
  hook: 1.4,
  /** Rolling friction, ft/s²: the ball slows a little on its way down. */
  roll: 0.6,
  /** The ball skids straight for this many feet, then the hook ramps up over hookRamp feet. */
  oilEnd: 15,
  hookRamp: 30,
  /** A pin moving this fast (ft/s) after a hit has been knocked over, wherever it is. */
  tipAt: 3,
  /** Pins lying down: a little bigger (they sweep their neighbours) and they slide less far. */
  downR: 0.22,
  /** Radians. 0.05 drifts the ball 3 ft over the length of the lane. */
  maxAim: 0.05,
  frameDt: 1 / 20, // recording rate for the replay
  /** A pin counts as knocked down once it's this far from its spot. */
  downAt: 0.22,
};

export interface Replay {
  /** Ball [x, y] per frame */
  ball: number[][];
  /** Pins [x, y, down 0/1] per frame (only pins that were standing at the start) */
  pins: number[][][];
  /** Index into PIN_SPOTS of each pin in `pins` */
  ids: number[];
  /** Seconds the replay lasts. */
  secs: number;
}

export interface ThrowResult {
  /** Spots knocked down by this throw */
  knocked: number[];
  gutter: boolean;
  replay: Replay;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Turn whatever a phone sent into a safe throw. */
export function cleanThrow(raw: Partial<Throw>): Throw {
  const n = (v: unknown, lo: number, hi: number) => clamp(Number.isFinite(Number(v)) ? Number(v) : 0, lo, hi);
  return { pos: n(raw.pos, -1, 1), aim: n(raw.aim, -BOWL.maxAim, BOWL.maxAim), speed: n(raw.speed, 0, 1), spin: n(raw.spin, -1, 1) };
}

/** Roll the ball at the pins that are still standing. (Pins scatter a little randomly.) */
export function simulateThrow(th: Throw, standing: readonly number[]): ThrowResult {
  const t = cleanThrow(th);
  const ball = {
    x: t.pos * (LANE.half - LANE.ballR),
    y: 0,
    vx: 0,
    vy: 0,
    m: 5,
  };
  const speed = BOWL.minSpeed + (BOWL.maxSpeed - BOWL.minSpeed) * t.speed;
  ball.vx = Math.sin(t.aim) * speed;
  ball.vy = Math.cos(t.aim) * speed;
  const pins = standing.map((id) => ({ id, x: PIN_SPOTS[id][0], y: PIN_SPOTS[id][1], vx: 0, vy: 0, down: false, gone: false }));
  let gutter = false;
  const replay: Replay = { ball: [], pins: [], ids: pins.map((p) => p.id), secs: 0 };
  const dt = 1 / 240;
  let nextFrame = 0;
  let time = 0;
  let still = 0;

  while (time < 8) {
    // Ball: the front of the lane is oiled, so it skids straight; the hook builds up after that.
    if (!gutter && ball.y < LANE.headPin) {
      const dry = clamp((ball.y - BOWL.oilEnd) / BOWL.hookRamp, 0, 1);
      ball.vx += t.spin * BOWL.hook * dry * dt;
    }
    ball.vy = Math.max(4, ball.vy - BOWL.roll * dt);
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    if (!gutter && Math.abs(ball.x) > LANE.half && ball.y < LANE.headPin - 1) {
      gutter = true; // it rolls the rest of the way in the gutter, past the pins
      ball.vx = 0;
      ball.x = Math.sign(ball.x) * (LANE.half + LANE.gutter / 2);
    }

    // Pins.
    const wall = LANE.half + LANE.gutter;
    for (const p of pins) {
      if (p.gone) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const s = Math.hypot(p.vx, p.vy);
      if (s > 0) {
        const ns = Math.max(0, s - (p.down ? 6 : 3.5) * dt); // friction on the deck
        p.vx *= ns / s;
        p.vy *= ns / s;
      }
      // The kickbacks (side walls of the pin deck) bounce pins back into play.
      if (p.y > LANE.headPin - 1.5 && Math.abs(p.x) > wall - LANE.pinR) {
        p.x = Math.sign(p.x) * (wall - LANE.pinR);
        if (p.x * p.vx > 0) p.vx *= -0.5;
        p.down = true;
      }
      if (Math.hypot(p.x - PIN_SPOTS[p.id][0], p.y - PIN_SPOTS[p.id][1]) > BOWL.downAt) p.down = true;
      if (p.y > LANE.end + 1 || Math.abs(p.x) > wall + 0.5) p.gone = true; // into the pit
    }

    const r = (p: { down: boolean }) => (p.down ? BOWL.downR : LANE.pinR);
    const tip = (p: { vx: number; vy: number; down: boolean }) => {
      if (Math.hypot(p.vx, p.vy) > BOWL.tipAt) p.down = true;
    };
    // Ball hits pins (not from the gutter).
    if (!gutter) {
      for (const p of pins) {
        if (!p.gone && collide(ball, p, ball.m, 1, LANE.ballR, r(p), 0.6)) tip(p);
      }
    }
    // Pins hit pins.
    for (let i = 0; i < pins.length; i++) {
      for (let j = i + 1; j < pins.length; j++) {
        const a = pins[i];
        const b = pins[j];
        if (!a.gone && !b.gone && collide(a, b, 1, 1, r(a), r(b), 0.7)) {
          tip(a);
          tip(b);
        }
      }
    }

    if (time >= nextFrame) {
      nextFrame += BOWL.frameDt;
      replay.ball.push([r2(ball.x), r2(Math.min(ball.y, LANE.end + 2))]);
      replay.pins.push(pins.map((p) => [r2(p.x), r2(p.y), p.down ? 1 : 0]));
    }
    time += dt;

    // Done once the ball is past the deck and nothing is moving.
    const moving = pins.some((p) => !p.gone && Math.hypot(p.vx, p.vy) > 0.05);
    if (ball.y > LANE.end + 2 && !moving) {
      still += dt;
      if (still > 0.3) break;
    } else still = 0;
  }
  replay.secs = r2(time);
  return { knocked: pins.filter((p) => p.down || p.gone).map((p) => p.id), gutter, replay };
}

interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** Push two overlapping bodies apart and bounce them. True if they were moving into each other. */
function collide(a: Body, b: Body, ma: number, mb: number, ra: number, rb: number, e: number): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const overlap = ra + rb - d;
  if (overlap <= 0 || d === 0) return false;
  const nx = dx / d;
  const ny = dy / d;
  a.x -= nx * overlap * (mb / (ma + mb));
  a.y -= ny * overlap * (mb / (ma + mb));
  b.x += nx * overlap * (ma / (ma + mb));
  b.y += ny * overlap * (ma / (ma + mb));
  const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (rel <= 0) return false;
  const j = ((1 + e) * rel) / (1 / ma + 1 / mb);
  a.vx -= (j * nx) / ma;
  a.vy -= (j * ny) / ma;
  b.vx += (j * nx) / mb;
  b.vy += (j * ny) / mb;
  // Pins scatter a little sideways too, so they don't all fly in a straight line.
  b.vx += (Math.random() - 0.5) * 0.4 * rel;
  return true;
}

// ------------------------------------------------------------------------- scoring

export const FRAMES = 5;

/**
 * Score a game of FRAMES frames from the list of pins knocked down by each roll.
 * Strikes add the next two rolls, spares the next one. The last frame gets bonus rolls
 * for a strike or spare (up to three rolls). Returns the running total after each frame
 * (null where it can't be worked out yet).
 */
export function scoreFrames(rolls: readonly number[]): (number | null)[] {
  const out: (number | null)[] = [];
  let i = 0;
  let total = 0;
  for (let f = 0; f < FRAMES; f++) {
    const a = rolls[i];
    if (a === undefined) {
      out.push(null);
      continue;
    }
    const last = f === FRAMES - 1;
    if (a === 10) {
      const b = rolls[i + 1];
      const c = rolls[i + 2];
      if (b === undefined || c === undefined) {
        out.push(null);
        i += last ? 3 : 1;
        continue;
      }
      total += 10 + b + c;
      i += last ? 3 : 1;
    } else {
      const b = rolls[i + 1];
      if (b === undefined) {
        out.push(null);
        i += 2;
        continue;
      }
      if (a + b === 10) {
        const c = rolls[i + 2];
        if (c === undefined) {
          out.push(null);
          i += last ? 3 : 2;
          continue;
        }
        total += 10 + c;
        i += last ? 3 : 2;
      } else {
        total += a + b;
        i += 2;
      }
    }
    out.push(total);
  }
  return out;
}

/** Where a player is in their game: which frame, which roll of it, and are they finished? */
export function position(rolls: readonly number[]): { frame: number; roll: number; done: boolean; freshRack: boolean } {
  let i = 0;
  for (let f = 0; f < FRAMES; f++) {
    const last = f === FRAMES - 1;
    if (!last) {
      if (rolls[i] === undefined) return { frame: f, roll: 0, done: false, freshRack: true };
      if (rolls[i] === 10) {
        i += 1;
        continue;
      }
      if (rolls[i + 1] === undefined) return { frame: f, roll: 1, done: false, freshRack: false };
      i += 2;
      continue;
    }
    // Last frame: up to three rolls, with fresh racks after a strike or spare.
    const [a, b, c] = [rolls[i], rolls[i + 1], rolls[i + 2]];
    if (a === undefined) return { frame: f, roll: 0, done: false, freshRack: true };
    if (b === undefined) return { frame: f, roll: 1, done: false, freshRack: a === 10 };
    const bonus = a === 10 || a + b === 10;
    if (!bonus) return { frame: f, roll: 2, done: true, freshRack: false };
    if (c === undefined) return { frame: f, roll: 2, done: false, freshRack: a === 10 ? b === 10 : true };
    return { frame: f, roll: 3, done: true, freshRack: false };
  }
  return { frame: FRAMES - 1, roll: 0, done: true, freshRack: false };
}
