// Bowling as a Barnyard Games event: everyone bowls 5 frames on their own lane at once.

import { cleanThrow, FRAMES, PIN_SPOTS, position, scoreFrames, simulateThrow, type Replay, type Throw } from './bowling.ts';
import type { EventHost, EventRunner } from './runner.ts';
import type { BowlInput, BowlingHost, BowlingLive, BowlingPhone, LaneView } from '../types.ts';

/** Longest the event can run, in case someone wanders off. */
const TIME_LIMIT = 4 * 60;
/** After the replay ends, how long the result stays up on the TV. */
const SETTLE_MS = 1300;
/** Then the TV camera pulls back to the bowler; the phone says "ready" once it's there. */
export const RETURN_MS = 1100;

const ALL_PINS = PIN_SPOTS.map((_, i) => i);

interface Lane {
  rolls: number[];
  standing: number[];
  busyUntil: number;
  /** The last throw's id and big word (STRIKE! ...), kept for the phone after the TV moves on. */
  throwId: number;
  label: string | null;
  /** Where the bowler is standing (-1..1, like Throw.pos), live from the phone. */
  stand: number;
  /** Gripping the ball, and the arm's swing angle (degrees, + = back), live from the phone. */
  grip: boolean;
  arm: number;
  /** The latest throw, while the TV is showing it. */
  replay: { id: number; data: Replay; label: string | null } | null;
  /**
   * What the TV scorecard and the phone show. It catches up with the real score once the TV
   * replay has knocked the pins over, so the phone never spoils the roll before it lands.
   */
  shown: { rolls: number[]; standing: number[]; label: string | null; revealId: number };
}

export class BowlingEvent implements EventRunner {
  private lanes = new Map<string, Lane>();
  private throwId = 0;
  private over = false;

  constructor(private host: EventHost) {
    for (const id of host.ids) this.lanes.set(id, { rolls: [], standing: [...ALL_PINS], busyUntil: 0, throwId: 0, label: null, stand: 0, grip: false, arm: 0, replay: null, shown: { rolls: [], standing: [...ALL_PINS], label: null, revealId: 0 } });
  }

  start() {
    this.host.ctx.setTimer(TIME_LIMIT, () => this.finish());
  }

  onAction(id: string, raw: unknown) {
    const a = raw as { type?: string } & Record<string, unknown>;
    const lane = this.lanes.get(id);
    if (this.over || !lane || a?.type !== 'throw') return;
    const now = Date.now();
    if (now < lane.busyUntil || position(lane.rolls).done) return;

    const th = cleanThrow(a as Partial<Throw>);
    lane.stand = th.pos;
    lane.grip = false;
    lane.arm = 0;
    const result = simulateThrow(th, lane.standing);
    const count = result.knocked.length;
    const before = lane.standing.length;
    lane.rolls.push(count);
    const pos = position(lane.rolls);
    const label = result.gutter ? 'Gutter ball!' : count === 10 && before === 10 ? 'STRIKE!' : count === before ? 'SPARE!' : count === 0 ? 'Missed!' : null;
    lane.standing = pos.freshRack ? [...ALL_PINS] : lane.standing.filter((p) => !result.knocked.includes(p));
    const resultMs = result.replay.secs * 1000 + SETTLE_MS;
    const num = ++this.throwId;
    lane.busyUntil = now + resultMs + RETURN_MS;
    lane.throwId = num;
    lane.label = label;
    lane.replay = { id: num, data: result.replay, label };

    // The pins have fallen on the TV: now the scorecard and the phone can show it.
    this.host.later(result.replay.secs * 1000, () => {
      if (lane.throwId !== num) return;
      this.reveal(lane);
      if (label === 'STRIKE!') this.host.ctx.cue('reveal');
    });
    // Result shown: the TV drops the replay and pulls back to the bowler...
    this.host.later(resultMs, () => {
      if (lane.replay?.id === num) lane.replay = null;
    });
    // ...and once it's there, the phone can roll again (or everyone might be finished).
    this.host.later(resultMs + RETURN_MS, () => {
      if ([...this.lanes.values()].every((l) => position(l.rolls).done && Date.now() >= l.busyUntil)) this.finish();
    });
  }

  /** The phone moved or swung the bowler: pass every lane's bowler straight to the TV. */
  onInput(id: string, raw: unknown) {
    const lane = this.lanes.get(id);
    const a = (raw ?? {}) as Partial<Record<keyof BowlInput, unknown>>;
    const pos = Number(a.pos);
    if (this.over || !lane || !Number.isFinite(pos) || Date.now() < lane.busyUntil) return;
    const arm = Number(a.arm);
    lane.stand = Math.max(-1, Math.min(1, pos));
    lane.grip = a.grip === true;
    lane.arm = lane.grip && Number.isFinite(arm) ? Math.max(-150, Math.min(150, arm)) : 0;
    this.host.ctx.stream({
      lanes: Object.fromEntries([...this.lanes].map(([pid, l]) => [pid, { pos: l.stand, grip: l.grip, arm: l.arm }])),
    } satisfies BowlingLive);
  }

  private reveal(lane: Lane) {
    lane.shown = { rolls: [...lane.rolls], standing: [...lane.standing], label: lane.label, revealId: lane.throwId };
  }

  finish() {
    if (this.over) return;
    this.over = true;
    for (const lane of this.lanes.values()) this.reveal(lane);
    this.host.ctx.clearTimer();
    const total = (l: Lane) => scoreFrames(l.rolls).filter((v): v is number => v !== null).at(-1) ?? 0;
    const ranking = [...this.lanes].sort((a, b) => total(b[1]) - total(a[1]));
    this.host.done(ranking.map(([id, l]) => ({ id, label: `${total(l)} pins` })));
  }

  hostView(): BowlingHost {
    return {
      lanes: [...this.lanes].map(
        ([id, l]): LaneView => ({
          who: this.host.who(id),
          rolls: l.shown.rolls,
          frames: scoreFrames(l.shown.rolls),
          standing: l.shown.standing,
          stand: l.stand,
          // Only sent (it's biggish) while it's being shown.
          replay: l.replay,
          done: position(l.shown.rolls).done,
        }),
      ),
    };
  }

  playerView(id: string): BowlingPhone {
    const l = this.lanes.get(id)!;
    const shown = l.shown;
    const totals = scoreFrames(shown.rolls).filter((v): v is number => v !== null);
    const total = totals.at(-1) ?? 0;
    const pos = position(l.rolls);
    if (pos.done && Date.now() >= l.busyUntil) return { screen: 'bowlDone', total };
    // Frame/roll shown are the ones the pins on screen belong to (the next roll once revealed).
    const at = position(shown.rolls);
    const revealed = shown.revealId === l.throwId;
    return {
      screen: 'bowl',
      frame: Math.min(at.frame, FRAMES - 1),
      roll: at.roll,
      standing: shown.standing,
      busy: Date.now() < l.busyUntil,
      total,
      label: revealed ? shown.label : null,
      last: revealed && l.throwId ? (shown.rolls.at(-1) ?? null) : null,
      throwId: l.throwId,
      revealId: shown.revealId,
    };
  }
}
