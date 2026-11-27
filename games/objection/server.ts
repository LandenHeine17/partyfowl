// OBJECTION!: one player is on trial for an absurd crime. The others are secretly split
// into prosecution and defense and write arguments; the defendant writes an alibi.
// The TV presents the trial, then the jury (everyone but the defendant) votes.

import type { GameContext, GameDefinition } from '../../server/sdk/types.ts';
import { BaseGame } from '../../server/sdk/base.ts';
import { Collector, cleanText, shuffle } from '../../server/sdk/helpers.ts';
import content from './content.json' with { type: 'json' };
import { lines } from './lines.ts';
import type { Action, HostView, Phase, PlayerView, Side, Statement } from './types.ts';

const T = { intro: 14, charges: 9, write: 60, statement: 7, verdict: 25, ruling: 10, scores: 7 };
const MAX_LEN = 100;
const WIN_SIDE = 500;
const DEFENDANT_FREE = 500;
const BEST_LINE = 250;

class Objection extends BaseGame {
  private phase: Phase = 'intro';
  private round = 0;
  private totalRounds: number;
  private crimes = shuffle(content.crimes);
  private defendantQueue: string[];
  private defendant = '';
  private crime = '';
  private sides = new Map<string, Side>();
  private texts = new Map<string, string>();
  private order: string[] = []; // statement authors in trial order
  private shown = 0;
  private verdicts = new Map<string, 'guilty' | 'innocent'>();
  private best = new Map<string, string>(); // juror -> author of best line
  private guilty: boolean | null = null;
  private collector: Collector<boolean> | null = null;

  constructor(ctx: GameContext) {
    super(ctx);
    this.totalRounds = Math.min(ctx.players.length, 4);
    this.defendantQueue = shuffle(ctx.players.map((p) => p.id));
  }

  start() {
    this.ctx.cue('start');
    this.ctx.line('intro');
    this.ctx.setTimer(T.intro, () => this.nextRound());
  }

  private nextRound() {
    this.round++;
    if (this.round > this.totalRounds) return this.finish();
    this.markRound();
    const active = this.active();
    while (this.defendantQueue.length && !active.includes(this.defendantQueue[0])) this.defendantQueue.shift();
    this.defendant = this.defendantQueue.shift() ?? active[0];
    this.crime = this.crimes.pop() ?? 'being too awesome';
    this.sides = new Map([[this.defendant, 'defendant']]);
    shuffle(active.filter((id) => id !== this.defendant)).forEach((id, i) => this.sides.set(id, i % 2 === 0 ? 'prosecution' : 'defense'));
    this.texts.clear();
    this.verdicts.clear();
    this.best.clear();
    this.guilty = null;
    this.phase = 'charges';
    this.ctx.music('tense');
    this.ctx.cue('reveal');
    this.ctx.line('charges', { name: this.name(this.defendant), crime: this.crime });
    this.ctx.setTimer(T.charges, () => this.startWriting());
  }

  private startWriting() {
    this.phase = 'write';
    this.ctx.music('think');
    this.ctx.line('write');
    this.collector = new Collector(this.ctx, () => this.active().filter((id) => this.sides.has(id)), () => this.startTrial());
    this.ctx.setTimer(T.write, () => this.collector?.finish());
  }

  private startTrial() {
    const pros = [...this.texts.keys()].filter((id) => this.sides.get(id) === 'prosecution');
    const def = [...this.texts.keys()].filter((id) => this.sides.get(id) === 'defense');
    this.order = [];
    for (let i = 0; i < Math.max(pros.length, def.length); i++) {
      if (pros[i]) this.order.push(pros[i]);
      if (def[i]) this.order.push(def[i]);
    }
    if (this.texts.has(this.defendant)) this.order.push(this.defendant);
    for (const id of this.order) this.ctx.prepare(this.texts.get(id)!);
    this.phase = 'trial';
    this.ctx.music('tense');
    this.shown = 0;
    this.nextStatement();
  }

  private nextStatement() {
    if (this.shown >= this.order.length) return this.startVerdict();
    const id = this.order[this.shown++];
    const side = this.sides.get(id)!;
    this.ctx.line(side === 'prosecution' ? 'prosecution' : side === 'defense' ? 'defense' : 'alibi', { name: this.name(id) });
    this.ctx.narrate(this.texts.get(id)!);
    this.ctx.setTimer(T.statement + Math.min(4, this.texts.get(id)!.length / 25), () => this.nextStatement());
  }

  private jurors() {
    return this.active().filter((id) => id !== this.defendant);
  }

  private startVerdict() {
    this.phase = 'verdict';
    this.ctx.line('verdictVote');
    // done when every juror picked a verdict and a best line (or has no line they can pick)
    this.collector = new Collector(this.ctx, () => this.jurors(), () => this.ruling());
    this.ctx.setTimer(T.verdict, () => this.collector?.finish());
  }

  private maybeDone(id: string) {
    const canPickBest = this.order.some((a) => a !== id);
    if (this.verdicts.has(id) && (this.best.has(id) || !canPickBest)) this.collector?.submit(id, true);
  }

  private ruling() {
    const g = [...this.verdicts.values()].filter((v) => v === 'guilty').length;
    const n = [...this.verdicts.values()].filter((v) => v === 'innocent').length;
    this.guilty = g > n; // tie: innocent until proven guilty
    for (const [id, side] of this.sides) {
      if ((this.guilty && side === 'prosecution') || (!this.guilty && side === 'defense')) this.add(id, WIN_SIDE);
    }
    if (!this.guilty) this.add(this.defendant, DEFENDANT_FREE);
    for (const author of this.best.values()) this.add(author, BEST_LINE);
    this.phase = 'ruling';
    this.ctx.cue(this.guilty ? 'lie' : 'truth');
    this.ctx.line(this.guilty ? 'guilty' : 'notGuilty', { name: this.name(this.defendant) });
    this.ctx.setTimer(T.ruling, () => this.afterRound());
  }

  private afterRound() {
    if (this.round >= this.totalRounds) return this.finish();
    this.phase = 'scores';
    this.ctx.music('party');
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
    if (a.type === 'statement' && this.phase === 'write') {
      const text = cleanText(a.text, MAX_LEN);
      if (!text) return;
      this.texts.set(playerId, text);
      this.collector.submit(playerId, true);
    } else if (a.type === 'verdict' && this.phase === 'verdict' && (a.verdict === 'guilty' || a.verdict === 'innocent')) {
      this.verdicts.set(playerId, a.verdict);
      this.maybeDone(playerId);
    } else if (a.type === 'best' && this.phase === 'verdict' && this.order.includes(a.id) && a.id !== playerId) {
      this.best.set(playerId, a.id);
      this.maybeDone(playerId);
    }
  }

  onPlayerStatus() {
    this.collector?.check();
  }

  // ---------------------------------------------------------------- views

  private statement(id: string): Statement {
    const bestVotes = [...this.best.values()].filter((a) => a === id).length;
    return { id, side: this.sides.get(id)!, author: this.who(id), text: this.texts.get(id) ?? '', bestVotes };
  }

  hostView(): HostView {
    const team = (s: Side) => [...this.sides].filter(([, x]) => x === s).map(([id]) => this.who(id));
    const shownIds = this.phase === 'trial' ? this.order.slice(0, this.shown) : ['verdict', 'ruling'].includes(this.phase) ? this.order : [];
    return {
      phase: this.phase,
      round: this.round,
      totalRounds: this.totalRounds,
      defendant: this.defendant ? this.who(this.defendant) : null,
      crime: this.crime,
      prosecution: team('prosecution'),
      defense: team('defense'),
      statements: shownIds.map((id) => this.statement(id)),
      current: this.phase === 'trial' ? (this.order[this.shown - 1] ?? null) : null,
      waitingOn: ['write', 'verdict'].includes(this.phase) ? (this.collector?.waiting() ?? []).map((id) => this.who(id)) : [],
      guiltyVotes: this.phase === 'ruling' ? [...this.verdicts.values()].filter((v) => v === 'guilty').length : 0,
      innocentVotes: this.phase === 'ruling' ? [...this.verdicts.values()].filter((v) => v === 'innocent').length : 0,
      guilty: this.phase === 'ruling' ? this.guilty : null,
      scores: this.scoreRows(),
    };
  }

  playerView(id: string): PlayerView {
    const role = this.sides.get(id);
    const wait = (title: string, subtitle?: string): PlayerView => ({ screen: 'wait', title, subtitle, role });
    const defendant = this.name(this.defendant);
    switch (this.phase) {
      case 'intro':
        return wait('Get ready!', 'Look at the TV');
      case 'charges':
        return role ? { screen: 'role', role, crime: this.crime, defendant } : wait('Court is in session');
      case 'write':
        if (!role) return wait('Court is in session', 'You joined mid-trial. Watch the TV!');
        if (this.texts.has(id)) return wait('Submitted!', 'Waiting for the other lawyers...');
        return { screen: 'write', role, crime: this.crime, defendant, key: `w${this.round}` };
      case 'trial':
        return wait('The trial is underway!', 'Watch the TV');
      case 'verdict': {
        if (id === this.defendant) return wait('The jury is deciding your fate...', '😬');
        if (this.collector && !this.collector.isExpected(id)) return wait('Watch the TV');
        const v = this.verdicts.get(id) ?? null;
        return {
          screen: 'verdict',
          defendant,
          crime: this.crime,
          verdict: v,
          best: this.best.get(id) ?? null,
          statements: this.order.filter((a) => a !== id).map((a) => ({ id: a, label: this.texts.get(a) ?? '' })),
        };
      }
      case 'ruling':
        return { screen: 'result', title: `+${this.gained(id)}`, subtitle: this.guilty ? `${defendant} was found GUILTY` : `${defendant} walks free!` };
      case 'scores':
        return wait('Scores!', 'Look at the TV');
      case 'end':
        return this.endView(id);
    }
  }
}

const definition: GameDefinition = {
  id: 'objection',
  name: 'Objection!',
  tagline: 'Put a friend on trial for an absurd crime. Lawyers argue, the jury decides.',
  emoji: '⚖️',
  accent: '#8d5524',
  minPlayers: 4,
  maxPlayers: 8,
  lines,
  create: (ctx) => new Objection(ctx),
};
export default definition;
