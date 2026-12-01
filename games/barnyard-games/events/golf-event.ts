// Mini golf as a Barnyard Games event: everyone putts on the same hole at the same time.
// Six holes; fewest total strokes wins. The physics lives in golf.ts, the holes in golf-holes.ts.

import { anyMoving, GOLF, makeCourse, putt, step, type Course } from './golf.ts';
import { HOLES } from './golf-holes.ts';
import type { EventHost, EventRunner } from './runner.ts';
import type { GolfHost, GolfInput, GolferPose, GolfLive, GolfPhone, GolfPoseLive } from '../types.ts';

/** Clock per hole, seconds: anyone still putting when it runs out scores the maximum. */
const HOLE_SECS = 90;
/** The scorecard stays up this long between holes. */
const BETWEEN_MS = 4500;
const TICK_MS = 1000 / 60;
const STREAM_MS = 50;
/** Score for a hole you didn't finish. */
const NOT_HOLED = GOLF.maxStrokes + 1;
/** Phones may send this many degrees of putter swing either way. */
const MAX_ARM = 150;
const POSE_STATES: GolferPose['state'][] = ['notUpright', 'ready', 'swinging', 'touch'];

export class GolfEvent implements EventRunner {
  private hole = -1;
  private course: Course;
  private cards = new Map<string, number[]>();
  private aims = new Map<string, number>();
  private aimKeys = new Map<string, number>();
  private between = false;
  private over = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastStream = 0;
  private dirty = true;
  /** Each golfer's live phone pose (for the chicken drawn at their ball). */
  private poses = new Map<string, GolferPose>();
  private poseDirty = false;
  private lastPose = 0;
  private practiceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private host: EventHost) {
    for (const id of host.ids) this.cards.set(id, []);
    this.course = makeCourse(HOLES[0], host.ids);
  }

  start() {
    this.nextHole();
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  dispose() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.practiceTimer) clearTimeout(this.practiceTimer);
    this.practiceTimer = null;
  }

  private nextHole() {
    this.hole++;
    if (this.hole >= HOLES.length) return this.finish();
    this.course = makeCourse(HOLES[this.hole], this.host.ids);
    for (const b of this.course.balls) this.aimAtCup(b.id);
    this.between = false;
    this.dirty = true;
    this.poses.clear();
    this.poseDirty = true;
    this.host.ctx.setTimer(HOLE_SECS, () => this.endHole());
    this.host.ctx.update();
  }

  /** Point this player's aim at the cup (each time their ball stops). */
  private aimAtCup(id: string) {
    const b = this.course.balls.find((x) => x.id === id);
    if (!b) return;
    const [cx, cy] = this.course.hole.cup;
    this.aims.set(id, Math.atan2(cy - b.y, cx - b.x));
    this.aimKeys.set(id, (this.aimKeys.get(id) ?? 0) + 1);
  }

  private tick() {
    try {
      this.step();
    } catch (err) {
      // Never let a bad frame take the server down: end the event with the scores so far.
      console.error('[golf] tick failed:', err);
      this.finish();
    }
  }

  /** Done with this hole: holed, out of strokes, or gone (left the game). */
  private finished = (id: string, state: string) => state === 'holed' || state === 'out' || this.host.ctx.isGone(id);

  private step() {
    if (this.over || this.between) return;
    const now = Date.now();
    if (this.poseDirty && now - this.lastPose >= STREAM_MS) this.streamPoses(now);
    const moving = anyMoving(this.course);
    if (moving || this.course.hole.windmill) {
      const ev = step(this.course, TICK_MS / 1000);
      for (const id of ev.stopped) this.aimAtCup(id);
      for (const id of ev.holed) {
        const b = this.course.balls.find((x) => x.id === id)!;
        this.host.ctx.cue(b.strokes === 1 ? 'sweep' : 'truth');
        if (b.strokes === 1) {
          this.host.ctx.line('holeInOne', { name: this.host.who(id).name });
          this.host.later(3500, () => this.host.ctx.say(null)); // don't leave the bubble over the course
        }
      }
      if (ev.holed.length || ev.stopped.length || ev.out.length || ev.splashed.length) this.host.ctx.update();
      this.dirty ||= moving || !!this.course.hole.windmill;
    }
    if (!anyMoving(this.course) && this.course.balls.every((b) => this.finished(b.id, b.state))) return this.endHole();
    if (this.dirty && now - this.lastStream >= STREAM_MS) {
      this.lastStream = now;
      this.dirty = false;
      this.stream();
    }
  }

  private stream() {
    this.host.ctx.stream({
      golf: {
        hole: this.hole,
        balls: this.course.balls.map((b) => ({
          id: b.id,
          x: Math.round(b.x * 100) / 100,
          y: Math.round(b.y * 100) / 100,
          s: b.state,
          splashes: b.splashes,
          aim: b.state === 'still' ? (this.aims.get(b.id) ?? null) : null,
        })),
        windmill: Math.round(this.course.windmill * 1000) / 1000,
      },
    } satisfies GolfLive);
  }

  /** Everyone's done (or the clock ran out): write the scores down, show the card, then the next hole. */
  private endHole() {
    if (this.between || this.over) return;
    this.between = true;
    this.host.ctx.clearTimer();
    for (const b of this.course.balls) this.cards.get(b.id)?.push(b.state === 'holed' ? b.strokes : NOT_HOLED);
    this.stream();
    this.host.ctx.update();
    this.host.later(BETWEEN_MS, () => this.nextHole());
  }

  onAction(id: string, raw: unknown) {
    const a = raw as { type?: string; aim?: unknown; power?: unknown };
    if (this.over || this.between || a?.type !== 'putt' || typeof a.aim !== 'number' || typeof a.power !== 'number') return;
    const { aim, power } = a;
    if (!Number.isFinite(aim) || !Number.isFinite(power)) return;
    if (putt(this.course, id, aim, power)) {
      this.aims.set(id, aim);
      this.dirty = true;
    }
  }

  private streamPoses(now = Date.now()) {
    this.lastPose = now;
    this.poseDirty = false;
    this.host.ctx.stream({ golfPose: Object.fromEntries(this.poses) } satisfies GolfPoseLive);
  }

  /** Lining up: show the aim and the golfer's swing on the TV. (In the how-to, only the golfers move.) */
  onInput(id: string, raw: unknown) {
    const d = (raw ?? {}) as Partial<GolfInput>;
    const b = this.course.balls.find((x) => x.id === id);
    if (this.over || this.between || !b) return;
    const practice = this.host.practicing();
    if (!practice && b.state !== 'still') return;
    const aim = Number(d.aim);
    const arm = Number(d.arm);
    const state = POSE_STATES.find((s) => s === d.state) ?? 'touch';
    if (!practice && Number.isFinite(aim)) {
      this.aims.set(id, aim);
      this.dirty = true;
    }
    // Keep the pose even without an aim (the arm is what the TV chicken mirrors).
    const pose: GolferPose = { state, arm: Number.isFinite(arm) ? Math.max(-MAX_ARM, Math.min(MAX_ARM, Math.round(arm))) : 0 };
    const was = this.poses.get(id);
    if (was && was.state === pose.state && was.arm === pose.arm) return;
    this.poses.set(id, pose);
    this.poseDirty = true;
    if (practice) this.streamPractice();
  }

  /** The how-to: the clock isn't running, so stream from here (at most ~15 a second) with the balls at their spots. */
  private streamPractice() {
    const now = Date.now();
    if (now - this.lastPose < 66) {
      // Too soon: send the latest a moment later so the final pose isn't lost.
      this.practiceTimer ??= setTimeout(() => {
        this.practiceTimer = null;
        if (this.poseDirty && this.host.practicing()) this.streamPractice();
      }, 70);
      return;
    }
    this.lastPose = now;
    this.poseDirty = false;
    this.host.ctx.stream({
      golf: {
        hole: 0,
        balls: this.course.balls.map((b) => ({ id: b.id, x: b.x, y: b.y, s: 'still' as const, splashes: 0, aim: null })),
        windmill: 0,
      },
      golfPose: Object.fromEntries(this.poses),
    } satisfies GolfLive & GolfPoseLive);
  }

  finish() {
    if (this.over) return;
    this.over = true;
    this.dispose();
    this.host.ctx.clearTimer();
    // Skipped part-way: unfinished holes count as the maximum.
    const total = (id: string) => {
      const card = this.cards.get(id) ?? [];
      return card.reduce((s, n) => s + n, 0) + (HOLES.length - card.length) * NOT_HOLED;
    };
    const ranking = [...this.host.ids].sort((a, b) => total(a) - total(b));
    this.host.done(ranking.map((id) => ({ id, label: `${total(id)} strokes` })));
  }

  hostView(): GolfHost {
    return {
      hole: Math.max(0, Math.min(HOLES.length - 1, this.hole)),
      holes: HOLES.length,
      between: this.between,
      players: this.host.ids.map((id) => {
        const b = this.course.balls.find((x) => x.id === id);
        const card = this.cards.get(id) ?? [];
        return {
          who: this.host.who(id),
          state: b?.state ?? 'out',
          strokes: b?.strokes ?? 0,
          card,
          total: card.reduce((s, n) => s + n, 0),
        };
      }),
    };
  }

  playerView(id: string): GolfPhone {
    const b = this.course.balls.find((x) => x.id === id);
    const hole = HOLES[Math.max(0, Math.min(HOLES.length - 1, this.hole))];
    const total = (this.cards.get(id) ?? []).reduce((s, n) => s + n, 0);
    if (this.over) return { screen: 'golfDone', total };
    return {
      screen: 'golf',
      hole: Math.max(0, this.hole),
      holes: HOLES.length,
      par: hole.par,
      name: hole.name,
      strokes: b?.strokes ?? 0,
      maxStrokes: GOLF.maxStrokes,
      total,
      state: b?.state ?? 'out',
      between: this.between,
      // Straight at the cup from where the ball is (the phone's "aim at the hole").
      aim: b ? Math.atan2(hole.cup[1] - b.y, hole.cup[0] - b.x) : 0,
      aimKey: (this.aimKeys.get(id) ?? 0) + this.hole * 1000,
    };
  }
}
