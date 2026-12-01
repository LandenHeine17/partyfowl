// Motion gesture recognizers for Barnyard Games. Pure functions over a list of sensor
// samples (from client/shared/motion.ts), so they run the same in tests as on a phone.
//
// Phone axes (W3C DeviceMotion): x points to the right edge of the screen, y to the top
// edge, z out of the screen toward your face. Rotation rates are degrees per second.

export interface Sample {
  /** ms (performance.now on the phone) */
  t: number;
  /** Acceleration without gravity, m/s² */
  ax: number;
  ay: number;
  az: number;
  /** Rotation rate around x (tilting the top toward/away from you), y (rolling the screen sideways) and z (turning it like a steering wheel), deg/s */
  rx: number;
  ry: number;
  rz: number;
  /** Which way is up, in the phone's axes (m/s², about 9.8 long), when the phone reports it. */
  gx?: number;
  gy?: number;
  gz?: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const spin = (s: Sample) => Math.hypot(s.rx, s.ry, s.rz);

export interface Swing {
  /** How hard, 0..1 */
  speed: number;
  /** Fastest rotation during the swing, deg/s */
  peak: number;
  /** Wrist roll during the swing, -1 (rolled left) .. 1 (rolled right) */
  twist: number;
  /** How far back you pulled before swinging, in degrees */
  back: number;
  /** When the swing was fastest (sample time) */
  t: number;
}

export const SWING = {
  /** Rotation faster than this (deg/s) starts a swing. A gentle wave stays under it. */
  start: 240,
  /** Rotation this fast or more counts as a full-power swing. */
  full: 1100,
  /** Degrees of wrist roll for full twist. */
  twistFull: 70,
};

/**
 * Find the last completed swing in `samples`: a burst of fast rotation that has since calmed
 * down. Returns null if there isn't one (or it's still going).
 */
export function detectSwing(samples: readonly Sample[]): Swing | null {
  let end = -1;
  for (let i = samples.length - 1; i >= 0; i--) {
    if (spin(samples[i]) >= SWING.start) {
      end = i;
      break;
    }
  }
  // Still swinging (the last fast sample is the newest one): wait for it to finish.
  if (end < 0 || end === samples.length - 1) return null;
  let start = end;
  while (start > 0 && spin(samples[start - 1]) >= SWING.start) start--;

  let peak = 0;
  let peakT = samples[start].t;
  let axis: 'rx' | 'ry' | 'rz' = 'rx';
  const sums = { rx: 0, ry: 0, rz: 0 };
  let roll = 0;
  for (let i = start; i <= end; i++) {
    const s = samples[i];
    const dt = i > 0 ? (s.t - samples[i - 1].t) / 1000 : 0;
    const w = spin(s);
    if (w > peak) [peak, peakT] = [w, s.t];
    sums.rx += s.rx * dt;
    sums.ry += s.ry * dt;
    sums.rz += s.rz * dt;
  }
  // The main swing axis is whichever turned the most; roll is the turn around the phone's long axis.
  axis = (['rx', 'ry', 'rz'] as const).reduce((a, b) => (Math.abs(sums[b]) > Math.abs(sums[a]) ? b : a));
  roll = axis === 'ry' ? sums.rz : sums.ry;
  const dir = Math.sign(sums[axis]) || 1;

  // Backswing: turning the other way during the second and a half before the swing.
  let back = 0;
  for (let i = start - 1; i > 0 && samples[start].t - samples[i].t < 1500; i--) {
    const v = samples[i][axis] * -dir;
    if (v > 0) back += (v * (samples[i].t - samples[i - 1].t)) / 1000;
  }

  return {
    speed: clamp((peak - SWING.start) / (SWING.full - SWING.start), 0, 1),
    peak: Math.round(peak),
    twist: clamp(roll / SWING.twistFull, -1, 1),
    back: Math.round(back),
    t: peakT,
  };
}

// ------------------------------------------------------------ hold-to-grip swing (bowling)
//
// Hold a finger on the screen to grip the ball, swing back and forward, and lift the finger
// to let go. Nothing is thrown without letting go, so the pause at the top of the backswing
// (which looks just like the end of a swing) can't launch the ball.

export const GRIP = {
  /** Degrees of turning that count as a backswing (less is just a wobble). */
  backMin: 15,
  /** A backswing this big that then turns forward buzzes "top of the swing". */
  topMin: 25,
  /** Faster than this (deg/s) counts as moving one way or the other. */
  moving: 60,
  /** Moving forward slower than this when you let go (deg/s): no throw. */
  releaseMin: 150,
  /** Speed is averaged over this long before letting go (ms). */
  releaseWindow: 60,
  /** Degrees of turning left/right during the forward swing for full aim. */
  aimFull: 25,
};

type Axis = 'rx' | 'ry' | 'rz';
const AXES: Axis[] = ['rx', 'ry', 'rz'];

/**
 * Follows a swing while the ball is gripped: which axis the arm swings around, which way is
 * back, and how far back or forward the arm is. Feed it the samples since the grip.
 */
export class SwingTracker {
  /** Degrees from where the swing started; positive = back, negative = forward. */
  angle = 0;
  phase: 'still' | 'back' | 'forward' = 'still';
  /** The swing axis (the one that has turned the most). */
  axis: Axis = 'rx';
  /** +1/-1: the direction of the backswing on `axis` (0 until there's been one). */
  backSign = 0;
  /** Biggest backswing so far, degrees. */
  maxBack = 0;
  private turned = { rx: 0, ry: 0, rz: 0 };
  private total = { rx: 0, ry: 0, rz: 0 };
  private lastT: number | null = null;
  private topDone = false;

  /** `backMin`: degrees that count as a backswing (smaller for a putt than a bowl). */
  constructor(private backMin = GRIP.backMin) {}

  /** Add samples (oldest first; ones already seen are skipped). True if the top of the backswing was just reached. */
  feed(samples: readonly Sample[]): boolean {
    let top = false;
    for (const s of samples) {
      if (this.lastT !== null && s.t <= this.lastT) continue;
      const dt = this.lastT === null ? 0 : (s.t - this.lastT) / 1000;
      this.lastT = s.t;
      for (const a of AXES) {
        this.turned[a] += s[a] * dt;
        this.total[a] += Math.abs(s[a]) * dt;
      }
      if (!this.backSign) {
        this.axis = AXES.reduce((a, b) => (this.total[b] > this.total[a] ? b : a));
        if (Math.abs(this.turned[this.axis]) >= this.backMin) this.backSign = Math.sign(this.turned[this.axis]);
      }
      if (!this.backSign) continue;
      this.angle = this.turned[this.axis] * this.backSign;
      this.maxBack = Math.max(this.maxBack, this.angle);
      const rate = s[this.axis] * this.backSign;
      this.phase = rate > GRIP.moving ? 'back' : rate < -GRIP.moving ? 'forward' : 'still';
      if (!this.topDone && this.maxBack >= GRIP.topMin && rate < -GRIP.moving / 2) {
        this.topDone = true;
        top = true;
      }
    }
    return top;
  }
}

export type Release =
  | {
      ok: true;
      /** How hard, 0..1 (how fast the arm was going forward when you let go). */
      speed: number;
      /** Wrist roll during the forward swing, -1..1 (curve). */
      twist: number;
      /** Turning left/right during the forward swing, -1 (left) .. 1 (right); 0 if the phone can't tell. */
      aim: number;
      /** Forward speed when you let go, deg/s. */
      peak: number;
      /** Backswing, degrees. */
      back: number;
    }
  | { ok: false; reason: 'tap' | 'noBackswing' | 'early' };

/** Read the throw from the samples between gripping (gripT) and letting go (releaseT). */
export function readRelease(samples: readonly Sample[], gripT: number, releaseT: number): Release {
  const seg = samples.filter((s) => s.t >= gripT && s.t <= releaseT);
  if (seg.length < 3) return { ok: false, reason: 'tap' };
  const tr = new SwingTracker();
  tr.feed(seg);
  if (!tr.backSign) return { ok: false, reason: 'noBackswing' };
  const fwd = (s: Sample) => -s[tr.axis] * tr.backSign; // forward speed, deg/s

  // How fast it was going forward right as you let go.
  const last = seg.filter((s) => s.t >= releaseT - GRIP.releaseWindow);
  const win = last.length >= 2 ? last : seg.slice(-2);
  const v = win.reduce((sum, s) => sum + fwd(s), 0) / win.length;
  if (v < GRIP.releaseMin) return { ok: false, reason: 'early' }; // mid-backswing, or stopped at the top

  // The forward swing: back from the release to where the arm last turned forward
  // (a little slack, so one noisy reading doesn't cut it short).
  let from = seg.length - 1;
  while (from > 0 && fwd(seg[from - 1]) > -GRIP.moving / 2) from--;
  let roll = 0;
  let yaw = 0;
  let upright = 0;
  let hasUp = true;
  for (let i = Math.max(1, from); i < seg.length; i++) {
    const s = seg[i];
    const dt = (s.t - seg[i - 1].t) / 1000;
    roll += (tr.axis === 'ry' ? s.rz : s.ry) * dt;
    const g = Math.hypot(s.gx ?? 0, s.gy ?? 0, s.gz ?? 0);
    if (g < 3) {
      hasUp = false;
      continue;
    }
    // Turning around "up" is aiming; the phone's long axis pointing up means we can't tell aim from twist.
    yaw += ((s.rx * (s.gx ?? 0) + s.ry * (s.gy ?? 0) + s.rz * (s.gz ?? 0)) / g) * dt;
    upright = Math.max(upright, Math.abs(s.gy ?? 0) / g);
  }
  const aim = hasUp && upright < 0.8 ? clamp(-yaw / GRIP.aimFull, -1, 1) + 0 : 0; // (+0: no -0)
  return {
    ok: true,
    speed: clamp((v - SWING.start) / (SWING.full - SWING.start), 0, 1),
    twist: clamp(roll / SWING.twistFull, -1, 1),
    aim,
    peak: Math.round(v),
    back: Math.round(tr.maxBack),
  };
}

// ------------------------------------------------------------------------ putting (golf)
//
// Hold the phone upright like the grip of a putter and keep it still for a moment (that's
// addressing the ball). Swing it back a little and through: the putt is struck as the phone
// passes back through where it started, as hard as it was moving then. Waving the phone
// about, or holding it any other way, never putts.

export const PUTT = {
  /** How upright counts as holding a putter: |gy| / |g| (the phone's long side pointing down). */
  upright: 0.75,
  /** Turning slower than this (deg/s) is holding still... */
  stillRate: 40,
  /** ...and still this long (ms) means you're ready to putt. */
  stillMs: 250,
  /** A backswing has to be at least this big (degrees). */
  backMin: 6,
  /** Speed through the ball (deg/s) for the gentlest and the hardest putt. */
  slow: 30,
  fast: 320,
};

export type PuttState = 'notUpright' | 'ready' | 'swinging';
/** Why a swing didn't count (so the phone can say so instead of silently starting over). */
export type PuttReset = 'tilted' | 'tooGentle' | 'moved';

export class PuttTracker {
  state: PuttState = 'notUpright';
  /** The last reason a swing was thrown away (null until it happens). Check `resets` to spot a new one. */
  lastReset: PuttReset | null = null;
  /** How many times a swing has been thrown away: changes whenever `lastReset` is set again. */
  resets = 0;
  /** How fast the swing is going through the ball right now, 0..1 (what the putt would be). */
  live = 0;
  private tracker: SwingTracker | null = null;
  private stillSince: number | null = null;
  private uprightSince: number | null = null;
  private lastT: number | null = null;
  private lastMoved = -Infinity;

  /** The putter's swing angle in degrees, positive = back, negative = through (0 when not swinging). */
  get angle(): number {
    return this.tracker?.angle ?? 0;
  }

  /** Add samples (oldest first; ones already seen are skipped). Returns the putt's power (0..1) when it's struck. */
  feed(samples: readonly Sample[]): number | null {
    for (const s of samples) {
      if (this.lastT !== null && s.t <= this.lastT) continue;
      this.lastT = s.t;
      const g = Math.hypot(s.gx ?? 0, s.gy ?? 0, s.gz ?? 0);
      // No gravity reading on this phone: we can't check the grip, so just require stillness.
      const upright = g < 3 || Math.abs(s.gy ?? 0) / g >= PUTT.upright;
      if (!upright) {
        // Tipped over mid-address or mid-swing: say so (not when we were never ready).
        this.reset('notUpright', this.state !== 'notUpright' ? 'tilted' : null);
        this.uprightSince = null;
        continue;
      }
      this.uprightSince ??= s.t;
      const rate = spin(s);
      if (rate < PUTT.stillRate) {
        this.stillSince ??= s.t;
        // Still long enough (again): ready, with a fresh swing from here.
        if (s.t - this.stillSince >= PUTT.stillMs && (this.state !== 'ready' || !this.tracker)) {
          // A swing that fizzled out (never went back and through) was too gentle.
          if (this.state === 'swinging') this.flag('tooGentle');
          this.state = 'ready';
          this.tracker = new SwingTracker(PUTT.backMin / 2);
        }
      } else {
        this.stillSince = null;
        if (this.state === 'ready') this.state = 'swinging';
        // Swinging before holding still: only once held upright a moment, so lifting the phone doesn't count.
        else if (this.state === 'notUpright' && rate >= PUTT.stillRate * 3 && s.t - this.uprightSince >= 150 && s.t - this.lastMoved > 1500) {
          this.lastMoved = s.t;
          this.flag('moved');
        }
      }
      if (!this.tracker) {
        this.live = 0;
        continue;
      }
      this.tracker.feed([s]);
      const tr = this.tracker;
      this.live = this.state === 'swinging' && tr.backSign && tr.angle < tr.maxBack ? clamp((-s[tr.axis] * tr.backSign - PUTT.slow) / (PUTT.fast - PUTT.slow), 0, 1) : 0;
      if (this.state === 'swinging' && tr.backSign && tr.maxBack >= PUTT.backMin && tr.angle <= 0) {
        const through = -s[tr.axis] * tr.backSign;
        this.lastMoved = s.t; // the follow-through isn't "moved too soon"
        this.reset('notUpright', through > 0 ? null : 'tooGentle'); // address the ball again before the next putt
        if (through > 0) return clamp((through - PUTT.slow) / (PUTT.fast - PUTT.slow), 0, 1);
      }
    }
    return null;
  }

  private flag(why: PuttReset) {
    this.lastReset = why;
    this.resets++;
  }

  private reset(state: PuttState, why: PuttReset | null = null) {
    this.state = state;
    this.tracker = null;
    this.stillSince = null;
    this.live = 0;
    if (why) this.flag(why);
  }
}

// ---------------------------------------------------------------------- batting (derby)

export const BAT = {
  /** Turning faster than this (deg/s) is a swing. */
  start: 350,
  /** This fast or more is a full-speed swing. */
  full: 1400,
  /** The swing counts once it has dropped below this share of its peak (so we know the peak). */
  pastPeak: 0.6,
};

export interface BatSwing {
  /** When the swing was fastest: the moment bat meets ball (sample time). */
  t: number;
  /** 0..1 */
  speed: number;
}

/** The first swing between times `from` and `to` (sample times), once it's past its fastest point. */
export function detectBatSwing(samples: readonly Sample[], from: number, to: number): BatSwing | null {
  let peak = 0;
  let peakT = 0;
  for (const s of samples) {
    if (s.t < from) continue;
    const w = spin(s);
    if (!peak) {
      if (s.t > to) break;
      if (w >= BAT.start) [peak, peakT] = [w, s.t];
      continue;
    }
    if (w > peak) [peak, peakT] = [w, s.t];
    else if (w < peak * BAT.pastPeak) return { t: peakT, speed: clamp((peak - BAT.start) / (BAT.full - BAT.start), 0, 1) };
  }
  return null;
}

export interface Flick {
  /** 0..1 */
  strength: number;
  t: number;
}

export const FLICK = { start: 11, full: 35 };

/** The last sharp jerk of the phone (casting a line, hooking a fish), if it has finished. */
export function detectFlick(samples: readonly Sample[]): Flick | null {
  const acc = (s: Sample) => Math.hypot(s.ax, s.ay, s.az);
  let end = -1;
  for (let i = samples.length - 1; i >= 0; i--) {
    if (acc(samples[i]) >= FLICK.start) {
      end = i;
      break;
    }
  }
  if (end < 0 || end === samples.length - 1) return null;
  let start = end;
  while (start > 0 && acc(samples[start - 1]) >= FLICK.start) start--;
  let peak = 0;
  let t = samples[start].t;
  for (let i = start; i <= end; i++) {
    const a = acc(samples[i]);
    if (a > peak) [peak, t] = [a, samples[i].t];
  }
  return { strength: clamp((peak - FLICK.start) / (FLICK.full - FLICK.start), 0, 1), t };
}

/**
 * Turns of reeling in `samples`: drawing circles in the air with the phone (the push of your
 * hand goes round and round), or cranking it round like a steering wheel. Signed; use Math.abs.
 */
export function countTurns(samples: readonly Sample[]): number {
  // 1. Circles in the air: the direction of the hand's push turns once per circle.
  let circles = 0;
  let last: number | null = null;
  for (const s of samples) {
    if (Math.hypot(s.ax, s.ay) < 2.5) {
      last = null; // too gentle to tell which way it's pushing
      continue;
    }
    const a = Math.atan2(s.ay, s.ax);
    if (last !== null) circles += Math.atan2(Math.sin(a - last), Math.cos(a - last));
    last = a;
  }
  // 2. Cranking: total rotation around the screen's axis.
  let crank = 0;
  for (let i = 1; i < samples.length; i++) crank += (samples[i].rz * (samples[i].t - samples[i - 1].t)) / 1000;
  const a = circles / (Math.PI * 2);
  const b = crank / 360;
  return Math.abs(a) >= Math.abs(b) ? a : b;
}

// ------------------------------------------------------------------------- fishing

export const YANK = {
  /** A jerk harder than this (m/s², gravity removed)... */
  acc: 9,
  /** ...or a flick of the wrist faster than this (deg/s) hooks the fish. */
  spin: 300,
};

/** The first sharp yank at or after time `from`, or null. */
export function detectYank(samples: readonly Sample[], from: number): number | null {
  for (const s of samples) {
    if (s.t < from) continue;
    if (Math.hypot(s.ax, s.ay, s.az) >= YANK.acc || spin(s) >= YANK.spin) return s.t;
  }
  return null;
}

/** How fast you're reeling: turns per second over the last `windowMs` before `now`. */
export function reelRate(samples: readonly Sample[], now: number, windowMs = 800): number {
  const recent = samples.filter((s) => s.t >= now - windowMs);
  if (recent.length < 4) return 0;
  return Math.abs(countTurns(recent)) / (windowMs / 1000);
}
