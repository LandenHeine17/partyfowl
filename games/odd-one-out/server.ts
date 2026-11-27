// ODD ONE OUT: everyone gets the same secret word, except one player who gets a
// related word and doesn't know they're the odd one. Players take turns giving
// one-word clues, discuss, then vote. If the odd one is caught, they can still steal
// the win by guessing the crew's word.

import type { GameContext, GameDefinition } from '../../server/sdk/types.ts';
import { BaseGame } from '../../server/sdk/base.ts';
import { Collector, cleanText, normalize, shuffle } from '../../server/sdk/helpers.ts';
import content from './content.json' with { type: 'json' };
import { lines } from './lines.ts';
import type { Action, HostView, Phase, PlayerView } from './types.ts';

const T = { intro: 14, words: 8, clue: 25, afterClue: 2.5, discuss: 45, vote: 25, steal: 25, result: 10, scores: 7 };
const PASSES = 2;
const CAUGHT = 500;
const ESCAPED = 1500;
const STOLE = 800;
const MAX_CLUE = 24;

class OddOneOut extends BaseGame {
  private phase: Phase = 'intro';
  private round = 0;
  private totalRounds: number;
  private pairs = shuffle(content.pairs as [string, string][]);
  private oddQueue: string[];
  private crewWord = '';
  private oddWord = '';
  private oddOne = '';
  private order: string[] = [];
  private turn = 0; // index into order × passes
  private clues = new Map<string, string[]>();
  private rejections = new Map<string, number>();
  private votes = new Map<string, string>();
  private accused: string | null = null;
  private stealGuess: string | null = null;
  private stealOk = false;
  private collector: Collector<string> | null = null;

  constructor(ctx: GameContext) {
    super(ctx);
    this.totalRounds = Math.min(ctx.players.length, 4);
    this.oddQueue = shuffle(ctx.players.map((p) => p.id));
  }

  private wordOf(id: string) {
    return id === this.oddOne ? this.oddWord : this.crewWord;
  }

  private get current(): string | null {
    if (this.phase !== 'clue') return null;
    return this.order[this.turn % this.order.length] ?? null;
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
    // next odd one who's still here
    while (this.oddQueue.length && !active.includes(this.oddQueue[0])) this.oddQueue.shift();
    this.oddOne = this.oddQueue.shift() ?? active[0];
    const [a, b] = this.pairs.pop() ?? ['Apple', 'Orange'];
    [this.crewWord, this.oddWord] = Math.random() < 0.5 ? [a, b] : [b, a];
    this.order = shuffle(active);
    this.clues = new Map(this.order.map((id) => [id, []]));
    this.rejections.clear();
    this.votes.clear();
    this.accused = null;
    this.stealGuess = null;
    this.stealOk = false;
    this.phase = 'words';
    this.ctx.music('think');
    this.ctx.line('words');
    this.ctx.setTimer(T.words, () => {
      this.turn = -1;
      this.nextTurn();
    });
  }

  // ---------------------------------------------------------------- clues

  private nextTurn() {
    this.turn++;
    // skip players who left
    while (this.turn < this.order.length * PASSES && !this.active().includes(this.order[this.turn % this.order.length])) this.turn++;
    if (this.turn >= this.order.length * PASSES) return this.startDiscuss();
    this.phase = 'clue';
    const id = this.current!;
    this.ctx.line('clueTurn', { name: this.name(id) });
    this.collector = new Collector(this.ctx, () => (this.active().includes(id) ? [id] : []), () => this.afterClue(id));
    this.ctx.setTimer(T.clue, () => this.collector?.finish());
  }

  private afterClue(id: string) {
    const list = this.clues.get(id)!;
    const given = list.length > Math.floor(this.turn / this.order.length);
    if (!given) list.push('…');
    else this.ctx.line('clue', { name: this.name(id), clue: list.at(-1)! });
    // short pause so everyone hears the clue before the next turn (the TV un-highlights the player)
    this.ctx.setTimer(T.afterClue, () => this.nextTurn());
  }

  private badClue(id: string, clue: string): boolean {
    const c = normalize(clue);
    const w = normalize(this.wordOf(id));
    return c.length === 0 || c.includes(w) || (c.length >= 3 && w.includes(c));
  }

  // -------------------------------------------------------- discuss + vote

  private startDiscuss() {
    this.phase = 'discuss';
    this.ctx.music('tense');
    this.ctx.line('discuss');
    this.ctx.setTimer(T.discuss, () => this.startVote());
  }

  private startVote() {
    this.phase = 'vote';
    this.ctx.line('vote');
    this.collector = new Collector(this.ctx, () => this.active(), () => this.verdict());
    this.ctx.setTimer(T.vote, () => this.collector?.finish());
  }

  private tally() {
    const ids = [...new Set(this.votes.values())];
    return ids
      .map((id) => {
        const voters = [...this.votes].filter(([, v]) => v === id).map(([v]) => this.who(v));
        return { who: this.who(id), votes: voters.length, voters };
      })
      .sort((a, b) => b.votes - a.votes);
  }

  private verdict() {
    const t = this.tally();
    this.accused = t.length && (t.length === 1 || t[0].votes > t[1].votes) ? t[0].who.id : null;
    if (this.accused === this.oddOne) {
      this.phase = 'steal';
      this.ctx.cue('reveal');
      this.ctx.line('steal', { name: this.name(this.oddOne) });
      this.collector = new Collector(this.ctx, () => (this.active().includes(this.oddOne) ? [this.oddOne] : []), () => this.result());
      this.ctx.setTimer(T.steal, () => this.collector?.finish());
    } else this.result();
  }

  private result() {
    const caught = this.accused === this.oddOne;
    if (caught) {
      this.stealOk = !!this.stealGuess && normalize(this.stealGuess) === normalize(this.crewWord);
      if (this.stealOk) {
        this.add(this.oddOne, STOLE);
        this.ctx.cue('sweep');
        this.ctx.line('stealOk', { name: this.name(this.oddOne), word: this.crewWord });
      } else {
        for (const id of this.active()) if (id !== this.oddOne) this.add(id, CAUGHT);
        this.ctx.cue('truth');
        this.ctx.line(this.stealGuess ? 'stealFail' : 'caught', { name: this.name(this.oddOne), word: this.crewWord });
      }
    } else {
      this.add(this.oddOne, ESCAPED);
      this.ctx.cue('lie');
      this.ctx.line('wrong', { name: this.accused ? this.name(this.accused) : 'Nobody' });
    }
    this.phase = 'result';
    this.ctx.music('party');
    this.ctx.setTimer(T.result, () => this.afterRound());
  }

  private afterRound() {
    if (this.round >= this.totalRounds) return this.finish();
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

  // -------------------------------------------------------------- actions

  onAction(playerId: string, raw: unknown) {
    const a = raw as Action;
    if (!a || !this.collector?.isExpected(playerId) || this.collector.done) return;
    if (a.type === 'clue' && this.phase === 'clue' && this.current === playerId) {
      const clue = cleanText(a.text, MAX_CLUE);
      if (!clue) return;
      if (this.badClue(playerId, clue)) {
        this.rejections.set(playerId, (this.rejections.get(playerId) ?? 0) + 1);
        return;
      }
      this.clues.get(playerId)!.push(clue);
      this.collector.submit(playerId, clue);
    } else if (a.type === 'vote' && this.phase === 'vote' && a.player !== playerId && this.ctx.players.some((p) => p.id === a.player)) {
      this.votes.set(playerId, a.player);
      this.collector.submit(playerId, a.player);
    } else if (a.type === 'steal' && this.phase === 'steal' && playerId === this.oddOne) {
      this.stealGuess = cleanText(a.text, 40);
      this.collector.submit(playerId, this.stealGuess);
    }
  }

  onPlayerStatus() {
    this.collector?.check();
  }

  // ---------------------------------------------------------------- views

  hostView(): HostView {
    const revealOdd = this.phase === 'steal' || this.phase === 'result';
    const cur = this.phase === 'clue' && this.collector && !this.collector.done ? this.current : null;
    return {
      phase: this.phase,
      round: this.round,
      totalRounds: this.totalRounds,
      clueRows: this.order.map((id) => ({ who: this.who(id), clues: this.clues.get(id) ?? [] })),
      current: cur ? this.who(cur) : null,
      pass: Math.min(PASSES, Math.floor(Math.max(0, this.turn) / Math.max(1, this.order.length)) + 1),
      waitingOn: this.phase === 'vote' ? (this.collector?.waiting() ?? []).map((id) => this.who(id)) : [],
      tally: this.phase === 'steal' || this.phase === 'result' ? this.tally() : [],
      accused: revealOdd && this.accused ? this.who(this.accused) : null,
      oddOne: revealOdd ? this.who(this.oddOne) : null,
      crewWord: this.phase === 'result' ? this.crewWord : null,
      oddWord: revealOdd ? this.oddWord : null,
      caught: this.accused === this.oddOne,
      stealGuess: this.phase === 'result' ? this.stealGuess : null,
      stealOk: this.stealOk,
      scores: this.scoreRows(),
    };
  }

  playerView(id: string): PlayerView {
    const word = this.wordOf(id);
    const wait = (title: string, subtitle?: string): PlayerView => ({ screen: 'wait', title, subtitle, word });
    switch (this.phase) {
      case 'intro':
        return { screen: 'wait', title: 'Get ready!', subtitle: 'Look at the TV' };
      case 'words':
        return { screen: 'word', word };
      case 'clue': {
        const cur = this.collector && !this.collector.done ? this.current : null;
        if (cur === id) {
          const r = this.rejections.get(id) ?? 0;
          return {
            screen: 'clue',
            word,
            pass: Math.floor(this.turn / this.order.length) + 1,
            error: r ? "That gives away your word! Try another clue." : null,
            rejections: r,
            key: `c${this.round}-${this.turn}`,
          };
        }
        return wait(cur ? `${this.name(cur)} is giving a clue` : 'Clues!', 'Watch the TV');
      }
      case 'discuss':
        return wait('Discuss!', 'Who seems off? Talk it out.');
      case 'vote':
        return {
          screen: 'vote',
          word,
          choice: this.votes.get(id) ?? null,
          options: this.active()
            .filter((p) => p !== id)
            .map((p) => this.who(p)),
        };
      case 'steal':
        if (id === this.oddOne) return { screen: 'steal', myWord: this.oddWord };
        return wait(`${this.name(this.oddOne)} was the odd one!`, "They're guessing your word...");
      case 'result': {
        const g = this.gained(id);
        const sub =
          id === this.oddOne
            ? this.accused === this.oddOne
              ? this.stealOk
                ? 'You stole the win!'
                : `Caught! The crew's word was ${this.crewWord}.`
              : 'You were the odd one and got away with it!'
            : this.accused === this.oddOne && !this.stealOk
              ? `You caught ${this.name(this.oddOne)}!`
              : `${this.name(this.oddOne)} was the odd one (${this.oddWord}).`;
        return { screen: 'result', title: `+${g}`, subtitle: sub };
      }
      case 'scores':
        return wait('Scores!', 'Look at the TV');
      case 'end':
        return this.endView(id);
    }
  }
}

const definition: GameDefinition = {
  id: 'odd-one-out',
  name: 'Odd One Out',
  tagline: "Everyone shares a secret word except one player, and they don't know it.",
  emoji: '🥚',
  accent: '#b5179e',
  minPlayers: 4,
  maxPlayers: 8,
  lines,
  create: (ctx) => new OddOneOut(ctx),
};
export default definition;
