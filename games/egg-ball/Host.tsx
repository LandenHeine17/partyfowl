import { useEffect, useRef, useState } from 'react';
import type { HostProps, OnLive } from '../client.ts';
import { Podium } from '../../client/shared/scoreboard.tsx';
import { Intro } from '../../client/shared/stage.tsx';
import { noise, tone } from '../../client/shared/sound.ts';
import { Chicken, secondsLeft, useTick } from '../../client/shared/ui.tsx';
import { beginFrame, drawChicken, INK, label, mix, Particles, RENDER_DELAY_MS, SnapBuffer, turn } from '../../client/shared/arena.ts';
import { BOX, FIELDS, GOAL_DEPTH, HALF_H, HALF_W, WORLD_H, WORLD_W, type FieldDef } from './fields.ts';
import { F, POWER_INFO, POWERS, TEAMS, type BirdInfo, type Ev, type HostView, type Snap } from './types.ts';

export function EggBallHost({ view, game, onLive }: HostProps<HostView>) {
  switch (view.phase) {
    case 'intro':
      return (
        <Intro
          title={['EGG', 'BALL']}
          accent="#2a9d8f"
          rules={[
            <>Two teams, one giant egg. Get it in the other team's goal!</>,
            <>
              <b>DASH</b> smacks the egg or knocks someone off it. <b>KICK</b>: tap to pass, hold for a big shot.
            </>,
            <>Hit it too hard and the egg cracks... and something hatches.</>,
            <>
              First to {view.target} goals. Tied after {view.clockLimit / 60} minutes? <b>Golden goal!</b>
            </>,
          ]}
        />
      );
    case 'teams':
      return (
        <div className="stage">
          <p className="kicker">Pick your sides!</p>
          <div className="eb-teams">
            {view.teams.map((t, i) => (
              <div key={i} className="eb-team-card" style={{ ['--team' as string]: t.color }}>
                <h2>
                  {i === 0 ? '⬅️ ' : ''}
                  {t.name}
                  {i === 1 ? ' ➡️' : ''}
                </h2>
                <div className="eb-team-birds">
                  {t.players.map((p) => (
                    <span key={p.id} className="chip">
                      <Chicken color={p.color} size={34} /> {p.name}
                    </span>
                  ))}
                </div>
                {view.handicap === i && <p className="eb-handicap">Short-handed: faster birds and a smaller goal to defend</p>}
              </div>
            ))}
          </div>
        </div>
      );
    case 'end':
      return (
        <div className="eb-end">
          <p className="eb-final">
            {view.winner === null ? 'A DRAW!' : `${view.teams[view.winner].name} win!`} · {view.teams[0].score} – {view.teams[1].score}
          </p>
          <Podium rows={view.scores} title={['EGG', 'BALL']} />
        </div>
      );
    default:
      return (
        <div className="eb-arena" data-phase={view.phase}>
          <Scorebar view={view} onLive={onLive} />
          <div className="fo-stage">
            <Pitch key={view.kickoff} kickoff={view.kickoff} fieldId={view.fieldId} birds={view.birds} onLive={onLive} />
            {view.phase === 'kickoff' && <KickoffCount deadline={game.deadline} golden={view.golden} field={view.fieldName} />}
            {view.phase === 'goal' && view.lastGoal && (
              <div className="fo-banner eb-goal" style={{ ['--team' as string]: TEAMS[view.lastGoal.team].color }}>
                <h1>{view.lastGoal.own ? 'OWN GOAL!' : 'GOAL!'}</h1>
                {view.lastGoal.scorer && (
                  <p>
                    <span className="chip">
                      <Chicken color={view.lastGoal.scorer.color} size={34} /> {view.lastGoal.scorer.name}
                    </span>
                    {view.lastGoal.assist && (
                      <span className="chip">
                        🎯 <Chicken color={view.lastGoal.assist.color} size={28} /> {view.lastGoal.assist.name}
                      </span>
                    )}
                  </p>
                )}
                <h2>
                  {view.teams[0].score} – {view.teams[1].score}
                </h2>
              </div>
            )}
          </div>
        </div>
      );
  }
}

function Scorebar({ view, onLive }: { view: HostView; onLive: OnLive }) {
  return (
    <div className="eb-scorebar">
      <span className="eb-side" style={{ ['--team' as string]: view.teams[0].color }}>
        {view.teams[0].name}
        <b>{view.teams[0].score}</b>
      </span>
      <Clock onLive={onLive} limit={view.clockLimit} golden={view.golden} />
      <span className="eb-side right" style={{ ['--team' as string]: view.teams[1].color }}>
        <b>{view.teams[1].score}</b>
        {view.teams[1].name}
      </span>
    </div>
  );
}

/** The match clock counts down from the live feed (it pauses between kickoffs). */
function Clock({ onLive, limit, golden }: { onLive: OnLive; limit: number; golden: boolean }) {
  const [secs, setSecs] = useState(0);
  useEffect(() => onLive((s: Snap) => s && typeof s.t === 'number' && setSecs(Math.floor(s.t))), [onLive]);
  if (golden) return <span className="eb-clock golden">GOLDEN GOAL</span>;
  const left = Math.max(0, limit - secs);
  return (
    <span className={`eb-clock ${left <= 30 ? 'hurry' : ''}`}>
      {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
    </span>
  );
}

function KickoffCount({ deadline, golden, field }: { deadline: number | null; golden: boolean; field: string }) {
  useTick(100);
  const s = secondsLeft(deadline);
  return (
    <div className="fo-countdown">
      <p>{golden ? 'GOLDEN GOAL · next goal wins' : field}</p>
      <div className="pb-countdown" key={s ?? 0}>
        {s ? s : 'GO!'}
      </div>
    </div>
  );
}

// --------------------------------------------------------------------- pitch

const sounds: Partial<Record<Ev['k'], (m: number) => void>> = {
  kick: (m) => {
    tone(150 + m * 40, 0.09, 'triangle', 0.18 + m * 0.06, 0, 70);
    noise(0, 0.06, 0.1 + m * 0.08, 'lowpass', 1400);
  },
  touch: (m) => tone(220, 0.05, 'triangle', Math.min(0.1, 0.03 + m * 0.01), 0, 160),
  dash: () => noise(0, 0.16, 0.08, 'bandpass', 700, 1, 2600),
  bump: () => {
    tone(160, 0.12, 'square', 0.1, 0, 80);
    noise(0, 0.08, 0.12, 'lowpass', 900);
  },
  wall: (m) => noise(0, 0.08, Math.min(0.15, 0.03 + m * 0.008), 'lowpass', 500),
  post: () => {
    tone(1250, 0.35, 'triangle', 0.12, 0, 1150);
    tone(1880, 0.2, 'sine', 0.05);
  },
  crack: () => noise(0, 0.05, 0.16, 'highpass', 2500),
  break: () => {
    noise(0, 0.25, 0.25, 'bandpass', 1800, 0.7);
    tone(1500, 0.08, 'sine', 0.1, 0.25, 1900);
    tone(1600, 0.08, 'sine', 0.1, 0.4, 2000);
  },
  egg: () => tone(400, 0.12, 'sine', 0.16, 0, 900),
  goal: () => {
    noise(0, 1.8, 0.16, 'bandpass', 1100, 0.4); // crowd roar
    tone(523, 0.18, 'square', 0.08, 0.05);
    tone(659, 0.18, 'square', 0.08, 0.2);
    tone(784, 0.4, 'square', 0.08, 0.35);
  },
  pick: () => {
    tone(660, 0.08, 'triangle', 0.13);
    tone(990, 0.14, 'triangle', 0.13, 0.08);
  },
  whiff: () => noise(0, 0.1, 0.04, 'bandpass', 1500, 1, 600),
};

function Pitch({ kickoff, fieldId, birds, onLive }: { kickoff: number; fieldId: string; birds: BirdInfo[]; onLive: OnLive }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const birdsRef = useRef(birds);
  birdsRef.current = birds;

  useEffect(() => {
    const canvas = canvasRef.current!;
    const field = FIELDS.find((f) => f.id === fieldId) ?? FIELDS[0];
    const snaps = new SnapBuffer<Snap>();
    const particles = new Particles();
    let lastEv = -1;
    let shake = 0;

    const off = onLive((snap: Snap) => {
      if (!snap || !Array.isArray(snap.b) || snap.r !== kickoff) return;
      snaps.push(snap);
      for (const e of snap.v ?? []) {
        if (lastEv < 0 || e.i <= lastEv) continue;
        sounds[e.k]?.(e.m ?? 0);
        effects(particles, e, birdsRef.current);
        if (e.k === 'goal') shake = 0.5;
        if (e.k === 'break') shake = Math.max(shake, 0.3);
        if (e.k === 'kick' && (e.m ?? 0) >= 1) shake = Math.max(shake, 0.2);
      }
      lastEv = Math.max(lastEv, 0, ...(snap.v ?? []).map((e) => e.i));
    });

    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      shake = Math.max(0, shake - dt * 1.4);
      const ctx = beginFrame(canvas, WORLD_W, WORLD_H, shake);
      const s = ctx && blend(snaps, now - RENDER_DELAY_MS);
      if (!ctx || !s) return;
      const time = now / 1000;
      drawPitch(ctx, field, s.gw);
      for (const p of s.p) drawPickup(ctx, p, time);
      if (s.c) drawChick(ctx, s.c, time);
      const order = s.b.map((b, i) => ({ b, i })).sort((a, z) => a.b[1] - z.b[1]);
      // The egg is drawn among the birds by height, so it can roll in front of or behind them.
      let eggDrawn = !s.e;
      for (const { b, i } of order) {
        if (!eggDrawn && s.e![1] < b[1]) {
          drawEgg(ctx, s.e!);
          eggDrawn = true;
        }
        drawBird(ctx, b, birdsRef.current[i], time);
      }
      if (!eggDrawn) drawEgg(ctx, s.e!);
      drawGoalFronts(ctx, s.gw);
      particles.draw(ctx, dt);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      off();
      cancelAnimationFrame(raf);
    };
  }, [fieldId, kickoff, onLive]);

  return <canvas ref={canvasRef} className="fo-canvas" />;
}

function blend(snaps: SnapBuffer<Snap>, at: number): Snap | null {
  const r = snaps.around(at);
  if (!r) return null;
  const { a, b, k } = r;
  if (!a || a.b.length !== b.b.length) return b;
  return {
    ...b,
    e: a.e && b.e ? [mix(a.e[0], b.e[0], k), mix(a.e[1], b.e[1], k), b.e[2], turn(a.e[3], b.e[3], k)] : b.e,
    c: a.c && b.c ? [mix(a.c[0], b.c[0], k), mix(a.c[1], b.c[1], k), turn(a.c[2], b.c[2], k)] : b.c,
    b: b.b.map((v, j) => {
      const u = a.b[j];
      return [mix(u[0], v[0], k), mix(u[1], v[1], k), turn(u[2], v[2], k), v[3], mix(u[4], v[4], k), v[5], mix(u[6], v[6], k)];
    }),
  };
}

function drawPitch(ctx: CanvasRenderingContext2D, field: FieldDef, gw: [number, number]) {
  // Fence around the outside.
  ctx.fillStyle = '#7a4a24';
  ctx.beginPath();
  ctx.roundRect(-HALF_W - 0.45, -HALF_H - 0.45, (HALF_W + 0.45) * 2, (HALF_H + 0.45) * 2, 0.6);
  ctx.fill();
  // Grass stripes.
  ctx.save();
  ctx.beginPath();
  ctx.rect(-HALF_W, -HALF_H, HALF_W * 2, HALF_H * 2);
  ctx.clip();
  const stripes = 10;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = field.colors[i % 2];
    ctx.fillRect(-HALF_W + (i * HALF_W * 2) / stripes, -HALF_H, (HALF_W * 2) / stripes + 0.01, HALF_H * 2);
  }
  // Mud and water.
  for (const z of field.zones) {
    ctx.beginPath();
    if (z.k === 'water') {
      ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2);
      ctx.fillStyle = '#4ea8de';
      ctx.fill();
      ctx.lineWidth = 0.16;
      ctx.strokeStyle = '#3d7a3a';
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 0.08;
      for (const rr of [0.4, 0.65]) {
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.r * rr, 0.3, 2.2);
        ctx.stroke();
      }
    } else {
      // A lumpy puddle.
      for (let a = 0; a <= Math.PI * 2 + 0.01; a += Math.PI / 6) {
        const rr = z.r * (0.88 + 0.12 * Math.sin(a * 3 + z.x));
        const px = z.x + Math.cos(a) * rr;
        const py = z.y + Math.sin(a) * rr;
        if (a === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.fillStyle = '#7f5539';
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.beginPath();
      ctx.arc(z.x + z.r * 0.25, z.y - z.r * 0.2, z.r * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (field.icy) {
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 0.1;
    for (let x = -WORLD_W; x < WORLD_W; x += 2.4) {
      ctx.beginPath();
      ctx.moveTo(x, -HALF_H);
      ctx.lineTo(x + 5, HALF_H);
      ctx.stroke();
    }
  }
  // Lines.
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 0.12;
  ctx.strokeRect(-HALF_W + 0.06, -HALF_H + 0.06, HALF_W * 2 - 0.12, HALF_H * 2 - 0.12);
  ctx.beginPath();
  ctx.moveTo(0, -HALF_H);
  ctx.lineTo(0, HALF_H);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 0.15, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fill();
  for (const side of [-1, 1]) {
    ctx.strokeRect(side < 0 ? -HALF_W : HALF_W - BOX.depth, -BOX.half, BOX.depth, BOX.half * 2);
  }
  ctx.restore();

  // Goal nets (behind the line, so drawn before the birds).
  for (const side of [-1, 1] as const) {
    const half = gw[side < 0 ? 0 : 1];
    const x0 = side < 0 ? -HALF_W - GOAL_DEPTH : HALF_W;
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(x0, -half, GOAL_DEPTH, half * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 0.04;
    for (let y = -half; y <= half; y += 0.35) {
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x0 + GOAL_DEPTH, y);
      ctx.stroke();
    }
    for (let x = x0; x <= x0 + GOAL_DEPTH; x += 0.35) {
      ctx.beginPath();
      ctx.moveTo(x, -half);
      ctx.lineTo(x, half);
      ctx.stroke();
    }
    // Team color on the goal it defends.
    ctx.fillStyle = TEAMS[side < 0 ? 0 : 1].color;
    ctx.globalAlpha = 0.35;
    ctx.fillRect(x0, -half, GOAL_DEPTH, half * 2);
    ctx.globalAlpha = 1;
  }
}

/** Posts and crossbar outline, drawn on top so the egg disappears "into" the goal. */
function drawGoalFronts(ctx: CanvasRenderingContext2D, gw: [number, number]) {
  for (const side of [-1, 1] as const) {
    const half = gw[side < 0 ? 0 : 1];
    const line = side * HALF_W;
    const back = side * (HALF_W + GOAL_DEPTH);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 0.16;
    ctx.beginPath();
    ctx.moveTo(line, -half);
    ctx.lineTo(back, -half);
    ctx.lineTo(back, half);
    ctx.lineTo(line, half);
    ctx.stroke();
    for (const py of [-half, half]) {
      ctx.beginPath();
      ctx.arc(line, py, 0.22, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 0.08;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
  }
}

function drawEgg(ctx: CanvasRenderingContext2D, e: number[]) {
  const [x, y, crack, spin] = e;
  ctx.beginPath();
  ctx.ellipse(x + 0.08, y + 0.5, 0.62, 0.3, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fill();
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(spin);
  ctx.beginPath();
  ctx.ellipse(0, 0, 0.72, 0.56, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#fff8e7';
  ctx.fill();
  ctx.lineWidth = 0.1;
  ctx.strokeStyle = INK;
  ctx.stroke();
  // Speckles so you can see it roll.
  ctx.fillStyle = 'rgba(180, 140, 90, 0.5)';
  for (const [sx, sy] of [
    [0.3, 0.15],
    [-0.25, -0.2],
    [-0.4, 0.22],
  ]) {
    ctx.beginPath();
    ctx.arc(sx, sy, 0.07, 0, Math.PI * 2);
    ctx.fill();
  }
  // Cracks: more zigzags the closer it is to breaking.
  const n = Math.ceil(crack * 6);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.05;
  for (let i = 0; i < n; i++) {
    const a = i * 2.3;
    ctx.beginPath();
    let px = Math.cos(a) * 0.68;
    let py = Math.sin(a) * 0.52;
    ctx.moveTo(px, py);
    for (let s = 0; s < 3; s++) {
      px *= 0.72;
      py *= 0.72;
      ctx.lineTo(px + (s % 2 ? 0.08 : -0.08), py + (s % 2 ? -0.06 : 0.06));
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawChick(ctx: CanvasRenderingContext2D, c: number[], time: number) {
  const [x, y, face] = c;
  const hop = Math.abs(Math.sin(time * 14)) * 0.12;
  ctx.save();
  ctx.translate(x, y - hop);
  ctx.rotate(face);
  ctx.beginPath();
  ctx.arc(0, 0, 0.32, 0, Math.PI * 2);
  ctx.fillStyle = '#ffd60a';
  ctx.fill();
  ctx.lineWidth = 0.07;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0.28, -0.08);
  ctx.lineTo(0.46, 0);
  ctx.lineTo(0.28, 0.08);
  ctx.fillStyle = '#ff9f1c';
  ctx.fill();
  ctx.restore();
  label(ctx, 'peep!', x, y - 0.65, 0.4, '#fff8e7');
}

function drawBird(ctx: CanvasRenderingContext2D, b: number[], who: BirdInfo | undefined, time: number) {
  const [x, y, face, flags, charge, power, r] = b;
  const team = who ? TEAMS[who.team].color : '#888';
  // KICK wind-up: a growing arc in front.
  if (charge > 0) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, r + 0.3 + 0.9 * charge, face - 1.2, face + 1.2);
    ctx.closePath();
    ctx.fillStyle = `rgba(255, 214, 10, ${0.15 + 0.45 * charge})`;
    ctx.fill();
  }
  drawChicken(ctx, {
    x,
    y,
    face,
    r,
    color: who?.color ?? '#888',
    ring: team,
    wobble: !!(flags & F.stunned),
    dashing: !!(flags & F.dashing),
    heavy: power === POWERS.indexOf('giant') + 1,
    time,
  });
  label(ctx, who?.name ?? '', x, y - r - 0.6, 0.48, '#fff8e7');
  if (flags & F.keeper) label(ctx, '🧤', x + r * 0.9, y + r * 0.9, 0.5, '#fff');
  if (power) {
    ctx.font = '0.65px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(POWER_INFO[POWERS[power - 1]]?.icon ?? '', x, y - r - 1.2 + Math.sin(time * 5) * 0.08);
  }
}

function drawPickup(ctx: CanvasRenderingContext2D, p: number[], time: number) {
  const [x, y, kind] = p;
  const bob = Math.sin(time * 4 + x) * 0.12;
  ctx.beginPath();
  ctx.arc(x, y + bob, 0.6, 0, Math.PI * 2);
  ctx.fillStyle = '#fff8e7';
  ctx.fill();
  ctx.lineWidth = 0.12;
  ctx.strokeStyle = '#ffd60a';
  ctx.stroke();
  ctx.font = '0.75px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(POWER_INFO[POWERS[kind]]?.icon ?? '?', x, y + bob + 0.05);
  ctx.textBaseline = 'alphabetic';
}

function effects(p: Particles, e: Ev, birds: BirdInfo[]) {
  const color = (e.b !== undefined && birds[e.b]?.color) || '#fff8e7';
  switch (e.k) {
    case 'kick':
      p.ring(e.x, e.y, '#ffffff', 0.9 + (e.m ?? 0) * 0.8, 0.25);
      p.burst(e.x, e.y, 4 + Math.round((e.m ?? 0) * 6), 3, '#e9f5db', 0.1, 0.35);
      break;
    case 'bump':
      p.burst(e.x, e.y, 8, 3.5, color, 0.14, 0.45);
      break;
    case 'dash':
      p.burst(e.x, e.y, 5, 2, '#ffffff', 0.12, 0.3);
      break;
    case 'post':
      p.ring(e.x, e.y, '#ffd60a', 1.1, 0.3);
      break;
    case 'crack':
      p.burst(e.x, e.y, 4, 2.5, '#fff8e7', 0.08, 0.3);
      break;
    case 'break':
      p.burst(e.x, e.y, 18, 5, '#fff8e7', 0.14, 0.7);
      p.burst(e.x, e.y, 10, 3, '#ffd60a', 0.12, 0.6);
      break;
    case 'egg':
      p.ring(e.x, e.y, '#fff8e7', 1.6, 0.4);
      break;
    case 'goal':
      p.burst(e.x, e.y, 30, 7, TEAMS[(e.m ?? 0) as 0 | 1]?.color ?? '#ffd60a', 0.18, 1.1);
      p.ring(e.x, e.y, '#ffffff', 3, 0.6);
      break;
    case 'pick':
      p.ring(e.x, e.y, '#ffd60a', 1.2, 0.4);
      p.burst(e.x, e.y, 8, 3, '#ffd60a', 0.12, 0.4);
      break;
    case 'whiff':
      p.cone(e.x, e.y, e.a ?? 0, 'rgba(255,255,255,0.6)', 0.8, 0.18);
      break;
  }
}
