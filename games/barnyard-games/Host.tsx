import { useEffect, useRef } from 'react';
import type { HostProps, OnLive } from '../client.ts';
import { Podium, Scoreboard } from '../../client/shared/scoreboard.tsx';
import { Intro, PlayerBadge } from '../../client/shared/stage.tsx';
import { noise, rumble, tone } from '../../client/shared/sound.ts';
import { Chicken } from '../../client/shared/ui.tsx';
import { INK, label as drawLabel, mix } from '../../client/shared/arena.ts';
import { BOWL, LANE, PIN_SPOTS } from './events/bowling.ts';
import { GolfCard, GolfScene } from './golf/Scene.tsx';
import { DerbyScene } from './derby/Scene.tsx';
import { FishScene } from './fishing/Scene.tsx';
import { EVENT_INFO, type BowlerLive, type BowlingHost, type BowlingLive, type HostView, type LaneView } from './types.ts';

export function BarnyardGamesHost({ view, onLive }: HostProps<HostView>) {
  const event = view.event ? EVENT_INFO[view.event] : null;
  const kicker = view.events.length > 1 ? `Event ${view.index + 1} of ${view.events.length}` : '';
  switch (view.phase) {
    case 'intro':
      return (
        <div className="stage">
          <Intro
            title={['BARNYARD', 'GAMES']}
            accent="#e76f51"
            rules={[
              <>Your phone is your bat, ball and fishing rod. Swing it!</>,
              <>
                <b>Hold on tight</b> and give yourself room. No motion sensors? Swipe instead.
              </>,
              <>Everyone plays at once. Win events to climb the podium.</>,
            ]}
          />
          <p className="kicker">{view.vip ? `${view.vip.name} is picking the events...` : 'Picking the events...'}</p>
        </div>
      );
    case 'howto': {
      // Everyone's character is already on the field, mirroring their phone: practice for real.
      const scene = view.bowling ? (
        <Alley bowling={view.bowling} onLive={onLive} />
      ) : view.golf ? (
        <GolfScene golf={view.golf} onLive={onLive} practice />
      ) : view.derby ? (
        <DerbyScene derby={view.derby} onLive={onLive} practice />
      ) : view.fishing ? (
        <FishScene fishing={view.fishing} onLive={onLive} practice />
      ) : null;
      if (scene)
        return (
          <div className="bg-practice-stage">
            <div className="bg-practice-head">
              <span className="bg-practice-tag">PRACTICE!</span>
              <b>
                {event?.emoji} {event?.name}
              </b>
              {kicker && <span className="muted">{kicker}</span>}
              <p>{event?.how}</p>
            </div>
            {scene}
          </div>
        );
      return (
        <div className="stage">
          {kicker && <p className="kicker">{kicker}</p>}
          <h1 className="game-intro-title" style={{ ['--accent' as string]: '#e76f51' }}>
            {event?.emoji} <span>{event?.name.toUpperCase()}</span>
          </h1>
          <p className="stage-title">{event?.how}</p>
          <p className="muted bg-touch-note">Swiping instead? {event?.touch}</p>
          <p className="muted">Try a practice swing on your phone now!</p>
        </div>
      );
    }
    case 'play':
      if (view.bowling) return <Alley bowling={view.bowling} onLive={onLive} />;
      if (view.golf) return <GolfScene golf={view.golf} onLive={onLive} />;
      if (view.derby) return <DerbyScene derby={view.derby} onLive={onLive} />;
      if (view.fishing) return <FishScene fishing={view.fishing} onLive={onLive} />;
      return null;
    case 'results':
      return (
        <div className="stage">
          <p className="kicker">
            {kicker} {event?.name} results
          </p>
          {view.bowling && <AlleyMini bowling={view.bowling} />}
          {view.golf && <GolfCard golf={view.golf} />}
          <ol className="pb-results">
            {view.results.map((r, i) => (
              <li key={r.who.id} style={{ animationDelay: `${i * 80}ms` }}>
                <PlayerBadge who={r.who} size={44} />
                <span className="pb-label">{r.label}</span>
                <b>+{r.points}</b>
              </li>
            ))}
          </ol>
        </div>
      );
    case 'end':
      return view.events.length > 1 ? <Podium rows={view.scores} title={['BARNYARD', 'CHAMP']} /> : <Scoreboard rows={view.scores} title="Final scores" />;
  }
}

// ------------------------------------------------------------------------ bowling

/** All the lanes in a grid (up to 4 across), each replaying its latest throw. */
function Alley({ bowling, onLive }: { bowling: BowlingHost; onLive: OnLive }) {
  // Where each bowler is standing, live from their phone (between full view updates).
  const live = useRef(new Map<string, BowlerLive>());
  useEffect(
    () =>
      onLive((d: BowlingLive) => {
        if (d?.lanes) for (const [id, b] of Object.entries(d.lanes)) live.current.set(id, b);
      }),
    [onLive],
  );
  const n = Math.max(1, bowling.lanes.length);
  const cols = n <= 4 ? n : Math.ceil(n / 2);
  return (
    <div className="bg-alley" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${Math.ceil(n / cols)}, minmax(0, 1fr))` }}>
      {bowling.lanes.map((l) => (
        <LaneCell key={l.who.id} lane={l} lanes={n} live={live.current} />
      ))}
    </div>
  );
}

function LaneCell({ lane, lanes, live }: { lane: LaneView; lanes: number; live: Map<string, BowlerLive> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const laneRef = useRef(lane);
  laneRef.current = lane;
  const countRef = useRef(lanes);
  countRef.current = lanes;

  useEffect(() => {
    const c = canvas.current!;
    const scene = new LaneScene();
    let raf = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(c.clientWidth * dpr);
      const h = Math.round(c.clientHeight * dpr);
      if (!w || !h) return;
      if (c.width !== w || c.height !== h) [c.width, c.height] = [w, h];
      const ctx = c.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      scene.draw(ctx, laneRef.current, w, h, dpr, now, countRef.current, live);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="bg-lane-cell">
      <canvas ref={canvas} className="bg-alley-canvas" />
      <LaneCard lane={lane} />
    </div>
  );
}

function LaneCard({ lane }: { lane: LaneView }) {
  const total = lane.frames.filter((v) => v !== null).at(-1) ?? 0;
  return (
    <div className={`bg-lane-card ${lane.done ? 'done' : ''}`}>
      <span className="bg-lane-name">
        <Chicken color={lane.who.color} size={30} /> {lane.who.name}
      </span>
      <span className="bg-frames">
        {lane.frames.map((v, i) => (
          <i key={i}>{v ?? ''}</i>
        ))}
      </span>
      <b>{total}</b>
    </div>
  );
}

/** Results screen: a compact score row per lane. */
function AlleyMini({ bowling }: { bowling: BowlingHost }) {
  return (
    <div className="bg-alley-names mini" style={{ gridTemplateColumns: `repeat(${Math.min(4, bowling.lanes.length)}, 1fr)` }}>
      {bowling.lanes.map((l) => (
        <LaneCard key={l.who.id} lane={l} />
      ))}
    </div>
  );
}

// ----------------------------------------------------------- the lane, chase cam
//
// A pseudo-3D view from behind the ball. World units are the simulation's feet: x across the
// lane, y down it, z up. The camera sits on the lane's centre line and follows the ball, then
// stops short of the pins so the ball rolls away from it into them, like on TV.

/** Width from wall to wall (lane plus both gutters). */
const WALL = LANE.half + LANE.gutter;
const PIN_H = 1.25;
/** The pin's outline: [height fraction, radius in feet]. */
const PIN_PROFILE: [number, number][] = [
  [0, 0.085], [0.08, 0.14], [0.2, 0.185], [0.32, 0.2], [0.44, 0.185], [0.56, 0.13], [0.66, 0.08],
  [0.74, 0.075], [0.82, 0.095], [0.9, 0.1], [0.96, 0.075], [1, 0.02],
];
/** Where the red neck stripes go (height fractions). */
const STRIPES = [0.62, 0.69];
/** The camera follows this far behind the ball (a long lens, like a TV camera)... */
const CAM_BEHIND = 10;
/** ...until it stops this far short of the head pin and lets the ball roll on into the pins. */
const CAM_LAST = LANE.headPin - 16;
/** Near the pins the camera rises by this much of its height, so the rows of pins separate. */
const CRANE = 1.3;
/** How long a falling pin takes to hit the deck, seconds. */
const TIP_SECS = 0.22;
/** Points closer to the camera than this aren't drawn. */
const NEAR = 0.4;

const smoothMin = (a: number, b: number, k: number) => -k * Math.log(Math.exp(-a / k) + Math.exp(-b / k));
/** Where the camera is while the ball is at y. It eases to a stop instead of stopping dead. */
const camFor = (ballY: number) => smoothMin(ballY - CAM_BEHIND, CAM_LAST, 2.5);
/** Behind the bowler, waiting for the next roll. */
const START_CAM = camFor(0);
/** On the pins: after the last roll. */
const PIN_CAM = camFor(LANE.end + 2);
/** The bowler stands just behind the foul line. */
const BOWLER_Y = -0.7;

interface Pt {
  x: number;
  y: number;
  /** Pixels per foot at this depth. */
  s: number;
  d: number;
}

/** How each pin in a replay falls: when (seconds into the replay) and which way (radians, 0 = down the lane). */
interface Fall {
  at: number;
  dir: number;
}

class LaneScene {
  private replayId = -1;
  private started = 0;
  private crashed = false;
  private falls: (Fall | null)[] = [];
  private crashAt = Infinity;
  private camY = START_CAM;
  private lastNow = 0;
  /** Where the bowler is drawn (ball x, feet), eased toward where the phone says. */
  private standX = 0;
  /** The arm swing shown (eased toward the phone's, which arrives ~15 times a second). */
  private armShown = 0;
  // The projection for the current cell size.
  private W = 0;
  private H = 0;
  private F = 0;
  private camZ = 3;
  private horizon = 0;

  private project(x: number, y: number, z: number): Pt | null {
    const d = y - this.camY;
    if (d < NEAR * 0.99) return null; // (clipping at exactly NEAR must still project)
    const s = this.F / d;
    return { x: this.W / 2 + x * s, y: this.horizon + (this.camZ - z) * s, s, d };
  }

  /**
   * Size the camera to the cell: while it's following, the lane fills most of the width where
   * the ball is, and the ball sits low in the picture.
   */
  private fit(w: number, h: number) {
    this.W = w;
    this.H = h;
    this.horizon = h * 0.1;
    // (In a very wide cell, e.g. one player on the whole TV, don't zoom in so far that the
    // bowler's head goes off the top: show more of the alley either side instead.)
    this.F = Math.min((w * 0.85 * CAM_BEHIND) / (LANE.half * 2), h * 3.2);
    this.camZ = Math.max(1.2, Math.min(8, ((h * 0.84 - this.horizon) * CAM_BEHIND) / this.F));
  }

  /** A flat rectangle on the deck (or at height z), cut off where it passes the camera. */
  private ground(ctx: CanvasRenderingContext2D, x0: number, x1: number, y0: number, y1: number, fill: string | CanvasGradient, z = 0) {
    const near = Math.max(y0, this.camY + NEAR);
    if (near >= y1) return;
    const a = this.project(x0, near, z)!;
    const b = this.project(x1, near, z)!;
    const c = this.project(x1, y1, z)!;
    const d = this.project(x0, y1, z)!;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  /** An upright wall along the lane at x, from y0 to y1, z0 to z1. */
  private sideWall(ctx: CanvasRenderingContext2D, x: number, y0: number, y1: number, z0: number, z1: number, fill: string) {
    const near = Math.max(y0, this.camY + NEAR);
    if (near >= y1) return;
    const pts = [this.project(x, near, z0)!, this.project(x, y1, z0)!, this.project(x, y1, z1)!, this.project(x, near, z1)!];
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  private line(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
    const ny = this.camY + NEAR;
    if (y0 < ny && y1 < ny) return;
    if (y0 < ny) {
      x0 += ((x1 - x0) * (ny - y0)) / (y1 - y0);
      y0 = ny;
    }
    const a = this.project(x0, y0, 0)!;
    const b = this.project(x1, y1, 0)!;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  /** A new replay: note when each pin goes down and which way it's knocked, for the tip-over. */
  private begin(r: NonNullable<LaneView['replay']>, now: number, lanes: number) {
    this.replayId = r.id;
    this.started = now;
    this.crashed = false;
    const d = r.data;
    const dt = 1000 * BOWL.frameDt;
    this.falls = d.ids.map((id, j) => {
      const f = d.pins.findIndex((frame) => frame[j]?.[2]);
      if (f < 0) return null;
      const p0 = d.pins[Math.max(0, f - 1)][j];
      const p1 = d.pins[Math.min(d.pins.length - 1, f + 3)][j];
      let dx = p1[0] - p0[0];
      let dy = p1[1] - p0[1];
      if (Math.hypot(dx, dy) < 0.02) {
        const end = d.pins.at(-1)![j];
        dx = end[0] - PIN_SPOTS[id][0];
        dy = end[1] - PIN_SPOTS[id][1];
      }
      const dir = Math.hypot(dx, dy) < 0.02 ? ((id * 2.39) % (Math.PI * 2)) - Math.PI : Math.atan2(dx, dy);
      return { at: f * dt, dir };
    });
    const firstDown = Math.min(...this.falls.map((f) => f?.at ?? Infinity));
    this.crashAt = firstDown;
    // The roll: a rumble that builds until the ball reaches the pins (or the end, in the gutter).
    const reach = d.ball.findIndex((b) => b[1] >= LANE.headPin);
    const rollSecs = (reach < 0 ? d.ball.length : reach) * BOWL.frameDt;
    rumble(rollSecs, 0.07 / Math.sqrt(lanes));
  }

  draw(ctx: CanvasRenderingContext2D, lane: LaneView, w: number, h: number, dpr: number, now: number, lanes: number, live: Map<string, BowlerLive>) {
    const dtSecs = this.lastNow ? Math.min(0.1, (now - this.lastNow) / 1000) : 0;
    this.lastNow = now;
    this.fit(w, h);
    const r = lane.replay;
    if (r && r.id !== this.replayId) {
      this.begin(r, now, lanes);
      live.delete(lane.who.id); // the throw says where they stood; wait for fresh live spots
      this.standX = r.data.ball[0][0];
    }
    // The bowler slides to wherever the phone is aiming (ball x for a stand of -1..1).
    const me = live.get(lane.who.id);
    const standTo = (me?.pos ?? lane.stand) * (LANE.half - LANE.ballR);
    if (!r) this.standX += (standTo - this.standX) * (1 - Math.exp(-dtSecs * 12));
    // The swing, while they grip the ball on their phone.
    // (Let go without a throw: the ball eases back down instead of jumping.)
    const gripping = !r && !!me?.grip;
    if (r) this.armShown = 0;
    else this.armShown += ((gripping ? (me?.arm ?? 0) : 0) - this.armShown) * (1 - Math.exp(-dtSecs * (gripping ? 18 : 10)));
    const swinging = !r && (gripping || Math.abs(this.armShown) > 1);

    // Where we are in the replay, blending between its 20-per-second frames.
    let ball: { x: number; y: number; rolled: number } | null = null;
    let pins: { x: number; y: number; id: number; fall: Fall | null }[] = [];
    let t = 0;
    let finished = false;
    if (r) {
      const d = r.data;
      t = now - this.started;
      const tf = Math.min(d.ball.length - 1, t / (1000 * BOWL.frameDt));
      const i = Math.floor(tf);
      const j = Math.min(d.ball.length - 1, i + 1);
      const k = tf - i;
      finished = tf >= d.ball.length - 1;
      const bx = mix(d.ball[i][0], d.ball[j][0], k);
      const by = mix(d.ball[i][1], d.ball[j][1], k);
      ball = { x: bx, y: by, rolled: by };
      pins = d.ids.map((id, n) => ({ x: mix(d.pins[i][n][0], d.pins[j][n][0], k), y: mix(d.pins[i][n][1], d.pins[j][n][1], k), id, fall: this.falls[n] }));
      this.camY = camFor(by);
      if (!this.crashed && t >= this.crashAt) {
        this.crashed = true;
        const down = this.falls.filter(Boolean).length;
        noise(0, 0.25 + down * 0.04, (0.08 + down * 0.02) / Math.sqrt(lanes), 'bandpass', 2200, 0.6);
        tone(900, 0.06, 'square', 0.05 / Math.sqrt(lanes));
        if (down > 3) for (let n = 0; n < Math.min(6, down - 2); n++) noise(0.05 + Math.random() * 0.5, 0.05, 0.03 / Math.sqrt(lanes), 'bandpass', 2400 + Math.random() * 2400, 3);
        if (down === 10) tone(1320, 0.5, 'triangle', 0.08, 0.15);
      }
    } else {
      // Between rolls: pull back to the bowler (or stay on the pins once they've finished).
      const to = lane.done ? PIN_CAM : START_CAM;
      // (About a second: the server waits RETURN_MS before the phone says ready.)
      const step = (to - this.camY) * (1 - Math.exp(-dtSecs * 5));
      this.camY += Math.max(-70 * dtSecs, Math.min(70 * dtSecs, step));
      pins = lane.standing.map((id) => ({ x: PIN_SPOTS[id][0], y: PIN_SPOTS[id][1], id, fall: null }));
    }

    // Crane up as the ball nears the pins (and shift the lens so the pins stay put on screen).
    // Keyed to the ball, so it happens once ball and pins are about the same distance away.
    // (Between rolls it follows the camera instead, so it comes back down on the way home.)
    const e = Math.min(1, Math.max(0, ball && r ? (ball.y - (LANE.headPin - 14)) / 14 : (this.camY - (PIN_CAM - 10)) / 10));
    const lift = this.camZ * CRANE * e * e * (3 - 2 * e);
    this.horizon -= (lift * this.F) / (LANE.headPin + 1.3 - this.camY);
    this.camZ += lift;

    // A strike shakes the picture for a moment.
    const strike = r?.label === 'STRIKE!' && t >= this.crashAt;
    const shake = strike ? Math.max(0, 1 - (t - this.crashAt) / 450) * 6 * dpr : 0;
    ctx.save();
    if (shake) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    this.scenery(ctx, dpr);

    // Pins and ball, far ones first.
    const things: { y: number; draw: () => void }[] = [];
    for (const p of pins) {
      if (p.y > LANE.end + 0.6 || Math.abs(p.x) > WALL) continue; // gone into the pit
      const a = p.fall ? Math.min(1, Math.max(0, (t - p.fall.at) / (TIP_SECS * 1000))) : 0;
      const tilt = (1 - (1 - a) * (1 - a)) * (Math.PI / 2); // ease out: falls fast, lands soft
      things.push({ y: p.y, draw: () => this.pin(ctx, p.x, p.y, tilt, p.fall?.dir ?? 0, dpr) });
    }
    if (ball && ball.y <= LANE.end + 0.4) {
      const b = ball;
      things.push({ y: b.y, draw: () => this.ball(ctx, b.x, b.y, b.rolled, lane.who.color, dpr) });
    }
    // The bowler: holding the ball while waiting (swinging it while they grip), empty-handed once it's rolling.
    if (!lane.done || r) {
      const holding = !r;
      const swing = swinging ? Math.max(-100, Math.min(110, this.armShown)) : null;
      things.push({ y: BOWLER_Y, draw: () => this.bowler(ctx, this.standX, holding, swing, lane.who.color, dpr, now) });
    }
    things.sort((a, b) => b.y - a.y).forEach((o) => o.draw());
    ctx.restore();

    // The big word (STRIKE! SPARE!) once the pins have settled.
    if (r?.label && finished) {
      const at = this.project(0, LANE.headPin + 1, 2.4);
      if (at) {
        ctx.save();
        const size = Math.min(w * 0.16, 54 * dpr);
        ctx.translate(at.x, Math.max(size, at.y));
        const pulse = 1 + 0.05 * Math.sin(now / 90);
        ctx.scale(pulse, pulse);
        drawLabel(ctx, r.label, 0, 0, size, '#ffd60a');
        ctx.restore();
      }
    }
  }

  /** The room, the lane, gutters, walls, pin deck and pit. */
  private scenery(ctx: CanvasRenderingContext2D, dpr: number) {
    const { W, H } = this;
    // The far wall above the pins.
    const sky = ctx.createLinearGradient(0, 0, 0, this.horizon * 2);
    sky.addColorStop(0, '#120a24');
    sky.addColorStop(1, '#2b1a45');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    const far = LANE.end + 1;
    // Floor beside the lane (the next lanes over are out of shot).
    this.ground(ctx, -WALL - 20, WALL + 20, -30, far, '#24160f');
    // Approach (behind the foul line) and the lane itself.
    this.ground(ctx, -LANE.half, LANE.half, -30, 0, '#e8c48e');
    const wood = ctx.createLinearGradient(0, H, 0, this.horizon);
    wood.addColorStop(0, '#f2c98a');
    wood.addColorStop(1, '#c98f4f');
    this.ground(ctx, -LANE.half, LANE.half, 0, LANE.headPin - 1.5, wood);
    this.ground(ctx, -LANE.half, LANE.half, LANE.headPin - 1.5, LANE.end, '#f5d7a4'); // pin deck
    // Gutters: a darker channel either side.
    for (const s of [-1, 1]) this.ground(ctx, s < 0 ? -WALL : LANE.half, s < 0 ? -LANE.half : WALL, 0, LANE.end, '#4a3527', -0.12);
    // Boards, arrows, foul line.
    ctx.strokeStyle = 'rgba(120, 72, 30, 0.22)';
    ctx.lineWidth = Math.max(1, dpr);
    for (let b = -LANE.half; b <= LANE.half + 0.001; b += LANE.half / 6) this.line(ctx, b, 0, b, LANE.end);
    ctx.fillStyle = 'rgba(140, 40, 20, 0.75)';
    for (const ax of [-1.2, -0.6, 0, 0.6, 1.2]) {
      const y = 15 + Math.abs(ax) * 1.2;
      const tip = this.project(ax, y + 1, 0);
      const l = this.project(ax - 0.12, y - 0.4, 0);
      const rr = this.project(ax + 0.12, y - 0.4, 0);
      if (!tip || !l || !rr) continue;
      ctx.beginPath();
      ctx.moveTo(tip.x, tip.y);
      ctx.lineTo(l.x, l.y);
      ctx.lineTo(rr.x, rr.y);
      ctx.fill();
    }
    ctx.strokeStyle = '#7a1c1c';
    ctx.lineWidth = Math.max(2, 3 * dpr);
    this.line(ctx, -WALL, 0, WALL, 0);
    // The pit behind the deck, the kickbacks either side of the deck, and the curtain above the pit.
    this.ground(ctx, -WALL, WALL, LANE.end, far + 2, '#0b0614');
    for (const s of [-1, 1]) this.sideWall(ctx, s * WALL, LANE.headPin - 1.5, far, -0.12, 1.6, '#3a2a4f');
    const c0 = this.project(-WALL - 0.4, far, 3.2);
    const c1 = this.project(WALL + 0.4, far, 0.95);
    if (c0 && c1) {
      ctx.fillStyle = '#1d1233';
      ctx.fillRect(c0.x, c0.y, c1.x - c0.x, c1.y - c0.y);
      ctx.fillStyle = '#e76f51';
      ctx.fillRect(c0.x, c1.y - (c1.y - c0.y) * 0.12, c1.x - c0.x, (c1.y - c0.y) * 0.12);
    }
  }

  /** A pin at (x, y), tipped `tilt` radians from upright toward `dir` (0 = down the lane). */
  private pin(ctx: CanvasRenderingContext2D, x: number, y: number, tilt: number, dir: number, dpr: number) {
    const ax = Math.sin(tilt) * Math.sin(dir);
    const ay = Math.sin(tilt) * Math.cos(dir);
    const az = Math.cos(tilt);
    const lift = 0.15 * Math.sin(tilt); // a fallen pin lies on its belly
    const z0 = Math.abs(x) > LANE.half ? -0.12 : 0;
    const base = this.project(x, y, z0);
    if (!base) return;
    // Shadow.
    ctx.beginPath();
    ctx.ellipse(base.x, base.y, 0.22 * base.s, 0.07 * base.s, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(40, 20, 10, 0.25)';
    ctx.fill();

    const centre = PIN_PROFILE.map(([hf]) => this.project(x + ax * hf * PIN_H, y + ay * hf * PIN_H, z0 + lift + az * hf * PIN_H));
    if (centre.some((p) => !p)) return;
    const pts = centre as Pt[];
    const left: [number, number][] = [];
    const right: [number, number][] = [];
    const edge = (i: number): [number, number, number, number] => {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      let tx = b.x - a.x;
      let ty = b.y - a.y;
      const len = Math.hypot(tx, ty);
      if (len < 0.001) [tx, ty] = [0, -1];
      else [tx, ty] = [tx / len, ty / len];
      const rad = PIN_PROFILE[i][1] * pts[i].s;
      return [pts[i].x - ty * rad, pts[i].y + tx * rad, pts[i].x + ty * rad, pts[i].y - tx * rad];
    };
    for (let i = 0; i < pts.length; i++) {
      const [lx, ly, rx, ry] = edge(i);
      left.push([lx, ly]);
      right.push([rx, ry]);
    }
    const outline = [...left, ...right.reverse()];
    ctx.beginPath();
    ctx.moveTo(outline[0][0], outline[0][1]);
    for (let i = 1; i < outline.length - 1; i++) {
      const mx = (outline[i][0] + outline[i + 1][0]) / 2;
      const my = (outline[i][1] + outline[i + 1][1]) / 2;
      ctx.quadraticCurveTo(outline[i][0], outline[i][1], mx, my);
    }
    ctx.closePath();
    ctx.fillStyle = '#fbfbfb';
    ctx.fill();
    ctx.lineWidth = Math.max(0.8 * dpr, 0.025 * base.s);
    ctx.strokeStyle = INK;
    ctx.stroke();
    // Red neck stripes.
    ctx.strokeStyle = '#e63946';
    ctx.lineWidth = Math.max(0.6 * dpr, 0.035 * base.s);
    for (const hf of STRIPES) {
      const i = PIN_PROFILE.findIndex(([f]) => f >= hf);
      const [lx, ly, rx, ry] = edge(i);
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(rx, ry);
      ctx.stroke();
    }
  }

  /**
   * The bowler: a chicken in the player's colour, seen from behind, standing at the foul line
   * with the ball held out at its right side (so the ball is where the throw will start, at x).
   * While the player grips the ball on their phone, `swing` is their arm angle (degrees,
   * + = back) and the ball swings with it: back toward the camera, then forward.
   * It fades as the camera gets close, so it never fills the screen when the camera passes it.
   */
  private bowler(ctx: CanvasRenderingContext2D, ballX: number, holding: boolean, swing: number | null, color: string, dpr: number, now: number) {
    const k = 0.72; // chicken size (it's drawn in "chicken feet" scaled by this)
    const bodyX = ballX - 0.8 * k;
    const feet = this.project(bodyX, BOWLER_Y, 0);
    if (!feet) return;
    const fade = Math.min(1, Math.max(0, (feet.d - 5.5) / 2.5));
    if (fade <= 0) return;
    const s = feet.s * k;
    const X = (fx: number) => feet.x + fx * s;
    const Y = (fy: number) => feet.y - fy * s; // fy = height above the deck
    const by = holding && swing === null ? Math.sin(now / 260) * 0.03 : 0; // a little bounce while waiting
    const line = Math.max(1.5 * dpr, 0.05 * s);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // Shadow and legs.
    ctx.beginPath();
    ctx.ellipse(feet.x, feet.y, 0.75 * s, 0.16 * s, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(40, 20, 10, 0.3)';
    ctx.fill();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = Math.max(2 * dpr, 0.09 * s);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(X(side * 0.22), Y(0.62));
      ctx.lineTo(X(side * 0.26), Y(0.02));
      ctx.moveTo(X(side * 0.26 - 0.14), Y(0));
      ctx.lineTo(X(side * 0.26 + 0.14), Y(0));
      ctx.stroke();
    }
    const blob = (cx: number, cy: number, rx: number, ry: number, rot: number, fill: string, shade = 0) => {
      ctx.beginPath();
      ctx.ellipse(X(cx), Y(cy), rx * s, ry * s, rot, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      if (shade) {
        ctx.fillStyle = `rgba(26, 11, 46, ${shade})`;
        ctx.fill();
      }
      ctx.lineWidth = line;
      ctx.strokeStyle = INK;
      ctx.stroke();
    };

    // The ball hangs from the right shoulder; swinging moves it toward us (back) or away (forward).
    const SHOULDER = [0.62, 1.3 + by];
    const ARM = 0.61; // shoulder to ball centre, chicken feet
    const th = ((swing ?? 0) * Math.PI) / 180;
    const ball = holding
      ? this.project(ballX, BOWLER_Y - ARM * k * Math.sin(th), (SHOULDER[1] - ARM * Math.cos(th)) * k)
      : null;
    const drawBall = () => {
      if (!ball) return;
      const rad = LANE.ballR * ball.s;
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, rad, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      const shine = ctx.createRadialGradient(ball.x - rad * 0.35, ball.y - rad * 0.4, rad * 0.05, ball.x, ball.y, rad);
      shine.addColorStop(0, 'rgba(255,255,255,0.55)');
      shine.addColorStop(0.45, 'rgba(255,255,255,0.05)');
      shine.addColorStop(1, 'rgba(0,0,0,0.3)');
      ctx.fillStyle = shine;
      ctx.fill();
      ctx.lineWidth = line;
      ctx.strokeStyle = INK;
      ctx.stroke();
    };
    const drawArm = () => {
      if (!ball) return blob(0.64, 1.5, 0.16, 0.36, 0.5, color, 0.12); // empty-handed: wing up
      // A wing from the shoulder to the ball.
      const sx = X(SHOULDER[0]);
      const sy = Y(SHOULDER[1]);
      const len = Math.hypot(ball.x - sx, ball.y - sy);
      ctx.beginPath();
      ctx.ellipse((sx + ball.x) / 2, (sy + ball.y) / 2, 0.17 * s, len / 2 + 0.08 * s, Math.atan2(ball.y - sy, ball.x - sx) - Math.PI / 2, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.fillStyle = 'rgba(26, 11, 46, 0.12)';
      ctx.fill();
      ctx.lineWidth = line;
      ctx.strokeStyle = INK;
      ctx.stroke();
    };
    // Swung back, the ball is nearer to us than the body; otherwise the body hides part of it.
    const ballInFront = (swing ?? 0) > 20;

    // Comb and head first: the body is between them and us.
    blob(-0.13, 2.22 + by, 0.09, 0.12, -0.3, '#ef4444');
    blob(0.0, 2.27 + by, 0.09, 0.14, 0, '#ef4444');
    blob(0.13, 2.22 + by, 0.09, 0.12, 0.3, '#ef4444');
    blob(0, 1.92 + by, 0.32, 0.31, 0, color);
    if (!ballInFront) drawBall();
    // Body, the left wing tucked in, and the tail feathers fanning up from the rump (facing us).
    blob(0, 1.15 + by, 0.66, 0.6, 0, color);
    blob(-0.6, 1.15 + by, 0.17, 0.34, 0.35, color, 0.12);
    if (!ballInFront) drawArm();
    for (const a of [-0.5, 0, 0.5]) blob(Math.sin(a) * 0.2, 1.05 + by + Math.cos(a) * 0.22, 0.11, 0.26, a, color, 0.22);
    if (ballInFront) {
      drawArm();
      drawBall();
    }
    ctx.restore();
  }

  /** The ball, in the bowler's colour, with finger holes that turn as it rolls. */
  private ball(ctx: CanvasRenderingContext2D, x: number, y: number, rolled: number, color: string, dpr: number) {
    const R = LANE.ballR;
    const inGutter = Math.abs(x) > LANE.half;
    const drop = y > LANE.end ? (y - LANE.end) * 2 : 0; // falling into the pit
    const z = R - (inGutter ? 0.18 : 0) - drop;
    const c = this.project(x, y, z);
    const g = this.project(x, y, inGutter ? -0.12 : 0);
    if (!c || !g) return;
    const rad = R * c.s;
    // Shadow.
    ctx.beginPath();
    ctx.ellipse(g.x, g.y, rad * 1.05, rad * 0.32, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(40, 20, 10, 0.3)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(c.x, c.y, rad, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    const shine = ctx.createRadialGradient(c.x - rad * 0.35, c.y - rad * 0.4, rad * 0.05, c.x, c.y, rad);
    shine.addColorStop(0, 'rgba(255,255,255,0.55)');
    shine.addColorStop(0.45, 'rgba(255,255,255,0.05)');
    shine.addColorStop(1, 'rgba(0,0,0,0.3)');
    ctx.fillStyle = shine;
    ctx.fill();
    ctx.lineWidth = Math.max(1.5 * dpr, 0.04 * c.s);
    ctx.strokeStyle = INK;
    ctx.stroke();
    // Finger holes: they come over the top and roll away from us as the ball goes down the lane.
    const turn = rolled / R;
    const face = Math.cos(turn);
    if (face > 0.05) {
      const oy = -Math.sin(turn) * rad * 0.6;
      ctx.fillStyle = 'rgba(26, 11, 46, 0.75)';
      for (const [hx, hy] of [[-0.22, 0], [0.22, 0], [0, 0.32]]) {
        ctx.beginPath();
        ctx.ellipse(c.x + hx * rad, c.y + oy + hy * rad * face, rad * 0.09, rad * 0.09 * face, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}
