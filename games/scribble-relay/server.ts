// SCRIBBLE RELAY: everyone writes a sentence, then chains rotate between players:
// draw the sentence, describe the drawing, draw the description... Then each chain
// plays back on the TV. Players tap 😂 for moments that crack them up; laughs are points.

import type { GameContext, GameDefinition } from '../../server/sdk/types.ts';
import { BaseGame } from '../../server/sdk/base.ts';
import { Collector, cleanText, shuffle } from '../../server/sdk/helpers.ts';
import { cleanDrawing, type Drawing } from '../../shared/drawing.ts';
import content from './content.json' with { type: 'json' };
import { lines } from './lines.ts';
import type { Action, HostView, Phase, PlayerView, StepKind } from './types.ts';

const T = { intro: 14, write: 40, draw: 75, describe: 40, showText: 5, showDrawing: 7.5, chainGap: 3 };
const MAX_STEPS = 5;
const LAUGH = 100;
const MAX_LEN = 80;

interface Entry {
  type: 'text' | 'drawing';
  author: string;
  text?: string;
  drawing?: Drawing;
  laughs: Set<string>;
}

class ScribbleRelay extends BaseGame {
  private phase: Phase = 'intro';
  private order: string[];
  private steps: number;
  private step = 0; // 0-based
  private chains: Entry[][];
  private suggestions = new Map<string, string>();
  private pending = new Map<string, Entry>(); // player -> what they submitted this step
  private chainIdx = 0;
  private shown = 0;
  private collector: Collector<boolean> | null = null;

  constructor(ctx: GameContext) {
    super(ctx);
    this.order = shuffle(ctx.players.map((p) => p.id));
    this.steps = Math.min(this.order.length, MAX_STEPS);
    this.chains = this.order.map(() => []);
    const starters = shuffle(content.starters);
    this.order.forEach((id, i) => this.suggestions.set(id, starters[i % starters.length]));
  }

  private kindOf(step: number): StepKind {
    return step === 0 ? 'write' : step % 2 === 1 ? 'draw' : 'describe';
  }

  /** Which chain a player works on at a given step. */
  private chainFor(id: string, step = this.step): number {
    const i = this.order.indexOf(id);
    return (((i - step) % this.order.length) + this.order.length) % this.order.length;
  }

  start() {
    this.ctx.cue('start');
    this.ctx.line('intro');
    this.ctx.setTimer(T.intro, () => this.beginStep());
  }

  private beginStep() {
    this.phase = 'step';
    this.pending.clear();
    const kind = this.kindOf(this.step);
    this.ctx.music('think');
    this.ctx.line(kind);
    this.collector = new Collector(this.ctx, () => this.active(), () => this.endStep());
    this.ctx.setTimer(T[kind], () => this.collector?.finish());
  }

  private endStep() {
    const kind = this.kindOf(this.step);
    for (const id of this.order) {
      const chain = this.chains[this.chainFor(id)];
      const got = this.pending.get(id);
      if (got) chain.push(got);
      else if (kind === 'draw') chain.push({ type: 'drawing', author: id, drawing: { strokes: [] }, laughs: new Set() });
      else chain.push({ type: 'text', author: id, text: kind === 'write' ? (this.suggestions.get(id) ?? '...') : '(no idea)', laughs: new Set() });
    }
    this.step++;
    if (this.step < this.steps) this.beginStep();
    else this.beginShowcase();
  }

  // ------------------------------------------------------------- showcase

  private beginShowcase() {
    this.phase = 'showcase';
    this.ctx.music('party');
    this.ctx.line('showcase');
    for (const chain of this.chains) for (const e of chain) if (e.type === 'text') this.ctx.prepare(e.text!);
    this.chainIdx = 0;
    this.shown = 0;
    this.ctx.setTimer(T.chainGap + 2, () => this.showNext());
  }

  private showNext() {
    const chain = this.chains[this.chainIdx];
    if (!chain) return this.finish();
    if (this.shown >= chain.length) {
      this.chainIdx++;
      this.shown = 0;
      if (this.chainIdx >= this.chains.length) return this.finish();
      return this.ctx.setTimer(T.chainGap, () => this.showNext());
    }
    const e = chain[this.shown++];
    if (this.shown === 1) this.ctx.line('chainStart', { name: this.name(this.order[this.chainIdx]) });
    if (e.type === 'text') this.ctx.narrate(e.text!);
    else this.ctx.line('drawing', { name: this.name(e.author) });
    this.ctx.update();
    this.ctx.setTimer(e.type === 'text' ? T.showText : T.showDrawing, () => this.showNext());
  }

  private currentEntry(): Entry | null {
    if (this.phase !== 'showcase' || this.shown === 0) return null;
    return this.chains[this.chainIdx]?.[this.shown - 1] ?? null;
  }

  private finish() {
    this.phase = 'end';
    this.ctx.cue('winner');
    this.ctx.line('winner', { name: this.scoreRows()[0].name });
  }

  onAction(playerId: string, raw: unknown) {
    const a = raw as Action;
    if (!a) return;
    if (a.type === 'laugh' && this.phase === 'showcase') {
      const e = this.currentEntry();
      if (e && e.author !== playerId && !e.laughs.has(playerId)) {
        e.laughs.add(playerId);
        this.add(e.author, LAUGH);
        if (e.laughs.size === 1) this.ctx.cue('roast'); // one sound per moment, not per tap
      }
      return;
    }
    if (this.phase !== 'step' || !this.collector?.isExpected(playerId) || this.collector.done) return;
    const kind = this.kindOf(this.step);
    if (a.type === 'text' && kind !== 'draw') {
      const text = cleanText(a.text, MAX_LEN);
      if (!text) return;
      this.pending.set(playerId, { type: 'text', author: playerId, text, laughs: new Set() });
      this.collector.submit(playerId, true);
    } else if (a.type === 'drawing' && kind === 'draw') {
      const drawing = cleanDrawing(a.drawing);
      if (!drawing) return;
      this.pending.set(playerId, { type: 'drawing', author: playerId, drawing, laughs: new Set() });
      this.collector.submit(playerId, true);
    }
  }

  onPlayerStatus() {
    this.collector?.check();
  }

  // ---------------------------------------------------------------- views

  hostView(): HostView {
    const chain = this.chains[this.chainIdx] ?? [];
    return {
      phase: this.phase,
      step: this.step + 1,
      steps: this.steps,
      kind: this.kindOf(Math.min(this.step, this.steps - 1)),
      waitingOn: this.phase === 'step' ? (this.collector?.waiting() ?? []).map((id) => this.who(id)) : [],
      chainIndex: this.chainIdx + 1,
      chainCount: this.chains.length,
      owner: this.phase === 'showcase' && this.order[this.chainIdx] ? this.who(this.order[this.chainIdx]) : null,
      items:
        this.phase === 'showcase'
          ? chain.slice(0, this.shown).map((e) => ({ type: e.type, author: this.who(e.author), text: e.text, drawing: e.drawing, laughs: e.laughs.size }))
          : [],
      scores: this.scoreRows(),
    };
  }

  playerView(id: string): PlayerView {
    const wait = (title: string, subtitle?: string): PlayerView => ({ screen: 'wait', title, subtitle });
    switch (this.phase) {
      case 'intro':
        return wait('Get ready to scribble!', 'Look at the TV');
      case 'step': {
        if (this.pending.has(id)) return wait('Passed it on!', 'Waiting for the slowpokes...');
        if (!this.order.includes(id)) return wait('Watch the TV');
        const kind = this.kindOf(this.step);
        const key = `s${this.step}`;
        if (kind === 'write') return { screen: 'write', suggestion: this.suggestions.get(id) ?? '', key };
        const prev = this.chains[this.chainFor(id)].at(-1);
        if (kind === 'draw') return { screen: 'draw', prompt: prev?.text ?? 'Anything you like!', key };
        return { screen: 'describe', drawing: prev?.drawing ?? { strokes: [] }, key };
      }
      case 'showcase': {
        const e = this.currentEntry();
        return {
          screen: 'showcase',
          canLaugh: !!e && e.author !== id,
          laughed: !!e?.laughs.has(id),
          mine: e?.author === id,
          key: `${this.chainIdx}-${this.shown}`,
        };
      }
      case 'end':
        return this.endView(id);
    }
  }
}

const definition: GameDefinition = {
  id: 'scribble-relay',
  name: 'Scribble Relay',
  tagline: 'Write, draw, describe, repeat. Watch the story fall apart.',
  emoji: '🖍️',
  accent: '#4ade80',
  minPlayers: 4,
  maxPlayers: 8,
  lines,
  create: (ctx) => new ScribbleRelay(ctx),
};
export default definition;
