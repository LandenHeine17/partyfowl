// CLUCK OFF: two players answer the same prompt, everyone else votes for the funnier one.
//
// Rounds 1 and 2: every player gets 2 prompts, and every prompt goes to exactly 2 players.
// Final round ("Final Flap"): one prompt for everybody, each player hands out up to 3 votes.

import type { GameContext, GameDefinition, GameInstance } from '../../server/sdk/types.ts';
import { Collector, cleanText, pick, shuffle } from '../../server/sdk/helpers.ts';
import content from './content.json' with { type: 'json' };
import type { Action, Card, HostView, Phase, PlayerView, ScoreRow, Who } from './types.ts';
import { lines } from './lines.ts';

const T = {
  intro: 12,
  answer: 80,
  vote: 20,
  reveal: 8,
  scores: 9,
  finalAnswer: 80,
  finalVote: 35,
  finalReveal: 14,
};
const MAX_LEN = 80;
const ROUND_POINTS = [0, 1000, 2000]; // split by vote share in rounds 1 and 2
const SWEEP_BONUS = [0, 250, 500];
const FINAL_POINTS_PER_VOTE = 400;
const FINAL_VOTES = 3;

interface Matchup {
  prompt: string;
  order: [string, string]; // option a, option b (shuffled so position gives nothing away)
  answers: Map<string, string>;
  votes: Map<string, string>; // voter -> author
  points: Map<string, number>;
  sweep: string | null;
}

class CluckOff implements GameInstance {
  private phase: Phase = 'intro';
  private round = 1;
  private queue: string[] = [];
  private promptsReady = false;
  private introOver = false;
  private matchups: Matchup[] = [];
  private current = 0;
  private scores = new Map<string, number>();
  private before = new Map<string, number>(); // scores at the start of the round, for deltas
  private answers: Collector<true> | null = null;
  private votes: Collector<unknown> | null = null;
  private finalPrompt = '';
  private finalAnswers = new Map<string, string>();
  private finalVotes = new Map<string, string[]>();
  private finalOptions: { id: string; author: string }[] = [];

  constructor(private ctx: GameContext) {
    for (const p of ctx.players) this.scores.set(p.id, 0);
  }

  // ------------------------------------------------------------- flow

  start() {
    this.ctx.cue('start');
    this.ctx.line('intro');
    this.ctx.setTimer(T.intro, () => this.endIntro());
    void this.loadPrompts();
  }

  private endIntro() {
    this.introOver = true;
    if (this.promptsReady) this.beginRound(1);
    else this.ctx.line('loading');
  }

  private async loadPrompts() {
    const ids = this.ctx.activeIds();
    const need = ids.length * 2 + 1 + 4; // two rounds + final + a few spares
    const pool = shuffle(this.ctx.settings.familyFriendly ? content.prompts : [...content.prompts, ...content.spicy]);
    let prompts: string[] = [];

    if (this.ctx.aiOn) {
      const theme = this.ctx.settings.aiTheme.trim();
      const ai = await this.ctx.ai.list(
        `You write prompts for a party game where friends type short, funny answers on their phones and vote for the funniest.
Write ${need} original prompts${theme ? ` themed around: "${theme}"` : ''}.
Each must be under 90 characters, open-ended, and invite a punchline. Use "___" for a blank where it reads naturally.
Tone: ${this.ctx.settings.familyFriendly ? 'family-friendly, nothing crude' : 'cheeky and irreverent, but not explicit or hateful'}.
Examples of the style: "The worst thing to hear from your pilot: ___", "A rejected name for a breakfast cereal".`,
        need,
        25_000,
      );
      if (ai) prompts = ai.map((p) => p.slice(0, 120));
      else console.log('[cluck-off] AI prompts unavailable, using built-in prompts');
    }
    for (const p of pool) {
      if (prompts.length >= need) break;
      if (!prompts.includes(p)) prompts.push(p);
    }
    this.queue = prompts;
    this.promptsReady = true;
    if (this.introOver && this.phase === 'intro') {
      this.beginRound(1);
      this.ctx.update();
    }
  }

  private nextPrompt(): string {
    return this.queue.shift() ?? pick(content.prompts);
  }

  private beginRound(round: number) {
    this.round = round;
    this.before = new Map(this.scores);
    const ids = shuffle(this.ctx.activeIds());
    if (ids.length < 2) return this.finish();

    // Prompt k goes to players k and k+1 (wrapping), so everyone gets exactly two.
    this.matchups = ids.map((id, k) => {
      const pair = shuffle([id, ids[(k + 1) % ids.length]]) as [string, string];
      return { prompt: this.nextPrompt(), order: pair, answers: new Map(), votes: new Map(), points: new Map(), sweep: null };
    });
    this.phase = 'answer';
    this.ctx.music('think');
    this.ctx.line(round === 1 ? 'round1' : 'round2');
    this.answers = new Collector<true>(this.ctx, () => ids.filter((id) => this.ctx.activeIds().includes(id)), () => {
      this.prepareNarration();
      this.startVote(0);
    });
    this.ctx.setTimer(T.answer, () => this.answers?.finish());
  }

  private promptsFor(playerId: string): Matchup[] {
    return this.matchups.filter((m) => m.order.includes(playerId));
  }

  private startVote(index: number) {
    // Skip matchups nobody answered.
    while (index < this.matchups.length && this.matchups[index].answers.size === 0) index++;
    if (index >= this.matchups.length) return this.showScores();

    this.current = index;
    this.phase = 'vote';
    const m = this.matchups[index];
    const voters = () => this.ctx.activeIds().filter((id) => !m.order.includes(id));
    this.ctx.music('tense');
    this.ctx.line('vote');
    // Read the prompt and both answers aloud, game-show style.
    this.ctx.narrate(m.prompt);
    this.ctx.narrate(this.answersLine(m));
    this.votes = new Collector<string>(this.ctx, voters, () => this.reveal());
    if (voters().length === 0) return this.votes.finish();
    this.ctx.setTimer(T.vote, () => this.votes?.finish());
  }

  /** "A... Or... B" as the narrator reads it. */
  private answersLine(m: Matchup): string {
    const [a, b] = this.matchupCards(m, false).map((c) => (c.blank ? 'crickets' : c.text));
    return `${a}. ... Or... ${b}`;
  }

  /** All answers are in: start rendering every matchup's narration now, in play order. */
  private prepareNarration() {
    for (const m of this.matchups) {
      if (m.answers.size === 0) continue;
      this.ctx.prepare(m.prompt);
      this.ctx.prepare(this.answersLine(m));
    }
  }

  private reveal() {
    const m = this.matchups[this.current];
    const base = ROUND_POINTS[this.round];
    const total = m.votes.size;
    for (const author of m.order) {
      const n = [...m.votes.values()].filter((a) => a === author).length;
      let pts = total ? Math.round((base * n) / total) : 0;
      if (total >= 2 && n === total) {
        m.sweep = author;
        pts += SWEEP_BONUS[this.round];
      }
      m.points.set(author, pts);
      this.addScore(author, pts);
    }
    this.phase = 'reveal';
    if (m.sweep) {
      this.ctx.cue('sweep');
      this.ctx.line('sweep', { name: this.ctx.player(m.sweep)?.name ?? '' });
    } else if (total && [...m.points.values()].every((p) => p === m.points.get(m.order[0]))) {
      this.ctx.cue('tie');
      this.ctx.line('tie');
    } else {
      this.ctx.cue('reveal');
      this.ctx.line('reveal');
    }
    this.ctx.setTimer(T.reveal, () => this.startVote(this.current + 1));
  }

  private showScores() {
    this.phase = 'scores';
    this.ctx.music('party');
    const rows = this.scoreRows();
    const leader = rows[0];
    const last = rows[rows.length - 1];
    this.ctx.line('scores', { leader: leader.name, last: last.name });
    void this.aiQuip(rows);
    this.ctx.setTimer(T.scores, () => (this.round === 1 ? this.beginRound(2) : this.beginFinal()));
  }

  private async aiQuip(rows: ScoreRow[]) {
    if (!this.ctx.aiOn) return;
    const phase = this.phase;
    const round = this.round;
    const standings = rows.map((r, i) => `${i + 1}. ${r.name} (${r.score})`).join(', ');
    const best = this.matchups
      .flatMap((m) => m.order.map((a) => ({ prompt: m.prompt, answer: m.answers.get(a), pts: m.points.get(a) ?? 0, who: this.ctx.player(a)?.name })))
      .filter((x) => x.answer)
      .sort((a, b) => b.pts - a.pts)[0];
    const line = await this.ctx.ai.text(
      `${this.ctx.hostStyle} The game is called Cluck Off. In ONE short sentence (max 25 words), roast or hype the players based on this.
Standings after round ${round}: ${standings}.${best ? `\nBest answer: "${best.answer}" by ${best.who} to the prompt "${best.prompt}".` : ''}
Use a chicken pun if it fits. Playful, never mean-spirited. Reply with only the sentence.`,
      8_000,
    );
    if (line && this.phase === phase && this.round === round) this.ctx.say(line.replace(/^["']|["']$/g, ''));
  }

  private beginFinal() {
    this.round = 3;
    this.before = new Map(this.scores);
    this.phase = 'final-answer';
    this.finalPrompt = this.nextPrompt();
    this.finalAnswers.clear();
    this.finalVotes.clear();
    this.ctx.music('think');
    this.ctx.line('final');
    this.ctx.narrate(this.finalPrompt);
    this.answers = new Collector<true>(this.ctx, () => this.ctx.activeIds(), () => this.startFinalVote());
    this.ctx.setTimer(T.finalAnswer, () => this.answers?.finish());
  }

  private startFinalVote() {
    this.finalOptions = shuffle([...this.finalAnswers.keys()]).map((author, i) => ({ id: `o${i}`, author }));
    if (this.finalOptions.length < 2) return this.finalReveal();
    this.phase = 'final-vote';
    this.ctx.music('tense');
    this.ctx.line('finalVote');
    this.ctx.narrate(this.finalOptions.map((o) => this.finalAnswers.get(o.author) ?? '').join('. ... '));
    this.votes = new Collector<string[]>(this.ctx, () => this.ctx.activeIds(), () => this.finalReveal());
    this.ctx.setTimer(T.finalVote, () => this.votes?.finish());
  }

  private finalReveal() {
    const count = new Map<string, number>();
    for (const picks of this.finalVotes.values()) for (const a of picks) count.set(a, (count.get(a) ?? 0) + 1);
    for (const [author, n] of count) this.addScore(author, n * FINAL_POINTS_PER_VOTE);
    this.phase = 'final-reveal';
    this.ctx.cue('reveal');
    this.ctx.line('finalReveal');
    this.ctx.setTimer(T.finalReveal, () => this.finish());
  }

  private finish() {
    this.phase = 'end';
    this.ctx.music('party');
    const winner = this.scoreRows()[0];
    this.ctx.cue('winner');
    this.ctx.line('winner', { name: winner?.name ?? 'nobody' });
  }

  private addScore(id: string, pts: number) {
    this.scores.set(id, (this.scores.get(id) ?? 0) + pts);
  }

  // ---------------------------------------------------------- actions

  onAction(playerId: string, raw: unknown) {
    const action = raw as Action;
    if (!action || typeof action !== 'object') return;

    if (action.type === 'answer' && this.phase === 'answer') {
      const m = this.promptsFor(playerId).find((x) => !x.answers.has(playerId));
      if (!m) return;
      m.answers.set(playerId, cleanText(action.text, MAX_LEN));
      if (this.promptsFor(playerId).every((x) => x.answers.has(playerId))) this.answers?.submit(playerId, true);
    } else if (action.type === 'answer' && this.phase === 'final-answer') {
      if (!this.answers?.isExpected(playerId) || this.finalAnswers.has(playerId)) return;
      const text = cleanText(action.text, MAX_LEN);
      if (text) this.finalAnswers.set(playerId, text);
      this.answers.submit(playerId, true);
    } else if (action.type === 'vote' && this.phase === 'vote') {
      const m = this.matchups[this.current];
      const author = action.option === 'a' ? m.order[0] : action.option === 'b' ? m.order[1] : null;
      if (!author || !this.votes?.isExpected(playerId)) return;
      m.votes.set(playerId, author);
      this.votes.submit(playerId, author);
    } else if (action.type === 'multivote' && this.phase === 'final-vote') {
      if (!Array.isArray(action.options) || !this.votes?.isExpected(playerId)) return;
      const authors = [...new Set(action.options)]
        .map((id) => this.finalOptions.find((o) => o.id === id)?.author)
        .filter((a): a is string => !!a && a !== playerId)
        .slice(0, FINAL_VOTES);
      this.finalVotes.set(playerId, authors);
      this.votes.submit(playerId, authors);
    }
  }

  onPlayerStatus() {
    this.answers?.check();
    this.votes?.check();
  }

  // ------------------------------------------------------------ views

  private who(id: string): Who {
    const p = this.ctx.player(id);
    return { id, name: p?.name ?? '???', color: p?.color ?? '#888' };
  }

  private scoreRows(): ScoreRow[] {
    return this.ctx.players
      .map((p) => ({ ...this.who(p.id), score: this.scores.get(p.id) ?? 0, delta: (this.scores.get(p.id) ?? 0) - (this.before.get(p.id) ?? 0) }))
      .sort((a, b) => b.score - a.score);
  }

  private matchupCards(m: Matchup, revealed: boolean): Card[] {
    return m.order.map((author, i) => {
      const text = m.answers.get(author) ?? '';
      const card: Card = { id: i === 0 ? 'a' : 'b', text: text || '🦗 *crickets*', blank: !text };
      if (revealed) {
        const voters = [...m.votes].filter(([, a]) => a === author).map(([v]) => this.who(v));
        const other = m.order[1 - i];
        Object.assign(card, {
          author: this.who(author),
          votes: voters.length,
          voters,
          points: m.points.get(author) ?? 0,
          winner: voters.length > [...m.votes.values()].filter((a) => a === other).length,
          sweep: m.sweep === author,
        });
      }
      return card;
    });
  }

  hostView(): HostView {
    const view: HostView = {
      phase: this.phase,
      round: this.round,
      loadingPrompts: this.phase === 'intro' && this.introOver && !this.promptsReady,
      prompt: null,
      cards: [],
      matchup: null,
      waitingOn: [],
      scores: this.scoreRows(),
    };
    const m = this.matchups[this.current];
    switch (this.phase) {
      case 'answer':
      case 'final-answer':
        view.prompt = this.phase === 'final-answer' ? this.finalPrompt : null;
        view.waitingOn = (this.answers?.waiting() ?? []).map((id) => this.who(id));
        break;
      case 'vote':
      case 'reveal':
        view.prompt = m.prompt;
        view.cards = this.matchupCards(m, this.phase === 'reveal');
        view.matchup = { index: this.current + 1, count: this.matchups.length };
        if (this.phase === 'vote') view.waitingOn = (this.votes?.waiting() ?? []).map((id) => this.who(id));
        break;
      case 'final-vote':
        view.prompt = this.finalPrompt;
        view.cards = this.finalOptions.map((o) => ({ id: o.id, text: this.finalAnswers.get(o.author) ?? '', blank: false }));
        view.waitingOn = (this.votes?.waiting() ?? []).map((id) => this.who(id));
        break;
      case 'final-reveal': {
        view.prompt = this.finalPrompt;
        const voters = (author: string) => [...this.finalVotes].filter(([, picks]) => picks.includes(author)).map(([v]) => this.who(v));
        view.cards = this.finalOptions
          .map((o) => {
            const vs = voters(o.author);
            return {
              id: o.id,
              text: this.finalAnswers.get(o.author) ?? '',
              blank: false,
              author: this.who(o.author),
              votes: vs.length,
              voters: vs,
              points: vs.length * FINAL_POINTS_PER_VOTE,
            };
          })
          .sort((a, b) => b.votes - a.votes);
        if (view.cards[0]?.votes) view.cards[0].winner = true;
        break;
      }
    }
    return view;
  }

  playerView(id: string): PlayerView {
    const wait = (title: string, subtitle?: string): PlayerView => ({ screen: 'wait', title, subtitle });
    switch (this.phase) {
      case 'intro':
        return wait('Get ready!', 'Look at the TV');
      case 'answer': {
        const mine = this.promptsFor(id);
        const next = mine.find((m) => !m.answers.has(id));
        if (!next) return wait('Answers locked in!', 'Waiting for the slowpokes...');
        return { screen: 'answer', prompt: next.prompt, index: mine.indexOf(next) + 1, total: mine.length, maxLength: MAX_LEN };
      }
      case 'vote': {
        const m = this.matchups[this.current];
        if (m.order.includes(id)) return wait("You're up!", 'Your answer is on the TV. Look innocent.');
        if (!this.votes?.isExpected(id)) return wait('Watch the TV');
        return {
          screen: 'vote',
          prompt: m.prompt,
          options: this.matchupCards(m, false).map((c) => ({ id: c.id, text: c.text })),
          choice: m.votes.has(id) ? (m.votes.get(id) === m.order[0] ? 'a' : 'b') : null,
        };
      }
      case 'final-answer':
        if (this.answers?.values.has(id)) return wait('Locked in!', 'Waiting for everyone else...');
        return { screen: 'answer', prompt: this.finalPrompt, index: 1, total: 1, maxLength: MAX_LEN };
      case 'final-vote':
        return {
          screen: 'multivote',
          prompt: this.finalPrompt,
          options: this.finalOptions.filter((o) => o.author !== id).map((o) => ({ id: o.id, text: this.finalAnswers.get(o.author) ?? '' })),
          max: FINAL_VOTES,
          locked: this.finalVotes.has(id),
        };
      case 'end': {
        const rows = this.scoreRows();
        const me = rows.find((r) => r.id === id);
        return { screen: 'end', rank: rows.filter((r) => r.score > (me?.score ?? 0)).length + 1, score: me?.score ?? 0, players: rows.length };
      }
      default:
        return wait('Eyes on the TV!');
    }
  }
}

const definition: GameDefinition = {
  id: 'cluck-off',
  name: 'Cluck Off',
  tagline: 'Head-to-head answers. The room votes for the funnier one.',
  emoji: '🥊',
  accent: '#ff4d6d',
  minPlayers: 3,
  maxPlayers: 8,
  lines,
  create: (ctx) => new CluckOff(ctx),
};
export default definition;
