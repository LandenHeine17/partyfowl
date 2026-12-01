// SURVEY US: everyone privately ranks their top 5 of 10 choices for 3 survey questions.
// Then, one question at a time, everyone predicts the GROUP's top 3 in order, and the group's
// top 5 goes up on a game-show board. Rules (ranking, scoring) live in rules.ts.

import type { GameContext, GameDefinition } from '../../server/sdk/types.ts';
import { BaseGame } from '../../server/sdk/base.ts';
import { Collector, shuffle } from '../../server/sdk/helpers.ts';
import content from './content.json' with { type: 'json' };
import { lines } from './lines.ts';
import { cleanRanking, PREDICT, RANK, rankChoices, scorePrediction, type Ranked } from './rules.ts';
import type { Action, HostView, Phase, PlayerView, Prediction, Slot } from './types.ts';

const QUESTIONS = 3;
const BOARD = 5;
const T = { intro: 12, survey: 75, predict: 30, revealStep: 2.2, scores: 9 };

interface Question {
  q: string;
  choices: string[];
}

class SurveyUs extends BaseGame {
  private phase: Phase = 'intro';
  private questions: Question[];
  private q = -1;
  /** Each player's top-5 ranking, per question (in question order). */
  private survey = new Map<string, string[][]>();
  /** Predictions of the group's top 3 for the current question. */
  private predictions = new Map<string, string[]>();
  /** The group's ranking of the current question's choices. */
  private ranked: Ranked[] = [];
  /** Board spots revealed so far, from the bottom. */
  private revealed = 0;
  /** Points for this question have been given out (after #1 is revealed). */
  private scored = false;
  private collector: Collector<boolean> | null = null;

  constructor(ctx: GameContext) {
    super(ctx);
    // Everyone sees the same choices in the same (shuffled) order.
    this.questions = shuffle(content.questions)
      .slice(0, QUESTIONS)
      .map((x) => ({ q: x.q, choices: shuffle(x.choices) }));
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
    this.collector = new Collector(this.ctx, () => this.active(), () => this.nextQuestion());
    this.ctx.setTimer(T.survey, () => this.collector?.finish());
  }

  // ----------------------------------------------------------- predict + board

  private nextQuestion() {
    this.q++;
    if (this.q >= this.questions.length) return this.finish();
    this.markRound();
    const { q, choices } = this.questions[this.q];
    this.ranked = rankChoices(
      choices,
      [...this.survey.values()].map((list) => list[this.q] ?? []),
    );
    this.predictions = new Map();
    this.revealed = 0;
    this.scored = false;
    this.phase = 'predict';
    this.ctx.music('tense');
    this.ctx.line('board', { question: q });
    for (const r of this.ranked.slice(0, BOARD)) this.ctx.prepare(r.choice);
    this.collector = new Collector(this.ctx, () => this.active(), () => this.revealBoard());
    this.ctx.setTimer(T.predict, () => this.collector?.finish());
  }

  private revealBoard() {
    this.phase = 'board';
    this.ctx.music('party');
    this.stepReveal();
  }

  /** Reveal the board from #5 up to #1; the narrator reads each one. Points go out with #1. */
  private stepReveal() {
    const shown = Math.min(BOARD, this.ranked.length);
    this.revealed++;
    const r = this.ranked[shown - this.revealed];
    if (this.revealed < shown) {
      if (r) this.ctx.narrate(r.choice);
      this.ctx.setTimer(T.revealStep, () => this.stepReveal());
      return;
    }
    this.ctx.cue('reveal');
    this.ctx.line('top', { answer: r?.choice ?? '' });
    this.scoreQuestion();
    this.ctx.setTimer(T.scores, () => this.nextQuestion());
  }

  private scoreQuestion() {
    const top = this.ranked.map((r) => r.choice);
    let perfect: string | null = null;
    for (const [id, picks] of this.predictions) {
      const { total } = scorePrediction(top, picks);
      this.add(id, total);
      if (total === 900 && !perfect) perfect = id;
    }
    this.scored = true;
    if (perfect) this.ctx.line('perfect', { name: this.name(perfect) });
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
    if (a.type === 'rank' && this.phase === 'survey') {
      const list = this.survey.get(playerId) ?? [];
      if (list.length >= this.questions.length) return;
      const picks = cleanRanking(a.picks, this.questions[list.length].choices, RANK);
      if (!picks) return;
      list.push(picks);
      this.survey.set(playerId, list);
      if (list.length >= this.questions.length) this.collector.submit(playerId, true);
    } else if (a.type === 'predict' && this.phase === 'predict') {
      if (this.predictions.has(playerId)) return;
      const picks = cleanRanking(a.picks, this.questions[this.q].choices, PREDICT);
      if (!picks) return;
      this.predictions.set(playerId, picks);
      this.collector.submit(playerId, true);
    }
  }

  onPlayerStatus() {
    this.collector?.check();
  }

  // ---------------------------------------------------------------- views

  hostView(): HostView {
    const question = this.questions[Math.max(0, this.q)];
    const shown = Math.min(BOARD, this.ranked.length);
    const board: Slot[] =
      this.phase === 'board'
        ? Array.from({ length: BOARD }, (_, i) => {
            const r = this.ranked[i];
            const visible = !!r && i < shown && i >= shown - this.revealed;
            const callers = (exact: boolean) =>
              visible && i < PREDICT
                ? [...this.predictions].filter(([, p]) => (exact ? p[i] === r.choice : p.includes(r.choice) && p[i] !== r.choice)).map(([id]) => this.who(id))
                : [];
            return { rank: i + 1, choice: visible ? r.choice : null, points: visible ? r.points : null, exact: callers(true), near: callers(false) };
          })
        : [];
    const top = this.ranked.map((r) => r.choice);
    const predictions: Prediction[] | null = this.scored
      ? [...this.predictions].map(([id, picks]) => {
          const s = scorePrediction(top, picks);
          return { who: this.who(id), picks: picks.map((choice, i) => ({ choice, hit: s.hits[i] })), points: s.total };
        })
      : null;
    return {
      phase: this.phase,
      qIndex: Math.max(0, this.q) + 1,
      qTotal: this.questions.length,
      question: this.phase === 'survey' || this.phase === 'intro' ? '' : (question?.q ?? ''),
      choices: this.phase === 'predict' || this.phase === 'board' ? (question?.choices ?? []) : [],
      board,
      predictions,
      waitingOn: this.phase === 'survey' || this.phase === 'predict' ? (this.collector?.waiting() ?? []).map((id) => this.who(id)) : [],
      scores: this.scoreRows(),
    };
  }

  playerView(id: string): PlayerView {
    const wait = (title: string, subtitle?: string): PlayerView => ({ screen: 'wait', title, subtitle });
    switch (this.phase) {
      case 'intro':
        return wait('Get ready!', 'Look at the TV');
      case 'survey': {
        if (!this.collector?.isExpected(id)) return wait('Survey in progress', 'You can play the next round');
        const done = this.survey.get(id)?.length ?? 0;
        if (done >= this.questions.length) return wait('Survey done!', 'Waiting for everyone else...');
        const { q, choices } = this.questions[done];
        return { screen: 'survey', question: q, choices, index: done + 1, total: this.questions.length, key: `s${done}` };
      }
      case 'predict': {
        const { q, choices } = this.questions[this.q];
        if (this.predictions.has(id)) return wait('Locked in!', 'Waiting for everyone else...');
        if (!this.collector?.isExpected(id)) return wait('Predictions are in', 'Watch the TV');
        return { screen: 'predict', question: q, choices, key: `p${this.q}` };
      }
      case 'board':
        return this.scored ? { screen: 'result', title: `+${this.gained(id)}`, subtitle: 'Look at the board!' } : wait('The survey says...', 'Look at the TV!');
      case 'end':
        return this.endView(id);
    }
  }
}

const definition: GameDefinition = {
  id: 'survey-us',
  name: 'Survey Us',
  tagline: "Rank your favorites, then predict the group's top 3.",
  emoji: '📋',
  accent: '#2a9d8f',
  minPlayers: 3,
  maxPlayers: 8,
  lines,
  create: (ctx) => new SurveyUs(ctx),
};
export default definition;
