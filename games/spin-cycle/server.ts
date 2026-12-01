// SPIN CYCLE: answer trivia on your phone to earn wedges, put them on one big shared wheel,
// then the round's best answerer flicks to spin it. The wedge it lands on pays its owner (and
// the ones either side a little). First to the target wins. Rules live in rules.ts.

import type { GameContext, GameDefinition } from '../../server/sdk/types.ts';
import { BaseGame } from '../../server/sdk/base.ts';
import { Collector, shuffle } from '../../server/sdk/helpers.ts';
import content from './content.json' with { type: 'json' };
import { lines } from './lines.ts';
import {
  anywhereToPlace,
  answerText,
  canPlace,
  cleanAnswer,
  land,
  newWheel,
  place,
  slotValue,
  spinFrom,
  WHEEL,
  wedgesFor,
  type Kind,
  type Outcome,
  type Question,
  type Spin,
} from './rules.ts';
import type { Action, HostView, Phase, PlayerView, PublicQuestion, WheelSlot } from './types.ts';

const T = { intro: 13, question: 20, reveal: 7, place: 15, spinWait: 12, result: 7 };
const KINDS: Kind[] = ['choice', 'pickAll', 'closest', 'order'];

/** Shuffled decks of each kind of question; options are shuffled each time one is asked. */
function decks(): Record<Kind, Question[]> {
  return {
    choice: shuffle(content.choice).map((c) => {
      const options = shuffle([c.right, ...c.wrong]);
      return { kind: 'choice', q: c.q, options, answer: options.indexOf(c.right) };
    }),
    pickAll: shuffle(content.pickAll).map((c) => {
      const options = shuffle([...c.right, ...c.wrong]);
      return { kind: 'pickAll', q: c.q, options, answers: c.right.map((r) => options.indexOf(r)) };
    }),
    closest: shuffle(content.closest).map((c) => ({ kind: 'closest', q: c.q, answer: c.answer, unit: c.unit })),
    order: shuffle(content.order).map((c) => ({ kind: 'order', q: c.q, items: c.items, from: c.from, to: c.to })),
  };
}

class SpinCycle extends BaseGame {
  private phase: Phase = 'intro';
  private round = 0;
  private wheel = newWheel();
  private pos = 0;
  private deck = decks();
  private q: Question | null = null;
  private shown: PublicQuestion | null = null;
  /** Answers in the order they came in. */
  private answers = new Map<string, unknown>();
  private earned = new Map<string, number>();
  private left = new Map<string, number>();
  private spinner: string | null = null;
  private spin: (Spin & { startAt: number }) | null = null;
  private outcome: Outcome | null = null;
  private collector: Collector<boolean> | null = null;
  private timeouts = new Set<ReturnType<typeof setTimeout>>();

  constructor(ctx: GameContext) {
    super(ctx);
  }

  dispose() {
    for (const t of this.timeouts) clearTimeout(t);
    this.timeouts.clear();
  }

  private later(ms: number, fn: () => void) {
    const t = setTimeout(() => {
      this.timeouts.delete(t);
      try {
        fn();
      } catch (err) {
        console.error('[spin-cycle] timer failed:', err);
      }
      this.ctx.update();
    }, ms);
    this.timeouts.add(t);
  }

  start() {
    this.ctx.cue('start');
    this.ctx.music('party');
    this.ctx.line('intro', { target: WHEEL.target });
    this.ctx.setTimer(T.intro, () => this.nextRound());
  }

  // ------------------------------------------------------------------ question

  private nextRound() {
    this.round++;
    this.markRound();
    const kind = KINDS[(this.round - 1) % KINDS.length];
    if (!this.deck[kind].length) this.deck = decks();
    this.q = this.deck[kind].pop()!;
    this.shown = publicQuestion(this.q);
    this.answers = new Map();
    this.earned = new Map();
    this.outcome = null;
    this.spin = null;
    this.phase = 'question';
    this.ctx.music('think');
    this.ctx.narrate(this.q.q);
    this.collector = new Collector(this.ctx, () => this.active(), () => this.reveal());
    this.ctx.setTimer(T.question, () => this.collector?.finish());
  }

  private reveal() {
    const q = this.q!;
    this.phase = 'reveal';
    this.ctx.music(null);
    this.earned = wedgesFor(q, [...this.answers].map(([id, answer]) => ({ id, answer })));
    // The spinner: most wedges; ties go to whoever answered first.
    const order = [...this.answers.keys()];
    const best = [...this.earned].filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]))[0];
    const active = this.active();
    this.spinner = best?.[0] ?? active[Math.floor(Math.random() * active.length)] ?? null;
    this.ctx.cue('reveal');
    this.ctx.line('reveal', { answer: answerText(q) });
    this.ctx.setTimer(T.reveal, () => this.startPlacing());
  }

  // ------------------------------------------------------------------ placing

  private startPlacing() {
    this.left = new Map();
    for (const [id, w] of this.earned) {
      if (w <= 0) continue;
      if (anywhereToPlace(this.wheel, id)) this.left.set(id, w);
      else this.add(id, w * WHEEL.banked); // nowhere to put them: banked
    }
    if (!this.left.size) return this.startSpin();
    this.phase = 'place';
    this.ctx.line('place');
    this.collector = new Collector(this.ctx, () => [...this.left.keys()].filter((id) => !this.ctx.isGone(id)), () => this.finishPlacing());
    this.ctx.setTimer(T.place, () => this.collector?.finish());
  }

  /** Time's up: any wedges not placed go somewhere sensible for you (your own first). */
  private finishPlacing() {
    for (const [id, n] of this.left) {
      for (let k = 0; k < n; k++) {
        const own = this.wheel.map((_, i) => i).filter((i) => this.wheel[i].owner === id && canPlace(this.wheel, id, i));
        const free = this.wheel.map((_, i) => i).filter((i) => canPlace(this.wheel, id, i));
        const pick = own[0] ?? free[Math.floor(Math.random() * free.length)];
        if (pick === undefined) this.add(id, WHEEL.banked);
        else place(this.wheel, id, pick);
      }
    }
    this.left = new Map();
    this.startSpin();
  }

  // ------------------------------------------------------------------ spinning

  private startSpin() {
    this.phase = 'spin';
    this.spin = null;
    if (!this.spinner || this.ctx.isGone(this.spinner)) {
      const active = this.active();
      this.spinner = active[Math.floor(Math.random() * active.length)] ?? null;
    }
    this.ctx.music('tense');
    if (this.spinner) this.ctx.line('spin', { name: this.name(this.spinner) });
    // Nobody flicks in time: it spins itself.
    this.ctx.setTimer(T.spinWait, () => this.doSpin(0.35 + Math.random() * 0.4));
  }

  private doSpin(strength: number) {
    if (this.phase !== 'spin' || this.spin) return;
    this.ctx.clearTimer();
    const s = spinFrom(this.pos, strength);
    this.spin = { ...s, startAt: Date.now() + 300 };
    this.later(300 + s.ms + 500, () => this.resolve());
  }

  private resolve() {
    const s = this.spin!;
    this.pos = s.to % WHEEL.slots;
    const spinner = this.spinner ?? '';
    this.outcome = land(this.wheel, s.landed, spinner, this.scores);
    for (const p of this.outcome.pays) this.add(p.id, p.points);
    this.phase = 'result';
    this.ctx.music('party');
    const owner = this.outcome.pays.find((p) => p.why === 'landed');
    if (this.outcome.rotten) {
      this.ctx.cue('lie');
      this.ctx.line('rotten', { name: this.name(spinner) });
    } else if (this.outcome.kind === 'steal') {
      this.ctx.cue('roast');
      this.ctx.line(this.outcome.robbed ? 'steal' : 'nothing', { name: this.name(spinner), victim: this.outcome.robbed ? this.name(this.outcome.robbed) : '' });
    } else if (owner) {
      this.ctx.cue(this.outcome.kind === 'golden' ? 'sweep' : 'truth');
      this.ctx.line(this.outcome.kind === 'golden' ? 'golden' : 'landed', { name: this.name(owner.id), points: owner.points });
    } else this.ctx.line('nothing', { name: this.name(spinner) });
    // Someone's over the target and in the lead on their own: game over. (A tie at the top plays on.)
    const [top, next] = this.scoreRows();
    this.ctx.setTimer(T.result, () => (top && top.score >= WHEEL.target && (!next || next.score < top.score) ? this.finish() : this.nextRound()));
  }

  private finish() {
    this.phase = 'end';
    this.dispose();
    this.ctx.music('party');
    this.ctx.cue('winner');
    this.ctx.line('winner', { name: this.scoreRows()[0].name });
  }

  onAction(id: string, raw: unknown) {
    const a = raw as Action;
    if (!a) return;
    if (a.type === 'answer' && this.phase === 'question' && this.q && this.collector?.isExpected(id) && !this.answers.has(id)) {
      const answer = cleanAnswer(this.q, a.answer);
      if (answer === null) return;
      this.answers.set(id, answer);
      this.collector.submit(id, true);
    } else if (a.type === 'place' && this.phase === 'place' && this.left.get(id)) {
      if (!Number.isInteger(a.slot) || !place(this.wheel, id, a.slot)) return;
      const n = this.left.get(id)! - 1;
      if (n > 0 && anywhereToPlace(this.wheel, id)) return void this.left.set(id, n);
      if (n > 0) this.add(id, n * WHEEL.banked);
      this.left.delete(id);
      this.collector?.check(); // (they're no longer expected, so check whether everyone's done)
    } else if (a.type === 'spin' && this.phase === 'spin' && id === this.spinner) {
      const s = Number(a.strength);
      if (Number.isFinite(s)) this.doSpin(s);
    }
  }

  onPlayerStatus() {
    this.collector?.check();
  }

  // ------------------------------------------------------------------ views

  private wheelView(): WheelSlot[] {
    return this.wheel.map((s) => ({ kind: s.kind, owner: s.owner ? this.who(s.owner) : null, level: s.level, value: slotValue(s) }));
  }

  hostView(): HostView {
    const q = this.q;
    const said = (id: string) => {
      const a = this.answers.get(id);
      if (a === undefined || !q) return '—';
      if (q.kind === 'choice') return q.options[a as number];
      if (q.kind === 'pickAll') return (a as number[]).map((i) => q.options[i]).join(', ') || '(none)';
      if (q.kind === 'closest') return (a as number).toLocaleString('en-US');
      return (a as string[]).join(' → ');
    };
    const o = this.outcome;
    return {
      phase: this.phase,
      round: this.round,
      target: WHEEL.target,
      question: this.phase === 'intro' ? null : this.shown,
      answer: q && this.phase !== 'question' ? answerText(q) : null,
      answered: [...this.answers.keys()].map((id) => this.who(id)),
      waitingOn: (this.phase === 'question' || this.phase === 'place') && this.collector ? this.collector.waiting().map((id) => this.who(id)) : [],
      earned: this.phase === 'reveal' ? [...this.earned].map(([id, wedges]) => ({ who: this.who(id), wedges, said: said(id) })).sort((a, b) => b.wedges - a.wedges) : [],
      wheel: this.wheelView(),
      pos: this.pos,
      spin: this.spin,
      spinner: this.spinner ? this.who(this.spinner) : null,
      outcome: o
        ? { kind: o.kind, pays: o.pays.map((p) => ({ who: this.who(p.id), points: p.points, why: p.why })), rotten: o.rotten ? this.who(o.rotten) : null, robbed: o.robbed ? this.who(o.robbed) : null }
        : null,
      scores: this.scoreRows(),
    };
  }

  playerView(id: string): PlayerView {
    const wait = (title: string, subtitle?: string): PlayerView => ({ screen: 'wait', title, subtitle });
    switch (this.phase) {
      case 'intro':
        return wait('Get ready!', 'Look at the TV');
      case 'question':
        if (this.answers.has(id)) return wait('Locked in!', 'Waiting for everyone else...');
        if (!this.collector?.isExpected(id)) return wait('Next round is yours', 'Watch the TV');
        return { screen: 'question', key: `q${this.round}`, question: this.shown! };
      case 'reveal': {
        const w = this.earned.get(id) ?? 0;
        return { screen: 'result', title: w ? `+${w} wedge${w === 1 ? '' : 's'}` : 'No wedges', subtitle: this.q ? `Answer: ${answerText(this.q)}` : '' };
      }
      case 'place': {
        const left = this.left.get(id) ?? 0;
        if (!left) return wait('Wedges placed!', 'Watch the wheel fill up');
        return { screen: 'place', key: `p${this.round}`, wheel: this.wheelView(), left, me: id };
      }
      case 'spin':
        if (id === this.spinner && !this.spin) return { screen: 'spin', key: `s${this.round}` };
        return wait(this.spin ? 'Spinning!' : `${this.spinner ? this.name(this.spinner) : 'Someone'} is spinning!`, 'Watch the TV');
      case 'result': {
        const g = this.gained(id);
        return { screen: 'result', title: g > 0 ? `+${g}` : g < 0 ? `${g}` : '+0', subtitle: 'Look at the wheel!' };
      }
      case 'end':
        return this.endView(id);
    }
  }
}

function publicQuestion(q: Question): PublicQuestion {
  switch (q.kind) {
    case 'choice':
    case 'pickAll':
      return { kind: q.kind, q: q.q, options: q.options };
    case 'closest':
      return { kind: 'closest', q: q.q, unit: q.unit };
    case 'order':
      return { kind: 'order', q: q.q, items: shuffle(q.items), from: q.from, to: q.to };
  }
}

const definition: GameDefinition = {
  id: 'spin-cycle',
  name: 'Spin Cycle',
  tagline: 'Win trivia wedges, then spin the giant wheel. First to the target wins.',
  emoji: '🎡',
  accent: '#f4a261',
  minPlayers: 2,
  maxPlayers: 8,
  lines,
  create: (ctx) => new SpinCycle(ctx),
};
export default definition;
