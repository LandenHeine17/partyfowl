// Home run derby as a Barnyard Games event: everyone gets their own pitches at the same time.
// Timing is judged on the phone against the server clock (so lag doesn't matter); the server
// turns that into a hit with derby.ts. Most total distance (fair balls) wins.

import { DERBY, derbyTotal, planPitch, swingResult, type Hit, type Pitch } from './derby.ts';
import type { EventHost, EventRunner } from './runner.ts';
import type { DerbyHost, DerbyPhone, DerbyPoseLive } from '../types.ts';

/** Safety net, in case someone wanders off mid-event. */
const TIME_LIMIT = 4 * 60;
/** Swings are accepted this long either side of the pitch (anything else is the phone being odd)... */
const EARLY_OK = 400;
const LATE_OK = 900;
/** ...and a pitch nobody swung at is called a strike right after that. */
const TAKEN_MS = LATE_OK + 50;

interface Lane {
  thrown: number;
  pitch: Pitch | null;
  swung: boolean;
  last: Hit | null;
  hits: Hit[];
  /** Live bat pose from the phone, 0..1 (animation only). */
  pose: number;
}

export class DerbyEvent implements EventRunner {
  private lanes = new Map<string, Lane>();
  private nextId = 0;
  private over = false;
  private ending = false;
  private lastPose = 0;
  private poseTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private host: EventHost) {
    for (const id of host.ids) this.lanes.set(id, { thrown: 0, pitch: null, swung: false, last: null, hits: [], pose: 0 });
  }

  start() {
    this.host.ctx.setTimer(TIME_LIMIT, () => this.finish());
    // Stagger the first pitches a little so the TV isn't perfectly in sync.
    [...this.lanes.keys()].forEach((id, i) => this.host.later(1500 + i * 250, () => this.throwPitch(id)));
  }

  private throwPitch(id: string) {
    const lane = this.lanes.get(id);
    if (this.over || !lane) return;
    if (lane.thrown >= DERBY.pitches) return this.checkDone();
    const pitch = planPitch(++this.nextId, lane.thrown, Date.now());
    lane.thrown++;
    lane.pitch = pitch;
    lane.swung = false;
    lane.last = null;
    // Didn't swing: strike.
    this.host.later(pitch.arriveAt + TAKEN_MS - Date.now(), () => {
      if (lane.pitch?.id !== pitch.id || lane.swung) return;
      this.record(id, lane, { pitchId: pitch.id, result: 'whiff', distance: 0, angle: 0, at: pitch.arriveAt });
    });
  }

  private record(id: string, lane: Lane, hit: Hit) {
    lane.swung = true;
    lane.last = hit;
    lane.hits.push(hit);
    if (hit.result === 'homer') this.host.ctx.cue('sweep');
    // Watch it fly, then the next pitch.
    const wait = Math.max(0, hit.at - Date.now()) + (hit.result === 'whiff' ? 1100 : DERBY.flightMs + 500);
    this.host.later(wait, () => this.throwPitch(id));
  }

  onAction(id: string, raw: unknown) {
    const a = raw as { type?: string; pitchId?: unknown; error?: unknown; speed?: unknown };
    const lane = this.lanes.get(id);
    if (this.over || this.host.practicing() || !lane || a?.type !== 'swing' || !lane.pitch || lane.swung || a.pitchId !== lane.pitch.id) return;
    const now = Date.now();
    if (now < lane.pitch.releaseAt - EARLY_OK || now > lane.pitch.arriveAt + LATE_OK) return;
    const error = Math.max(-1000, Math.min(1000, Number(a.error) || 0));
    this.record(id, lane, swingResult(lane.pitch, error, Number(a.speed) || 0));
  }

  /** The phone's bat moved: show it on every batter at once (works in practice too; never scores). */
  onInput(id: string, raw: unknown) {
    const lane = this.lanes.get(id);
    const swing = Number((raw as { swing?: unknown } | null)?.swing);
    if (this.over || !lane || !Number.isFinite(swing)) return;
    lane.pose = Math.max(0, Math.min(1, swing));
    this.streamPoses();
  }

  /** Every phone sends ~18 a second; the TV needs all batters ~15 times a second, not 18 x players. */
  private streamPoses() {
    const now = Date.now();
    if (now - this.lastPose < 66) {
      this.poseTimer ??= setTimeout(() => {
        this.poseTimer = null;
        if (!this.over) this.streamPoses();
      }, 70);
      return;
    }
    this.lastPose = now;
    this.host.ctx.stream({ derbyPose: Object.fromEntries([...this.lanes].map(([pid, l]) => [pid, l.pose])) } satisfies DerbyPoseLive);
  }

  dispose() {
    if (this.poseTimer) clearTimeout(this.poseTimer);
    this.poseTimer = null;
  }

  /** Everyone has had all their pitches: let the last ones land, then results. */
  private checkDone() {
    if (this.ending || ![...this.lanes.values()].every((l) => l.thrown >= DERBY.pitches && l.swung)) return;
    this.ending = true;
    this.host.later(1500, () => this.finish());
  }

  finish() {
    if (this.over) return;
    this.over = true;
    this.host.ctx.clearTimer();
    const ranking = [...this.lanes].sort((a, b) => derbyTotal(b[1].hits) - derbyTotal(a[1].hits));
    this.host.done(ranking.map(([id, l]) => ({ id, label: `${derbyTotal(l.hits)} ft` })));
  }

  hostView(): DerbyHost {
    return {
      lanes: [...this.lanes].map(([id, l]) => ({
        who: this.host.who(id),
        pitch: l.pitch,
        last: l.last,
        n: l.thrown,
        of: DERBY.pitches,
        homers: l.hits.filter((h) => h.result === 'homer').length,
        total: derbyTotal(l.hits),
        done: l.thrown >= DERBY.pitches && l.swung,
      })),
    };
  }

  playerView(id: string): DerbyPhone {
    const l = this.lanes.get(id)!;
    const total = derbyTotal(l.hits);
    if (this.over || (l.thrown >= DERBY.pitches && l.swung && !l.last)) return { screen: 'derbyDone', total };
    return { screen: 'derby', pitch: l.pitch, swung: l.swung, last: l.last, n: l.thrown, of: DERBY.pitches, total };
  }
}
