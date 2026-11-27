// FLOCK OFF: a top-down ring-out brawler.
//   Joystick to move, DASH to ram, hold SHOVE to charge a push.
//   Every hit ruffles a bird, and ruffled birds fly further. Leave the floor and you're out
//   for the round, but you come back as a ghost who can BOO the living around.
//   The floor crumbles as the round goes on. Last bird standing wins; first to 3 takes the match.
//
// The arena itself lives in sim.ts. This file runs the rounds and ticks the sim 30 times a
// second, streaming snapshots to the TV with ctx.stream() instead of the usual full views.

import type { GameContext, GameDefinition } from '../../server/sdk/types.ts';
import { BaseGame } from '../../server/sdk/base.ts';
import { shuffle } from '../../server/sdk/helpers.ts';
import { lines } from './lines.ts';
import { MAPS, type MapDef } from './maps.ts';
import { createSim, padLive, snapshot, step, TICK, type Input, type Sim } from './sim.ts';
import { parsePad } from '../../shared/pad.ts';
import type { BirdInfo, HostView, Phase, PlayerView, RoundResult } from './types.ts';

const WINS_TO_TAKE_IT = 3;
const MAX_ROUNDS = 10;
const WIN_POINTS = 1000;
const KO_POINTS = 100;
const T = { intro: 14, countdown: 4, play: 60, roundEnd: 6, scores: 7 };
/** A controller that's gone quiet this long (locked phone, lost signal) counts as hands off. */
const INPUT_STALE_MS = 400;

class FlockOff extends BaseGame {
  private phase: Phase = 'intro';
  private round = 0;
  private wins = new Map<string, number>();
  private map: MapDef = MAPS[0];
  /** Maps still to play, last one first. Round 1 is always the plain one. */
  private mapBag: MapDef[] = [...shuffle(MAPS.slice(1)), MAPS[0]];
  private sim: Sim | null = null;
  private inputs = new Map<string, Input & { at: number }>();
  /** What the sim sees: each phone's latest input, or hands-off if it has gone quiet. */
  private current = new Map<string, Input>();
  private ticker: NodeJS.Timeout | null = null;
  private ticks = 0;
  private evId = 0;
  private result: RoundResult | null = null;

  constructor(ctx: GameContext) {
    super(ctx);
    for (const p of ctx.players) this.wins.set(p.id, 0);
  }

  dispose() {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
  }

  start() {
    this.ctx.cue('start');
    this.ctx.music('party');
    this.ctx.line('intro');
    this.ctx.setTimer(T.intro, () => this.startRound());
  }

  // ----------------------------------------------------------------- rounds

  private startRound() {
    // Skip phones that dropped out for good (a locked phone is still in).
    this.evId = this.sim?.evId ?? this.evId;
    const ids = shuffle(this.active().filter((id) => !this.ctx.isGone(id)));
    if (ids.length < 2) return this.finish();
    this.round++;
    this.markRound();
    // Go through every map before repeating one.
    if (!this.mapBag.length) this.mapBag = shuffle(MAPS.filter((m) => m !== this.map));
    this.map = this.mapBag.pop()!;
    this.sim = createSim(this.map, ids, Math.random, this.evId);
    this.result = null;
    this.phase = 'countdown';
    this.ctx.music('tense');
    this.ctx.line('round', { n: this.round, map: this.map.name });
    this.startTicker();
    this.ctx.setTimer(T.countdown, () => {
      this.phase = 'play';
      // Buttons pressed during the countdown don't fire at GO.
      for (const b of this.sim?.birds ?? []) {
        b.dashSeen = this.inputs.get(b.id)?.dashN ?? 0;
        b.shoveSeen = this.inputs.get(b.id)?.shoveN ?? 0;
      }
      this.ctx.cue('timesup');
      this.ctx.line('go');
      // Safety net (and what the VIP's Skip does): the floor is long gone by now anyway.
      this.ctx.setTimer(T.play, () => this.endRound());
    });
  }

  private startTicker() {
    if (!this.ticker) this.ticker = setInterval(() => this.tick(), TICK * 1000);
  }

  private tick() {
    // An error here must not take the whole party down with it.
    try {
      this.tickOnce();
    } catch (err) {
      console.error('[flock-off] tick error:', err);
      this.dispose();
      this.ctx.end();
    }
  }

  private tickOnce() {
    const sim = this.sim;
    if (!sim) return;
    const now = Date.now();
    this.current.clear();
    for (const [id, inp] of this.inputs) {
      // Gone quiet: let go of the stick and SHOVE, but remember the press counters.
      this.current.set(id, now - inp.at > INPUT_STALE_MS ? { ...inp, mx: 0, my: 0, shove: false } : inp);
    }
    if (this.phase === 'play' || this.phase === 'roundEnd') step(sim, this.current);
    if (this.phase === 'play' && sim.over) this.endRound();
    // The TV gets every frame; phones only need their button state a few times a second.
    const phones = ++this.ticks % 3 === 0;
    this.ctx.stream(
      snapshot(sim, this.round),
      phones
        ? (id) => {
            const b = sim.birds.find((x) => x.id === id);
            return b ? padLive(b) : null;
          }
        : undefined,
    );
  }

  private endRound() {
    const sim = this.sim;
    if (!sim || this.phase !== 'play') return;
    sim.over = true; // (when the timer or Skip ended it) nobody else can fall now
    this.ctx.clearTimer();
    const winner = sim.winner;
    if (winner) {
      this.wins.set(winner, (this.wins.get(winner) ?? 0) + 1);
      this.add(winner, WIN_POINTS);
    }
    for (const [id, n] of sim.kos) this.add(id, n * KO_POINTS);
    this.result = {
      winner: winner ? this.who(winner) : null,
      kos: [...sim.kos].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ who: this.who(id), n })),
    };
    this.phase = 'roundEnd';
    this.ctx.music('party');
    this.ctx.cue(winner ? 'winner' : 'nobody');
    const champ = this.champion();
    const done = (this.wins.get(champ) ?? 0) >= WINS_TO_TAKE_IT || this.round >= MAX_ROUNDS;
    if (!winner) this.ctx.line('draw');
    else if (!done && this.wins.get(winner) === WINS_TO_TAKE_IT - 1) this.ctx.line('matchPoint', { name: this.name(winner) });
    else this.ctx.line('roundWin', { name: this.name(winner) });

    this.ctx.setTimer(T.roundEnd, () => {
      if (done) return this.finish();
      if (this.round % 3 === 0) {
        this.dispose();
        this.sim = null;
        this.phase = 'scores';
        this.ctx.line('scores', { leader: this.name(this.champion()) });
        this.ctx.setTimer(T.scores, () => this.startRound());
      } else this.startRound();
    });
  }

  /** Most round wins; points break ties. Players who left can't be champion (unless nobody's left). */
  private champion(): string {
    const here = [...this.wins.keys()].filter((id) => !this.ctx.isGone(id));
    return (here.length ? here : [...this.wins.keys()]).sort(
      (a, b) => (this.wins.get(b) ?? 0) - (this.wins.get(a) ?? 0) || (this.scores.get(b) ?? 0) - (this.scores.get(a) ?? 0),
    )[0];
  }

  private finish() {
    this.dispose();
    this.sim = null;
    this.ctx.clearTimer();
    // Round wins decide the match. Make sure the points on the podium agree.
    const champ = this.champion();
    const best = Math.max(...[...this.scores].filter(([id]) => id !== champ).map(([, s]) => s), 0);
    const mine = this.scores.get(champ) ?? 0;
    if (mine <= best) this.add(champ, best - mine + KO_POINTS);
    this.phase = 'end';
    this.ctx.music('party');
    this.ctx.cue('winner');
    this.ctx.line('winner', { name: this.name(champ) });
  }

  // ------------------------------------------------------------------ input

  /** Controller state, ~20 times a second from each phone. Never trust the numbers. */
  onInput(id: string, raw: unknown) {
    const p = parsePad(raw);
    if (p) this.inputs.set(id, { mx: p.mx, my: p.my, shove: p.hold, dashN: p.dashN, shoveN: p.holdN, at: Date.now() });
  }

  onAction() {
    /* everything arrives through onInput */
  }

  // ------------------------------------------------------------------ views

  private info(id: string): BirdInfo {
    return { ...this.who(id), wins: this.wins.get(id) ?? 0 };
  }

  hostView(): HostView {
    return {
      phase: this.phase,
      round: this.round,
      target: WINS_TO_TAKE_IT,
      mapId: this.map.id,
      mapName: this.map.name,
      birds: this.sim?.birds.map((b) => this.info(b.id)) ?? [],
      standings: this.ctx.players.map((p) => this.info(p.id)),
      result: this.result,
      scores: this.scoreRows(),
    };
  }

  playerView(id: string): PlayerView {
    const inRound = !!this.sim?.birds.some((b) => b.id === id);
    switch (this.phase) {
      case 'intro':
        return { screen: 'howto' };
      case 'countdown':
      case 'play':
        if (!inRound) return { screen: 'wait', title: 'Watch the TV', subtitle: "You'll be in the next round" };
        return { screen: 'pad', round: this.round, go: this.phase === 'play' };
      case 'roundEnd': {
        const won = this.result?.winner?.id === id;
        const kos = this.result?.kos.find((k) => k.who.id === id)?.n ?? 0;
        return {
          screen: 'result',
          good: won,
          title: won ? 'Last bird standing!' : this.result?.winner ? `${this.result.winner.name} won the round` : 'Nobody survived!',
          subtitle: `${kos ? `${kos} ring-out${kos === 1 ? '' : 's'} · ` : ''}${this.wins.get(id) ?? 0} of ${WINS_TO_TAKE_IT} wins`,
        };
      }
      case 'scores':
        return { screen: 'wait', title: 'Scores!', subtitle: 'Look at the TV' };
      case 'end':
        return this.endView(id);
    }
  }
}

const definition: GameDefinition = {
  id: 'flock-off',
  name: 'Flock Off',
  tagline: 'Dash, shove and ruffle your friends off a crumbling arena.',
  emoji: '🪶',
  accent: '#fb5607',
  minPlayers: 2,
  maxPlayers: 8,
  lines,
  create: (ctx) => new FlockOff(ctx),
};
export default definition;
