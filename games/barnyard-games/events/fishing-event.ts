// Fishing as a Barnyard Games event: everyone fishes the same pond from the bank, at once.
// Five minutes; heaviest total catch wins. The rules live in fishing.ts.

import { cast, hook, newLine, POND, stepLine, totalWeight, type Line } from './fishing.ts';
import type { EventHost, EventRunner } from './runner.ts';
import type { AnglerPose, FishingHost, FishingLive, FishingMeLive, FishingPhone, FishPoseLive } from '../types.ts';

const TIME_LIMIT = 5 * 60;
/** After time's up, a fight still going gets this long to finish. */
const OVERTIME_MS = 10_000;
const TICK_MS = 50;
const STREAM_EVERY = 2; // ticks (so ~10 a second)
/** Reeling stops counting if the phone goes quiet this long. */
const REEL_STALE_MS = 400;
/** Rod poses go to the TV at most this often (~15 a second). */
const POSE_EVERY_MS = 66;
const NO_POSE: AnglerPose = { grip: false, arm: 0, reel: 0, cast: 0, yank: 0 };
const clampNum = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt;
};

export class FishingEvent implements EventRunner {
  private lines = new Map<string, Line>();
  private reel = new Map<string, { rate: number; at: number }>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private poses = new Map<string, AnglerPose>();
  private poseSentAt = 0;
  private poseTimer: ReturnType<typeof setTimeout> | null = null;
  private ticks = 0;
  private closingAt: number | null = null;
  private over = false;

  constructor(private host: EventHost) {
    const n = host.ids.length;
    host.ids.forEach((id, i) => this.lines.set(id, newLine(((i + 0.5) * POND.w) / n)));
  }

  start() {
    this.host.ctx.setTimer(TIME_LIMIT, () => this.closeUp());
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  dispose() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.poseTimer) clearTimeout(this.poseTimer);
    this.poseTimer = null;
  }

  /** Time's up: no more casting; fights on the line get a little overtime. */
  private closeUp() {
    if (this.closingAt !== null) return;
    this.closingAt = Date.now();
    this.host.ctx.update();
  }

  private tick() {
    try {
      this.step();
    } catch (err) {
      console.error('[fishing] tick failed:', err);
      this.finish();
    }
  }

  private step() {
    if (this.over) return;
    const now = Date.now();
    let changed = false;
    for (const [id, l] of this.lines) {
      const r = this.reel.get(id);
      const rate = r && now - r.at < REEL_STALE_MS ? r.rate : 0;
      const before = l.stage;
      if (stepLine(l, TICK_MS / 1000, rate)) {
        changed = true;
        if (before === 'fight' && l.result?.kind === 'caught') {
          this.host.ctx.cue('truth');
          if (l.result.weight >= 8) {
            this.host.ctx.line('bigFish', { name: this.host.who(id).name, fish: l.result.name, weight: l.result.weight });
            this.host.later(3500, () => this.host.ctx.say(null)); // keep the pond clear
          }
        }
        if (before === 'fight' && l.result?.kind === 'snapped') this.host.ctx.cue('lie');
      }
    }
    if (changed) this.host.ctx.update();
    if (++this.ticks % STREAM_EVERY === 0) this.stream();
    // Time's up and nobody's still fighting (or overtime is over): done.
    if (this.closingAt !== null && ([...this.lines.values()].every((l) => l.stage !== 'fight') || now - this.closingAt > OVERTIME_MS)) this.finish();
  }

  private stream() {
    const r2 = (v: number) => Math.round(v * 100) / 100;
    this.host.ctx.stream(
      {
        fishing: {
          lines: [...this.lines].map(([id, l]) => ({
            id,
            spot: l.spot,
            stage: l.stage,
            out: r2(l.out),
            tension: r2(l.tension),
            running: !!l.fish?.running,
            result: l.result,
          })),
        },
      } satisfies FishingLive,
      (pid) => {
        const l = this.lines.get(pid);
        return l ? ({ fishMe: { tension: r2(l.tension), running: !!l.fish?.running, out: r2(l.out) } } satisfies FishingMeLive) : null;
      },
    );
  }

  onAction(id: string, raw: unknown) {
    const a = raw as { type?: string; power?: unknown };
    const l = this.lines.get(id);
    if (this.over || !l) return;
    if (a?.type === 'cast' && this.closingAt === null && typeof a.power === 'number' && Number.isFinite(a.power)) cast(l, a.power);
    else if (a?.type === 'hook') hook(l);
  }

  onInput(id: string, raw: unknown) {
    if (this.over || !this.lines.has(id)) return;
    const d = (raw ?? {}) as Record<string, unknown>;
    const prev = this.poses.get(id) ?? NO_POSE;
    const reel = clampNum(d.reel, 0, 10, 0);
    // Practice only shows the pose on the TV: nothing goes into the line.
    if (!this.host.practicing() && Number.isFinite(Number(d.reel))) this.reel.set(id, { rate: Math.min(4, reel), at: Date.now() });
    // cast/yank are counters the phone bumps; keep them as whole numbers so the TV can compare.
    const count = (v: unknown, old: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1e9, Math.floor(v))) : old);
    const grip = d.grip === true;
    this.poses.set(id, { grip, arm: grip ? clampNum(d.arm, -150, 150, 0) : 0, reel, cast: count(d.cast, prev.cast), yank: count(d.yank, prev.yank) });
    this.streamPose();
  }

  /** Throttled, with a trailing send so the last pose (and a cast/yank bump) is never lost. */
  private streamPose() {
    if (this.poseTimer) return;
    const wait = POSE_EVERY_MS - (Date.now() - this.poseSentAt);
    const send = () => {
      this.poseTimer = null;
      this.poseSentAt = Date.now();
      this.host.ctx.stream({ fishPose: Object.fromEntries(this.poses) } satisfies FishPoseLive);
    };
    if (wait <= 0) send();
    else this.poseTimer = setTimeout(send, wait);
  }

  finish() {
    if (this.over) return;
    this.over = true;
    this.dispose();
    this.host.ctx.clearTimer();
    const ranking = [...this.lines].sort((a, b) => totalWeight(b[1]) - totalWeight(a[1]));
    this.host.done(ranking.map(([id, l]) => ({ id, label: `${totalWeight(l).toFixed(1)} lb` })));
  }

  hostView(): FishingHost {
    return {
      closing: this.closingAt !== null,
      lanes: [...this.lines].map(([id, l]) => ({
        who: this.host.who(id),
        spot: l.spot,
        total: totalWeight(l),
        count: l.catches.length,
        best: l.catches.reduce<{ name: string; weight: number } | null>((b, c) => (!b || c.weight > b.weight ? c : b), null),
      })),
    };
  }

  playerView(id: string): FishingPhone {
    const l = this.lines.get(id)!;
    const total = totalWeight(l);
    if (this.over || (this.closingAt !== null && l.stage !== 'fight')) return { screen: 'fishDone', total };
    return { screen: 'fish', stage: l.stage, result: l.result, total, count: l.catches.length, closing: this.closingAt !== null };
  }
}

