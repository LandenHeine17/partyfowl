// SURVEY US: everyone privately answers 3 survey questions, then for each question
// the group's top answers go on a hidden board and everyone tries to guess them.

import type { GameContext, GameDefinition } from '../../server/sdk/types.ts';
import { BaseGame } from '../../server/sdk/base.ts';
import { Collector, cleanText, normalize, shuffle } from '../../server/sdk/helpers.ts';
import content from './content.json' with { type: 'json' };
import { lines } from './lines.ts';
import type { Action, FeedItem, HostView, Phase, PlayerView, Slot } from './types.ts';

const QUESTIONS = 3;
const SLOTS = 5;
const GUESSES = 3;
const T = { intro: 12, survey: 90, guess: 40, revealStep: 2.2, scores: 7 };
const PER_PERSON = 100; // first finder gets count × 100, later finders half

interface Group {
  label: string;
  members: string[]; // normalized answers
  people: Set<string>;
  finder: string | null;
  revealed: boolean;
}

/** Same answer? Exact after normalizing, or one contains the other (e.g. "pizza" / "pepperoni pizza"). */
function sameAnswer(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  return s.length >= 4 && l.includes(s);
}

class SurveyUs extends BaseGame {
  private phase: Phase = 'intro';
  private questions: string[];
  private q = -1;
  private survey = new Map<string, string[]>(); // player -> answers in question order
  private groups: Group[][] = [];
  private guesses = new Map<string, { text: string; hit: number | null; points: number }[]>();
  private feed: FeedItem[] = [];
  private revealed = 0; // board reveal step
  private collector: Collector<boolean> | null = null;

  constructor(ctx: GameContext) {
    super(ctx);
    this.questions = shuffle(content.questions).slice(0, QUESTIONS);
  }

  start() {
    this.ctx.cue('start');
    this.ctx.line('intro');
    this.ctx.setTimer(T.intro, () => this.startSurvey());
  }

  private startSurvey() {
    this.phase = 'survey';
    this.ctx.music('think');
    this.ctx.line('survey');
    this.collector = new Collector(this.ctx, () => this.active(), () => void this.tallyUp());
    this.ctx.setTimer(T.survey, () => this.collector?.finish());
  }

  // --------------------------------------------------------------- tallying

  private async tallyUp() {
    this.phase = 'tally';
    this.ctx.line('tally');
    this.ctx.update();
    this.groups = [];
    for (let i = 0; i < this.questions.length; i++) {
      const answers = [...this.survey].map(([pid, list]) => ({ pid, text: list[i] })).filter((a) => a.text);
      const groups = (this.ctx.aiOn && (await this.aiGroups(this.questions[i], answers))) || this.looseGroups(answers);
      this.groups.push(
        groups
          .sort((a, b) => b.people.size - a.people.size)
          .slice(0, SLOTS),
      );
    }
    this.q = -1;
    this.nextBoard();
  }

  private looseGroups(answers: { pid: string; text: string }[]): Group[] {
    const groups: Group[] = [];
    for (const a of answers) {
      const n = normalize(a.text);
      if (!n) continue;
      const g = groups.find((x) => x.members.some((m) => sameAnswer(m, n)));
      if (g) {
        g.members.push(n);
        g.people.add(a.pid);
      } else groups.push({ label: a.text, members: [n], people: new Set([a.pid]), finder: null, revealed: false });
    }
    return groups;
  }

  /** Optional: let AI merge answers that mean the same thing ("soda" / "pop"). */
  private async aiGroups(question: string, answers: { pid: string; text: string }[]): Promise<Group[] | null> {
    if (answers.length < 2) return null;
    const out = await this.ctx.ai.text(
      `Survey question: "${question}". Group these answers that mean the same thing (synonyms, spelling variants, same idea):
${answers.map((a, i) => `${i}: ${a.text}`).join('\n')}
Reply with ONLY a JSON array of groups, each an array of answer numbers, e.g. [[0,3],[1],[2,4]]. Every number exactly once.`,
      12_000,
    );
    try {
      const parsed = JSON.parse(out?.slice(out.indexOf('['), out.lastIndexOf(']') + 1) ?? '') as number[][];
      const seen = new Set(parsed.flat());
      if (seen.size !== answers.length || parsed.flat().length !== answers.length) return null;
      return parsed.map((idxs) => ({
        label: answers[idxs[0]].text,
        members: idxs.map((i) => normalize(answers[i].text)),
        people: new Set(idxs.map((i) => answers[i].pid)),
        finder: null,
        revealed: false,
      }));
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------------- boards

  private nextBoard() {
    this.q++;
    if (this.q >= this.questions.length) return this.finish();
    this.markRound();
    this.guesses = new Map(this.active().map((id) => [id, []]));
    this.feed = [];
    this.revealed = 0;
    this.phase = 'guess';
    this.ctx.music('tense');
    this.ctx.line('board', { question: this.questions[this.q] });
    for (const g of this.groups[this.q]) this.ctx.prepare(g.label);
    this.collector = new Collector(this.ctx, () => this.active(), () => this.revealBoard());
    this.ctx.setTimer(T.guess, () => this.collector?.finish());
  }

  private guess(pid: string, raw: string) {
    const list = this.guesses.get(pid);
    if (!list || list.length >= GUESSES) return;
    const text = cleanText(raw, 40);
    const n = normalize(text);
    if (!n || list.some((g) => normalize(g.text) === n)) return;
    const board = this.groups[this.q];
    const idx = board.findIndex((g) => g.members.some((m) => sameAnswer(m, n)));
    let points = 0;
    if (idx >= 0) {
      const g = board[idx];
      const first = !g.finder;
      points = g.people.size * PER_PERSON * (first ? 1 : 0.5);
      if (first) {
        g.finder = pid;
        g.revealed = true;
        this.ctx.cue('truth');
        this.ctx.line('found', { name: this.name(pid), answer: g.label });
      }
      this.add(pid, points);
    }
    list.push({ text, hit: idx >= 0 ? idx + 1 : null, points });
    this.feed = [{ who: this.who(pid), text, hit: idx >= 0 ? idx + 1 : null }, ...this.feed].slice(0, 8);
    if (list.length >= GUESSES) this.collector?.submit(pid, true);
  }

  private revealBoard() {
    this.phase = 'board';
    this.ctx.music('party');
    this.revealed = 0;
    this.stepReveal();
  }

  /** Reveal slots from the bottom up; the narrator reads them. */
  private stepReveal() {
    const board = this.groups[this.q];
    if (this.revealed >= board.length) {
      const top = board[0];
      if (top) {
        this.ctx.cue('reveal');
        this.ctx.line('top', { answer: top.label, count: top.people.size });
      }
      this.ctx.setTimer(T.scores, () => this.nextBoard());
      return;
    }
    this.revealed++;
    const g = board[board.length - this.revealed];
    if (g && g !== board[0]) this.ctx.narrate(g.label);
    this.ctx.setTimer(T.revealStep, () => this.stepReveal());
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
    if (a.type === 'answer' && this.phase === 'survey') {
      const list = this.survey.get(playerId) ?? [];
      if (list.length >= this.questions.length) return;
      list.push(cleanText(a.text, 40));
      this.survey.set(playerId, list);
      if (list.length >= this.questions.length) this.collector.submit(playerId, true);
    } else if (a.type === 'guess' && this.phase === 'guess') this.guess(playerId, a.text);
  }

  onPlayerStatus() {
    this.collector?.check();
  }

  // ---------------------------------------------------------------- views

  hostView(): HostView {
    const board = this.groups[this.q] ?? [];
    const showAll = this.phase === 'board';
    const slots: Slot[] = Array.from({ length: SLOTS }, (_, i) => {
      const g = board[i];
      const fromBottom = board.length - i; // reveal order
      const visible = !!g && (g.revealed || (showAll && fromBottom <= this.revealed));
      return {
        rank: i + 1,
        label: visible ? g.label : g ? null : '—',
        count: visible ? g.people.size : null,
        finder: g?.finder ? this.who(g.finder) : null,
      };
    });
    return {
      phase: this.phase,
      qIndex: Math.max(0, this.q) + 1,
      qTotal: this.questions.length,
      question: this.questions[Math.max(0, this.q)] ?? '',
      slots,
      feed: this.feed,
      waitingOn: this.phase === 'survey' ? (this.collector?.waiting() ?? []).map((id) => this.who(id)) : [],
      scores: this.scoreRows(),
    };
  }

  playerView(id: string): PlayerView {
    const wait = (title: string, subtitle?: string): PlayerView => ({ screen: 'wait', title, subtitle });
    switch (this.phase) {
      case 'intro':
        return wait('Get ready!', 'Look at the TV');
      case 'survey': {
        const done = this.survey.get(id)?.length ?? 0;
        if (done >= this.questions.length) return wait('Survey done!', 'Waiting for everyone else...');
        return { screen: 'survey', question: this.questions[done], index: done + 1, total: this.questions.length, key: `s${done}` };
      }
      case 'tally':
        return wait('Counting answers...', 'Look at the TV');
      case 'guess': {
        const list = this.guesses.get(id) ?? [];
        return { screen: 'guess', question: this.questions[this.q], guesses: list, left: GUESSES - list.length, key: `g${this.q}-${list.length}` };
      }
      case 'board':
      case 'scores':
        return { screen: 'result', title: `+${this.gained(id)}`, subtitle: 'Look at the board!' };
      case 'end':
        return this.endView(id);
    }
  }
}

const definition: GameDefinition = {
  id: 'survey-us',
  name: 'Survey Us',
  tagline: "Answer a quick survey, then guess the group's top answers.",
  emoji: '📋',
  accent: '#2a9d8f',
  minPlayers: 3,
  maxPlayers: 8,
  lines,
  create: (ctx) => new SurveyUs(ctx),
};
export default definition;
