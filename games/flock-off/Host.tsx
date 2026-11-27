import { useEffect, useRef } from 'react';
import type { HostProps, OnLive } from '../client.ts';
import { Podium, Scoreboard } from '../../client/shared/scoreboard.tsx';
import { Intro } from '../../client/shared/stage.tsx';
import { noise, tone } from '../../client/shared/sound.ts';
import { Chicken, secondsLeft, useTick } from '../../client/shared/ui.tsx';
import { beginFrame, drawChicken, INK, label, mix, Particles, RENDER_DELAY_MS, SnapBuffer, turn } from '../../client/shared/arena.ts';
import { holeRadius, MAPS, SHRINK, shrinkAt, WORLD_H, WORLD_W, type MapDef, type Shape } from './maps.ts';
import { F, POWER_INFO, POWERS, type BirdInfo, type Ev, type HostView, type Snap } from './types.ts';

export function FlockOffHost({ view, game, onLive }: HostProps<HostView>) {
  switch (view.phase) {
    case 'intro':
      return (
        <Intro
          title={['FLOCK', 'OFF']}
          accent="#fb5607"
          rules={[
            <>
              <b>Joystick</b> to move. <b>DASH</b> rams. Hold <b>SHOVE</b> to charge a big push.
            </>,
            <>Every hit ruffles your feathers. The more ruffled you are, the further you fly.</>,
            <>Fall off and you're a ghost: float around and BOO the survivors. Last bird standing wins the round.</>,
            <>The floor crumbles. First to {view.target} round wins takes it all!</>,
          ]}
        />
      );
    case 'scores':
      return <Scoreboard rows={view.scores} kicker={`After round ${view.round}`} title="Flock Standings" />;
    case 'end':
      return <Podium rows={view.scores} title={['TOP', 'OF THE FLOCK']} />;
    default:
      return (
        <div className="fo-arena" data-phase={view.phase}>
          <Hud view={view} />
          <div className="fo-stage">
            {/* A new canvas (and a clean slate of snapshots) every round. */}
            <Arena key={view.round} mapId={view.mapId} round={view.round} birds={view.birds} onLive={onLive} />
            {view.phase === 'countdown' && <Countdown deadline={game.deadline} round={view.round} map={view.mapName} />}
            {view.phase === 'roundEnd' && view.result && (
              <div className="fo-banner">
                {view.result.winner ? (
                  <>
                    <Chicken color={view.result.winner.color} size={110} hat className="bob" />
                    <h1>{view.result.winner.name} wins the round!</h1>
                  </>
                ) : (
                  <h1>Nobody survived!</h1>
                )}
                {view.result.kos.length > 0 && (
                  <p>
                    {view.result.kos.map((k) => (
                      <span key={k.who.id} className="chip">
                        <Chicken color={k.who.color} size={26} /> {k.who.name} · {k.n} ring-out{k.n === 1 ? '' : 's'}
                      </span>
                    ))}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      );
  }
}

function Hud({ view }: { view: HostView }) {
  return (
    <div className="fo-hud">
      <span className="fo-round">
        Round {view.round} · {view.mapName}
      </span>
      <div className="fo-wins">
        {view.standings.map((b) => (
          <span key={b.id} className="fo-win-chip" style={{ ['--c' as string]: b.color }}>
            <Chicken color={b.color} size={30} />
            <b>{b.name}</b>
            <span className="fo-pips">
              {Array.from({ length: view.target }, (_, i) => (
                <i key={i} className={i < b.wins ? 'on' : ''} />
              ))}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

function Countdown({ deadline, round, map }: { deadline: number | null; round: number; map: string }) {
  useTick(100);
  const s = secondsLeft(deadline);
  return (
    <div className="fo-countdown">
      <p>
        Round {round} · {map}
      </p>
      <div className="pb-countdown" key={s ?? 0}>
        {s && s <= 3 ? s : s ? '' : 'GO!'}
      </div>
    </div>
  );
}

// --------------------------------------------------------------------- arena

const sounds: Record<Ev['k'], (m: number) => void> = {
  hit: (m) => {
    tone(190 - Math.min(90, m * 4), 0.14, 'square', Math.min(0.2, 0.06 + m * 0.008), 0, 70);
    noise(0, 0.1, Math.min(0.25, 0.08 + m * 0.01), 'lowpass', 900);
  },
  dash: () => noise(0, 0.16, 0.09, 'bandpass', 700, 1, 2600),
  shove: (m) => noise(0, 0.14 + m * 0.1, 0.07 + m * 0.08, 'bandpass', 500, 0.8, 1800),
  fall: () => tone(880, 0.6, 'sine', 0.13, 0, 110),
  pick: () => {
    tone(660, 0.08, 'triangle', 0.13);
    tone(990, 0.14, 'triangle', 0.13, 0.08);
  },
  bump: () => tone(300, 0.16, 'sine', 0.16, 0, 720),
  boo: () => tone(220, 0.4, 'sine', 0.09, 0, 150, 0.08),
};

function Arena({ mapId, round, birds, onLive }: { mapId: string; round: number; birds: BirdInfo[]; onLive: OnLive }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const roundRef = useRef(round);
  roundRef.current = round;
  const birdsRef = useRef(birds);
  birdsRef.current = birds;

  useEffect(() => {
    const canvas = canvasRef.current!;
    const map = MAPS.find((m) => m.id === mapId) ?? MAPS[0];
    const snaps = new SnapBuffer<Snap>();
    const particles = new Particles();
    let lastEv = -1;
    let shake = 0;

    const off = onLive((snap: Snap) => {
      if (!snap || !Array.isArray(snap.b) || snap.r !== roundRef.current) return;
      snaps.push(snap);
      for (const e of snap.e ?? []) {
        // First packet of a round: don't replay what happened before we were listening.
        if (lastEv < 0 || e.i <= lastEv) continue;
        sounds[e.k]?.(e.m ?? 0);
        spawnParticles(particles, e, birdsRef.current);
        if (e.k === 'hit') shake = Math.max(shake, Math.min(0.5, (e.m ?? 0) * 0.02));
        if (e.k === 'fall') shake = Math.max(shake, 0.35);
      }
      lastEv = Math.max(lastEv, 0, ...(snap.e ?? []).map((e) => e.i));
    });

    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      // World units, (0, 0) in the middle, with a little shake on big hits.
      shake = Math.max(0, shake - dt * 1.6);
      const ctx = beginFrame(canvas, WORLD_W, WORLD_H, shake);
      const view = ctx && blend(snaps, now - RENDER_DELAY_MS);
      if (!ctx || !view) return;

      drawFloor(ctx, map, view.s, view.t);
      drawHazards(ctx, map, view, now / 1000);
      for (const p of view.p) drawPickup(ctx, p, now / 1000);
      const order = view.b.map((b, i) => ({ b, i })).sort((a, z) => a.b[1] - z.b[1]);
      for (const { b, i } of order) if (!(b[4] & F.ghost)) drawBird(ctx, b, birdsRef.current[i], now / 1000);
      particles.draw(ctx, dt);
      for (const { b, i } of order) if (b[4] & F.ghost) drawGhost(ctx, b, birdsRef.current[i], now / 1000);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      off();
      cancelAnimationFrame(raf);
    };
  }, [mapId, onLive]);

  return <canvas ref={canvasRef} className="fo-canvas" />;
}

/** The arena as it was at time `at`, blended between the two snapshots either side of it. */
function blend(snaps: SnapBuffer<Snap>, at: number): Snap | null {
  const r = snaps.around(at);
  if (!r) return null;
  const { a, b, k } = r;
  if (!a || a.b.length !== b.b.length) return b;
  return {
    ...b,
    t: mix(a.t, b.t, k),
    s: mix(a.s, b.s, k),
    a: b.a.map((v, j) => turn(a.a[j] ?? v, v, k)),
    b: b.b.map((v, j) => {
      const u = a.b[j];
      return [mix(u[0], v[0], k), mix(u[1], v[1], k), turn(u[2], v[2], k), v[3], v[4], mix(u[5], v[5], k), v[6], mix(u[7], v[7], k)];
    }),
  };
}

function shapePath(ctx: CanvasRenderingContext2D, sh: Shape, s: number, grow = 0) {
  if (sh.k === 'c') {
    const r = sh.r * s + grow;
    if (r <= 0) return;
    ctx.moveTo(sh.x + r, sh.y);
    ctx.arc(sh.x, sh.y, r, 0, Math.PI * 2);
  } else {
    const w = sh.w * s + grow;
    const h = sh.h * s + grow;
    if (w <= 0 || h <= 0) return;
    ctx.roundRect(sh.x - w, sh.y - h, w * 2, h * 2, Math.min(0.5, w, h));
  }
}

function drawFloor(ctx: CanvasRenderingContext2D, map: MapDef, s: number, t: number) {
  if (s <= 0) return;
  const fill = (size: number, color: string, dy = 0, grow = 0) => {
    ctx.beginPath();
    for (const sh of map.floor) shapePath(ctx, sh, size, grow);
    ctx.save();
    ctx.translate(0, dy);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  };
  // The side of the platform, an outline, the floor that's about to crumble, then the safe floor.
  fill(s, 'rgba(0, 0, 0, 0.35)', 0.55, 0.12);
  fill(s, INK, 0, 0.14);
  const soon = shrinkAt(t + 2.5);
  const crumbling = soon < s - 0.001;
  const flash = crumbling ? 0.55 + 0.45 * Math.sin(t * 12) : 1;
  fill(s, crumbling ? `rgba(255, 77, 109, ${0.55 + 0.35 * flash})` : map.colors[1]);
  fill(crumbling ? soon : s, map.colors[1], 0, crumbling ? 0 : -0.0);
  fill(crumbling ? soon : s, map.colors[0], 0, -0.28);

  // Ice sheen.
  if (map.icy) {
    ctx.save();
    ctx.beginPath();
    for (const sh of map.floor) shapePath(ctx, sh, crumbling ? soon : s, -0.28);
    ctx.clip();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 0.12;
    for (let x = -WORLD_W; x < WORLD_W; x += 2.2) {
      ctx.beginPath();
      ctx.moveTo(x, -WORLD_H / 2);
      ctx.lineTo(x + 5, WORLD_H / 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Holes are cut right through to the page behind.
  for (const h of map.holes) {
    const r = holeRadius(h.r, s);
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(h.x, h.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(h.x, h.y, r, 0, Math.PI * 2);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.16;
    ctx.stroke();
  }

  // "The floor is going" bar along the top once shrinking starts.
  if (t > SHRINK.start - 3 && t < SHRINK.start) {
    ctx.fillStyle = `rgba(255, 214, 10, ${0.6 + 0.4 * Math.sin(t * 10)})`;
    ctx.font = `1px 'Lilita One', sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('THE FLOOR IS CRUMBLING!', 0, -WORLD_H / 2 + 1.1);
  }
}

function drawHazards(ctx: CanvasRenderingContext2D, map: MapDef, view: Snap, time: number) {
  let arm = 0;
  for (const h of map.hazards) {
    if (h.k === 'belt') {
      // Chevrons scrolling the way the belt pushes.
      ctx.save();
      ctx.beginPath();
      ctx.rect(h.x - h.w * view.s, h.y - h.h * view.s, h.w * 2 * view.s, h.h * 2 * view.s);
      ctx.clip();
      ctx.fillStyle = 'rgba(26, 11, 46, 0.22)';
      ctx.fillRect(h.x - h.w, h.y - h.h, h.w * 2, h.h * 2);
      const a = Math.atan2(h.dy, h.dx);
      ctx.translate(h.x, h.y);
      ctx.rotate(a);
      const len = Math.max(h.w, h.h) + 1;
      const shift = (time * 2.2) % 1.2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.lineWidth = 0.18;
      for (let x = -len; x < len; x += 1.2) {
        ctx.beginPath();
        ctx.moveTo(x + shift - 0.3, -0.5);
        ctx.lineTo(x + shift + 0.1, 0);
        ctx.lineTo(x + shift - 0.3, 0.5);
        ctx.stroke();
      }
      ctx.restore();
    } else if (h.k === 'ice') {
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(191, 233, 255, 0.7)';
      ctx.fill();
    } else if (h.k === 'bumper') {
      const pulse = 1 + 0.05 * Math.sin(time * 5 + h.x);
      ctx.beginPath();
      ctx.arc(h.x, h.y + 0.15, h.r * pulse, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.r * pulse, 0, Math.PI * 2);
      ctx.fillStyle = '#ff4d6d';
      ctx.fill();
      ctx.lineWidth = 0.14;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.r * 0.5 * pulse, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd60a';
      ctx.fill();
    } else if (h.k === 'arm') {
      const a = view.a[arm++] ?? 0;
      const ex = h.x + Math.cos(a) * h.len;
      const ey = h.y + Math.sin(a) * h.len;
      ctx.beginPath();
      ctx.moveTo(h.x, h.y);
      ctx.lineTo(ex, ey);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.95;
      ctx.stroke();
      ctx.strokeStyle = '#ffd60a';
      ctx.lineWidth = 0.65;
      ctx.stroke();
      ctx.setLineDash([0.6, 0.9]);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.65;
      ctx.lineCap = 'butt';
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(h.x, h.y, 0.7, 0, Math.PI * 2);
      ctx.fillStyle = '#8d99ae';
      ctx.fill();
      ctx.lineWidth = 0.14;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
  }
}

function drawPickup(ctx: CanvasRenderingContext2D, p: number[], time: number) {
  const [x, y, kind] = p;
  const bob = Math.sin(time * 4 + x) * 0.12;
  ctx.beginPath();
  ctx.ellipse(x, y + 0.45, 0.45, 0.18, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y + bob, 0.62, 0, Math.PI * 2);
  ctx.fillStyle = '#fff8e7';
  ctx.fill();
  ctx.lineWidth = 0.12;
  ctx.strokeStyle = '#ffd60a';
  ctx.stroke();
  ctx.font = '0.8px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(POWER_INFO[POWERS[kind]]?.icon ?? '?', x, y + bob + 0.05);
  ctx.textBaseline = 'alphabetic';
}

/** A chicken from above: body, head toward where it's facing, beak, comb. */
function drawBird(ctx: CanvasRenderingContext2D, b: number[], who: BirdInfo | undefined, time: number) {
  const [x, y, face, ruffle, flags, charge, power, fall] = b;
  if (!(flags & (F.alive | F.falling))) return;
  const color = who?.color ?? '#888';
  const heavy = power === POWERS.indexOf('heavy') + 1;
  const falling = !!(flags & F.falling);
  const size = (heavy ? 1.3 : 1) * (falling ? Math.max(0, 1 - fall) : 1);
  if (size <= 0.02) return;
  const r = 0.55 * size;

  if (!falling) {
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.75, r * 1.05, r * 0.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.fill();
  }

  // Shove wind-up: the arc it will hit grows and brightens as it charges.
  if (charge > 0 && !falling) {
    const reach = r + 1.5 * (power === POWERS.indexOf('mega') + 1 ? 1.5 : 1);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, r + (reach - r) * (0.35 + 0.65 * charge), face - 1.15, face + 1.15);
    ctx.closePath();
    ctx.fillStyle = `rgba(255, 214, 10, ${0.15 + 0.4 * charge})`;
    ctx.fill();
  }

  drawChicken(ctx, {
    x,
    y,
    face,
    r,
    color,
    spin: falling ? fall * 9 : 0,
    wobble: !!(flags & F.stunned),
    dashing: !!(flags & F.dashing),
    heavy,
    shadow: false, // drawn above, only while standing
    time,
  });
  if (falling) return;

  label(ctx, who?.name ?? '', x, y - r - 0.75, 0.52, '#fff8e7');
  // Ruffle goes white -> gold -> red as it gets dangerous.
  const hot = Math.min(1, ruffle / 150);
  const rc = hot < 0.5 ? `rgb(255, ${248 - hot * 70}, ${231 - hot * 440})` : `rgb(255, ${214 - (hot - 0.5) * 300}, ${10 + (hot - 0.5) * 180})`;
  label(ctx, `${ruffle}%`, x, y + r + 0.95, 0.5 + hot * 0.22, rc);
  if (power) {
    ctx.font = '0.7px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(POWER_INFO[POWERS[power - 1]]?.icon ?? '', x, y - r - 1.4 + Math.sin(time * 5) * 0.08);
  }
}

function drawGhost(ctx: CanvasRenderingContext2D, b: number[], who: BirdInfo | undefined, time: number) {
  const [x, y0] = b;
  const y = y0 + Math.sin(time * 3 + x) * 0.15;
  const r = 0.5;
  ctx.save();
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.arc(x, y - 0.1, r, Math.PI, 0);
  ctx.lineTo(x + r, y + 0.55);
  for (let i = 0; i < 3; i++) {
    const px = x + r - ((i + 0.5) * (2 * r)) / 3;
    ctx.quadraticCurveTo(px + r / 6, y + 0.3, px - r / 3 + r / 6, y + 0.55);
  }
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 0.12;
  ctx.strokeStyle = who?.color ?? '#888';
  ctx.stroke();
  ctx.fillStyle = INK;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(x + side * 0.18, y - 0.1, 0.08, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 0.75;
  label(ctx, who?.name ?? '', x, y - 0.85, 0.4, who?.color ?? '#fff');
  ctx.restore();
}

function spawnParticles(list: Particles, e: Ev, birds: BirdInfo[]) {
  const color = (e.b !== undefined && birds[e.b]?.color) || '#fff8e7';
  const burst = (n: number, speed: number, c: string, size: number, life: number) => list.burst(e.x, e.y, n, speed, c, size, life);
  const ring = (c: string, size: number, life: number) => list.ring(e.x, e.y, c, size, life);
  switch (e.k) {
    case 'hit':
      burst(Math.min(16, 4 + Math.round((e.m ?? 0) / 2)), 3 + (e.m ?? 0) * 0.25, color, 0.16, 0.5);
      ring('#ffffff', 0.6 + (e.m ?? 0) * 0.05, 0.25);
      break;
    case 'shove':
      list.cone(e.x, e.y, e.a ?? 0, '#ffd60a', 1.2 + (e.m ?? 0) * 1.3, 0.22);
      break;
    case 'dash':
      burst(5, 2, '#ffffff', 0.12, 0.3);
      break;
    case 'fall':
      burst(14, 4, color, 0.18, 0.8);
      ring(color, 1.6, 0.5);
      break;
    case 'pick':
      ring('#ffd60a', 1.2, 0.4);
      burst(8, 3, '#ffd60a', 0.12, 0.4);
      break;
    case 'bump':
      ring('#ff4d6d', 1.3, 0.3);
      break;
    case 'boo':
      ring('rgba(255,255,255,0.9)', 2.4, 0.45);
      break;
  }
}
