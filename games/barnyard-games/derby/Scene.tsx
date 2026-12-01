// Home run derby on the TV: a panel per player, seen from behind home plate. The pitcher
// winds up, the ball comes in; on contact it flies off into the outfield with its distance.
// Everything is drawn from the pitch's timings (server clock), so all screens agree.

import { useEffect, useRef } from 'react';
import { serverNow } from '../../../client/shared/connection.ts';
import { INK, label as drawLabel } from '../../../client/shared/arena.ts';
import { noise, tone } from '../../../client/shared/sound.ts';
import { Chicken } from '../../../client/shared/ui.tsx';
import { DERBY, type Hit, type Pitch } from '../events/derby.ts';
import type { OnLive } from '../../client.ts';
import type { DerbyHost, DerbyLane, DerbyPoseLive } from '../types.ts';

export function DerbyScene({ derby, onLive, practice = false }: { derby: DerbyHost; onLive: OnLive; practice?: boolean }) {
  // Each batter's bat, live from their phone (between full view updates): id -> { swing, when }.
  const live = useRef(new Map<string, { v: number; at: number }>());
  useEffect(
    () =>
      onLive((d: DerbyPoseLive) => {
        if (d?.derbyPose) for (const [id, v] of Object.entries(d.derbyPose)) if (Number.isFinite(v)) live.current.set(id, { v, at: performance.now() });
      }),
    [onLive],
  );
  const n = Math.max(1, derby.lanes.length);
  const cols = n <= 4 ? n : Math.ceil(n / 2);
  return (
    <div className="bg-alley" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${Math.ceil(n / cols)}, minmax(0, 1fr))` }}>
      {derby.lanes.map((l) => (
        <DerbyPanel key={l.who.id} lane={l} lanes={n} live={live.current} practice={practice} />
      ))}
    </div>
  );
}

function DerbyPanel({ lane, lanes, live, practice }: { lane: DerbyLane; lanes: number; live: Map<string, { v: number; at: number }>; practice: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const laneRef = useRef(lane);
  laneRef.current = lane;
  const count = useRef(lanes);
  count.current = lanes;
  const bat = useRef({ v: 0, t: 0 }); // the eased batter pose we draw

  useEffect(() => {
    const c = canvas.current!;
    const sounds = new Set<string>();
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(c.clientWidth * dpr);
      const h = Math.round(c.clientHeight * dpr);
      if (!w || !h) return;
      if (c.width !== w || c.height !== h) [c.width, c.height] = [w, h];
      const ctx = c.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      // Ease toward the phone's live swing (a stale value, say a dropped phone, relaxes to ready).
      const l = laneRef.current;
      const t = performance.now();
      const dt = Math.min(0.1, (t - bat.current.t) / 1000);
      bat.current.t = t;
      const lv = live.get(l.who.id);
      const target = lv && t - lv.at < 1500 ? lv.v : 0;
      bat.current.v += (target - bat.current.v) * Math.min(1, dt * 18);
      drawPanel(ctx, l, w, h, dpr, serverNow(), sounds, count.current, bat.current);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="bg-lane-cell">
      <canvas ref={canvas} className="bg-alley-canvas" />
      <div className={`bg-lane-card ${lane.done ? 'done' : ''}`}>
        <span className="bg-lane-name">
          <Chicken color={lane.who.color} size={30} /> {lane.who.name}
        </span>
        <span className="dy-meta">
          {practice ? 'Swing your phone!' : `Pitch ${Math.max(1, lane.n)}/${lane.of} · ${lane.homers} HR`}
        </span>
        {!practice && <b>{lane.total} ft</b>}
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------- drawing
//
// World: feet. Home plate at the origin, y toward the pitcher (60.5 ft), x to the right, z up.
// The camera sits behind the plate looking out at the field.

const CAM = { y: -16, z: 6 };
const MOUND = 60.5;

interface View {
  w: number;
  h: number;
  F: number;
  hz: number;
}

function project(v: View, x: number, y: number, z: number): { x: number; y: number; s: number } | null {
  const d = y - CAM.y;
  if (d < 1) return null;
  const s = v.F / d;
  return { x: v.w / 2 + x * s, y: v.hz + (CAM.z - z) * s, s };
}

/** Where the ball is on its way in (s 0..1 from the pitcher's hand to the plate, past 1 = into the catcher). */
function pitchBall(p: Pitch, s: number): [number, number, number] {
  const arc = p.kind === 'lob' ? 5 : p.kind === 'change' ? 2.5 : 0.8;
  return [0.6 * (1 - s), MOUND - 3 - (MOUND - 3.5) * s, 5.6 - 2.8 * s + arc * 4 * s * (1 - s)];
}

/** Where a hit ball is, u 0..1 through its flight. */
function flightBall(hit: Hit, u: number): [number, number, number] {
  const a = (hit.angle * Math.PI) / 180;
  const along = hit.distance * u;
  const apex = hit.result === 'foul' ? hit.distance * 0.35 : Math.min(140, hit.distance * 0.3);
  return [Math.sin(a) * along, Math.cos(a) * along, 3 + apex * 4 * u * (1 - u)];
}

function drawPanel(ctx: CanvasRenderingContext2D, lane: DerbyLane, w: number, h: number, dpr: number, now: number, sounds: Set<string>, lanes: number, bat: { v: number }) {
  const hz = h * 0.3;
  // Plate near the bottom; the field opens up toward the horizon.
  const v: View = { w, h, hz, F: Math.min((h * 0.88 - hz) / (CAM.z / -CAM.y), w * 1.6) };
  const vol = 1 / Math.sqrt(lanes);

  // Sky, outfield, the wall, the dirt infield, the foul lines.
  const sky = ctx.createLinearGradient(0, 0, 0, hz);
  sky.addColorStop(0, '#1b1440');
  sky.addColorStop(1, '#3a2a6b');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#2f8f46';
  ctx.fillRect(0, hz, w, h - hz);
  const ring = (r: (a: number) => number, from = -55, to = 55) => {
    const pts: { x: number; y: number }[] = [];
    for (let deg = from; deg <= to; deg += 5) {
      const a = (deg * Math.PI) / 180;
      const p = project(v, Math.sin(a) * r(a), Math.cos(a) * r(a), 0);
      if (p) pts.push(p);
    }
    return pts;
  };
  // Outfield wall (the home run line).
  const wall = ring((a) => DERBY.homer + 70 * Math.cos(a) ** 2);
  ctx.beginPath();
  wall.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.lineTo(w, hz);
  ctx.lineTo(0, hz);
  ctx.closePath();
  ctx.fillStyle = '#1f5d32';
  ctx.fill();
  ctx.beginPath();
  wall.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.lineWidth = Math.max(2, 4 * dpr);
  ctx.strokeStyle = '#ffd60a';
  ctx.stroke();
  // Infield dirt (a diamond) and the mound.
  const diamond = [
    [0, -3],
    [70, 66],
    [0, 135],
    [-70, 66],
  ].map(([x, y]) => project(v, x, y, 0));
  if (diamond.every(Boolean)) {
    ctx.beginPath();
    diamond.forEach((p, i) => (i ? ctx.lineTo(p!.x, p!.y) : ctx.moveTo(p!.x, p!.y)));
    ctx.closePath();
    ctx.fillStyle = '#c98b52';
    ctx.fill();
  }
  const grassIn = [
    [0, 8],
    [55, 66],
    [0, 122],
    [-55, 66],
  ].map(([x, y]) => project(v, x, y, 0));
  if (grassIn.every(Boolean)) {
    ctx.beginPath();
    grassIn.forEach((p, i) => (i ? ctx.lineTo(p!.x, p!.y) : ctx.moveTo(p!.x, p!.y)));
    ctx.closePath();
    ctx.fillStyle = '#3a9f52';
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.lineWidth = Math.max(1, 2 * dpr);
  for (const side of [-1, 1]) {
    const a = project(v, 0, 0, 0);
    const b = project(v, side * 300, 300, 0);
    if (a && b) {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }
  const mound = project(v, 0, MOUND, 0);
  if (mound) {
    ctx.beginPath();
    ctx.ellipse(mound.x, mound.y, 9 * mound.s, 2.6 * mound.s, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#c98b52';
    ctx.fill();
  }
  const plate = project(v, 0, 0, 0);
  if (plate) {
    ctx.beginPath();
    ctx.ellipse(plate.x, plate.y, 1 * plate.s, 0.35 * plate.s, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }

  const p = lane.pitch;
  const hit = p && lane.last?.pitchId === p.id ? lane.last : null;

  // The pitcher: arm comes over during the windup.
  const windup = p ? Math.max(0, Math.min(1, (now - p.windupAt) / (p.releaseAt - p.windupAt))) : 0;
  drawPitcher(ctx, v, p && now < p.releaseAt + 300 ? windup : 0, dpr);

  // The batter: swings when they swung (on a hit or a whiff they swung at).
  const swingAt = hit && !(hit.result === 'whiff' && hit.at === p!.arriveAt) ? hit.at : null;
  const replay = swingAt === null ? 0 : Math.max(0, Math.min(1, (now - swingAt + 120) / 260));
  // The replay of a scored swing wins while it plays; otherwise the live pose from the phone.
  const replaying = swingAt !== null && now < swingAt + 700;
  if (replaying) bat.v = replay;
  const swing = replaying ? replay : bat.v;
  drawBatter(ctx, v, lane.who.color, swing, dpr);

  if (p) {
    // Sounds, once each.
    const key = (k: string) => `${p.id}:${k}`;
    if (now >= p.releaseAt && !sounds.has(key('throw'))) {
      sounds.add(key('throw'));
      noise(0, 0.25, 0.04 * vol, 'bandpass', 1800, 1, 600);
    }
    if (hit && hit.result !== 'whiff' && now >= hit.at && !sounds.has(key('crack'))) {
      sounds.add(key('crack'));
      tone(1800, 0.05, 'square', 0.12 * vol);
      noise(0, 0.12, 0.15 * vol, 'highpass', 2500);
      if (hit.result === 'homer') noise(0.15, 1.6, 0.06 * vol, 'bandpass', 900, 0.5); // the crowd
    }

    // The ball.
    let ball: [number, number, number] | null = null;
    if (now >= p.releaseAt) {
      if (hit && hit.result !== 'whiff' && now >= hit.at) {
        const u = (now - hit.at) / DERBY.flightMs;
        if (u <= 1) ball = flightBall(hit, u);
      } else {
        const s = (now - p.releaseAt) / (p.arriveAt - p.releaseAt);
        if (s <= 1.12) ball = pitchBall(p, s);
      }
    }
    if (ball) {
      const shadow = project(v, ball[0], ball[1], 0);
      const b = project(v, ...ball);
      if (shadow && b) {
        ctx.beginPath();
        ctx.ellipse(shadow.x, shadow.y, Math.max(1.5 * dpr, 0.4 * shadow.s), Math.max(1, 0.15 * shadow.s), 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(b.x, Math.max(-50, b.y), Math.max(2.5 * dpr, 0.45 * b.s), 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = Math.max(1, 1.2 * dpr);
        ctx.strokeStyle = INK;
        ctx.stroke();
      }
    }

    // The call.
    if (hit && now >= hit.at + 250) {
      const size = Math.min(w * 0.13, 46 * dpr);
      const text = hit.result === 'homer' ? 'HOME RUN!' : hit.result === 'foul' ? 'Foul ball' : hit.result === 'whiff' ? (hit.timing === 'early' ? 'Too early!' : hit.timing === 'late' ? 'Too late!' : 'Strike!') : `${hit.distance} ft`;
      const color = hit.result === 'homer' ? '#ffd60a' : hit.result === 'hit' ? '#ffffff' : '#ffb3c1';
      ctx.save();
      const pulse = hit.result === 'homer' ? 1 + 0.05 * Math.sin(now / 90) : 1;
      ctx.translate(w / 2, h * 0.16);
      ctx.scale(pulse, pulse);
      drawLabel(ctx, text, 0, 0, size, color);
      if (hit.result === 'homer') drawLabel(ctx, `${hit.distance} ft`, 0, size * 0.95, size * 0.6, '#ffffff');
      ctx.restore();
    }
  }
}

/** The pitcher on the mound, facing us: a white chicken whose wing winds up and comes over. */
function drawPitcher(ctx: CanvasRenderingContext2D, v: View, windup: number, dpr: number) {
  const base = project(v, 0, MOUND, 0);
  if (!base) return;
  const s = base.s;
  const lw = Math.max(1, 0.12 * s);
  const blob = (x: number, z: number, rx: number, rz: number, fill: string) => {
    ctx.beginPath();
    ctx.ellipse(base.x + x * s, base.y - z * s, rx * s, rz * s, 0, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = lw;
    ctx.strokeStyle = INK;
    ctx.stroke();
  };
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = Math.max(1, 0.25 * s);
  ctx.beginPath();
  ctx.moveTo(base.x - 0.5 * s, base.y);
  ctx.lineTo(base.x - 0.5 * s, base.y - 1.6 * s);
  ctx.moveTo(base.x + 0.5 * s, base.y);
  ctx.lineTo(base.x + 0.5 * s, base.y - 1.6 * s);
  ctx.stroke();
  blob(0, 3, 1.8, 1.7, '#f8f9fa');
  blob(0, 5.3, 1, 1, '#f8f9fa');
  blob(0, 6.4, 0.35, 0.35, '#ef4444');
  blob(0, 5.1, 0.28, 0.2, '#f59e0b');
  // Throwing wing: back and up during the windup, then over the top.
  const a = -Math.PI * 0.2 - windup * Math.PI * 1.1;
  blob(1.8 + Math.cos(a) * 0.9, 3.4 - Math.sin(a) * 1.4, 0.45, 0.9, '#e9ecef');
  void dpr;
}

/** The batter, from behind, standing to the left of the plate with the bat up; `swing` 0..1 brings it round. */
function drawBatter(ctx: CanvasRenderingContext2D, v: View, color: string, swing: number, dpr: number) {
  const base = project(v, -3.2, 0.5, 0);
  if (!base) return;
  const s = base.s;
  const lw = Math.max(1.5 * dpr, 0.08 * s);
  const blob = (x: number, z: number, rx: number, rz: number, fill: string) => {
    ctx.beginPath();
    ctx.ellipse(base.x + x * s, base.y - z * s, rx * s, rz * s, 0, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = lw;
    ctx.strokeStyle = INK;
    ctx.stroke();
  };
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = Math.max(2 * dpr, 0.12 * s);
  ctx.beginPath();
  for (const side of [-1, 1]) {
    ctx.moveTo(base.x + side * 0.3 * s, base.y);
    ctx.lineTo(base.x + side * 0.3 * s, base.y - 0.9 * s);
  }
  ctx.stroke();
  // The bat: from the hands, up over the shoulder, then round through the zone toward the plate.
  const hands = { x: base.x + 0.7 * s, y: base.y - 2.1 * s };
  const a = -Math.PI * 0.62 + swing * Math.PI * 0.95;
  const len = 2.6 * s;
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(4 * dpr, 0.34 * s);
  ctx.beginPath();
  ctx.moveTo(hands.x, hands.y);
  ctx.lineTo(hands.x + Math.cos(a) * len, hands.y + Math.sin(a) * len);
  ctx.stroke();
  ctx.strokeStyle = '#c68642';
  ctx.lineWidth = Math.max(2.5 * dpr, 0.24 * s);
  ctx.stroke();
  blob(0, 1.75, 1, 0.92, color);
  for (const k of [-0.4, 0, 0.4]) blob(Math.sin(k) * 0.28, 1.6 + Math.cos(k) * 0.3, 0.16, 0.38, color);
  blob(0.75, 2.05, 0.25, 0.4, color);
  blob(0, 3.05, 0.5, 0.48, color);
  // Helmet.
  ctx.beginPath();
  ctx.ellipse(base.x, base.y - 3.2 * s, 0.56 * s, 0.4 * s, 0, Math.PI, 0);
  ctx.fillStyle = '#1d3557';
  ctx.fill();
  ctx.stroke();
}
