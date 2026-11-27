// PITCH MEETING: everyone gets a problem, draws an invention to solve it, and gives it
// a name and slogan. Each pitch is presented on the TV, then everyone invests fake money
// in the others' pitches. Money raised = points. Round 2 doubles the budget.

import type { GameContext, GameDefinition } from '../../server/sdk/types.ts';
import { BaseGame } from '../../server/sdk/base.ts';
import { Collector, cleanText, shuffle } from '../../server/sdk/helpers.ts';
import { cleanDrawing } from '../../shared/drawing.ts';
import content from './content.json' with { type: 'json' };
import { lines } from './lines.ts';
import type { Action, HostView, Phase, Pitch, PlayerView } from './types.ts';

const ROUNDS = 2;
const BUDGETS = [1000, 2000];
const STEP = 100;
const T = { intro: 14, create: 100, present: 12, invest: 40, results: 11, scores: 7 };

class PitchMeeting extends BaseGame {
  private phase: Phase = 'intro';
  private round = 0;
  private problems = shuffle(content.problems);
  private assigned = new Map<string, string>(); // player -> problem
  private pitches = new Map<string, Pitch>();
  private presentOrder: string[] = [];
  private presentIndex = 0;
  private investments = new Map<string, Record<string, number>>(); // investor -> split
  private collector: Collector<boolean> | null = null;

  constructor(ctx: GameContext) {
    super(ctx);
  }

  private get budget() {
    return BUDGETS[this.round - 1] ?? 1000;
  }

  start() {
    this.ctx.cue('start');
    this.ctx.line('intro');
    this.ctx.setTimer(T.intro, () => this.nextRound());
  }

  private nextRound() {
    this.round++;
    if (this.round > ROUNDS) return this.finish();
    this.markRound();
    this.pitches.clear();
    this.investments.clear();
    for (const id of this.active()) this.assigned.set(id, this.problems.pop() ?? 'Life is hard');
    this.phase = 'create';
    this.ctx.music('think');
    this.ctx.line('create');
    this.collector = new Collector(this.ctx, () => this.active(), () => this.startPresenting());
    this.ctx.setTimer(T.create, () => this.collector?.finish());
  }

  private startPresenting() {
    this.presentOrder = shuffle([...this.pitches.keys()]);
    if (this.presentOrder.length < 2) return this.afterRound(); // nothing to invest in
    for (const id of this.presentOrder) {
      const p = this.pitches.get(id)!;
      this.ctx.prepare(`${p.name}! ${p.slogan}`);
    }
    this.phase = 'present';
    this.ctx.music('lobby');
    this.presentIndex = -1;
    this.nextPitch();
  }

  private nextPitch() {
    this.presentIndex++;
    if (this.presentIndex >= this.presentOrder.length) return this.startInvesting();
    const p = this.pitches.get(this.presentOrder[this.presentIndex])!;
    this.ctx.cue('reveal');
    this.ctx.line('present', { name: p.inventor.name });
    this.ctx.narrate(`Introducing... ${p.name}! ${p.slogan}`);
    this.ctx.setTimer(T.present, () => this.nextPitch());
  }

  private startInvesting() {
    this.phase = 'invest';
    this.ctx.music('tense');
    this.ctx.line('invest');
    this.collector = new Collector(this.ctx, () => this.active(), () => this.results());
    this.ctx.setTimer(T.invest, () => this.collector?.finish());
  }

  private raised(id: string) {
    let total = 0;
    for (const split of this.investments.values()) total += split[id] ?? 0;
    return total;
  }

  private results() {
    for (const id of this.pitches.keys()) this.add(id, this.raised(id));
    this.phase = 'results';
    this.ctx.music('party');
    const best = [...this.pitches.keys()].sort((a, b) => this.raised(b) - this.raised(a))[0];
    if (best && this.raised(best) > 0) {
      this.ctx.cue('sweep');
      this.ctx.line('results', { name: this.name(best), amount: this.raised(best) });
    }
    this.ctx.setTimer(T.results, () => this.afterRound());
  }

  private afterRound() {
    if (this.round >= ROUNDS) return this.finish();
    this.phase = 'scores';
    this.ctx.line('scores', { leader: this.scoreRows()[0].name });
    this.ctx.setTimer(T.scores, () => this.nextRound());
  }

  private finish() {
    this.phase = 'end';
    this.ctx.music('party');
    this.ctx.cue('winner');
    this.ctx.line('winner', { name: this.scoreRows()[0].name });
  }

  onAction(playerId: string, raw: unknown) {
    const a = raw as Action;
    if (!a || !this.collector?.isExpected(playerId) || this.collector.done) return;
    if (a.type === 'pitch' && this.phase === 'create') {
      const drawing = cleanDrawing(a.drawing) ?? { strokes: [] };
      this.pitches.set(playerId, {
        id: playerId,
        inventor: this.who(playerId),
        problem: this.assigned.get(playerId) ?? '',
        name: cleanText(a.name, 30) || 'The Untitled Thing',
        slogan: cleanText(a.slogan, 70) || 'It just works. Probably.',
        drawing,
      });
      this.collector.submit(playerId, true);
    } else if (a.type === 'invest' && this.phase === 'invest' && a.split && typeof a.split === 'object') {
      // keep only valid targets (not yourself), whole steps, within budget
      const split: Record<string, number> = {};
      let left = this.budget;
      for (const [id, raw] of Object.entries(a.split)) {
        if (id === playerId || !this.pitches.has(id)) continue;
        const amt = Math.min(left, Math.max(0, Math.floor(Number(raw) / STEP) * STEP));
        if (amt > 0) {
          split[id] = amt;
          left -= amt;
        }
      }
      this.investments.set(playerId, split);
      this.collector.submit(playerId, true);
    }
  }

  onPlayerStatus() {
    this.collector?.check();
  }

  // ---------------------------------------------------------------- views

  private pitchView(id: string): Pitch {
    const p = this.pitches.get(id)!;
    if (this.phase !== 'results' && this.phase !== 'scores') return p;
    const investors = [...this.investments].filter(([, s]) => (s[id] ?? 0) > 0).map(([inv]) => this.who(inv));
    return { ...p, raised: this.raised(id), investors };
  }

  hostView(): HostView {
    let ids: string[] = [];
    if (this.phase === 'present') ids = [this.presentOrder[this.presentIndex]].filter(Boolean);
    else if (this.phase === 'invest') ids = this.presentOrder;
    else if (this.phase === 'results') ids = [...this.presentOrder].sort((a, b) => this.raised(b) - this.raised(a));
    return {
      phase: this.phase,
      round: this.round,
      totalRounds: ROUNDS,
      budget: this.budget,
      pitches: ids.map((id) => this.pitchView(id)),
      presentIndex: this.presentIndex + 1,
      waitingOn: ['create', 'invest'].includes(this.phase) ? (this.collector?.waiting() ?? []).map((id) => this.who(id)) : [],
      scores: this.scoreRows(),
    };
  }

  playerView(id: string): PlayerView {
    const wait = (title: string, subtitle?: string): PlayerView => ({ screen: 'wait', title, subtitle });
    switch (this.phase) {
      case 'intro':
        return wait('Get your inventor hat on!', 'Look at the TV');
      case 'create':
        if (this.pitches.has(id)) return wait('Invention submitted!', 'Waiting for the other inventors...');
        if (!this.assigned.has(id)) return wait('Watch the TV');
        return { screen: 'create', problem: this.assigned.get(id)!, key: `c${this.round}` };
      case 'present': {
        const cur = this.presentOrder[this.presentIndex];
        return cur === id ? wait("You're up! 🎤", 'Pitch it out loud! Sell it!') : wait('Pitch time!', 'Watch the TV');
      }
      case 'invest':
        if (this.investments.has(id)) return wait('Investments locked!', 'Waiting for the other investors...');
        return {
          screen: 'invest',
          budget: this.budget,
          step: STEP,
          key: `i${this.round}`,
          pitches: this.presentOrder
            .filter((p) => p !== id)
            .map((p) => {
              const x = this.pitches.get(p)!;
              return { id: p, name: x.name, slogan: x.slogan, inventor: x.inventor.name };
            }),
        };
      case 'results':
        return { screen: 'result', title: `$${this.raised(id).toLocaleString()}`, subtitle: 'raised for your invention' };
      case 'scores':
        return wait('Scores!', 'Look at the TV');
      case 'end':
        return { ...this.endView(id) };
    }
  }
}

const definition: GameDefinition = {
  id: 'pitch-meeting',
  name: 'Pitch Meeting',
  tagline: 'Draw an invention, pitch it, and get your friends to invest.',
  emoji: '💡',
  accent: '#e85d04',
  minPlayers: 3,
  maxPlayers: 8,
  lines,
  create: (ctx) => new PitchMeeting(ctx),
};
export default definition;
