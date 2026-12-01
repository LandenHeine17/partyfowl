// Fishing on the TV: the pond from above, everyone on the bank along the bottom, lines out
// to their bobbers. The line goes green -> red with tension; catches pop up over the angler.

import { useEffect, useRef } from 'react';
import type { OnLive } from '../../client.ts';
import { beginFrame, drawChicken, INK, label, mix, RENDER_DELAY_MS, SnapBuffer } from '../../../client/shared/arena.ts';
import { noise, tone } from '../../../client/shared/sound.ts';
import { Chicken } from '../../../client/shared/ui.tsx';
import { BANK, POND, WATERS } from '../events/fishing.ts';
import type { AnglerPose, FishingHost, FishingLive, FishPoseLive } from '../types.ts';

type Snap = FishingLive['fishing'];

/** Fish just swimming about, for looks (the real bites are decided by the server). */
interface Swimmer {
  x: number;
  y: number;
  heading: number;
  size: number;
  turnIn: number;
}

function swimmers(): Swimmer[] {
  return Array.from({ length: 16 }, (_, i) => {
    const y = 1.5 + Math.random() * (BANK - 3.5);
    const deep = 1 - y / BANK;
    return { x: Math.random() * POND.w, y, heading: Math.random() * Math.PI * 2, size: 0.35 + deep * 0.9 + (i % 5 === 0 ? 0.4 : 0), turnIn: Math.random() * 3 };
  });
}

/** One angler's rod as drawn: eased toward what their phone says (it arrives ~15 times a second). */
interface Rig {
  arm: number;
  reel: number;
  crank: number;
  gripping: boolean;
  seenCast: number | null;
  seenYank: number | null;
  castAt: number;
  yankAt: number;
  /** Rod angle from straight up, degrees, + = leaning back toward the bank/right. */
  theta: number;
}
const REST_THETA = 25;
const newRig = (): Rig => ({ arm: 0, reel: 0, crank: 0, gripping: false, seenCast: null, seenYank: null, castAt: -1e9, yankAt: -1e9, theta: REST_THETA });

function stepRig(rig: Rig, pose: AnglerPose | undefined, dt: number, now: number) {
  const g = !!pose?.grip;
  rig.gripping = g;
  rig.arm += ((g ? pose!.arm : 0) - rig.arm) * (1 - Math.exp(-dt * (g ? 18 : 10)));
  rig.reel += ((pose?.reel ?? 0) - rig.reel) * (1 - Math.exp(-dt * 10));
  rig.crank += rig.reel * Math.PI * 2 * dt;
  // Each counter bump plays its motion once (the first value we see is just the starting point).
  if (pose) {
    // Only a bump up plays: a drop means the phone started counting afresh (practice -> play).
    if (rig.seenCast !== null && pose.cast > rig.seenCast) rig.castAt = now;
    if (rig.seenYank !== null && pose.yank > rig.seenYank) rig.yankAt = now;
    rig.seenCast = pose.cast;
    rig.seenYank = pose.yank;
  }
  const kick = (at: number, ms: number, deg: number) => {
    const t = (now - at) / ms;
    return t >= 0 && t < 1 ? deg * Math.sin(Math.PI * t) : 0;
  };
  // Back while gripping, snapping forward on the cast, a quick jerk up on a yank.
  rig.theta = Math.max(-20, Math.min(115, REST_THETA + rig.arm * 0.55 + kick(rig.castAt, 400, -45) + kick(rig.yankAt, 300, -30)));
}

export function FishScene({ fishing, onLive, practice = false }: { fishing: FishingHost; onLive: OnLive; practice?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef(fishing);
  view.current = fishing;

  useEffect(() => {
    const buf = new SnapBuffer<Snap>();
    const off = onLive((d: FishingLive) => d?.fishing && buf.push(d.fishing));
    const fish = swimmers();
    const seen = new Map<string, string>();
    const poses = new Map<string, AnglerPose>();
    const rigs = new Map<string, Rig>();
    const rigOf = (id: string) => {
      let r = rigs.get(id);
      if (!r) rigs.set(id, (r = newRig()));
      return r;
    };
    const offPose = onLive((d: FishPoseLive) => {
      if (!d?.fishPose) return;
      poses.clear();
      for (const [id, p] of Object.entries(d.fishPose)) poses.set(id, p);
    });
    let last = performance.now();
    let raf = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      // (Unmounting: React lets go of the canvas before this loop is cancelled.)
      const el = canvas.current;
      if (!el) return;
      const ctx = beginFrame(el, POND.w + 0.6, POND.h + 0.6);
      if (!ctx) return;
      ctx.translate(-POND.w / 2, -POND.h / 2);
      drawPond(ctx, now);
      // Background fish.
      for (const f of fish) {
        f.turnIn -= dt;
        if (f.turnIn <= 0) {
          f.heading += (Math.random() - 0.5) * 2;
          f.turnIn = 1 + Math.random() * 3;
        }
        f.x += Math.cos(f.heading) * dt * 0.8;
        f.y += Math.sin(f.heading) * dt * 0.8;
        if (f.x < 0.5 || f.x > POND.w - 0.5) f.heading = Math.PI - f.heading;
        if (f.y < 1 || f.y > BANK - 1.5) f.heading = -f.heading;
        f.x = Math.max(0.5, Math.min(POND.w - 0.5, f.x));
        f.y = Math.max(1, Math.min(BANK - 1.5, f.y));
        drawFish(ctx, f.x, f.y, f.heading, f.size, 0.18, now);
      }

      const at = buf.around(now - RENDER_DELAY_MS);
      const snap = at?.b;
      const lanes = new Map(view.current.lanes.map((l) => [l.who.id, l]));
      for (const l of lanes.keys()) stepRig(rigOf(l), poses.get(l), dt, now);
      for (const line of snap?.lines ?? []) {
        const lane = lanes.get(line.id);
        if (!lane) continue;
        const prev = at?.a?.lines.find((x) => x.id === line.id);
        const out = prev && prev.stage === line.stage ? mix(prev.out, line.out, at!.k) : line.out;
        const tension = prev ? mix(prev.tension, line.tension, at!.k) : line.tension;
        // Sounds when a line changes stage.
        const was = seen.get(line.id);
        if (was && was !== line.stage) {
          if (line.stage === 'casting') noise(0, 0.35, 0.05, 'bandpass', 2400, 1, 900);
          if (was === 'casting' && line.stage === 'waiting') noise(0, 0.2, 0.08, 'lowpass', 700);
          if (line.stage === 'bite') tone(880, 0.08, 'square', 0.06);
          if (line.stage === 'result' && line.result?.kind === 'caught') {
            tone(660, 0.1, 'triangle', 0.08);
            tone(990, 0.18, 'triangle', 0.08, 0.1);
          }
          if (line.stage === 'result' && line.result?.kind === 'snapped') tone(220, 0.25, 'sawtooth', 0.06, 0, 90);
        }
        seen.set(line.id, line.stage);
        drawAngler(ctx, line.spot, lane.who.color, line.stage, out, tension, line.running, line.result, now, rigOf(line.id));
      }
      // Anglers with no line data yet still stand on the bank.
      if (!snap) for (const lane of view.current.lanes) drawAngler(ctx, lane.spot, lane.who.color, 'idle', 0, 0, false, null, now, rigOf(lane.who.id));
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      off();
      offPose();
    };
  }, [onLive]);

  return (
    <div className="gf-scene">
      {fishing.closing && <p className="fs-closing">Time! Finishing the last fights...</p>}
      <canvas ref={canvas} className="gf-canvas" />
      <div className="gf-players">
        {[...fishing.lanes].map((l) => (
          <div key={l.who.id} className="gf-player">
            <Chicken color={l.who.color} size={28} />
            <span className="gf-name">{l.who.name}</span>
            <b>{l.total.toFixed(1)} lb</b>
            <small>{l.best ? `best: ${l.best.name} ${l.best.weight} lb` : l.count ? '' : 'no bites yet'}</small>
          </div>
        ))}
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------- drawing

function drawPond(ctx: CanvasRenderingContext2D, now: number) {
  const water = ctx.createLinearGradient(0, 0, 0, BANK);
  water.addColorStop(0, '#0b3a66');
  water.addColorStop(0.55, '#1f6fb2');
  water.addColorStop(1, '#4fa3d9');
  ctx.fillStyle = water;
  ctx.fillRect(-1, -1, POND.w + 2, BANK + 1);
  // Depth bands (where the bigger fish start), faint.
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 0.08;
  ctx.setLineDash([0.4, 0.4]);
  for (const w of WATERS.slice(1)) {
    ctx.beginPath();
    ctx.moveTo(0, BANK - w.from);
    ctx.lineTo(POND.w, BANK - w.from);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  label(ctx, 'DEEP: big fish', POND.w - 3.4, 1.2, 0.55, 'rgba(255,255,255,0.55)');
  // Glints.
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  for (let i = 0; i < 18; i++) {
    const x = (i * 7.3 + now / 900) % POND.w;
    const y = (i * 3.1) % (BANK - 1) + 0.5;
    ctx.fillRect(x, y, 0.7, 0.06);
  }
  // The bank.
  ctx.fillStyle = '#6b8e23';
  ctx.fillRect(-1, BANK, POND.w + 2, 0.5);
  ctx.fillStyle = '#8b5a2b';
  ctx.fillRect(-1, BANK + 0.5, POND.w + 2, POND.h - BANK + 1);
}

function drawFish(ctx: CanvasRenderingContext2D, x: number, y: number, heading: number, size: number, alpha: number, now: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.fillStyle = `rgba(8, 24, 40, ${alpha})`;
  ctx.beginPath();
  ctx.ellipse(0, 0, size, size * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();
  const wag = Math.sin(now / 150 + x) * 0.25;
  ctx.beginPath();
  ctx.moveTo(-size * 0.9, 0);
  ctx.lineTo(-size * 1.5, -size * 0.45 + wag * size);
  ctx.lineTo(-size * 1.5, size * 0.45 + wag * size);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

const tensionColor = (t: number) => (t < 0.5 ? '#7cfc8a' : t < 0.8 ? '#ffd60a' : '#ff4d4d');

function drawAngler(
  ctx: CanvasRenderingContext2D,
  spot: number,
  color: string,
  stage: string,
  out: number,
  tension: number,
  running: boolean,
  result: FishingLive['fishing']['lines'][number]['result'],
  now: number,
  rig: Rig,
) {
  // The rod: pivots at the chicken's wing, tilts with the phone.
  const base = { x: spot + 0.2, y: BANK + 0.5 };
  const rodLen = 0.9;
  const th = (rig.theta * Math.PI) / 180;
  const tip = { x: base.x + Math.sin(th) * rodLen, y: base.y - Math.cos(th) * rodLen };
  const bx = spot;
  const by = BANK - out;
  // The line and what's on the end of it.
  if (stage === 'casting' || stage === 'waiting' || stage === 'bite' || stage === 'fight') {
    ctx.strokeStyle = stage === 'fight' ? tensionColor(tension) : 'rgba(255,255,255,0.75)';
    ctx.lineWidth = stage === 'fight' ? 0.06 + tension * 0.08 : 0.04;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo((tip.x + bx) / 2 + (stage === 'fight' ? 0 : 0.6), (tip.y + by) / 2, bx, by);
    ctx.stroke();
    if (stage === 'fight') {
      // The fish, thrashing (harder while it runs), with splashes.
      const thrash = Math.sin(now / (running ? 60 : 160)) * (running ? 0.7 : 0.3);
      drawFish(ctx, bx, by, -Math.PI / 2 + thrash, 0.7, 0.55, now);
      if (running) {
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 0.06;
        const r = 0.5 + ((now / 300) % 1) * 0.8;
        ctx.beginPath();
        ctx.arc(bx, by, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Tension meter beside the angler.
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillRect(spot - 1.2, BANK - 2.6, 0.3, 2);
      ctx.fillStyle = tensionColor(tension);
      const h = Math.min(1, tension) * 2;
      ctx.fillRect(spot - 1.2, BANK - 0.6 - h, 0.3, h);
    } else if (stage !== 'casting' || out > 0.5) {
      // The bobber: bobbing, or diving when something bites.
      const bite = stage === 'bite';
      const dip = bite ? 0.5 + 0.5 * Math.sin(now / 70) : 0;
      const bob = Math.sin(now / 500 + spot) * 0.05;
      if (bite) {
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 0.06;
        for (const k of [0, 0.5]) {
          const r = 0.3 + (((now / 400 + k) % 1) * 1.2);
          ctx.beginPath();
          ctx.arc(bx, by, r, 0, Math.PI * 2);
          ctx.stroke();
        }
        label(ctx, '!', bx, by - 0.9, 1.1, '#ffd60a');
      }
      ctx.beginPath();
      ctx.arc(bx, by + bob, 0.24 * (1 - dip * 0.5), 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(bx, by + bob, 0.24 * (1 - dip * 0.5), Math.PI, 0);
      ctx.fillStyle = '#e63946';
      ctx.fill();
      ctx.lineWidth = 0.05;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
  }
  // The angler, facing the water, and the rod.
  ctx.strokeStyle = '#5c3a1e';
  ctx.lineWidth = 0.1;
  ctx.beginPath();
  ctx.moveTo(base.x, base.y);
  ctx.lineTo(tip.x, tip.y);
  ctx.stroke();
  // The reel: a small crank that spins as they make circles.
  const rc = { x: base.x + Math.sin(th) * 0.3, y: base.y - Math.cos(th) * 0.3 };
  ctx.fillStyle = '#d9d9d9';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.03;
  ctx.beginPath();
  ctx.arc(rc.x, rc.y, 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = rig.reel > 0.2 ? '#ffd60a' : INK;
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.moveTo(rc.x, rc.y);
  ctx.lineTo(rc.x + Math.cos(rig.crank) * 0.22, rc.y + Math.sin(rig.crank) * 0.22);
  ctx.stroke();
  drawChicken(ctx, { x: spot, y: BANK + 0.75, face: -Math.PI / 2, r: 0.55, color, time: now / 1000 });
  // What just happened.
  if (stage === 'result' && result) {
    const text = result.kind === 'caught' ? (result.weight ? `${result.name} ${result.weight} lb!` : `${result.name}!`) : result.kind === 'snapped' ? 'SNAP!' : 'Got away!';
    label(ctx, text, spot, BANK - 1.6 - Math.sin(now / 200) * 0.1, 0.85, result.kind === 'caught' ? '#ffd60a' : '#ffb3c1');
  }
}
