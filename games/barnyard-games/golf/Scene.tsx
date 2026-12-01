// Mini golf on the TV: the hole from above with everyone's ball on it, their aim while they
// line up, and the scorecard. Ball positions stream in ~20 times a second (GolfLive).

import { useEffect, useRef } from 'react';
import type { OnLive } from '../../client.ts';
import { beginFrame, drawChicken, INK, label, mix, SnapBuffer, RENDER_DELAY_MS } from '../../../client/shared/arena.ts';
import { noise, tone } from '../../../client/shared/sound.ts';
import { Chicken } from '../../../client/shared/ui.tsx';
import { GOLF, teeSpots } from '../events/golf.ts';
import { COURSE, HOLES, type Hole, type Pt } from '../events/golf-holes.ts';
import type { GolfHost, GolfLive, GolferPose, GolfPoseLive, Who } from '../types.ts';

type Snap = GolfLive['golf'];

function practiceSnap(golf: GolfHost): Snap {
  const spots = teeSpots(HOLES[0].tee, golf.players.length);
  return {
    hole: 0,
    balls: golf.players.map((p, i) => ({ id: p.who.id, x: spots[i][0], y: spots[i][1], s: 'still' as const, splashes: 0, aim: null })),
    windmill: 0,
  };
}

export function GolfScene({ golf, onLive, practice = false }: { golf: GolfHost; onLive: OnLive; practice?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef(golf);
  view.current = golf;

  useEffect(() => {
    const buf = new SnapBuffer<Snap>();
    // Each golfer's live phone pose; `shown` is the arm angle we draw, easing toward the phone's.
    const poses = new Map<string, { state: GolferPose['state']; target: number; shown: number }>();
    const off = onLive((d: Partial<GolfLive & GolfPoseLive>) => {
      if (d?.golf) buf.push(d.golf);
      if (d?.golfPose) {
        // The packet is everyone's pose: forget anyone it leaves out.
        for (const id of poses.keys()) if (!d.golfPose[id]) poses.delete(id);
        for (const [id, p] of Object.entries(d.golfPose)) {
          const cur = poses.get(id);
          if (cur) [cur.state, cur.target] = [p.state, p.arm];
          else poses.set(id, { state: p.state, target: p.arm, shown: p.arm });
        }
      }
    });
    let lastNow = 0;
    const seen = new Map<string, { s: string; splashes: number }>();
    let raf = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      // (Unmounting: React lets go of the canvas before this loop is cancelled.)
      const el = canvas.current;
      if (!el) return;
      const ctx = beginFrame(el, COURSE.w + 1, COURSE.h + 1);
      if (!ctx) return;
      const dt = Math.min(0.1, (now - (lastNow || now)) / 1000);
      lastNow = now;
      const at = buf.around(now - RENDER_DELAY_MS);
      // Practising before any phone has moved (or everyone is on touch): balls on the first tee.
      const snap = at?.b ?? (practice ? practiceSnap(view.current) : null);
      const hole = HOLES[snap?.hole ?? view.current.hole] ?? HOLES[0];
      ctx.translate(-COURSE.w / 2, -COURSE.h / 2);
      drawHole(ctx, hole, snap ? mix(at?.a?.windmill ?? snap.windmill, snap.windmill, at!.k) : 0, now);
      if (!snap) return;
      const players = new Map(view.current.players.map((p) => [p.who.id, p.who]));
      const golfers: (() => void)[] = [];
      for (const [i, b] of snap.balls.entries()) {
        // Sounds from what changed since last frame.
        const was = seen.get(b.id);
        if (was) {
          if (was.s === 'still' && b.s === 'moving') tone(1400, 0.04, 'square', 0.05);
          if (was.s !== 'holed' && b.s === 'holed') {
            tone(660, 0.08, 'triangle', 0.08);
            tone(990, 0.12, 'triangle', 0.08, 0.08);
          }
          if (b.splashes > was.splashes) noise(0, 0.5, 0.12, 'lowpass', 900, 1, 200);
        }
        seen.set(b.id, { s: b.s, splashes: b.splashes });
        if (b.s === 'holed' || b.s === 'out') continue;
        const prev = at?.a?.balls.find((x) => x.id === b.id);
        const x = prev ? mix(prev.x, b.x, at!.k) : b.x;
        const y = prev ? mix(prev.y, b.y, at!.k) : b.y;
        drawBall(ctx, x, y, b.aim, players.get(b.id));
        if (b.s !== 'still') continue;
        // The golfer stands beside the ball (after all the balls are down, so no ball hides one).
        const who = players.get(b.id);
        const pose = poses.get(b.id);
        if (pose) pose.shown += (pose.target - pose.shown) * Math.min(1, dt * 14);
        const dir = b.aim ?? Math.atan2(hole.cup[1] - y, hole.cup[0] - x);
        golfers.push(() => drawGolfer(ctx, x, y, dir, i, pose?.shown ?? 0, pose?.state ?? 'touch', who, practice, now));
      }
      for (const g of golfers) g();
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      off();
    };
  }, [onLive, practice]);

  const hole = HOLES[golf.hole];
  return (
    <div className="gf-scene">
      <div className="gf-head">
        <span>
          Hole <b>{golf.hole + 1}</b>/{golf.holes} · {hole?.name} · Par {hole?.par}
        </span>
      </div>
      <canvas ref={canvas} className="gf-canvas" />
      {golf.between ? (
        <GolfCard golf={golf} />
      ) : (
        <div className="gf-players">
          {golf.players.map((p) => (
            <div key={p.who.id} className={`gf-player ${p.state}`}>
              <Chicken color={p.who.color} size={28} />
              <span className="gf-name">{p.who.name}</span>
              <b>{p.state === 'holed' ? `⛳ ${p.strokes}` : p.state === 'out' ? '✗' : p.strokes}</b>
              <small>{p.total ? `total ${p.total}` : ''}</small>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The scorecard: everyone's score per hole (green under par, red over). */
export function GolfCard({ golf }: { golf: GolfHost }) {
  const pars = HOLES.map((h) => h.par);
  return (
    <table className="gf-card">
      <thead>
        <tr>
          <th />
          {pars.map((p, i) => (
            <th key={i}>
              {i + 1}
              <small>par {p}</small>
            </th>
          ))}
          <th>Total</th>
        </tr>
      </thead>
      <tbody>
        {[...golf.players]
          .sort((a, b) => a.total - b.total)
          .map((p) => (
            <tr key={p.who.id}>
              <td className="gf-card-name">
                <Chicken color={p.who.color} size={24} /> {p.who.name}
              </td>
              {pars.map((par, i) => {
                const s = p.card[i];
                return (
                  <td key={i} className={s === undefined ? '' : s < par ? 'under' : s > par ? 'over' : 'par'}>
                    {s ?? ''}
                  </td>
                );
              })}
              <td className="gf-card-total">{p.total}</td>
            </tr>
          ))}
      </tbody>
    </table>
  );
}

// --------------------------------------------------------------------------- drawing

function poly(ctx: CanvasRenderingContext2D, pts: Pt[]) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

function drawHole(ctx: CanvasRenderingContext2D, hole: Hole, windmill: number, now: number) {
  // Grass around the course, then the green with mowing stripes.
  ctx.fillStyle = '#1f5130';
  ctx.fillRect(-2, -2, COURSE.w + 4, COURSE.h + 4);
  poly(ctx, hole.outline);
  ctx.fillStyle = '#4caf50';
  ctx.fill();
  ctx.save();
  poly(ctx, hole.outline);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (let x = 0; x < COURSE.w; x += 2) ctx.fillRect(x, 0, 1, COURSE.h);
  // Slopes: arrows showing which way it rolls.
  for (const s of hole.slopes ?? []) {
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fillRect(s.x, s.y, s.w, s.h);
    const a = Math.atan2(s.ay, s.ax);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 0.12;
    const drift = ((now / 1000) * 0.6) % 2;
    for (let x = s.x + 1; x < s.x + s.w; x += 2.5) {
      for (let y = s.y + 1; y < s.y + s.h; y += 2.5) {
        const cx = x + Math.cos(a) * drift * 0.4;
        const cy = y + Math.sin(a) * drift * 0.4;
        ctx.beginPath();
        ctx.moveTo(cx - Math.cos(a - 0.6) * 0.5, cy - Math.sin(a - 0.6) * 0.5);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx - Math.cos(a + 0.6) * 0.5, cy - Math.sin(a + 0.6) * 0.5);
        ctx.stroke();
      }
    }
  }
  for (const r of hole.sand ?? []) {
    ctx.fillStyle = '#e9d08a';
    ctx.beginPath();
    ctx.roundRect(r.x, r.y, r.w, r.h, 1.2);
    ctx.fill();
  }
  for (const r of hole.water ?? []) {
    ctx.fillStyle = '#2f7de1';
    ctx.beginPath();
    ctx.roundRect(r.x, r.y, r.w, r.h, 1);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 0.1;
    for (let y = r.y + 0.8; y < r.y + r.h; y += 1.2) {
      ctx.beginPath();
      for (let x = r.x + 0.3; x < r.x + r.w - 0.3; x += 0.2) ctx.lineTo(x, y + Math.sin(x * 2 + now / 400) * 0.12);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Walls and blocks (wooden), bumpers (red and white), posts.
  ctx.lineJoin = 'round';
  for (const b of hole.blocks ?? []) {
    poly(ctx, b);
    ctx.fillStyle = '#9a6a3a';
    ctx.fill();
    ctx.lineWidth = 0.18;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }
  poly(ctx, hole.outline);
  ctx.lineWidth = 0.5;
  ctx.strokeStyle = '#7a4b22';
  ctx.stroke();
  ctx.lineWidth = 0.12;
  ctx.strokeStyle = INK;
  ctx.stroke();
  for (const line of hole.bumpers ?? []) {
    ctx.lineCap = 'round';
    ctx.beginPath();
    line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.lineWidth = 0.45;
    ctx.strokeStyle = '#e63946';
    ctx.stroke();
    ctx.setLineDash([0.5, 0.5]);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 0.3;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const p of hole.posts ?? []) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fillStyle = '#9a6a3a';
    ctx.fill();
    ctx.lineWidth = 0.12;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }

  // The cup and its flag.
  const [cx, cy] = hole.cup;
  ctx.beginPath();
  ctx.arc(cx, cy, GOLF.cupR, 0, Math.PI * 2);
  ctx.fillStyle = '#10200f';
  ctx.fill();
  ctx.lineWidth = 0.08;
  ctx.strokeStyle = '#d9f2d0';
  ctx.stroke();
  ctx.strokeStyle = '#f5f5f5';
  ctx.lineWidth = 0.1;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + 0.9, cy - 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx + 0.9, cy - 2);
  ctx.lineTo(cx + 2, cy - 1.6 + Math.sin(now / 300) * 0.1);
  ctx.lineTo(cx + 0.75, cy - 1.3);
  ctx.closePath();
  ctx.fillStyle = '#e63946';
  ctx.fill();

  // The windmill: a little house with two big sails.
  const wm = hole.windmill;
  if (wm) {
    for (const k of [0, 1]) {
      const a = windmill + k * Math.PI;
      ctx.save();
      ctx.translate(wm.x, wm.y);
      ctx.rotate(a);
      ctx.fillStyle = '#f1faee';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.1;
      ctx.beginPath();
      ctx.rect(0.2, -0.22, wm.len - 0.2, 0.44);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(wm.x, wm.y, 0.45, 0, Math.PI * 2);
    ctx.fillStyle = '#e63946';
    ctx.fill();
    ctx.stroke();
  }
}

function drawBall(ctx: CanvasRenderingContext2D, x: number, y: number, aim: number | null, who: Who | undefined) {
  const color = who?.color ?? '#ffffff';
  // Aim: a dotted line and an arrowhead while they line up.
  if (aim !== null) {
    const len = 3.2;
    ctx.save();
    ctx.setLineDash([0.25, 0.25]);
    ctx.lineWidth = 0.14;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(aim) * len, y + Math.sin(aim) * len);
    ctx.stroke();
    ctx.setLineDash([]);
    const tx = x + Math.cos(aim) * len;
    const ty = y + Math.sin(aim) * len;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(tx + Math.cos(aim) * 0.45, ty + Math.sin(aim) * 0.45);
    ctx.lineTo(tx + Math.cos(aim + 2.4) * 0.4, ty + Math.sin(aim + 2.4) * 0.4);
    ctx.lineTo(tx + Math.cos(aim - 2.4) * 0.4, ty + Math.sin(aim - 2.4) * 0.4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    if (who) label(ctx, who.name, x, y - 0.75, 0.55, color);
  }
  ctx.beginPath();
  ctx.ellipse(x + 0.08, y + 0.12, GOLF.ballR, GOLF.ballR * 0.8, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, GOLF.ballR, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 0.09;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
}

/**
 * A chicken golfer (from above) standing beside its ball, holding a putter that follows the
 * phone: `arm` degrees, positive = back swing (away from the hole), negative = through.
 * Neighbours stand on alternate sides and further back so a crowded tee doesn't pile up.
 */
function drawGolfer(ctx: CanvasRenderingContext2D, bx: number, by: number, dir: number, i: number, arm: number, state: GolferPose['state'], who: Who | undefined, practice: boolean, now: number) {
  const color = who?.color ?? '#ffffff';
  const [dx, dy] = [Math.cos(dir), Math.sin(dir)];
  const [px, py] = [-dy, dx]; // to the left of the aim
  const side = i % 2 ? 1 : -1;
  const behind = 0.7 + 0.45 * Math.floor(i / 2);
  const cx = bx - dx * behind + px * side * 1.15;
  const cy = by - dy * behind + py * side * 1.15;
  // Putter: the head swings along the aim line, from just behind the ball (arm 0) back and through.
  const th = (Math.max(-90, Math.min(90, arm)) * Math.PI) / 180;
  const reach = -0.5 - 2.1 * Math.sin(th);
  const hx = bx + dx * reach;
  const hy = by + dy * reach;
  const gx = cx - px * side * 0.35; // the hand, toward the ball
  const gy = cy - py * side * 0.35;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.2;
  ctx.beginPath();
  ctx.moveTo(gx, gy);
  ctx.lineTo(hx, hy);
  ctx.stroke();
  ctx.strokeStyle = '#d9d9e0';
  ctx.lineWidth = 0.1;
  ctx.stroke();
  // The putter head: a short block across the aim line.
  ctx.beginPath();
  ctx.moveTo(hx - px * 0.4, hy - py * 0.4);
  ctx.lineTo(hx + px * 0.4, hy + py * 0.4);
  ctx.lineWidth = 0.34;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.lineWidth = 0.2;
  ctx.strokeStyle = '#b8bcc8';
  ctx.stroke();
  ctx.restore();
  drawChicken(ctx, { x: cx, y: cy, face: dir, r: 0.5, color, shadow: true, time: now / 1000 });
  if (practice && who) label(ctx, who.name, cx, cy - 0.95, 0.45, color);
  // The phone's ready light: "hold it up" until it's still and upright, then a green READY.
  if (state === 'notUpright' || state === 'ready') {
    const ready = state === 'ready';
    const text = ready ? '✓ READY' : '📱 hold up';
    const ty = cy - (practice ? 1.7 : 1.15);
    ctx.save();
    ctx.font = "0.5px 'Lilita One', 'Arial Rounded MT Bold', sans-serif";
    const w = ctx.measureText(text).width + 0.5;
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, ty - 0.42, w, 0.62, 0.3);
    ctx.fillStyle = ready ? '#2ec46a' : 'rgba(26, 11, 46, 0.85)';
    ctx.fill();
    ctx.lineWidth = 0.07;
    ctx.strokeStyle = ready ? '#ffffff' : '#ffd166';
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, cx, ty);
    ctx.restore();
  }
}
