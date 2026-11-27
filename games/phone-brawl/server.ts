// PHONE BRAWL: four quick touch minigames, scored by placement.
//   Mash Race   - tap to run to the finish line
//   Tug of War  - two teams tap to pull a rope
//   Egg Balance - keep your drifting egg inside a circle (drag it back)
//   Quick Peck  - tap the moment it says PECK (3 rounds, false starts count against you)
// A 10 Hz tick loop pushes live state to the TV; it's stopped in dispose().

import type { GameContext, GameDefinition } from '../../server/sdk/types.ts';
import { BaseGame } from '../../server/sdk/base.ts';
import { shuffle } from '../../server/sdk/helpers.ts';
import { lines } from './lines.ts';
import type { Action, HostView, Mini, Phase, PlayerView } from './types.ts';

const MINIS: Mini[] = ['race', 'tug', 'egg', 'peck'];
const PLACE_POINTS = [1000, 700, 500, 350, 250, 150, 100, 50];
const T = { intro: 10, howto: 7, countdown: 3, results: 8, scores: 7 };
const TICK_MS = 100;
const MAX_TAPS_PER_TICK = 3; // ~30 taps/s: faster than any human, stops scripted spam
const RACE_GOAL = 110;
const RACE_SECONDS = 25;
const TUG_GOAL = 45; // taps per team member to win outright
const TUG_SECONDS = 20;
const EGG_SECONDS = 20;
const PECK_ROUNDS = 3;
const PECK_MISS_MS = 1500;
const TUG_WIN = 800;
const TUG_LOSE = 300;

const HOWTO: Record<Mini, { title: string; how: string }> = {
  race: { title: 'MASH RACE', how: 'Tap the button as fast as you can!' },
  tug: { title: 'TUG OF WAR', how: 'Mash with your team to pull the rope!' },
  egg: { title: 'EGG BALANCE', how: 'Your egg drifts. Drag it back into the circle!' },
  peck: { title: 'QUICK PECK', how: 'Tap the moment it turns green. Not before!' },
};

class PhoneBrawl extends BaseGame {
  private phase: Phase = 'intro';
  private miniIdx = -1;
  private ticker: NodeJS.Timeout | null = null;
  private timeouts = new Set<NodeJS.Timeout>();
  private startedAt = 0;
  private tickBudget = new Map<string, number>();
  // race
  private taps = new Map<string, number>();
  private finishedAt = new Map<string, number>();
  // tug
  private teams: [string[], string[]] = [[], []];
  private rope = 0;
  // egg
  private eggs = new Map<string, { x: number; y: number; at: number }>();
  private balanced = new Map<string, number>();
  // peck
  private peckRound = 0;
  private peckState: 'wait' | 'go' | 'done' = 'wait';
  private peckToken = 0;
  private goAt = 0;
  private reactions = new Map<string, number>();
  private early = new Set<string>();
  private peckTotals = new Map<string, number>();
  // results
  private results: { id: string; label: string; points: number }[] = [];

  constructor(ctx: GameContext) {
    super(ctx);
  }

  private get mini(): Mini {
    return MINIS[Math.max(0, this.miniIdx)];
  }

  /** setTimeout that's cleared if the game ends. */
  private later(ms: number, fn: () => void) {
    const t = setTimeout(() => {
      this.timeouts.delete(t);
      fn();
    }, ms);
    this.timeouts.add(t);
  }

  dispose() {
    this.stopTicker();
    for (const t of this.timeouts) clearTimeout(t);
    this.timeouts.clear();
  }

  start() {
    this.ctx.cue('start');
    this.ctx.line('intro');
    this.ctx.setTimer(T.intro, () => this.nextMini());
  }

  private nextMini() {
    this.miniIdx++;
    if (this.miniIdx >= MINIS.length) return this.finish();
    this.markRound();
    const ids = shuffle(this.active());
    this.taps = new Map(ids.map((id) => [id, 0]));
    this.finishedAt.clear();
    this.teams = [ids.filter((_, i) => i % 2 === 0), ids.filter((_, i) => i % 2 === 1)];
    this.rope = 0;
    this.eggs.clear();
    this.balanced = new Map(ids.map((id) => [id, 0]));
    this.peckTotals = new Map(ids.map((id) => [id, 0]));
    this.peckRound = 0;
    this.results = [];
    this.phase = 'howto';
    this.ctx.music('tense');
    this.ctx.line(this.mini);
    this.ctx.setTimer(T.howto, () => {
      this.phase = 'countdown';
      this.ctx.setTimer(T.countdown, () => this.startPlay());
    });
  }

  private startPlay() {
    this.phase = 'play';
    this.startedAt = Date.now();
    this.ctx.cue('timesup');
    this.ctx.line('go');
    if (this.mini === 'peck') return this.startPeckRound();
    this.startTicker();
    const secs = this.mini === 'race' ? RACE_SECONDS : this.mini === 'tug' ? TUG_SECONDS : EGG_SECONDS;
    this.ctx.setTimer(secs, () => this.endMini());
  }

  private startTicker() {
    this.stopTicker();
    this.ticker = setInterval(() => this.tick(), TICK_MS);
  }

  private stopTicker() {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
  }

  private tick() {
    if (this.phase !== 'play') return this.stopTicker();
    this.tickBudget.clear();
    if (this.mini === 'egg') {
      const now = Date.now();
      for (const [id, e] of this.eggs) {
        if (now - e.at < 1000 && e.x * e.x + e.y * e.y < 1) this.balanced.set(id, (this.balanced.get(id) ?? 0) + TICK_MS / 1000);
      }
    }
    this.ctx.update();
  }

  /** Accept up to MAX_TAPS_PER_TICK taps per player per tick. */
  private allowTaps(id: string, n: number): number {
    const used = this.tickBudget.get(id) ?? 0;
    const ok = Math.max(0, Math.min(n, MAX_TAPS_PER_TICK - used));
    this.tickBudget.set(id, used + ok);
    return ok;
  }

  // ------------------------------------------------------------------ peck

  private startPeckRound() {
    this.peckRound++;
    const token = ++this.peckToken;
    this.peckState = 'wait';
    this.reactions.clear();
    this.early.clear();
    this.ctx.update();
    this.later(2000 + Math.random() * 3000, () => {
      if (token !== this.peckToken) return;
      this.peckState = 'go';
      this.goAt = Date.now();
      this.ctx.update();
      this.later(2500, () => token === this.peckToken && this.endPeckRound());
    });
  }

  private endPeckRound() {
    this.peckToken++;
    this.peckState = 'done';
    for (const id of this.peckTotals.keys()) {
      const ms = this.early.has(id) ? PECK_MISS_MS : (this.reactions.get(id) ?? PECK_MISS_MS);
      this.peckTotals.set(id, (this.peckTotals.get(id) ?? 0) + ms);
    }
    this.ctx.update();
    this.later(2500, () => (this.peckRound < PECK_ROUNDS ? this.startPeckRound() : this.endMini()));
  }

  // ---------------------------------------------------------------- results

  /** Placement points; equal scores share a place. `better(a,b) < 0` when a ranks above b. */
  private place(ids: string[], metric: (id: string) => number, higherIsBetter: boolean, label: (id: string) => string) {
    const sorted = [...ids].sort((a, b) => (higherIsBetter ? metric(b) - metric(a) : metric(a) - metric(b)));
    let rank = 0;
    sorted.forEach((id, i) => {
      if (i > 0 && metric(id) !== metric(sorted[i - 1])) rank = i;
      const pts = PLACE_POINTS[rank] ?? 0;
      this.add(id, pts);
      this.results.push({ id, label: label(id), points: pts });
    });
    return sorted[0];
  }

  private endMini() {
    if (this.phase !== 'play') return;
    this.stopTicker();
    this.ctx.clearTimer();
    this.peckToken++;
    const ids = [...this.taps.keys()];
    this.results = [];
    this.ctx.cue('winner');
    switch (this.mini) {
      case 'race': {
        const score = (id: string) => (this.finishedAt.has(id) ? 1e9 - this.finishedAt.get(id)! : this.taps.get(id) ?? 0);
        const top = this.place(ids, score, true, (id) =>
          this.finishedAt.has(id) ? `🏁 ${((this.finishedAt.get(id)! - this.startedAt) / 1000).toFixed(1)}s` : `${Math.round(((this.taps.get(id) ?? 0) / RACE_GOAL) * 100)}%`,
        );
        this.ctx.line('raceWin', { name: this.name(top) });
        break;
      }
      case 'tug': {
        const winner = this.rope < 0 ? 0 : this.rope > 0 ? 1 : -1;
        this.teams.forEach((team, t) => {
          for (const id of team) {
            const pts = winner === t ? TUG_WIN : TUG_LOSE;
            this.add(id, pts);
            this.results.push({ id, label: winner === t ? '💪 Winner' : winner === -1 ? 'Draw' : 'Pulled over', points: pts });
          }
        });
        this.results.sort((a, b) => b.points - a.points);
        if (winner === 0 || winner === 1) this.ctx.line('tugWin', { names: this.names(this.teams[winner]) });
        break;
      }
      case 'egg': {
        const top = this.place(ids, (id) => Math.round((this.balanced.get(id) ?? 0) * 10), true, (id) => `🥚 ${(this.balanced.get(id) ?? 0).toFixed(1)}s`);
        this.ctx.line('eggWin', { name: this.name(top) });
        break;
      }
      case 'peck': {
        const top = this.place(ids, (id) => this.peckTotals.get(id) ?? 0, false, (id) => `⚡ ${Math.round((this.peckTotals.get(id) ?? 0) / PECK_ROUNDS)} ms avg`);
        this.ctx.line('peckWin', { name: this.name(top) });
        break;
      }
    }
    this.phase = 'results';
    this.ctx.music('party');
    this.ctx.setTimer(T.results, () => {
      if (this.miniIdx === 1) {
        this.phase = 'scores';
        this.ctx.line('scores', { leader: this.scoreRows()[0].name });
        this.ctx.setTimer(T.scores, () => this.nextMini());
      } else this.nextMini();
    });
  }

  private finish() {
    this.dispose();
    this.phase = 'end';
    this.ctx.music('party');
    this.ctx.cue('winner');
    this.ctx.line('winner', { name: this.scoreRows()[0].name });
  }

  // ---------------------------------------------------------------- actions

  onAction(id: string, raw: unknown) {
    const a = raw as Action;
    if (!a || this.phase !== 'play' || !this.taps.has(id)) return;
    if (a.type === 'taps' && (this.mini === 'race' || this.mini === 'tug')) {
      const n = this.allowTaps(id, Math.floor(Number(a.n) || 0));
      if (!n) return;
      if (this.mini === 'race') {
        if (this.finishedAt.has(id)) return;
        const t = Math.min(RACE_GOAL, (this.taps.get(id) ?? 0) + n);
        this.taps.set(id, t);
        if (t >= RACE_GOAL) {
          this.finishedAt.set(id, Date.now());
          if ([...this.taps.keys()].every((p) => this.finishedAt.has(p) || this.ctx.isGone(p))) this.endMini();
        }
      } else {
        const team = this.teams[0].includes(id) ? 0 : 1;
        const size = Math.max(1, this.teams[team].length);
        this.rope += ((team === 0 ? -1 : 1) * n) / size / TUG_GOAL;
        this.rope = Math.max(-1, Math.min(1, this.rope));
        if (Math.abs(this.rope) >= 1) this.endMini();
      }
    } else if (a.type === 'egg' && this.mini === 'egg') {
      const clamp = (v: unknown) => Math.max(-1.6, Math.min(1.6, Number(v) || 0));
      this.eggs.set(id, { x: clamp(a.x), y: clamp(a.y), at: Date.now() });
    } else if (a.type === 'peck' && this.mini === 'peck') {
      if (this.peckState === 'wait') {
        this.early.add(id);
        this.ctx.update();
      } else if (this.peckState === 'go' && !this.reactions.has(id) && !this.early.has(id)) {
        this.reactions.set(id, Date.now() - this.goAt);
        const all = [...this.peckTotals.keys()].every((p) => this.reactions.has(p) || this.early.has(p) || this.ctx.isGone(p));
        if (all) this.endPeckRound();
      }
    }
  }

  // ---------------------------------------------------------------- views

  hostView(): HostView {
    const ids = [...this.taps.keys()];
    const finishOrder = [...this.finishedAt.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
    return {
      phase: this.phase,
      mini: this.mini,
      miniIndex: this.miniIdx + 1,
      miniCount: MINIS.length,
      racers: ids.map((id) => ({
        who: this.who(id),
        progress: (this.taps.get(id) ?? 0) / RACE_GOAL,
        place: finishOrder.includes(id) ? finishOrder.indexOf(id) + 1 : null,
      })),
      teams: [this.teams[0].map((id) => this.who(id)), this.teams[1].map((id) => this.who(id))],
      rope: this.rope,
      eggs: ids.map((id) => ({ who: this.who(id), x: this.eggs.get(id)?.x ?? 0, y: this.eggs.get(id)?.y ?? 0, balanced: this.balanced.get(id) ?? 0 })),
      peckState: this.peckState,
      peckRound: this.peckRound,
      peckRows: ids
        .map((id) => ({ who: this.who(id), ms: this.reactions.get(id) ?? null, early: this.early.has(id), total: this.peckTotals.get(id) ?? 0 }))
        .sort((a, b) => (a.ms ?? 9e9) - (b.ms ?? 9e9)),
      results: this.results.map((r) => ({ who: this.who(r.id), label: r.label, points: r.points })),
      scores: this.scoreRows(),
    };
  }

  playerView(id: string): PlayerView {
    const team = this.teams[0].includes(id) ? 'A' : this.teams[1].includes(id) ? 'B' : undefined;
    if (this.phase !== 'intro' && this.phase !== 'end' && this.phase !== 'scores' && !this.taps.has(id)) {
      return { screen: 'wait', title: 'Watch the TV', subtitle: "You'll join the next minigame" };
    }
    switch (this.phase) {
      case 'intro':
        return { screen: 'wait', title: 'Warm up those thumbs!', subtitle: 'Look at the TV' };
      case 'howto':
        return { screen: 'howto', mini: this.mini, ...HOWTO[this.mini], team: this.mini === 'tug' ? team : undefined };
      case 'countdown':
        return { screen: 'countdown', mini: this.mini };
      case 'play':
        if (this.mini === 'race' || this.mini === 'tug') {
          return {
            screen: 'mash',
            mini: this.mini,
            team: this.mini === 'tug' ? team : undefined,
            progress: this.mini === 'race' ? (this.taps.get(id) ?? 0) / RACE_GOAL : 0,
            done: this.finishedAt.has(id),
          };
        }
        if (this.mini === 'egg') return { screen: 'egg', balanced: this.balanced.get(id) ?? 0 };
        return { screen: 'peck', state: this.peckState, early: this.early.has(id), ms: this.reactions.get(id) ?? null, round: this.peckRound };
      case 'results': {
        const r = this.results.find((x) => x.id === id);
        return { screen: 'result', title: `+${r?.points ?? 0}`, subtitle: r?.label ?? '' };
      }
      case 'scores':
        return { screen: 'wait', title: 'Scores!', subtitle: 'Look at the TV' };
      case 'end':
        return this.endView(id);
    }
  }
}

const definition: GameDefinition = {
  id: 'phone-brawl',
  name: 'Phone Brawl',
  tagline: 'Four lightning-fast touch minigames. Mash, pull, balance, peck!',
  emoji: '👊',
  accent: '#ef233c',
  minPlayers: 3,
  maxPlayers: 8,
  lines,
  create: (ctx) => new PhoneBrawl(ctx),
};
export default definition;
