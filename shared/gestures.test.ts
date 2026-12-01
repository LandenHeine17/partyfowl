// Gesture recognizers on made-up sensor traces. Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countTurns, detectBatSwing, detectYank, reelRate, detectFlick, detectSwing, PuttTracker, readRelease, SwingTracker, type Sample } from './gestures.ts';

const HZ = 60;
/** A trace of `ms` milliseconds where each field follows a function of time (seconds). */
function trace(ms: number, f: Partial<Record<keyof Omit<Sample, 't'>, (t: number) => number>>): Sample[] {
  return traceG(ms, f);
}
function traceG(ms: number, f: Partial<Record<keyof Omit<Sample, 't'>, (t: number) => number>>): Sample[] {
  const out: Sample[] = [];
  for (let i = 0; i <= (ms / 1000) * HZ; i++) {
    const t = i / HZ;
    out.push({
      t: t * 1000,
      ax: f.ax?.(t) ?? 0,
      ay: f.ay?.(t) ?? 0,
      az: f.az?.(t) ?? 0,
      rx: f.rx?.(t) ?? 0,
      ry: f.ry?.(t) ?? 0,
      rz: f.rz?.(t) ?? 0,
      ...(f.gx || f.gy || f.gz ? { gx: f.gx?.(t) ?? 0, gy: f.gy?.(t) ?? 0, gz: f.gz?.(t) ?? 0 } : {}),
    });
  }
  return out;
}
/** A smooth bump of height `h` centered at `c` seconds, `w` wide. */
const bump = (h: number, c: number, w: number) => (t: number) => h * Math.exp(-(((t - c) / w) ** 2));

test('a fast swing is detected once it has finished, with its speed', () => {
  const swing = trace(1200, { rx: bump(900, 0.7, 0.08) });
  const s = detectSwing(swing);
  assert.ok(s);
  assert.ok(s.speed > 0.6 && s.speed < 0.85, `speed ${s.speed}`);
  assert.ok(Math.abs(s.t - 700) < 30);
  // Mid-swing (cut off at the peak) it isn't reported yet.
  assert.equal(detectSwing(swing.filter((x) => x.t <= 700)), null);
});

test('a gentle wave is not a swing', () => {
  assert.equal(detectSwing(trace(1500, { rx: (t) => 150 * Math.sin(t * 6) })), null);
});

test('harder swings score higher', () => {
  const soft = detectSwing(trace(1200, { rx: bump(450, 0.7, 0.08) }))!;
  const hard = detectSwing(trace(1200, { rx: bump(1300, 0.7, 0.08) }))!;
  assert.ok(hard.speed > soft.speed + 0.4);
  assert.equal(hard.speed, 1);
});

test('rolling the wrist during the swing reads as twist, either way', () => {
  const right = detectSwing(trace(1200, { rx: bump(900, 0.7, 0.08), ry: bump(400, 0.7, 0.08) }))!;
  const left = detectSwing(trace(1200, { rx: bump(900, 0.7, 0.08), ry: bump(-400, 0.7, 0.08) }))!;
  const none = detectSwing(trace(1200, { rx: bump(900, 0.7, 0.08) }))!;
  assert.ok(right.twist > 0.5, `right ${right.twist}`);
  assert.ok(left.twist < -0.5, `left ${left.twist}`);
  assert.ok(Math.abs(none.twist) < 0.05);
});

test('a bigger backswing is measured as more degrees', () => {
  const small = detectSwing(trace(2000, { rx: (t) => bump(-120, 0.6, 0.15)(t) + bump(900, 1.2, 0.08)(t) }))!;
  const big = detectSwing(trace(2000, { rx: (t) => bump(-200, 0.6, 0.3)(t) + bump(900, 1.2, 0.08)(t) }))!;
  assert.ok(big.back > small.back * 1.5, `${small.back} vs ${big.back}`);
  assert.ok(small.back > 15);
});

test('a sharp jerk is a flick; a sway is not', () => {
  const f = detectFlick(trace(800, { ay: bump(28, 0.4, 0.04) }));
  assert.ok(f && f.strength > 0.5);
  assert.equal(detectFlick(trace(800, { ay: (t) => 4 * Math.sin(t * 5) })), null);
});

test('drawing circles in the air counts turns', () => {
  // Three circles in 2 seconds: the push direction turns round three times.
  const w = (3 * 2 * Math.PI) / 2;
  const turns = countTurns(trace(2000, { ax: (t) => 6 * Math.cos(w * t), ay: (t) => 6 * Math.sin(w * t) }));
  assert.ok(Math.abs(Math.abs(turns) - 3) < 0.2, `turns ${turns}`);
});

test('cranking the phone round like a wheel counts turns too', () => {
  const turns = countTurns(trace(2000, { rz: () => 360 })); // one turn a second
  assert.ok(Math.abs(turns - 2) < 0.1, `turns ${turns}`);
});

test('holding still is zero turns', () => {
  assert.ok(Math.abs(countTurns(trace(2000, { ax: () => 0.3 }))) < 0.05);
});

// ------------------------------------------------------------ hold-to-grip swing (bowling)

/** A bowl: backswing (negative rx) peaking at 0.5 s, then a faster forward swing peaking at 1.0 s. */
const bowl = (extra: Partial<Record<keyof Omit<Sample, 't'>, (t: number) => number>> = {}) =>
  traceG(1600, { rx: (t) => bump(-320, 0.5, 0.15)(t) + bump(900, 1.0, 0.1)(t), ...extra });

test('letting go at the bottom of the forward swing throws hard', () => {
  const r = readRelease(bowl(), 0, 1000);
  assert.ok(r.ok, JSON.stringify(r));
  assert.ok(r.speed > 0.6, `speed ${r.speed}`);
  assert.ok(r.back > 60, `back ${r.back}`);
});

test('letting go during the backswing, or stopped at the top, throws nothing', () => {
  assert.deepEqual(readRelease(bowl(), 0, 500), { ok: false, reason: 'early' });
  assert.deepEqual(readRelease(bowl(), 0, 760), { ok: false, reason: 'early' });
  // Just a tap (or no movement at all).
  assert.equal(readRelease(bowl(), 0, 20).ok, false);
  assert.deepEqual(readRelease(traceG(1000, {}), 0, 1000), { ok: false, reason: 'noBackswing' });
});

test('letting go late (after the bottom) is weaker than on time', () => {
  const onTime = readRelease(bowl(), 0, 1000);
  const late = readRelease(bowl(), 0, 1100);
  assert.ok(onTime.ok && late.ok);
  assert.ok(late.speed < onTime.speed - 0.3, `${late.speed} vs ${onTime.speed}`);
});

test('a swing with no backswing reads as letting go too early (it could be a backswing)', () => {
  const r = readRelease(traceG(1200, { rx: bump(900, 0.7, 0.1) }), 0, 700);
  assert.equal(r.ok, false);
});

test('rolling the wrist on the way forward curves the ball; rolling it on the backswing does not', () => {
  const fwd = readRelease(bowl({ ry: bump(400, 0.95, 0.08) }), 0, 1000);
  const back = readRelease(bowl({ ry: bump(400, 0.5, 0.08) }), 0, 1000);
  assert.ok(fwd.ok && back.ok);
  assert.ok(fwd.twist > 0.4, `fwd ${fwd.twist}`);
  assert.ok(Math.abs(back.twist) < 0.05, `back ${back.twist}`);
});

test('turning left or right on the way forward aims (when the phone knows which way is up)', () => {
  // Phone flat in the hand, screen up: "up" is +z, so turning around z is turning left/right.
  const up = { gz: () => 9.8 };
  const left = readRelease(bowl({ ...up, rz: bump(200, 0.95, 0.08) }), 0, 1000);
  const right = readRelease(bowl({ ...up, rz: bump(-200, 0.95, 0.08) }), 0, 1000);
  const straight = readRelease(bowl(up), 0, 1000);
  assert.ok(left.ok && right.ok && straight.ok);
  assert.ok(left.aim < -0.5, `left ${left.aim}`);
  assert.ok(right.aim > 0.5, `right ${right.aim}`);
  assert.equal(straight.aim, 0);
  // No gravity reading, or the phone's long side pointing straight up: no aim.
  assert.equal((readRelease(bowl({ rz: bump(200, 0.95, 0.08) }), 0, 1000) as { aim: number }).aim, 0);
  assert.equal((readRelease(bowl({ gy: () => 9.8, ry: bump(200, 0.95, 0.08) }), 0, 1000) as { aim: number }).aim, 0);
});

test('the swing tracker follows the arm: back is positive, then the top, then forward', () => {
  const samples = bowl();
  const tr = new SwingTracker();
  let tops = 0;
  let maxAngle = 0;
  let sawForward = false;
  for (let i = 0; i < samples.length; i++) {
    if (tr.feed(samples.slice(0, i + 1))) tops++;
    maxAngle = Math.max(maxAngle, tr.angle);
    if (samples[i].t < 600) assert.notEqual(tr.phase, 'forward');
    if (tr.phase === 'forward') sawForward = true;
  }
  assert.equal(tops, 1);
  assert.ok(maxAngle > 60, `max ${maxAngle}`);
  assert.ok(sawForward);
  assert.ok(tr.angle < 0, 'ends up swung forward past where it started');
});

// ------------------------------------------------------------------------ putting (golf)

/** Feed a trace one sample at a time, like the phone does; returns each putt's power. */
function putts(samples: Sample[]) {
  const tr = new PuttTracker();
  const out: number[] = [];
  for (let i = 0; i < samples.length; i++) {
    const p = tr.feed(samples.slice(0, i + 1));
    if (p !== null) out.push(p);
  }
  return out;
}
/** Held upright and still for 0.6 s, then back a little and through (peaking at 1.0 s). */
const putting = (through: number, up: Partial<Record<'gx' | 'gy' | 'gz', (t: number) => number>> = { gy: () => -9.8 }) =>
  traceG(1600, { rx: (t) => bump(-60, 0.8, 0.1)(t) + bump(through, 1.05, 0.08)(t), ...up });

test('a putt is struck once, on the way through', () => {
  const p = putts(putting(150));
  assert.equal(p.length, 1, JSON.stringify(p));
  assert.ok(p[0] > 0.2 && p[0] < 0.7, `power ${p[0]}`);
});

test('a firmer stroke putts harder', () => {
  assert.ok(putts(putting(300))[0] > putts(putting(110))[0] + 0.3);
});

test('no putt unless the phone is held upright like a putter', () => {
  assert.deepEqual(putts(putting(200, { gz: () => 9.8 })), []);
});

test('no putt without holding still first, or without a backswing', () => {
  // Swinging the whole time (never still).
  assert.deepEqual(putts(traceG(1600, { rx: (t) => 200 * Math.sin(t * 9), gy: () => -9.8 })), []);
  // Still, then only forward: that just reads as a backswing that never comes back.
  assert.deepEqual(putts(traceG(1600, { rx: bump(200, 1.0, 0.1), gy: () => -9.8 })), []);
});

/** Feed a trace one sample at a time; returns the tracker plus every angle seen and each new reset reason. */
function watch(samples: Sample[]) {
  const tr = new PuttTracker();
  const angles: number[] = [];
  const reasons: (string | null)[] = [];
  let seen = 0;
  for (let i = 0; i < samples.length; i++) {
    tr.feed(samples.slice(0, i + 1));
    angles.push(tr.angle);
    if (tr.resets !== seen) {
      seen = tr.resets;
      reasons.push(tr.lastReset);
    }
  }
  return { tr, angles, reasons };
}

test('the putter angle goes positive on the backswing, then comes back to the ball', () => {
  const { angles, reasons } = watch(putting(150));
  assert.ok(Math.max(...angles) > 5, `back ${Math.max(...angles)}`);
  const top = angles.indexOf(Math.max(...angles));
  assert.ok(angles[top + 5] < angles[top], 'coming back through');
  assert.ok(angles.at(-1)! <= 0.01, 'the stroke is struck at the ball, then the angle resets');
  assert.deepEqual(reasons, []);
});

test('a swing that never comes back through is "too gentle"', () => {
  assert.deepEqual(watch(traceG(1600, { rx: bump(200, 1.0, 0.1), gy: () => -9.8 })).reasons, ['tooGentle']);
});

test('tipping the phone over mid-address says "tilted"; lifting it up does not', () => {
  const tipped = traceG(1600, { gy: (t) => (t < 0.8 ? -9.8 : 0), gz: (t) => (t < 0.8 ? 0 : 9.8) });
  assert.deepEqual(watch(tipped).reasons, ['tilted']);
  const raised = traceG(1600, { gy: (t) => (t < 0.4 ? 0 : -9.8), gz: (t) => (t < 0.4 ? 9.8 : 0) });
  assert.deepEqual(watch(raised).reasons, []);
});

test('swinging before holding still says "moved"', () => {
  const { reasons } = watch(traceG(1600, { rx: (t) => 300 * Math.sin(t * 9), gy: () => -9.8 }));
  assert.ok(reasons.length >= 1 && reasons.every((r) => r === 'moved'), JSON.stringify(reasons));
});

test('the live power rises as the stroke speeds up through the ball', () => {
  const tr = new PuttTracker();
  const live: number[] = [];
  const t = putting(300);
  for (let i = 0; i < t.length; i++) {
    tr.feed(t.slice(0, i + 1));
    live.push(tr.live);
  }
  assert.ok(Math.max(...live) > 0.5, `peak ${Math.max(...live)}`);
  assert.equal(tr.live, 0, 'back to 0 after the putt');
});

// ---------------------------------------------------------------------- batting (derby)

test('a bat swing counts at its fastest moment, once it is past it', () => {
  const swing = trace(1200, { rz: bump(900, 0.6, 0.07) });
  const s = detectBatSwing(swing, 0, 1200);
  assert.ok(s);
  assert.ok(Math.abs(s.t - 600) < 20, `t ${s.t}`);
  assert.ok(s.speed > 0.3 && s.speed < 0.7, `speed ${s.speed}`);
  // Still speeding up: not yet.
  assert.equal(detectBatSwing(swing.filter((x) => x.t <= 590), 0, 1200), null);
});

test('swings outside the pitch window, and gentle waggles, do not count', () => {
  const swing = trace(1200, { rz: bump(900, 0.6, 0.07) });
  assert.equal(detectBatSwing(swing, 800, 1200), null, 'before the window opened');
  assert.equal(detectBatSwing(swing, 0, 300), null, 'after the window closed');
  assert.equal(detectBatSwing(trace(1200, { rz: (t) => 200 * Math.sin(t * 8) }), 0, 1200), null);
});

// ------------------------------------------------------------------------- fishing

test('a sharp yank hooks the fish; holding still does not', () => {
  const yank = trace(1000, { ay: bump(15, 0.6, 0.04) });
  const t = detectYank(yank, 0);
  assert.ok(t !== null && Math.abs(t - 600) < 60, `t ${t}`);
  assert.equal(detectYank(yank, 800), null, 'only yanks after the bite count');
  assert.equal(detectYank(trace(1000, { ay: (t) => 2 * Math.sin(t * 4) }), 0), null);
});

test('reel rate: circles in the air, about two a second', () => {
  const w = 2 * 2 * Math.PI;
  const s = trace(2000, { ax: (t) => 5 * Math.cos(w * t), ay: (t) => 5 * Math.sin(w * t) });
  const r = reelRate(s, 2000);
  assert.ok(Math.abs(r - 2) < 0.4, `rate ${r}`);
  assert.equal(reelRate(trace(2000, {}), 2000), 0);
});
