// EGG BALL: two teams of chickens, one giant egg, two goals.
//   Joystick to move, DASH to smack the egg or knock an opponent off it,
//   KICK to kick (tap for a pass, hold for a long shot).
//   First to 5 goals. After 6 minutes the leading team wins; tied = golden goal with wider goals.
//   Short-handed teams get faster birds and a narrower goal to defend.
//
// The pitch lives in sim.ts. Like Flock Off, this ticks the sim 30 times a second and
// streams snapshots to the TV with ctx.stream().

import type { GameContext, GameDefinition } from '../../server/sdk/types.ts';
import { BaseGame } from '../../server/sdk/base.ts';
import { shuffle } from '../../server/sdk/helpers.ts';
import { parsePad } from '../../shared/pad.ts';
import { FIELDS, GOAL_HALF, type FieldDef } from './fields.ts';
import { lines } from './lines.ts';
import { createSim, padLive, snapshot, step, TICK, type Input, type Sim } from './sim.ts';
import { TEAMS, type BirdInfo, type GoalInfo, type HostView, type Phase, type PlayerView, type TeamInfo } from './types.ts';

const TARGET = 5;
const CLOCK_LIMIT = 6 * 60;
/** A golden goal that never comes ends the match as a draw here. */
const HARD_STOP = 9 * 60;
const GOLDEN_WIDEN = 1.35;
const HANDICAP_SPEED = 0.08;
const HANDICAP_GOAL = 0.12;
const POINTS = { win: 1000, goal: 300, assist: 150 };
const T = { intro: 14, teams: 7, kickoff: 3, goal: 4.5 };
const INPUT_STALE_MS = 400;

class EggBall extends BaseGame {
  private phase: Phase = 'intro';
  private teams: [string[], string[]] = [[], []];
  private score: [number, number] = [0, 0];
  private goals = new Map<string, number>();
  private kickoff = 0;
  private kickTeam: 0 | 1 = 0;
  private clock = 0;
  private golden = false;
  private field: FieldDef = FIELDS[0];
  private fieldBag: FieldDef[] = [];
  private sim: Sim | null = null;
  private inputs = new Map<string, Input & { at: number }>();
  private current = new Map<string, Input>();
  private ticker: NodeJS.Timeout | null = null;
  private ticks = 0;
  private evId = 0;
  private lastGoal: GoalInfo | null = null;
  private winner: 0 | 1 | null = null;
  private halfwayCalled = false;

  constructor(ctx: GameContext) {
    super(ctx);
    for (const p of ctx.players) this.goals.set(p.id, 0);
  }

  dispose() {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
  }

  private pending: (() => void) | null = null;

  /** ctx.setTimer, remembering what it will do so the VIP's Skip can do it now. */
  private wait(seconds: number, fn: () => void) {
    this.pending = fn;
    this.ctx.setTimer(seconds, () => {
      this.pending = null;
      fn();
    });
  }

  /** VIP pressed Skip: hurry the current phase along. During play, it ends the match. */
  onSkip() {
    if (this.phase === 'play') return this.finish();
    const fn = this.pending;
    this.pending = null;
    this.ctx.clearTimer();
    fn?.();
  }

  /** Someone dropped out or came back. If a whole team is gone mid-match, restart from a kickoff to rebalance. */
  onPlayerStatus() {
    if (this.phase !== 'play') return;
    const here = new Set(this.present());
    if (here.size < 2) return this.finish();
    if (this.teams.some((t) => !t.some((id) => here.has(id)))) this.startKickoff();
  }

  start() {
    this.ctx.cue('start');
    this.ctx.music('party');
    this.ctx.line('intro');
    this.wait(T.intro, () => this.pickTeams());
  }

  // ------------------------------------------------------------------ teams

  private present(): string[] {
    return this.active().filter((id) => !this.ctx.isGone(id));
  }

  private pickTeams() {
    const ids = shuffle(this.present());
    if (ids.length < 2) return this.finish();
    this.teams = [ids.filter((_, i) => i % 2 === 0), ids.filter((_, i) => i % 2 === 1)];
    this.kickTeam = Math.random() < 0.5 ? 0 : 1;
    this.phase = 'teams';
    this.ctx.music('tense');
    this.ctx.line('teams', { a: this.names(this.teams[0]), b: this.names(this.teams[1]) });
    this.wait(T.teams, () => this.startKickoff());
  }

  /** Smaller team: [index, how many players short], or null if even. */
  private handicap(): [0 | 1, number] | null {
    const [a, b] = this.teams.map((t) => t.length);
    if (a === b) return null;
    return a < b ? [0, b - a] : [1, a - b];
  }

  // --------------------------------------------------------------- kickoffs

  private startKickoff() {
    // Drop anyone who left for good, and put anyone who came back (or was missing) on the smaller team.
    const here = this.present();
    if (here.length < 2) return this.finish();
    this.teams = [this.teams[0].filter((id) => here.includes(id)), this.teams[1].filter((id) => here.includes(id))];
    for (const id of here) {
      if (this.teamOf(id) === null) this.teams[this.teams[0].length <= this.teams[1].length ? 0 : 1].push(id);
    }
    // A team with nobody left borrows one player from the other (scores stay with the teams).
    for (const t of [0, 1] as const) {
      const other = this.teams[t === 0 ? 1 : 0];
      if (!this.teams[t].length && other.length > 1) this.teams[t].push(other.splice(Math.floor(Math.random() * other.length), 1)[0]);
    }
    this.evId = this.sim?.evId ?? this.evId;
    this.kickoff++;
    this.markRound();
    // The first kickoff is on the plain pitch, to learn the controls. Then every field before any repeats.
    if (this.kickoff === 1) {
      this.field = FIELDS[0];
      this.fieldBag = shuffle(FIELDS.slice(1));
    } else {
      if (!this.fieldBag.length) this.fieldBag = shuffle(FIELDS.filter((f) => f !== this.field));
      this.field = this.fieldBag.pop()!;
    }

    const hc = this.handicap();
    const goalHalf: [number, number] = [GOAL_HALF, GOAL_HALF];
    const speedMul: [number, number] = [1, 1];
    if (hc) {
      goalHalf[hc[0]] *= Math.max(0.5, 1 - HANDICAP_GOAL * hc[1]);
      speedMul[hc[0]] += HANDICAP_SPEED * hc[1];
    }
    if (this.golden) {
      goalHalf[0] *= GOLDEN_WIDEN;
      goalHalf[1] *= GOLDEN_WIDEN;
    }
    const players = [...this.teams[0].map((id) => ({ id, team: 0 as const })), ...this.teams[1].map((id) => ({ id, team: 1 as const }))];
    this.sim = createSim(this.field, players, { kickTeam: this.kickTeam, goalHalf, speedMul }, Math.random, this.evId);
    this.lastGoal = null;
    this.phase = 'kickoff';
    this.ctx.music('tense');
    if (this.golden) this.ctx.line('golden');
    else if (this.kickoff === 1) this.ctx.line('kickoff', { field: this.field.name });
    else this.ctx.say(null);
    this.startTicker();
    this.wait(T.kickoff, () => {
      this.phase = 'play';
      // Buttons pressed during the countdown don't fire at the whistle.
      for (const b of this.sim?.birds ?? []) {
        b.dashSeen = this.inputs.get(b.id)?.dashN ?? 0;
        b.holdSeen = this.inputs.get(b.id)?.holdN ?? 0;
      }
      this.ctx.cue('timesup');
      this.ctx.music('party');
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
      console.error('[egg-ball] tick error:', err);
      this.dispose();
      this.ctx.end();
    }
  }

  private tickOnce() {
    const sim = this.sim;
    if (!sim) return;
    const now = Date.now();
    this.current.clear();
    for (const [id, inp] of this.inputs) this.current.set(id, now - inp.at > INPUT_STALE_MS ? { ...inp, mx: 0, my: 0, hold: false } : inp);

    if (this.phase === 'play' || this.phase === 'goal') step(sim, this.current);
    if (this.phase === 'play') {
      this.clock += TICK;
      if (sim.goal) this.onGoal();
      else this.checkClock();
    }
    // (A goal, golden goal or the final whistle may have replaced or ended the sim just now.)
    if (this.sim !== sim) return;
    const phones = ++this.ticks % 3 === 0;
    this.ctx.stream(
      snapshot(sim, this.kickoff, this.clock, this.golden),
      phones
        ? (id) => {
            const b = sim.birds.find((x) => x.id === id);
            return b ? padLive(sim, b) : null;
          }
        : undefined,
    );
  }

  private checkClock() {
    if (!this.halfwayCalled && this.clock >= CLOCK_LIMIT / 2) {
      this.halfwayCalled = true;
      this.ctx.line('halfway', { leader: this.leaderText() });
    }
    if (this.clock >= HARD_STOP) return this.finish();
    if (this.clock >= CLOCK_LIMIT && !this.golden) this.fullTime();
  }

  /** Time's up: the leader wins, or it's golden goal from a fresh kickoff with wider goals. */
  private fullTime() {
    if (this.score[0] !== this.score[1]) return this.finish();
    this.golden = true;
    this.ctx.cue('tie');
    this.kickTeam = this.kickTeam === 0 ? 1 : 0;
    this.startKickoff();
  }

  private leaderText() {
    const [a, b] = this.score;
    return a === b ? "It's all square" : `${TEAMS[a > b ? 0 : 1].name} lead`;
  }

  private onGoal() {
    const sim = this.sim!;
    const g = sim.goal!;
    this.score[g.team]++;
    if (g.scorer && !g.own) {
      this.add(g.scorer, POINTS.goal);
      this.goals.set(g.scorer, (this.goals.get(g.scorer) ?? 0) + 1);
    }
    if (g.assist) this.add(g.assist, POINTS.assist);
    this.lastGoal = {
      team: g.team,
      scorer: g.scorer ? this.who(g.scorer) : null,
      assist: g.assist ? this.who(g.assist) : null,
      own: g.own,
    };
    this.kickTeam = g.team === 0 ? 1 : 0; // the team that conceded kicks off
    this.phase = 'goal';
    this.ctx.cue('winner');
    if (g.own) this.ctx.line('ownGoal', { name: this.lastGoal.scorer?.name ?? 'Somebody', team: TEAMS[g.team].name });
    else if (g.assist) this.ctx.line('goalAssist', { name: this.lastGoal.scorer?.name ?? '', assist: this.lastGoal.assist?.name ?? '' });
    else this.ctx.line('goal', { name: this.lastGoal.scorer?.name ?? TEAMS[g.team].name });
    const over = this.score[g.team] >= TARGET || this.golden;
    this.wait(T.goal, () => {
      if (over) this.finish();
      // A goal right at the end: go straight to full time instead of a kickoff with no time left.
      else if (this.clock >= CLOCK_LIMIT && !this.golden) this.fullTime();
      else this.startKickoff();
    });
  }

  private finish() {
    if (this.phase === 'end') return;
    this.dispose();
    this.pending = null;
    this.ctx.clearTimer();
    const [a, b] = this.score;
    this.winner = a === b ? null : a > b ? 0 : 1;
    if (this.winner !== null) for (const id of this.teams[this.winner]) this.add(id, POINTS.win);
    this.sim = null;
    this.phase = 'end';
    this.ctx.music('party');
    this.ctx.cue(this.winner === null ? 'tie' : 'winner');
    if (this.winner === null) this.ctx.line('draw');
    else this.ctx.line('winner', { team: TEAMS[this.winner].name, score: `${Math.max(a, b)} to ${Math.min(a, b)}` });
  }

  /** Ties on points go to whoever scored more goals. */
  protected scoreRows() {
    return super.scoreRows().sort((x, y) => y.score - x.score || (this.goals.get(y.id) ?? 0) - (this.goals.get(x.id) ?? 0));
  }

  // ------------------------------------------------------------------ input

  onInput(id: string, raw: unknown) {
    const p = parsePad(raw);
    if (p) this.inputs.set(id, { ...p, at: Date.now() });
  }

  onAction() {
    /* everything arrives through onInput */
  }

  // ------------------------------------------------------------------ views

  private teamOf(id: string): 0 | 1 | null {
    return this.teams[0].includes(id) ? 0 : this.teams[1].includes(id) ? 1 : null;
  }

  hostView(): HostView {
    const team = (i: 0 | 1): TeamInfo => ({ ...TEAMS[i], players: this.teams[i].map((id) => this.who(id)), score: this.score[i] });
    const hc = this.handicap();
    return {
      phase: this.phase,
      kickoff: this.kickoff,
      fieldId: this.field.id,
      fieldName: this.field.name,
      teams: [team(0), team(1)],
      birds: (this.sim?.birds ?? []).map((b): BirdInfo => ({ ...this.who(b.id), team: b.team })),
      target: TARGET,
      clockLimit: CLOCK_LIMIT,
      golden: this.golden,
      handicap: hc ? hc[0] : null,
      lastGoal: this.lastGoal,
      winner: this.winner,
      scores: this.scoreRows(),
    };
  }

  playerView(id: string): PlayerView {
    const team = this.teamOf(id);
    switch (this.phase) {
      case 'intro':
        return { screen: 'howto' };
      case 'teams':
        if (team === null) return { screen: 'wait', title: 'Watch the TV', subtitle: "You'll join at the next kickoff" };
        return {
          screen: 'team',
          team,
          ...TEAMS[team],
          side: team === 0 ? 'left' : 'right',
          mates: this.teams[team].filter((x) => x !== id).map((x) => this.name(x)),
          handicap: this.handicap()?.[0] === team,
        };
      case 'kickoff':
      case 'play':
        if (team === null || !this.sim?.birds.some((b) => b.id === id)) return { screen: 'wait', title: 'Watch the TV', subtitle: "You'll join at the next kickoff" };
        return { screen: 'pad', team, color: TEAMS[team].color, score: [...this.score], go: this.phase === 'play', golden: this.golden };
      case 'goal': {
        const g = this.lastGoal;
        if (!g) return { screen: 'wait', title: 'GOAL!' };
        const mine = team === g.team;
        const me = g.scorer?.id === id;
        const title = me && g.own ? 'Own goal... 🙈' : me ? 'YOU SCORED! ⚽' : g.assist?.id === id ? 'Assist! 🎯' : mine ? 'GOAL! 🎉' : 'They scored 😤';
        return {
          screen: 'goal',
          good: mine && !(me && g.own),
          title,
          subtitle: `${TEAMS[0].name} ${this.score[0]} – ${this.score[1]} ${TEAMS[1].name}`,
        };
      }
      case 'end':
        return this.endView(id);
    }
  }
}

const definition: GameDefinition = {
  id: 'egg-ball',
  name: 'Egg Ball',
  tagline: 'Two teams, one giant egg. Dash, kick and score before it cracks!',
  emoji: '🥚',
  accent: '#2a9d8f',
  minPlayers: 2,
  maxPlayers: 8,
  lines,
  create: (ctx) => new EggBall(ctx),
};
export default definition;
