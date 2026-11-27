// WHO SAID THAT: how well do you know each other?
//   "Most likely" rounds: everyone votes for the player who best fits the prompt.
//                         Voting with the crowd scores.
//   "Who said that" rounds: everyone answers a personal question, then guesses who
//                           wrote each answer. Correct guesses score; authors score for fooling people.
// The last round is worth double.

import type { GameContext, GameDefinition } from '../../server/sdk/types.ts';
import { BaseGame } from '../../server/sdk/base.ts';
import { Collector, cleanText, shuffle } from '../../server/sdk/helpers.ts';
import content from './content.json' with { type: 'json' };
import { lines } from './lines.ts';
import type { Action, HostView, Phase, PlayerView, Tally } from './types.ts';

const PLAN: ('likely' | 'said')[] = ['likely', 'said', 'likely', 'said'];
const T = { intro: 12, vote: 25, likelyReveal: 9, write: 50, guess: 15, guessReveal: 7, scores: 7 };
const MAX_LEN = 70;
const MAX_GUESSED = 5; // answers to guess per "who said that" round
const CROWD = 500;
const CORRECT = 500;
const FOOLED = 200;

class WhoSaidThat extends BaseGame {
  private phase: Phase = 'intro';
  private round = 0;
  private prompt = '';
  private likelyDeck = shuffle(content.likely);
  private saidDeck = shuffle(content.said);
  private votes = new Map<string, string>(); // voter -> voted player
  private answers = new Map<string, string>(); // author -> answer
  private queue: [string, string][] = []; // [author, answer] to guess
  private qIndex = 0;
  private guesses = new Map<string, string>(); // guesser -> guessed author
  private collector: Collector<string> | null = null;

  constructor(ctx: GameContext) {
    super(ctx);
  }

  private get final() {
    return this.round === PLAN.length;
  }
  private get mult() {
    return this.final ? 2 : 1;
  }
  private get kind() {
    return PLAN[this.round - 1];
  }

  start() {
    this.ctx.cue('start');
    this.ctx.line('intro');
    this.ctx.setTimer(T.intro, () => this.nextRound());
  }

  private nextRound() {
    this.round++;
    if (this.round > PLAN.length) return this.finish();
    this.markRound();
    if (this.kind === 'likely') this.startLikely();
    else this.startSaid();
  }

  // ------------------------------------------------------------ most likely

  private startLikely() {
    this.prompt = this.likelyDeck.pop() ?? 'win this game';
    this.votes.clear();
    this.phase = 'likely-vote';
    this.ctx.music('tense');
    this.ctx.line(this.final ? 'final' : 'likely', { prompt: this.prompt });
    this.collector = new Collector(this.ctx, () => this.active(), () => this.likelyReveal());
    this.ctx.setTimer(T.vote, () => this.collector?.finish());
  }

  private tallyOf(map: Map<string, string>): Tally[] {
    const ids = [...new Set(map.values())];
    return ids
      .map((id) => {
        const voters = [...map].filter(([, v]) => v === id).map(([voter]) => this.who(voter));
        return { who: this.who(id), votes: voters.length, voters };
      })
      .sort((a, b) => b.votes - a.votes);
  }

  private topIds(): string[] {
    const t = this.tallyOf(this.votes);
    if (!t.length) return [];
    return t.filter((x) => x.votes === t[0].votes).map((x) => x.who.id);
  }

  private likelyReveal() {
    const top = this.topIds();
    for (const [voter, voted] of this.votes) if (top.includes(voted)) this.add(voter, CROWD * this.mult);
    this.phase = 'likely-reveal';
    this.ctx.cue('reveal');
    if (top.length === 1) this.ctx.line('likelyReveal', { name: this.name(top[0]), prompt: this.prompt });
    else if (top.length > 1) this.ctx.line('likelyTie', { names: this.names(top), prompt: this.prompt });
    this.ctx.setTimer(T.likelyReveal, () => this.afterRound());
  }

  // ---------------------------------------------------------- who said that

  private startSaid() {
    this.prompt = this.saidDeck.pop() ?? "What's your favorite color?";
    this.answers.clear();
    this.phase = 'said-write';
    this.ctx.music('think');
    this.ctx.line(this.final ? 'final' : 'write', { prompt: this.prompt });
    this.collector = new Collector(this.ctx, () => this.active(), () => this.startGuesses());
    this.ctx.setTimer(T.write, () => this.collector?.finish());
  }

  private startGuesses() {
    this.queue = shuffle([...this.answers]).slice(0, MAX_GUESSED);
    for (const [, a] of this.queue) this.ctx.prepare(a);
    this.qIndex = -1;
    this.nextGuess();
  }

  private nextGuess() {
    this.qIndex++;
    if (this.qIndex >= this.queue.length) return this.afterRound();
    const [author, answer] = this.queue[this.qIndex];
    this.guesses.clear();
    this.phase = 'said-guess';
    this.ctx.music('tense');
    this.ctx.line('guess');
    this.ctx.narrate(answer);
    this.collector = new Collector(this.ctx, () => this.active().filter((id) => id !== author), () => this.guessReveal());
    this.ctx.setTimer(T.guess, () => this.collector?.finish());
  }

  private guessReveal() {
    const [author] = this.queue[this.qIndex];
    let fooled = 0;
    for (const [guesser, guessed] of this.guesses) {
      if (guessed === author) this.add(guesser, CORRECT * this.mult);
      else fooled++;
    }
    this.add(author, fooled * FOOLED * this.mult);
    this.phase = 'said-reveal';
    this.ctx.cue(fooled ? 'lie' : 'truth');
    if (fooled) this.ctx.line('revealFooled', { name: this.name(author), count: fooled });
    else this.ctx.line('revealGot', { name: this.name(author) });
    this.ctx.setTimer(T.guessReveal, () => this.nextGuess());
  }

  // -------------------------------------------------------------- shared

  private afterRound() {
    if (this.round >= PLAN.length) return this.finish();
    if (this.round % 2 === 0) {
      this.phase = 'scores';
      this.ctx.music('party');
      this.ctx.line('scores', { leader: this.scoreRows()[0].name });
      this.ctx.setTimer(T.scores, () => this.nextRound());
    } else this.nextRound();
  }

  private finish() {
    this.phase = 'end';
    this.ctx.music('party');
    this.ctx.cue('winner');
    this.ctx.line('winner', { name: this.scoreRows()[0].name });
  }

  onAction(playerId: string, raw: unknown) {
    const a = raw as Action;
    if (!a || !this.collector?.isExpected(playerId)) return;
    const isPlayer = (id: unknown) => typeof id === 'string' && this.ctx.players.some((p) => p.id === id);
    if (a.type === 'vote' && this.phase === 'likely-vote' && isPlayer(a.player)) {
      this.votes.set(playerId, a.player);
      this.collector.submit(playerId, a.player);
    } else if (a.type === 'answer' && this.phase === 'said-write') {
      const text = cleanText(a.text, MAX_LEN);
      if (!text) return;
      this.answers.set(playerId, text);
      this.collector.submit(playerId, text);
    } else if (a.type === 'guess' && this.phase === 'said-guess' && isPlayer(a.player) && a.player !== playerId) {
      this.guesses.set(playerId, a.player);
      this.collector.submit(playerId, a.player);
    }
  }

  onPlayerStatus() {
    this.collector?.check();
  }

  // ---------------------------------------------------------------- views

  hostView(): HostView {
    const [author, answer] = this.queue[this.qIndex] ?? [null, null];
    const waiting = ['likely-vote', 'said-write', 'said-guess'].includes(this.phase) ? (this.collector?.waiting() ?? []) : [];
    return {
      phase: this.phase,
      round: this.round,
      totalRounds: PLAN.length,
      final: this.final,
      prompt: this.prompt,
      waitingOn: waiting.map((id) => this.who(id)),
      scores: this.scoreRows(),
      tally: this.phase === 'likely-reveal' ? this.tallyOf(this.votes) : [],
      winners: this.phase === 'likely-reveal' ? this.topIds().map((id) => this.who(id)) : [],
      answer: this.phase === 'said-guess' || this.phase === 'said-reveal' ? answer : null,
      answerIndex: this.qIndex + 1,
      answerCount: this.queue.length,
      author: this.phase === 'said-reveal' && author ? this.who(author) : null,
      guesses: this.phase === 'said-reveal' ? this.tallyOf(this.guesses) : [],
    };
  }

  playerView(id: string): PlayerView {
    const wait = (title: string, subtitle?: string): PlayerView => ({ screen: 'wait', title, subtitle });
    const others = (exclude: string[]) => this.ctx.players.filter((p) => !exclude.includes(p.id) && this.active().includes(p.id)).map((p) => this.who(p.id));
    const [author, answer] = this.queue[this.qIndex] ?? [null, ''];
    switch (this.phase) {
      case 'intro':
        return wait('Get ready!', 'Look at the TV');
      case 'likely-vote':
        return { screen: 'likely', prompt: this.prompt, options: others([]), choice: this.votes.get(id) ?? null };
      case 'likely-reveal': {
        const top = this.topIds();
        const mine = this.votes.get(id);
        if (!mine) return { screen: 'result', title: '🤷', subtitle: "You didn't vote." };
        return top.includes(mine)
          ? { screen: 'result', title: `+${CROWD * this.mult}`, subtitle: 'You voted with the crowd!' }
          : { screen: 'result', title: '+0', subtitle: 'Nobody agreed with you. Bold.' };
      }
      case 'said-write':
        if (this.answers.has(id)) return wait('Answer locked in!', 'Waiting for everyone else...');
        return { screen: 'write', question: this.prompt, key: `w${this.round}` };
      case 'said-guess':
        if (id === author) return wait("That's yours!", 'Keep a straight face...');
        return { screen: 'guess', answer: answer ?? '', options: others([id]), choice: this.guesses.get(id) ?? null, key: `g${this.round}-${this.qIndex}` };
      case 'said-reveal': {
        if (id === author) {
          const fooled = [...this.guesses.values()].filter((g) => g !== author).length;
          return { screen: 'result', title: `+${fooled * FOOLED * this.mult}`, subtitle: fooled ? `You fooled ${fooled}!` : 'Everyone knew it was you.' };
        }
        const g = this.guesses.get(id);
        if (g === author) return { screen: 'result', title: `+${CORRECT * this.mult}`, subtitle: 'Correct! You know them well.' };
        return { screen: 'result', title: '+0', subtitle: `Nope. It was ${author ? this.name(author) : '???'}.` };
      }
      case 'scores':
        return wait('Scores!', 'Look at the TV');
      case 'end':
        return this.endView(id);
    }
  }
}

const definition: GameDefinition = {
  id: 'who-said-that',
  name: 'Who Said That',
  tagline: 'Vote on your friends, then guess who wrote each answer.',
  emoji: '🕵️',
  accent: '#22d3ee',
  minPlayers: 3,
  maxPlayers: 8,
  lines,
  create: (ctx) => new WhoSaidThat(ctx),
};
export default definition;
