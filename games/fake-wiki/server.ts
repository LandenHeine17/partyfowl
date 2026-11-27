// FAKE WIKI: everyone gets an obscure real fact with a blank and writes a believable lie.
// Then everyone tries to pick the truth out of the lies.
//
// Points: finding the truth = 1000. Each player your lie fools = 500. The last question is doubled.

import type { GameContext, GameDefinition, GameInstance } from '../../server/sdk/types.ts';
import { Collector, cleanText, normalize, pick, shuffle } from '../../server/sdk/helpers.ts';
import content from './content.json' with { type: 'json' };
import type { Action, Article, HostView, OptionCard, Phase, PlayerView, ScoreRow, Who } from './types.ts';
import { lines } from './lines.ts';

const QUESTIONS = 5;
const T = { intro: 12, write: 60, pick: 25, revealStep: 4, scores: 7 };
const MAX_LEN = 40;
const TRUTH_POINTS = 1000;
const FOOL_POINTS = 500;
const MIN_OPTIONS = 4; // pad with "house lies" if fewer players wrote one

interface Fact {
  topic: string;
  text: string;
  answer: string;
  alts: string[];
  decoys: string[];
}

interface Option {
  id: string;
  text: string;
  truth: boolean;
  authors: string[]; // player ids; empty = house lie
}

class FakeWiki implements GameInstance {
  private phase: Phase = 'intro';
  private facts: Fact[];
  private q = 0; // index into facts
  private lies = new Map<string, string>(); // player -> lie
  private rejected = new Map<string, number>(); // player -> how many lies bounced for being true
  private options: Option[] = [];
  private picks = new Map<string, string>(); // player -> option id
  private revealOrder: string[] = [];
  private revealStep = -1;
  private scores = new Map<string, number>();
  private before = new Map<string, number>();
  private writes: Collector<string> | null = null;
  private choosing: Collector<string> | null = null;

  constructor(private ctx: GameContext) {
    this.facts = shuffle(content.facts as Fact[]).slice(0, QUESTIONS);
    for (const p of ctx.players) this.scores.set(p.id, 0);
  }

  private get fact() {
    return this.facts[this.q];
  }
  private get final() {
    return this.q === this.facts.length - 1;
  }
  private get mult() {
    return this.final ? 2 : 1;
  }

  // ------------------------------------------------------------- flow

  start() {
    this.ctx.cue('start');
    this.ctx.line('intro');
    this.ctx.setTimer(T.intro, () => this.beginQuestion());
  }

  private beginQuestion() {
    this.phase = 'write';
    this.before = new Map(this.scores);
    this.lies.clear();
    this.rejected.clear();
    this.picks.clear();
    this.options = [];
    this.revealStep = -1;
    this.ctx.music('think');
    this.ctx.line(this.final ? 'writeFinal' : 'write');
    this.ctx.narrate(`${this.fact.topic}. ${this.fact.text}`);
    this.writes = new Collector<string>(this.ctx, () => this.ctx.activeIds(), () => this.beginPick());
    this.ctx.setTimer(T.write, () => this.writes?.finish());
  }

  private isTrue(text: string): boolean {
    const n = normalize(text);
    return [this.fact.answer, ...this.fact.alts].some((a) => normalize(a) === n);
  }

  private beginPick() {
    // Merge identical lies so two people who wrote the same thing share credit.
    const byText = new Map<string, Option>();
    for (const [pid, lie] of this.lies) {
      const key = normalize(lie);
      const existing = byText.get(key);
      if (existing) existing.authors.push(pid);
      else byText.set(key, { id: '', text: lie, truth: false, authors: [pid] });
    }
    const options: Option[] = [...byText.values()];
    // Pad with house lies so there's always something to choose from.
    for (const decoy of shuffle(this.fact.decoys)) {
      if (options.length + 1 >= MIN_OPTIONS) break;
      if (!byText.has(normalize(decoy))) options.push({ id: '', text: decoy, truth: false, authors: [] });
    }
    options.push({ id: '', text: this.fact.answer, truth: true, authors: [] });
    this.options = shuffle(options).map((o, i) => ({ ...o, id: `o${i}` }));

    this.phase = 'pick';
    this.ctx.music('tense');
    this.ctx.narrate(`Is it... ${this.options.map((o) => o.text).join('? ... ')}?`);
    this.ctx.line('pick');
    this.choosing = new Collector<string>(this.ctx, () => this.ctx.activeIds(), () => this.beginReveal());
    this.ctx.setTimer(T.pick, () => this.choosing?.finish());
  }

  private beginReveal() {
    // Score everything up front; the TV reveals it step by step.
    for (const [picker, optionId] of this.picks) {
      const o = this.options.find((x) => x.id === optionId);
      if (!o) continue;
      if (o.truth) this.add(picker, TRUTH_POINTS * this.mult);
      else for (const author of o.authors) this.add(author, FOOL_POINTS * this.mult);
    }
    // Reveal picked lies (least picked first), then the truth.
    const count = (id: string) => [...this.picks.values()].filter((x) => x === id).length;
    this.revealOrder = [
      ...this.options
        .filter((o) => !o.truth && count(o.id) > 0)
        .sort((a, b) => count(a.id) - count(b.id))
        .map((o) => o.id),
      this.options.find((o) => o.truth)!.id,
    ];
    this.phase = 'reveal';
    this.revealStep = -1;
    this.nextRevealStep();
  }

  private nextRevealStep() {
    this.revealStep++;
    if (this.revealStep >= this.revealOrder.length) return this.afterQuestion();
    const o = this.options.find((x) => x.id === this.revealOrder[this.revealStep])!;
    const pickers = this.pickersOf(o.id);
    const names = (ids: string[]) => ids.map((id) => this.name(id)).join(' and ');
    if (o.truth) {
      if (pickers.length === 0) {
        this.ctx.cue('nobody');
        this.ctx.line('truthNone', { answer: o.text });
      } else {
        this.ctx.cue('truth');
        if (pickers.length === this.picks.size) this.ctx.line('truthAll');
        else this.ctx.line('truthSome', { names: names(pickers) });
      }
    } else {
      this.ctx.cue('lie');
      if (o.authors.length === 0) this.ctx.line('houseLie');
      else if (pickers.length > 1) this.ctx.line('lieMany', { authors: names(o.authors), count: pickers.length });
      else this.ctx.line('lie', { authors: names(o.authors) });
    }
    this.ctx.setTimer(o.truth ? T.revealStep + 2 : T.revealStep, () => this.nextRevealStep());
  }

  private afterQuestion() {
    if (this.final) return this.finish();
    this.phase = 'scores';
    this.ctx.music('party');
    const rows = this.scoreRows();
    this.ctx.line('scores', { leader: rows[0].name });
    void this.aiQuip(rows);
    this.ctx.setTimer(T.scores, () => {
      this.q++;
      this.beginQuestion();
    });
  }

  private async aiQuip(rows: ScoreRow[]) {
    if (!this.ctx.aiOn) return;
    const q = this.q;
    const fooled = this.options
      .filter((o) => !o.truth && o.authors.length && this.pickersOf(o.id).length)
      .map((o) => `"${o.text}" by ${o.authors.map((a) => this.name(a)).join(' & ')}`)
      .join('; ');
    const line = await this.ctx.ai.text(
      `${this.ctx.hostStyle} The game is a bluffing game called Fake Wiki. In ONE short sentence (max 25 words), roast or hype the players.
The real fact was: "${this.fact.text.replace('___', this.fact.answer)}".
${fooled ? `Lies that fooled people: ${fooled}.` : 'Nobody got fooled this time.'}
Standings: ${rows.map((r, i) => `${i + 1}. ${r.name} (${r.score})`).join(', ')}.
Playful, never mean. Reply with only the sentence.`,
      6_000,
    );
    if (line && this.phase === 'scores' && this.q === q) this.ctx.say(line.replace(/^["']|["']$/g, ''));
  }

  private finish() {
    this.phase = 'end';
    this.ctx.music('party');
    const winner = this.scoreRows()[0];
    this.ctx.cue('winner');
    this.ctx.line('winner', { name: winner.name });
  }

  // ---------------------------------------------------------- actions

  onAction(playerId: string, raw: unknown) {
    const action = raw as Action;
    if (!action || typeof action !== 'object') return;

    if (action.type === 'lie' && this.phase === 'write' && this.writes?.isExpected(playerId)) {
      const text = cleanText(action.text, MAX_LEN);
      if (!text) return;
      if (this.isTrue(text)) {
        this.rejected.set(playerId, (this.rejected.get(playerId) ?? 0) + 1);
        return;
      }
      this.lies.set(playerId, text);
      this.writes.submit(playerId, text);
    } else if (action.type === 'pick' && this.phase === 'pick' && this.choosing?.isExpected(playerId)) {
      const o = this.options.find((x) => x.id === action.option);
      if (!o || o.authors.includes(playerId)) return; // can't pick your own lie
      this.picks.set(playerId, o.id);
      this.choosing.submit(playerId, o.id);
    }
  }

  onPlayerStatus() {
    this.writes?.check();
    this.choosing?.check();
  }

  // ------------------------------------------------------------ views

  private add(id: string, pts: number) {
    this.scores.set(id, (this.scores.get(id) ?? 0) + pts);
  }
  private name(id: string) {
    return this.ctx.player(id)?.name ?? '???';
  }
  private who(id: string): Who {
    const p = this.ctx.player(id);
    return { id, name: p?.name ?? '???', color: p?.color ?? '#888' };
  }
  private pickersOf(optionId: string): string[] {
    return [...this.picks].filter(([, o]) => o === optionId).map(([p]) => p);
  }
  private scoreRows(): ScoreRow[] {
    return this.ctx.players
      .map((p) => ({ ...this.who(p.id), score: this.scores.get(p.id) ?? 0, delta: (this.scores.get(p.id) ?? 0) - (this.before.get(p.id) ?? 0) }))
      .sort((a, b) => b.score - a.score);
  }
  private article(): Article {
    return { topic: this.fact.topic, text: this.fact.text };
  }

  hostView(): HostView {
    const revealed = new Set(this.revealOrder.slice(0, this.revealStep + 1));
    const truthShown = this.phase === 'reveal' && revealed.has(this.options.find((o) => o.truth)?.id ?? '');
    const options: OptionCard[] = this.options.map((o) => {
      const card: OptionCard = { id: o.id, text: o.text };
      if (this.phase === 'reveal' && (revealed.has(o.id) || truthShown)) {
        const pickers = this.pickersOf(o.id);
        Object.assign(card, {
          revealed: true,
          isTruth: o.truth,
          authors: o.authors.map((a) => this.who(a)),
          pickers: pickers.map((p) => this.who(p)),
          points: (o.truth ? TRUTH_POINTS : FOOL_POINTS * pickers.length) * this.mult,
        });
      }
      return card;
    });
    const waitingOn =
      this.phase === 'write' ? (this.writes?.waiting() ?? []) : this.phase === 'pick' ? (this.choosing?.waiting() ?? []) : [];
    return {
      phase: this.phase,
      question: this.q + 1,
      totalQuestions: this.facts.length,
      final: this.final,
      article: this.phase === 'intro' ? null : this.article(),
      options: this.phase === 'pick' || this.phase === 'reveal' ? options : [],
      spotlight: this.phase === 'reveal' ? (this.revealOrder[this.revealStep] ?? null) : null,
      waitingOn: waitingOn.map((id) => this.who(id)),
      scores: this.scoreRows(),
    };
  }

  playerView(id: string): PlayerView {
    const wait = (title: string, subtitle?: string): PlayerView => ({ screen: 'wait', title, subtitle });
    switch (this.phase) {
      case 'intro':
        return wait('Get ready to lie!', 'Look at the TV');
      case 'write':
        if (this.lies.has(id)) return wait('Lie submitted!', 'Practice your poker face...');
        {
          const n = this.rejected.get(id) ?? 0;
          const error = n ? "Whoa, that's actually the real answer! Write a lie instead." : null;
          return { screen: 'write', article: this.article(), error, rejections: n, maxLength: MAX_LEN };
        }
      case 'pick':
        if (!this.choosing?.isExpected(id)) return wait('Watch the TV');
        return {
          screen: 'pick',
          article: this.article(),
          options: this.options.filter((o) => !o.authors.includes(id)).map((o) => ({ id: o.id, text: o.text })),
          choice: this.picks.get(id) ?? null,
        };
      case 'reveal':
      case 'scores': {
        // Don't spoil the TV: show your result only once the truth is out.
        if (this.phase === 'reveal' && this.revealStep < this.revealOrder.length - 1) return wait('Eyes on the TV...', 'The truth is coming out.');
        const choice = this.options.find((o) => o.id === this.picks.get(id));
        const mine = this.options.find((o) => o.authors.includes(id));
        const fooled = mine ? this.pickersOf(mine.id).length : 0;
        const parts = [
          !choice ? "You didn't pick anything." : choice.truth ? 'You found the truth!' : 'You got fooled!',
          mine ? (fooled ? `Your lie fooled ${fooled} ${fooled === 1 ? 'person' : 'people'}.` : 'Nobody fell for your lie.') : '',
        ];
        return {
          screen: 'result',
          title: `+${(this.scores.get(id) ?? 0) - (this.before.get(id) ?? 0)}`,
          subtitle: parts.filter(Boolean).join(' '),
          good: !!choice?.truth || fooled > 0,
        };
      }
      case 'end': {
        const rows = this.scoreRows();
        const me = rows.find((r) => r.id === id);
        return { screen: 'end', rank: rows.filter((r) => r.score > (me?.score ?? 0)).length + 1, score: me?.score ?? 0, players: rows.length };
      }
    }
  }
}

const definition: GameDefinition = {
  id: 'fake-wiki',
  name: 'Fake Wiki',
  tagline: 'Fill in the blank with a convincing lie. Then find the real fact.',
  emoji: '📖',
  accent: '#4361ee',
  minPlayers: 3,
  maxPlayers: 8,
  lines,
  create: (ctx) => new FakeWiki(ctx),
};
export default definition;
