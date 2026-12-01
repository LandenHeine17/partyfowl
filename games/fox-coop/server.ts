// FOX IN THE COOP: a chicken crew flies a space coop, and one or two of them are foxes in
// chicken suits. Everyone walks the ship with a joystick on their phone, seeing only what
// their own chicken can see. Crew do tasks; foxes fake tasks, sabotage the ship and snatch
// chickens nobody is watching. Feathers can be reported, or anyone can hit the big red button
// on the Bridge: everyone talks it out and votes someone out the hatch.
//
// The ship itself lives in sim.ts (ticked 30 times a second here during play); votes and who
// has won live in rules.ts.
//
// Privacy: the TV never gets positions or roles (until the end), and each phone's live packet
// (sim.ts liveFor) only carries what that phone's chicken can see.

import type { GameContext, GameDefinition } from '../../server/sdk/types.ts';
import { BaseGame } from '../../server/sdk/base.ts';
import { parsePad, type Pad } from '../../shared/pad.ts';
import { lines } from './lines.ts';
import { SPACE_COOP } from './map.ts';
import { eject, TASK_NAMES, taskProgress, tally, winner } from './rules.ts';
import {
  afterMeeting,
  camsOn,
  closeOpen,
  createWorld,
  doTask,
  fixLights,
  henById,
  liveFor,
  seedPresses,
  startClocks,
  startSabotage,
  stationById,
  step,
  type SimEv,
  type World,
} from './sim.ts';
import type { Action, CoopLive, HostView, LiveEvent, Phase, PlayerView } from './types.ts';

const T = { intro: 10, howto: 22, discuss: 60, vote: 20, eject: 8, over: 10 };
const TICK_MS = 1000 / 30;
/** Phones get a live packet every this many ticks (15 a second). */
const PHONE_EVERY = 2;
/** A controller that's gone quiet this long (locked phone, lost signal) counts as hands off. */
const INPUT_STALE_MS = 400;
/** One-shot events are repeated in live packets this long, in case some get dropped. */
const EVENT_MS = 1000;
const WIN = { crew: 1000, foxes: 1500, caughtFox: 300 };
const VOTE_HINT = "Tie or Skip = nobody goes. You can't change your vote.";

class FoxCoop extends BaseGame {
  private phase: Phase = 'intro';
  private world: World;
  private ids: string[] = [];
  private ticker: ReturnType<typeof setInterval> | null = null;
  private ticks = 0;
  /** Goes up at every play start, so phones can tell play sessions apart. */
  private session = 0;
  private inputs = new Map<string, Pad & { at: number }>();
  private current = new Map<string, Pad>();
  private events = new Map<string, (LiveEvent & { at: number })[]>();
  private evId = 0;
  /** What the TV last saw of the ship's state, so it only gets pushed when that changes. */
  private hostSig = '';
  /**
   * The TV shows when someone is watching the cameras or holding a heat station. If a snatch is
   * what switched that off, keep showing it for a few seconds so the TV doesn't time the snatch.
   */
  private tvShown = { cams: false, a: false, b: false };
  private tvLatch = { cams: 0, a: 0, b: 0 };
  private ready = new Set<string>();
  private meeting: { caller: string; reason: 'feathers' | 'button'; found: { victim: string; room: number } | null; endsAt: number | null } | null = null;
  private votes = new Map<string, string>();
  private ejected: { id: string; fox: boolean } | null | 'nobody' = null;
  /** Snatched chickens the TV has been told about (at meetings). */
  private revealed = new Set<string>();
  private result: { winner: 'crew' | 'foxes'; why: string } | null = null;
  private bonus = new Map<string, number>();
  private hush: ReturnType<typeof setTimeout> | null = null;

  constructor(ctx: GameContext) {
    super(ctx);
    this.world = createWorld(SPACE_COOP, [], Date.now());
  }

  dispose() {
    this.stopTicker();
    if (this.hush) clearTimeout(this.hush);
    this.hush = null;
  }

  private stopTicker() {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
  }

  /** Say a line, then clear the speech bubble so it doesn't sit over the ship. */
  private say(key: string, vars?: Record<string, string | number>) {
    this.ctx.line(key, vars);
    if (this.hush) clearTimeout(this.hush);
    this.hush = setTimeout(() => {
      this.hush = null;
      if (this.phase !== 'end' && this.phase !== 'over') this.ctx.say(null);
    }, 4500);
  }

  start() {
    this.ids = this.active();
    this.world = createWorld(SPACE_COOP, this.ids, Date.now() + (T.intro + T.howto) * 1000);
    this.ctx.cue('start');
    this.ctx.music('tense');
    this.ctx.line('intro', { foxes: this.foxIds().length });
    this.ctx.setTimer(T.intro, () => this.howto());
  }

  private foxIds = () => this.world.hens.filter((c) => c.fox).map((c) => c.id);
  private gone = (id: string) => this.ctx.isGone(id);
  private roomName = (room: number) => (room >= 0 ? (this.world.map.rooms[room]?.name ?? 'hallway') : 'hallway');

  private howto() {
    this.phase = 'howto';
    this.ready.clear();
    this.say('howto');
    this.ctx.setTimer(T.howto, () => this.play());
  }

  private everyoneReady = () => this.ids.filter((id) => !this.gone(id)).every((id) => this.ready.has(id));

  private play() {
    this.ctx.clearTimer();
    const now = Date.now();
    // The cooldowns were set for when play was due to start; the how-to may have ended early.
    if (this.phase === 'howto') startClocks(this.world, now);
    this.phase = 'play';
    this.session++;
    this.events.clear();
    this.tvShown = { cams: false, a: false, b: false };
    this.tvLatch = { cams: 0, a: 0, b: 0 };
    // Buttons pressed during the meeting (or the how-to) don't fire now.
    const pads = new Map<string, Pad>([...this.inputs].map(([id, p]) => [id, p]));
    seedPresses(this.world, pads);
    this.world.now = now;
    this.ctx.music('tense');
    this.say('go');
    if (!this.ticker) this.ticker = setInterval(() => this.tick(), TICK_MS);
    this.ctx.update();
  }

  private tick() {
    // An error here must not take the whole party down with it.
    try {
      this.tickOnce();
    } catch (err) {
      console.error('[fox-coop] tick failed:', err);
      this.dispose();
      this.ctx.end();
    }
  }

  private tickOnce() {
    if (this.phase !== 'play') return;
    const now = Date.now();
    this.current.clear();
    for (const [id, inp] of this.inputs) {
      // Gone quiet: let go of the stick and USE, but remember the press counters.
      this.current.set(id, now - inp.at > INPUT_STALE_MS ? { ...inp, mx: 0, my: 0, hold: false } : inp);
    }
    // Ejected chickens and players who left stand still.
    for (const id of this.ids) if (this.gone(id)) this.current.delete(id);
    const evs = step(this.world, this.current, now);
    // Snatches first: a report on the same tick mustn't swallow one (or a fox win it caused).
    evs.sort((a, b) => (a.k === 'snatch' ? 0 : 1) - (b.k === 'snatch' ? 0 : 1));
    const snatched = evs.some((e) => e.k === 'snatch');
    let changed = false;
    for (const e of evs) changed = this.onSim(e, now) || changed;
    if (this.phase !== 'play') return; // a meeting was called, or someone won
    if (this.checkWin()) return;
    this.updateTvShown(snatched, now);
    // Lights, overheat holds, cameras and doors show on the TV: push a fresh view when they change.
    const sig = JSON.stringify([this.tvShown, this.world.sabotage?.kind, this.world.sabotage?.endsAt, [...this.world.shut]]);
    if (sig !== this.hostSig) {
      this.hostSig = sig;
      changed = true;
    }
    if (changed) this.ctx.update();
    if (++this.ticks % PHONE_EVERY === 0) this.ctx.stream(null, (id) => this.live(id, now));
  }

  private updateTvShown(snatched: boolean, now: number) {
    const s = this.world.sabotage;
    const real = { cams: camsOn(this.world), a: !!s?.held.a, b: !!s?.held.b };
    for (const k of ['cams', 'a', 'b'] as const) {
      if (this.tvShown[k] && !real[k] && snatched && !this.tvLatch[k]) this.tvLatch[k] = now + 2000 + Math.random() * 3000;
      if (real[k] || now >= this.tvLatch[k]) this.tvLatch[k] = 0;
      this.tvShown[k] = real[k] || this.tvLatch[k] > 0;
    }
  }

  /** React to something from the sim. Returns true if the views need a refresh. */
  private onSim(e: SimEv, now: number): boolean {
    if (this.phase !== 'play') return false;
    switch (e.k) {
      case 'snatch':
        // Silent on the TV: a sound would tell everyone when it happened.
        this.pushEvent(e.victim, { k: 'died' }, now);
        this.pushEvent(e.by, { k: 'snatched', name: this.name(e.victim) }, now);
        return true;
      case 'report':
        this.callMeeting(e.by, 'feathers', { victim: e.victim, room: e.room });
        return false;
      case 'button':
        this.callMeeting(e.by, 'button', null);
        return false;
      case 'fixed':
        this.ctx.cue('truth');
        this.say('fixed');
        return true;
      case 'lightsBack':
      case 'doorsOpen':
        return true;
      case 'meltdown':
        this.checkWin();
        return false;
    }
  }

  private pushEvent(id: string, e: Omit<LiveEvent, 'i'>, now: number) {
    const list = (this.events.get(id) ?? []).filter((x) => now - x.at < EVENT_MS);
    list.push({ ...e, i: ++this.evId, at: now });
    this.events.set(id, list);
  }

  private live(id: string, now: number): CoopLive | null {
    const base = liveFor(this.world, id, now);
    if (!base) return null;
    const e = (this.events.get(id) ?? []).filter((x) => now - x.at < EVENT_MS).map(({ i, k, name }) => (name === undefined ? { i, k } : { i, k, name }));
    return { s: this.session, t: now, ...base, e };
  }

  /** Has anyone won? (Checked after every change during play, and after a vote.) */
  private checkWin(): boolean {
    const w = winner(this.world, this.gone);
    if (!w) return false;
    const t = taskProgress(this.world, this.gone);
    const why = this.world.meltdown
      ? 'The incubator overheated!'
      : w === 'crew'
        ? this.foxIds().every((id) => !henById(this.world, id)!.alive || this.gone(id))
          ? 'Every fox was caught!'
          : `All ${t.total} tasks done!`
        : 'The foxes outnumber the crew!';
    this.gameOver(w, why);
    return true;
  }

  // ------------------------------------------------------------------ meetings

  private callMeeting(caller: string, reason: 'feathers' | 'button', found: { victim: string; room: number } | null) {
    if (this.checkWin()) return; // e.g. a snatch on the same tick already handed the foxes the game
    this.phase = 'meeting';
    this.stopTicker();
    this.meeting = { caller, reason, found, endsAt: Date.now() + T.discuss * 1000 };
    // Everyone snatched so far is revealed now.
    for (const c of this.world.hens) if (!c.alive && !c.ejected) this.revealed.add(c.id);
    this.ctx.cue('timesup');
    this.ctx.music('think');
    if (reason === 'feathers' && found) this.say('feathers', { name: this.name(caller), victim: this.name(found.victim), room: this.roomName(found.room) });
    else this.say('button', { name: this.name(caller) });
    this.ctx.setTimer(T.discuss, () => this.startVote());
    this.ctx.update();
  }

  private voters = () => this.ids.filter((id) => henById(this.world, id)!.alive && !this.gone(id));

  private startVote() {
    this.phase = 'vote';
    this.votes = new Map();
    if (this.meeting) this.meeting.endsAt = Date.now() + T.vote * 1000;
    this.say('vote');
    this.ctx.setTimer(T.vote, () => this.finishVote());
  }

  private finishVote() {
    if (this.phase !== 'vote') return;
    this.ctx.clearTimer();
    const out = tally(this.votes);
    if (out) {
      const fox = henById(this.world, out)!.fox;
      eject(this.world, out);
      this.ejected = { id: out, fox };
      // Crew who voted out a fox get a bonus (paid at the end, so the scores don't give away votes).
      if (fox) for (const [voter, target] of this.votes) if (target === out && !henById(this.world, voter)!.fox) this.bonus.set(voter, (this.bonus.get(voter) ?? 0) + WIN.caughtFox);
      this.ctx.cue(fox ? 'truth' : 'lie');
      this.say(fox ? 'ejectFox' : 'ejectHen', { name: this.name(out) });
    } else {
      this.ejected = 'nobody';
      this.ctx.cue('nobody');
      this.say('ejectNobody');
    }
    this.phase = 'eject';
    this.ctx.setTimer(T.eject, () => {
      this.meeting = null;
      this.ejected = null;
      if (this.checkWin()) return;
      afterMeeting(this.world, Date.now());
      this.play();
    });
  }

  private gameOver(w: 'crew' | 'foxes', why: string) {
    this.phase = 'over';
    this.dispose();
    this.ctx.clearTimer();
    this.result = { winner: w, why };
    for (const [id, pts] of this.bonus) this.add(id, pts);
    for (const c of this.world.hens) {
      if (w === 'crew' && !c.fox) this.add(c.id, WIN.crew);
      if (w === 'foxes' && c.fox) this.add(c.id, WIN.foxes);
    }
    this.ctx.cue('winner');
    this.ctx.music('party');
    this.ctx.line(w === 'crew' ? 'crewWin' : 'foxWin', { foxes: this.names(this.foxIds()) });
    this.ctx.setTimer(T.over, () => {
      this.phase = 'end';
    });
    this.ctx.update();
  }

  // ------------------------------------------------------------------ input and actions

  /** Controller state, ~20 times a second from each phone. Never trust the numbers. */
  onInput(id: string, raw: unknown) {
    const p = parsePad(raw);
    if (p && henById(this.world, id)) this.inputs.set(id, { ...p, at: Date.now() });
  }

  onAction(id: string, raw: unknown) {
    const a = raw as Action;
    const c = henById(this.world, id);
    if (!a || typeof a !== 'object' || !c) return;
    const now = Date.now();
    if (this.phase === 'howto') {
      if (a.type !== 'ready') return;
      this.ready.add(id);
      if (this.everyoneReady()) this.play();
      return;
    }
    if (this.phase === 'vote') {
      if (a.type !== 'vote' || !this.voters().includes(id) || this.votes.has(id)) return;
      const target = a.target === 'skip' || (a.target !== id && this.voters().includes(a.target)) ? a.target : null;
      if (!target) return;
      this.votes.set(id, target);
      if (this.voters().every((v) => this.votes.has(v))) this.finishVote();
      return;
    }
    if (this.phase !== 'play' || c.ejected) return;
    switch (a.type) {
      case 'task':
        if (typeof a.id === 'string') doTask(this.world, id, a.id);
        break;
      case 'fixLights':
        if (fixLights(this.world, id)) {
          this.ctx.cue('truth');
          this.say('lightsFixed');
        }
        break;
      case 'closeCams':
        closeOpen(this.world, id, 'cams');
        break;
      case 'closeTask':
        if (c.open?.kind === 'task' || c.open?.kind === 'fuse') closeOpen(this.world, id);
        break;
      case 'sabotage': {
        const room = a.kind === 'doors' && Number.isInteger(a.room) ? a.room : undefined;
        if ((a.kind === 'lights' || a.kind === 'overheat' || a.kind === 'doors') && startSabotage(this.world, id, a.kind, now, room)) {
          this.ctx.cue('timesup');
          if (a.kind === 'doors') this.say('doors', { room: this.roomName(room!) });
          else this.say(a.kind);
        }
        break;
      }
    }
    this.checkWin();
  }

  onPlayerStatus() {
    if (this.phase === 'play') this.checkWin();
    if (this.phase === 'howto' && this.everyoneReady()) this.play();
    if (this.phase === 'vote' && this.voters().every((v) => this.votes.has(v))) this.finishVote();
  }

  // ------------------------------------------------------------------ views

  hostView(): HostView {
    const s = this.world.sabotage;
    const m = this.meeting;
    const counts = new Map<string, number>();
    for (const v of this.votes.values()) counts.set(v, (counts.get(v) ?? 0) + 1);
    const showVotes = this.phase === 'eject';
    const ej = this.ejected;
    const playing = this.phase === 'play';
    return {
      phase: this.phase,
      tasks: taskProgress(this.world, this.gone),
      sabotage: playing && s ? { kind: s.kind, endsAt: s.endsAt, held: { a: this.tvShown.a, b: this.tvShown.b } } : null,
      doors: playing ? [...this.world.shut].map(([room, until]) => ({ room, until })) : [],
      camsOn: playing && this.tvShown.cams,
      ready: this.phase === 'howto' ? { done: this.ids.filter((id) => this.ready.has(id)).length, total: this.ids.filter((id) => !this.gone(id)).length } : null,
      meeting: m
        ? {
            caller: this.who(m.caller),
            reason: m.reason,
            found: m.found ? { who: this.who(m.found.victim), room: this.roomName(m.found.room) } : null,
            players: this.ids.map((id) => {
              const c = henById(this.world, id)!;
              const state: 'alive' | 'snatched' | 'ejected' = c.ejected ? 'ejected' : !c.alive && this.revealed.has(id) ? 'snatched' : 'alive';
              return { who: this.who(id), state, voted: this.votes.has(id), votes: showVotes ? (counts.get(id) ?? 0) : null };
            }),
            endsAt: m.endsAt,
          }
        : null,
      ejected: ej === 'nobody' ? 'nobody' : ej ? { who: this.who(ej.id), fox: ej.fox } : null,
      result: this.result && (this.phase === 'over' || this.phase === 'end') ? { ...this.result, foxes: this.foxIds().map((id) => this.who(id)) } : null,
      foxCount: this.foxIds().length,
      scores: this.scoreRows(),
    };
  }

  playerView(id: string): PlayerView {
    const c = henById(this.world, id);
    if (!c) return { screen: 'wait', title: 'Watch the TV', subtitle: 'You can join the next game' };
    const partners = c.fox ? this.foxIds().filter((f) => f !== id).map((f) => this.name(f)) : [];
    const foxCount = this.foxIds().length;
    switch (this.phase) {
      case 'intro':
        return { screen: 'role', fox: c.fox, partners };
      case 'howto':
        return { screen: 'coop-howto', fox: c.fox, partners, foxCount, ready: this.ready.has(id) };
      case 'play': {
        if (c.ejected) return { screen: 'wait', title: 'You were sent out the hatch!', subtitle: 'Watch the rest from space. No hints!' };
        const s = this.world.sabotage;
        return {
          screen: 'coop',
          key: this.session,
          fox: c.fox,
          partners,
          alive: c.alive,
          crew: this.ids.map((o) => this.who(o)),
          me: this.ids.indexOf(id),
          tasks: c.tasks.map((t) => {
            const st = stationById(this.world, t.station);
            return { id: t.id, kind: t.kind, name: TASK_NAMES[t.kind], station: t.station, room: this.roomName(st?.room ?? -1), done: t.done };
          }),
          sabotage: s ? { kind: s.kind, endsAt: s.endsAt } : null,
          doors: [...this.world.shut].map(([room, until]) => ({ room, until })),
          button: { used: c.buttonUsed, readyAt: this.world.buttonAt },
          foxCount,
        };
      }
      case 'meeting': {
        const m = this.meeting;
        return {
          screen: 'meeting',
          caller: m ? this.name(m.caller) : '',
          reason: m?.reason ?? 'button',
          victim: m?.found ? this.name(m.found.victim) : null,
          room: m?.found ? this.roomName(m.found.room) : null,
          alive: c.alive && !c.ejected,
        };
      }
      case 'vote':
        return {
          screen: 'vote',
          key: `v${this.meeting?.endsAt ?? 0}`,
          options: this.voters().filter((v) => v !== id).map((v) => this.who(v)),
          voted: this.votes.get(id) ?? null,
          canVote: this.voters().includes(id),
          hint: VOTE_HINT,
        };
      case 'eject': {
        const ej = this.ejected;
        return ej && ej !== 'nobody'
          ? { screen: 'wait', title: `${this.name(ej.id)} was ${ej.fox ? 'a FOX! 🦊' : 'a chicken. 🐔'}`, subtitle: 'Look at the TV' }
          : { screen: 'wait', title: 'Nobody was sent out', subtitle: 'Back to work...' };
      }
      case 'over': {
        const r = this.result ?? { winner: 'crew' as const, why: '' };
        return { screen: 'over', won: (r.winner === 'foxes') === c.fox, winner: r.winner, why: r.why, fox: c.fox, foxes: this.foxIds().map((f) => this.who(f)) };
      }
      case 'end':
        return this.endView(id);
    }
  }
}

const definition: GameDefinition = {
  id: 'fox-coop',
  name: 'Fox in the Coop',
  tagline: 'Sneak around the space coop with your phone as a joystick. One of you is a fox. Find them before they find you.',
  emoji: '🦊',
  accent: '#e76f51',
  minPlayers: 4,
  maxPlayers: 8,
  lines,
  create: (ctx) => new FoxCoop(ctx),
};
export default definition;
