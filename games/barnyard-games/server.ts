// BARNYARD GAMES: sports you play by swinging your phone (or swiping, without motion sensors).
//   The VIP picks all four events or just one. Everyone plays each event at the same time,
//   and placements in each event add up to the final podium.
//
// Each event lives in events/ and implements EventRunner; this file runs the order of play.

import type { GameContext, GameDefinition } from '../../server/sdk/types.ts';
import { BaseGame } from '../../server/sdk/base.ts';
import { BowlingEvent } from './events/bowling-event.ts';
import { GolfEvent } from './events/golf-event.ts';
import { DerbyEvent } from './events/derby-event.ts';
import { FishingEvent } from './events/fishing-event.ts';
import type { EventHost, EventRunner } from './events/runner.ts';
import { lines } from './lines.ts';
import { EVENT_INFO, EVENT_ORDER, type EventId, type EventResult, type HostView, type Phase, type PlayerView } from './types.ts';

const PLACE_POINTS = [1000, 700, 500, 350, 250, 150, 100, 50];
const T = { pick: 25, howto: 14, results: 9 };

const READY = EVENT_ORDER.filter((e) => EVENT_INFO[e].ready);

class BarnyardGames extends BaseGame {
  private phase: Phase = 'intro';
  private events: EventId[] = [];
  private index = -1;
  private runner: EventRunner | null = null;
  private results: EventResult[] = [];
  private timeouts = new Set<NodeJS.Timeout>();
  private pending: (() => void) | null = null;
  private ids: string[] = [];

  constructor(ctx: GameContext) {
    super(ctx);
  }

  dispose() {
    for (const t of this.timeouts) clearTimeout(t);
    this.timeouts.clear();
    this.runner?.dispose?.();
  }

  private wait(seconds: number, fn: () => void) {
    this.pending = fn;
    this.ctx.setTimer(seconds, () => {
      this.pending = null;
      fn();
    });
  }

  start() {
    this.ctx.cue('start');
    this.ctx.music('party');
    this.ctx.line('intro');
    // The VIP picks; if they don't, play everything that's ready.
    this.wait(T.pick, () => this.pick('all'));
  }

  private pick(choice: 'all' | EventId) {
    if (this.phase !== 'intro') return;
    this.events = choice === 'all' ? [...READY] : READY.includes(choice) ? [choice] : [...READY];
    this.ctx.clearTimer();
    this.nextEvent();
  }

  private nextEvent() {
    this.index++;
    if (this.index >= this.events.length) return this.finish();
    this.markRound();
    this.ids = this.active().filter((id) => !this.ctx.isGone(id));
    if (!this.ids.length) return this.finish();
    const event = this.events[this.index];
    this.runner = this.makeEvent(event);
    this.phase = 'howto';
    this.ctx.music('tense');
    this.ctx.line(event);
    this.wait(T.howto, () => {
      this.phase = 'play';
      this.ctx.cue('timesup');
      this.ctx.music('party');
      this.ctx.line('go');
      this.runner!.start();
      // Clear the speech bubble off the play area once it's been said.
      const t = setTimeout(() => {
        this.timeouts.delete(t);
        if (this.phase === 'play') this.ctx.say(null);
      }, 2500);
      this.timeouts.add(t);
    });
  }

  private makeEvent(event: EventId): EventRunner {
    const me = this;
    let alive = true;
    const host: EventHost = {
      ctx: this.ctx,
      ids: this.ids,
      who: (id) => this.who(id),
      practicing: () => this.phase === 'howto',
      later: (ms, fn) => {
        const t = setTimeout(() => {
          this.timeouts.delete(t);
          if (!alive) return;
          try {
            fn();
          } catch (err) {
            console.error(`[barnyard] ${event} timer failed:`, err);
          }
          this.ctx.update();
        }, ms);
        this.timeouts.add(t);
      },
      done: (ranking) => {
        if (!alive) return;
        alive = false;
        me.eventDone(ranking);
      },
    };
    switch (event) {
      case 'golf':
        return new GolfEvent(host);
      case 'derby':
        return new DerbyEvent(host);
      case 'fishing':
        return new FishingEvent(host);
      case 'bowling':
      default:
        return new BowlingEvent(host);
    }
  }

  private eventDone(ranking: { id: string; label: string }[]) {
    this.runner?.dispose?.();
    // Placement points; equal labels share a place.
    this.results = [];
    let place = 0;
    ranking.forEach((r, i) => {
      if (i > 0 && r.label !== ranking[i - 1].label) place = i;
      const pts = PLACE_POINTS[place] ?? 0;
      this.add(r.id, pts);
      this.results.push({ who: this.who(r.id), label: r.label, points: pts });
    });
    this.phase = 'results';
    this.ctx.cue('winner');
    this.ctx.line('eventWin', { name: this.results[0]?.who.name ?? '', event: EVENT_INFO[this.events[this.index]].name });
    this.wait(T.results, () => this.nextEvent());
  }

  private finish() {
    this.dispose();
    this.ctx.clearTimer();
    this.pending = null;
    this.runner = null;
    this.phase = 'end';
    this.ctx.music('party');
    this.ctx.cue('winner');
    this.ctx.line('winner', { name: this.scoreRows()[0]?.name ?? '' });
  }

  /** VIP Skip: hurry the current phase. During play, the event wraps up with the scores so far. */
  onSkip() {
    if (this.phase === 'play') return this.runner?.finish();
    if (this.phase === 'intro') return this.pick('all');
    const fn = this.pending;
    this.pending = null;
    this.ctx.clearTimer();
    fn?.();
  }

  onAction(id: string, raw: unknown) {
    const a = raw as { type?: string; events?: unknown };
    if (a?.type === 'pick') {
      if (this.ctx.isVip(id) && (a.events === 'all' || READY.includes(a.events as EventId))) this.pick(a.events as 'all' | EventId);
      return;
    }
    if (this.phase === 'play' && this.ids.includes(id)) this.runner?.onAction(id, raw);
  }

  onInput(id: string, raw: unknown) {
    // During the how-to, phones practice and the TV mirrors them (events ignore it for scoring).
    if ((this.phase === 'play' || this.phase === 'howto') && this.ids.includes(id)) this.runner?.onInput?.(id, raw);
  }

  hostView(): HostView {
    const event = this.index >= 0 ? (this.events[this.index] ?? null) : null;
    const vip = this.ctx.players.find((p) => this.ctx.isVip(p.id));
    return {
      phase: this.phase,
      events: this.events,
      index: this.index,
      event,
      bowling: this.scene('bowling') as HostView['bowling'],
      golf: this.scene('golf') as HostView['golf'],
      derby: this.scene('derby') as HostView['derby'],
      fishing: this.scene('fishing') as HostView['fishing'],
      results: this.results,
      scores: this.scoreRows(),
      vip: vip ? this.who(vip.id) : null,
    };
  }

  /** The current event's TV scene, if it's `event` (and it's being played or just finished). */
  private scene(event: EventId): unknown {
    const current = this.index >= 0 ? this.events[this.index] : null;
    return current === event && this.runner && (this.phase === 'howto' || this.phase === 'play' || this.phase === 'results') ? this.runner.hostView() : null;
  }

  playerView(id: string): PlayerView {
    switch (this.phase) {
      case 'intro':
        return { screen: 'intro', vip: this.ctx.isVip(id), picked: false };
      case 'howto':
        return { screen: 'howto', event: this.events[this.index] };
      case 'play':
        if (!this.ids.includes(id)) return { screen: 'wait', title: 'Watch the TV', subtitle: "You'll join the next event" };
        return this.runner!.playerView(id) as PlayerView;
      case 'results': {
        const i = this.results.findIndex((r) => r.who.id === id);
        const r = this.results[i];
        return r
          ? { screen: 'result', title: i === 0 ? 'You won! 🏆' : `#${i + 1}`, subtitle: `${r.label} · +${r.points}` }
          : { screen: 'wait', title: 'Results on the TV' };
      }
      case 'end':
        return this.endView(id);
    }
  }
}

const definition: GameDefinition = {
  id: 'barnyard-games',
  name: 'Barnyard Games',
  tagline: 'Swing your phone! Bowling and more farmyard sports.',
  emoji: '🎳',
  accent: '#e76f51',
  minPlayers: 1,
  maxPlayers: 8,
  lines,
  create: (ctx) => new BarnyardGames(ctx),
};
export default definition;
