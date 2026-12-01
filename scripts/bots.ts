// Practice bots: fake players that join from this laptop so you can try games without friends.
//
//   npm run bots            3 bots
//   npm run bots -- 6       6 bots
//   npm run bots -- 4 hard  4 bots that react faster and aim better (easy | normal | hard)
//
// Join from your own phone FIRST so you're the VIP, then start the bots. Ctrl+C removes them.
// They really play Flock Off, Egg Ball, Barnyard Games (all four events), Survey Us, Spin Cycle and Fox in the Coop (crew do
// tasks, hold the heat stations, report feathers and fix the lights; foxes snatch, sabotage and vent). In the other games they
// just sit there and let the timers run.

import { io, type Socket } from 'socket.io-client';
import { MAPS, onFloor, shrinkAt, WORLD_H, WORLD_W, type MapDef } from '../games/flock-off/maps.ts';
import { F, type HostView, type PadLive, type Snap } from '../games/flock-off/types.ts';
import { HALF_W } from '../games/egg-ball/fields.ts';
import type { HostView as EggView, PadLive as EggLive, Snap as EggSnap } from '../games/egg-ball/types.ts';
import type { PadInput } from '../shared/pad.ts';
import type { Ack, HostPayload, PlayerPayload } from '../shared/protocol.ts';
import { HOLES } from '../games/barnyard-games/events/golf-holes.ts';
import { powerFor } from '../games/barnyard-games/events/golf.ts';
import type { GolfLive } from '../games/barnyard-games/types.ts';
import spinContent from '../games/spin-cycle/content.json' with { type: 'json' };
import { canPlace as spinCanPlace, newWheel as spinWheel } from '../games/spin-cycle/rules.ts';
import type { PlayerView as SpinView } from '../games/spin-cycle/types.ts';
import type { CoopLive, CoopView, PlayerView as FoxView } from '../games/fox-coop/types.ts';
import { buildGrid, pathTo, SPACE_COOP } from '../games/fox-coop/map.ts';

const COOP_GRID = buildGrid(SPACE_COOP);

/** Mini golf: where every ball is (from the TV feed). */
let golfSnap: GolfLive['golf'] | null = null;

const URL = process.env.PARTYFOWL_URL || `http://localhost:${process.env.PORT || 3000}`;
const COUNT = Math.max(1, Math.min(7, Number(process.argv[2]) || 3));
const LEVEL = (['easy', 'normal', 'hard'].includes(process.argv[3]) ? process.argv[3] : 'normal') as 'easy' | 'normal' | 'hard';
const SKILL = {
  easy: { think: 300, aim: 0.6, aggro: 0.35, caution: 1.2 },
  normal: { think: 160, aim: 0.3, aggro: 0.6, caution: 2 },
  hard: { think: 70, aim: 0.1, aggro: 0.85, caution: 3 },
}[LEVEL];
const NAMES = ['BOT BEAKY', 'BOT CLUCKS', 'BOT NUGGET', 'BOT FEATHER', 'BOT YOLK', 'BOT WATTLE', 'BOT SCRAMBLE'];

// ------------------------------------------------------------ the arena, as seen from the TV feed

/** The bots watch the same feed the TV does, so they know where everyone is. */
let snap: Snap | null = null;
let view: HostView | null = null;
let eggSnap: EggSnap | null = null;
let eggView: EggView | null = null;
const watcher = io(URL, { auth: { role: 'host' }, transports: ['websocket'] });
watcher.on('state', (p: HostPayload) => {
  view = p.game?.id === 'flock-off' ? (p.game.view as HostView) : null;
  eggView = p.game?.id === 'egg-ball' ? (p.game.view as EggView) : null;
});
watcher.on('live', (s: Snap & EggSnap & Partial<GolfLive>) => {
  if (s?.golf) golfSnap = s.golf;
  if (!s || !Array.isArray(s.b)) return;
  if (view) snap = s;
  if (eggView) eggSnap = s;
});
watcher.on('connect_error', (e) => {
  console.error(`Can't reach Party Fowl at ${URL} (${e.message}). Is it running?`);
  process.exit(1);
});
watcher.on('refused', (msg: string) => {
  console.error(`The server refused the bots: ${msg}`);
  process.exit(1);
});

/** Safe spots: floor that will still be there in a few seconds, recomputed when the floor changes. */
let safeCache: { key: string; pts: [number, number][] } = { key: '', pts: [] };
function safeSpots(map: MapDef, s: number): [number, number][] {
  const key = `${map.id}:${s.toFixed(2)}`;
  if (safeCache.key === key) return safeCache.pts;
  const pts: [number, number][] = [];
  for (let x = -WORLD_W / 2; x <= WORLD_W / 2; x += 0.75) {
    for (let y = -WORLD_H / 2; y <= WORLD_H / 2; y += 0.75) {
      // Somewhere with floor all around it, not just underfoot.
      if (onFloor(map, s, x, y) && [0, 1.6, 3.2, 4.8].every((a) => onFloor(map, s, x + Math.cos(a) * 1.3, y + Math.sin(a) * 1.3))) pts.push([x, y]);
    }
  }
  safeCache = { key, pts };
  return pts;
}

// ------------------------------------------------------------------------------- one bot

class Bot {
  private socket: Socket;
  private pad: PadInput = { x: 0, y: 0, s: false, d: 0, n: 0 };
  private live: PadLive | null = null;
  private eggLive: EggLive | null = null;
  private id: string | null = null;
  private inCoop = false;
  private shoveUntil = 0;
  private nextThink = 0;
  private wobble = Math.random() * Math.PI * 2;

  constructor(private name: string) {
    this.socket = io(URL, { auth: { role: 'player' }, transports: ['websocket'] });
    this.socket.on('connect', () => this.join());
    this.socket.on('state', (p: PlayerPayload) => {
      this.id = p.me?.id ?? this.id;
      this.inCoop = p.game?.id === 'fox-coop';
      if (!this.inCoop) this.coop = null;
      if (p.game?.id !== 'barnyard-games') this.fishStage = null; // not fishing any more
      if (p.game?.id === 'barnyard-games') this.barnyard(p.game.view as { screen?: string; busy?: boolean; vip?: boolean; throwId?: number });
      if (p.game?.id === 'fox-coop') this.foxCoop(p.game.view as FoxView | null);
      if (p.game?.id === 'spin-cycle') this.spinCycle(p.game.view as SpinView | null);
      if (p.game?.id === 'survey-us') this.surveyUs(p.game.view as { screen?: string; key?: string; question?: string; choices?: string[] } | null);
    });
    this.socket.on('live', (d: PadLive & EggLive & { fishMe?: { tension: number; running: boolean } }) => {
      if (this.inCoop) this.coop = d as unknown as CoopLive;
      else if (d?.fishMe) this.fishMe = d.fishMe;
      else if (eggView) this.eggLive = d;
      else this.live = d;
    });
    this.socket.on('kicked', () => console.log(`${this.name} was kicked`));
    setInterval(() => this.tick(), 50);
  }

  // ----------------------------------------------------------- Barnyard Games

  private bowlPending = false;
  private picked = false;

  /** Bowling: wait a moment like a person would, then throw with some skill (and some wobble). */
  private barnyard(v: { screen?: string; busy?: boolean; vip?: boolean; throwId?: number; state?: string; between?: boolean; aimKey?: number } | null) {
    if (!v) return void (this.fishStage = null); // joined after the game started: just watching
    this.fishStage = v.screen === 'fish' ? ((v as { stage?: string }).stage ?? null) : null;
    if (v.screen === 'fish') return this.fish(v as { stage?: string; closing?: boolean });
    if (v.screen === 'golf') return this.golf(v);
    if (v.screen === 'derby') return this.derby(v as { pitch?: { id: number; arriveAt: number } | null; swung?: boolean });
    if (v.screen === 'intro' && v.vip && !this.picked) {
      this.picked = true;
      setTimeout(() => this.socket.emit('action', { type: 'pick', events: 'all' }), 1500);
    }
    if (v.screen !== 'bowl' || v.busy || this.bowlPending) return;
    this.bowlPending = true;
    const skill = { easy: 0.35, normal: 0.6, hard: 0.85 }[LEVEL];
    const wobble = (n: number) => (Math.random() - 0.5) * n * (1.4 - skill);
    setTimeout(
      () => {
        this.bowlPending = false;
        this.socket.emit('action', {
          type: 'throw',
          pos: 0.18 + wobble(1.2),
          aim: wobble(0.08),
          speed: Math.min(1, Math.max(0, 0.55 + wobble(0.8))),
          spin: wobble(0.8),
          motion: false,
        });
      },
      1200 + Math.random() * 2500,
    );
  }

  // ----------------------------------------------------------------- Fox in the Coop

  private foxVoted = '';
  private coopView: CoopView | null = null;
  private coop: CoopLive | null = null;
  private coopPath: { key: string; pts: [number, number][]; at: number } | null = null;
  private coopLast = { x: 0, y: 0, at: 0 };
  private coopOp = { sig: '', since: 0, wait: 0, sent: false };
  private coopGoal: { key: string; x: number; y: number; r: number } | null = null;
  private coopWander = { key: '', until: 0 };
  private coopWalkAway = 0;
  private coopUseAt = 0;
  private coopSabAt = 0;
  private coopVentAt = 0;
  private coopReportSkip = new Set<string>();
  private coopSeen = new Set<string>();

  /** Slow-changing state: how-to (ready up), voting, and the view the walking brain reads. */
  private foxCoop(v: FoxView | null) {
    this.coopView = v && v.screen === 'coop' ? v : null;
    if (!v) return;
    const act = (a: unknown) => this.socket.emit('action', a);
    if (v.screen === 'coop-howto' && !v.ready) return void setTimeout(() => act({ type: 'ready' }), 800 + Math.random() * 2500);
    if (v.screen === 'vote') {
      if (!v.canVote || v.voted || this.foxVoted === v.key) return;
      this.foxVoted = v.key;
      const pick = Math.random() < 0.5 && v.options.length ? v.options[Math.floor(Math.random() * v.options.length)].id : 'skip';
      setTimeout(() => act({ type: 'vote', target: pick }), 3000 + Math.random() * 6000);
    }
  }

  /** Where to head next, as a station or point. Crew and ghosts: crisis, feathers, fuse box, tasks. Foxes: wander. */
  private coopTarget(v: CoopView, l: CoopLive, now: number): { key: string; x: number; y: number; r: number } | null {
    const stations = SPACE_COOP.stations;
    const st = (id: string) => stations.find((s) => s.id === id);
    const at = (s: { id: string; x: number; y: number }, r = 0.8) => ({ key: s.id, x: s.x, y: s.y, r });
    if (v.fox && l.alive) {
      // Wander between rooms; fake tasks now and then.
      if (this.coopWander.key === '' || now > this.coopWander.until) {
        const spots = stations.filter((s) => s.kind === 'task' || s.kind === 'button');
        this.coopWander = { key: spots[Math.floor(Math.random() * spots.length)].id, until: now + 6000 + Math.random() * 8000 };
      }
      const s = st(this.coopWander.key);
      if (this.coopWalkAway > now) {
        // Just snatched: leave the scene for another room.
        const far = stations.filter((x) => x.kind === 'task').sort((a, b) => Math.hypot(b.x - l.x, b.y - l.y) - Math.hypot(a.x - l.x, a.y - l.y));
        return at(far[Math.floor(Math.random() * 3)] ?? far[0]);
      }
      return s ? at(s, 1) : null;
    }
    if (l.alive) {
      if (l.ht) {
        // Both heat stations must be held at once: split up by seat.
        const mine = st(v.me % 2 === 0 ? 'heat-a' : 'heat-b');
        const other = st(v.me % 2 === 0 ? 'heat-b' : 'heat-a');
        const s = l.ht[v.me % 2] && !l.ht[1 - (v.me % 2)] ? other : mine;
        if (s) return at(s, 0.7);
      }
      if (l.f.length) {
        const f = l.f.filter((x) => !this.coopReportSkip.has(`${v.key}:${x[0]}`)).sort((a, b) => Math.hypot(a[1] - l.x, a[2] - l.y) - Math.hypot(b[1] - l.x, b[2] - l.y))[0];
        if (f) return { key: `feather-${f[0]}`, x: f[1], y: f[2], r: 1.2 };
      }
      if (l.vr < 4 && v.sabotage?.kind === 'lights' && v.me % 2 === 0) {
        const fuse = st('fuse');
        if (fuse) return at(fuse, 1);
      }
    }
    const todo = v.tasks.filter((t) => !t.done).map((t) => st(t.station)).filter((s) => !!s);
    if (!todo.length) return null;
    todo.sort((a, b) => Math.hypot(a!.x - l.x, a!.y - l.y) - Math.hypot(b!.x - l.x, b!.y - l.y));
    return at(todo[0]!, 1);
  }

  private foxTick(now: number) {
    const v = this.coopView;
    const l = this.coop;
    const act = (a: unknown) => this.socket.emit('action', a);
    this.pad.s = false;
    if (!v || !l || l.s !== v.key) {
      this.pad.x = this.pad.y = 0;
      return this.send();
    }

    // Something's open: close the cameras, or wait a bit like a person, then finish it.
    if (l.op) {
      const sig = JSON.stringify(l.op);
      if (this.coopOp.sig !== sig) this.coopOp = { sig, since: now, wait: l.op.kind === 'cams' ? 0 : 2000 + Math.random() * 3000, sent: false };
      this.pad.x = this.pad.y = 0;
      if (!this.coopOp.sent && now - this.coopOp.since >= this.coopOp.wait) {
        this.coopOp.sent = true;
        if (l.op.kind === 'cams') act({ type: 'closeCams' });
        else if (v.fox) act({ type: 'closeTask' });
        else if (l.op.kind === 'fuse') act({ type: 'fixLights' });
        else act({ type: 'task', id: l.op.id });
      }
      return this.send();
    }
    this.coopOp.sig = '';

    const press = () => {
      if (now < this.coopUseAt) return;
      this.coopUseAt = now + 700;
      this.pad.n++;
    };

    // In a vent: hop around a bit, then climb out.
    if (l.v) {
      this.pad.x = this.pad.y = 0;
      if (now > this.coopVentAt) {
        if (l.vl?.length && Math.random() < 0.5) {
          const t = l.vl[Math.floor(Math.random() * l.vl.length)];
          this.steer(t.x - l.x, t.y - l.y);
          this.coopVentAt = now + 600;
        } else if (Math.random() < 0.5) {
          press();
          this.coopVentAt = now + 600;
        } else this.coopVentAt = now + 800;
      }
      return this.send();
    }

    // Foxes: snatch a lone victim, sabotage now and then, sometimes duck into a vent.
    if (v.fox && l.alive) {
      const living = l.o.filter((o) => !o[3]);
      if (l.k && living.length === 1 && l.k.t >= 0 && l.k.f >= 1 && Math.random() < 0.6) {
        this.steer(living[0][1] - l.x, living[0][2] - l.y);
        this.pad.d++;
        this.coopWalkAway = now + 4000;
        this.coopGoal = null;
        return this.send();
      }
      if (l.sb && now > this.coopSabAt) {
        this.coopSabAt = now + 3000 + Math.random() * 4000;
        if (l.sb.crisis >= 1 && Math.random() < 0.3) act({ type: 'sabotage', kind: Math.random() < 0.5 ? 'lights' : 'overheat' });
        else if (l.sb.doors >= 1 && Math.random() < 0.25) {
          const rooms = SPACE_COOP.rooms.filter((r) => r.lockable);
          act({ type: 'sabotage', kind: 'doors', room: rooms[Math.floor(Math.random() * rooms.length)].id });
        }
      }
      if (l.u.c === 'vent' && l.u.r && Math.random() < 0.02) {
        press();
        this.coopVentAt = now + 1500;
        return this.send();
      }
    }

    // Nearby stuff that USE can handle right now.
    if (l.u.r && now >= this.coopUseAt) {
      const c = l.u.c;
      const skipKey = `${v.key}:${l.f.map((f) => f[0]).join(',')}`;
      if (c === 'report' && !this.coopSeen.has(skipKey)) {
        this.coopSeen.add(skipKey);
        if (Math.random() < 0.7) return void (press(), this.send());
        for (const f of l.f) this.coopReportSkip.add(`${v.key}:${f[0]}`);
      } else if (c === 'hold' && l.alive) {
        this.pad.s = true;
        this.pad.x = this.pad.y = 0;
        return this.send();
      } else if (c === 'cams' || c === 'fix') {
        if (c === 'fix' || (!v.fox && Math.random() < 0.01)) return void (press(), this.send());
      } else if (c === 'task') {
        const t = v.tasks.find((x) => !x.done);
        if (v.fox ? Math.random() < 0.05 : t) return void (press(), this.send());
      }
    }

    // Walk: pick a target, path to it, steer to the next corner, re-plan when stuck.
    const goal = this.coopTarget(v, l, now);
    if (!goal) {
      this.pad.x = this.pad.y = 0;
      return this.send();
    }
    const d = Math.hypot(goal.x - l.x, goal.y - l.y);
    if (d <= goal.r) {
      // Arrived. The USE cases above do the rest; a fox that has faked enough moves on.
      this.pad.x = this.pad.y = 0;
      if (l.ht && !v.fox) this.pad.s = true;
      else if (v.fox) this.coopWander.until = 0;
      else if (!goal.key.startsWith('feather') && l.u.c === 'task') press();
      return this.send();
    }
    const moved = Math.hypot(l.x - this.coopLast.x, l.y - this.coopLast.y);
    if (now - this.coopLast.at > 700) {
      if (moved < 0.15 && this.coopPath) this.coopPath = null; // stuck
      this.coopLast = { x: l.x, y: l.y, at: now };
    }
    const shut = new Set(l.sh);
    if (!this.coopPath || this.coopPath.key !== goal.key || now - this.coopPath.at > 1500) {
      const pts = pathTo(COOP_GRID, shut, l.x, l.y, goal.x, goal.y, !l.alive);
      this.coopPath = { key: goal.key, pts: pts ?? [], at: now };
      if (!pts) this.coopWander.until = 0; // can't get there (shut door): pick another
    }
    const pts = this.coopPath.pts;
    while (pts.length > 1 && Math.hypot(pts[0][0] - l.x, pts[0][1] - l.y) < 0.45) pts.shift();
    const next = pts[0];
    if (!next) {
      this.pad.x = this.pad.y = 0;
      return this.send();
    }
    this.steer(next[0] - l.x, next[1] - l.y, 1);
    this.send();
  }

  // ----------------------------------------------------------------- Spin Cycle

  private spinDone = new Set<string>();

  /** Answer (right some of the time, by skill), place wedges, flick when it's our spin. */
  private spinCycle(v: SpinView | null) {
    if (!v || !('key' in v) || this.spinDone.has(`${v.key}:${v.screen === 'place' ? v.left : ''}`)) return;
    this.spinDone.add(`${v.key}:${v.screen === 'place' ? v.left : ''}`);
    const skill = { easy: 0.45, normal: 0.65, hard: 0.85 }[LEVEL];
    const right = Math.random() < skill;
    const act = (a: unknown, ms: number) => setTimeout(() => this.socket.emit('action', a), ms);
    if (v.screen === 'question') {
      const q = v.question;
      let answer: unknown;
      if (q.kind === 'choice') {
        const c = spinContent.choice.find((x) => x.q === q.q);
        answer = right && c ? q.options!.indexOf(c.right) : Math.floor(Math.random() * q.options!.length);
      } else if (q.kind === 'pickAll') {
        const c = spinContent.pickAll.find((x) => x.q === q.q);
        answer = right && c ? c.right.map((r) => q.options!.indexOf(r)) : q.options!.map((_, i) => i).filter(() => Math.random() < 0.4);
        if (!(answer as number[]).length) answer = [0];
      } else if (q.kind === 'closest') {
        const c = spinContent.closest.find((x) => x.q === q.q);
        const a = c?.answer ?? 100;
        answer = Math.round(a * (1 + (Math.random() - 0.5) * (right ? 0.2 : 1.2)) * 10) / 10;
      } else {
        const c = spinContent.order.find((x) => x.q === q.q);
        answer = right && c ? c.items : [...q.items!].sort(() => Math.random() - 0.5);
      }
      act({ type: 'answer', answer }, 2500 + Math.random() * 6000);
    } else if (v.screen === 'place') {
      const local = spinWheel().map((s, i) => ({ ...s, owner: v.wheel[i].owner?.id ?? null, level: v.wheel[i].level }));
      const ok = local.map((_, i) => i).filter((i) => spinCanPlace(local, v.me, i));
      const own = ok.filter((i) => local[i].owner === v.me);
      const pick = own.length && Math.random() < 0.5 ? own[Math.floor(Math.random() * own.length)] : ok[Math.floor(Math.random() * ok.length)];
      if (pick !== undefined) act({ type: 'place', slot: pick }, 700 + Math.random() * 1200);
    } else if (v.screen === 'spin') act({ type: 'spin', strength: Math.random() }, 1200 + Math.random() * 1500);
  }

  // ----------------------------------------------------------------- Survey Us

  private surveyDone = new Set<string>();
  private myRanks = new Map<string, string[]>();

  /** Rank 5 choices at random; predict the group's top 3 mostly from its own favorites. */
  private surveyUs(v: { screen?: string; key?: string; question?: string; choices?: string[] } | null) {
    if (!v || (v.screen !== 'survey' && v.screen !== 'predict') || !v.key || !v.choices || this.surveyDone.has(v.key)) return;
    this.surveyDone.add(v.key);
    const choices = v.choices;
    const shuffled = () => [...choices].sort(() => Math.random() - 0.5);
    setTimeout(
      () => {
        if (v.screen === 'survey') {
          const picks = shuffled().slice(0, 5);
          this.myRanks.set(v.question ?? '', picks);
          this.socket.emit('action', { type: 'rank', picks });
        } else {
          const mine = this.myRanks.get(v.question ?? '') ?? [];
          const pool = [...mine.slice(0, 4), ...shuffled()];
          const picks = [...new Set(Math.random() < 0.6 ? pool : shuffled())].slice(0, 3);
          this.socket.emit('action', { type: 'predict', picks });
        }
      },
      1500 + Math.random() * 3000,
    );
  }

  /** Fishing: cast, hook it (not always in time), reel when it rests, ease off when it pulls. */
  private fishStage: string | null = null;
  private fishMe: { tension: number; running: boolean } | null = null;
  private fishActed = '';
  private lastReel = 0;
  private fish(v: { stage?: string; closing?: boolean }) {
    const key = `${v.stage}:${Date.now() >> 12}`;
    if (v.stage === 'idle' && !v.closing && this.fishActed !== 'idle') {
      this.fishActed = 'idle';
      setTimeout(() => this.socket.emit('action', { type: 'cast', power: 0.3 + Math.random() * 0.7, motion: false }), 1000 + Math.random() * 1500);
    } else if (v.stage === 'bite' && this.fishActed !== key) {
      this.fishActed = key;
      const react = { easy: 1300, normal: 900, hard: 550 }[LEVEL];
      setTimeout(() => this.socket.emit('action', { type: 'hook' }), 250 + Math.random() * react);
    } else if (v.stage !== 'idle') this.fishActed = v.stage === 'bite' ? this.fishActed : '';
  }
  private fishTick(now: number) {
    if (this.fishStage !== 'fight' || now - this.lastReel < 100) return;
    this.lastReel = now;
    const tight = this.fishMe && (this.fishMe.running || this.fishMe.tension > 0.7);
    this.socket.emit('input', { reel: tight ? 0.5 : 2 + Math.random() });
  }

  /** Derby: swing around when the ball arrives (the server's clock is this machine's clock). */
  private derbyPitch = -1;
  private derby(v: { pitch?: { id: number; arriveAt: number } | null; swung?: boolean }) {
    const p = v.pitch;
    if (!p || v.swung || p.id === this.derbyPitch) return;
    this.derbyPitch = p.id;
    const sd = { easy: 200, normal: 130, hard: 70 }[LEVEL];
    // Roughly normal timing error (sum of uniforms), around perfect (a little after arrival).
    const error = 45 + (Math.random() + Math.random() + Math.random() - 1.5) * sd * 1.4;
    setTimeout(
      () => this.socket.emit('action', { type: 'swing', pitchId: p.id, error: Math.round(Date.now() - p.arriveAt), speed: Math.random(), motion: false }),
      Math.max(0, p.arriveAt + error - Date.now()),
    );
  }

  /** Mini golf: aim at the cup (a bit off), roll it about the right distance (a bit off). */
  private golfKey = -1;
  private golf(v: { state?: string; between?: boolean; aimKey?: number }) {
    if (v.state !== 'still' || v.between || v.aimKey === this.golfKey) return;
    this.golfKey = v.aimKey ?? 0;
    const skill = { easy: 0.35, normal: 0.6, hard: 0.85 }[LEVEL];
    setTimeout(
      () => {
        const ball = golfSnap?.balls.find((b) => b.id === this.id);
        const hole = golfSnap ? HOLES[golfSnap.hole] : null;
        if (!ball || !hole || ball.s !== 'still') return;
        const [cx, cy] = hole.cup;
        const dist = Math.hypot(cx - ball.x, cy - ball.y);
        const aim = Math.atan2(cy - ball.y, cx - ball.x) + (Math.random() - 0.5) * 0.25 * (1.2 - skill);
        const power = powerFor(dist + 0.4) * (1 + (Math.random() - 0.5) * 0.5 * (1.2 - skill));
        this.socket.emit('action', { type: 'putt', aim, power, motion: false });
      },
      1200 + Math.random() * 2200,
    );
  }

  private join() {
    // Rejoining with the same name takes back the seat after a server restart.
    this.socket.emit('join', { name: this.name, color: '' }, (res: Ack<{ token: string }>) => {
      if (res.ok) {
        this.socket.auth = { role: 'player', token: res.token };
        console.log(`  ${this.name} joined`);
      } else console.log(`  ${this.name} couldn't join: ${res.error}`);
    });
  }

  leave() {
    this.socket.emit('leave');
  }

  private send() {
    this.socket.volatile.emit('input', { ...this.pad, x: +this.pad.x.toFixed(2), y: +this.pad.y.toFixed(2) });
  }

  private tick() {
    const now = Date.now();
    if (this.inCoop) return this.foxTick(now);
    if (this.fishStage) return this.fishTick(now);
    if (eggView) return this.eggTick(now);
    const playing = view && (view.phase === 'play' || view.phase === 'countdown') && snap;
    const me = playing && this.id ? view!.birds.findIndex((b) => b.id === this.id) : -1;
    if (!playing || me < 0 || !snap!.b[me]) {
      this.pad.x = this.pad.y = 0;
      this.pad.s = false;
      return this.send();
    }
    if (now >= this.nextThink) {
      this.nextThink = now + SKILL.think * (0.6 + Math.random() * 0.8);
      this.think(snap!, view!, me, now);
    }
    // Let go of a charged shove when it's time.
    if (this.pad.s && now >= this.shoveUntil) this.pad.s = false;
    this.send();
  }

  // ------------------------------------------------------------------ Egg Ball brain

  private eggTick(now: number) {
    const v = eggView;
    const s = eggSnap;
    const me = v && s && this.id ? v.birds.findIndex((b) => b.id === this.id) : -1;
    if (!v || !s || me < 0 || !s.b[me] || s.r !== v.kickoff || v.phase !== 'play') {
      this.pad.x = this.pad.y = 0;
      this.pad.s = false;
      return this.send();
    }
    if (now >= this.nextThink) {
      this.nextThink = now + SKILL.think * (0.6 + Math.random() * 0.8);
      this.eggThink(s, v, me, now);
    }
    if (this.pad.s && now >= this.shoveUntil) this.pad.s = false;
    this.send();
  }

  private eggThink(s: EggSnap, v: EggView, me: number, now: number) {
    const [x, y] = s.b[me];
    const team = v.birds[me].team;
    const dir = team === 0 ? 1 : -1; // which way we attack
    const goalX = dir * HALF_W;
    const ownX = -goalX;
    const mates = v.birds.map((b, i) => ({ b, i })).filter(({ b }) => b.team === team);
    if (!s.e) {
      // The egg broke: wait in our half for the new one at the center spot.
      return this.steer(-dir * 3 - x, (this.wobble - 3) * 0.8 - y, 0.7);
    }
    const [ex, ey] = s.e;
    const dist = (i: number) => Math.hypot(s.b[i][0] - ex, s.b[i][1] - ey);
    const chaser = mates.reduce((best, m) => (dist(m.i) < dist(best.i) ? m : best)).i;
    const keeper = mates.filter((m) => m.i !== chaser).reduce<{ i: number } | null>((best, m) => {
      const d = Math.abs(s.b[m.i][0] - ownX);
      return !best || d < Math.abs(s.b[best.i][0] - ownX) ? m : best;
    }, null)?.i;

    if (me === chaser) {
      // Get behind the egg, lined up with their goal, then kick or dash it in.
      const gx = goalX - ex;
      const gy = (Math.random() - 0.5) * 2.5 - ey; // aim somewhere in the mouth
      const gd = Math.hypot(gx, gy) || 1;
      const ux = gx / gd;
      const uy = gy / gd;
      const behindX = ex - ux * 1.15;
      const behindY = ey - uy * 1.15;
      const inFront = (x - ex) * ux + (y - ey) * uy > 0.2;
      const d = Math.hypot(ex - x, ey - y);
      if (inFront) {
        // Wrong side of the egg: loop round it instead of pushing it backwards.
        const side = (x - ex) * -uy + (y - ey) * ux > 0 ? 1 : -1;
        return this.steer(ex - ux * 1.4 + -uy * side * 1.6 - x, ey - uy * 1.4 + ux * side * 1.6 - y);
      }
      const lined = ((ex - x) * ux + (ey - y) * uy) / (d || 1) > 0.85;
      if (d < 1.9 && lined) {
        this.steer(ex - x, ey - y);
        const live = this.eggLive;
        if (live?.k && !this.pad.s && Math.random() < SKILL.aggro + 0.2) {
          // Close to goal: a quick tap or a dash. Far away: charge a long shot.
          if (gd < 7 && (live.d ?? 0) >= 1 && Math.random() < 0.4) this.pad.d++;
          else {
            this.pad.s = true;
            this.pad.n++;
            this.shoveUntil = now + (gd < 9 ? 60 : 300 + Math.random() * 500);
          }
        }
        return;
      }
      return this.steer(behindX - x, behindY - y);
    }

    if (me === keeper) {
      // Stand between the egg and our goal, staying near the goal.
      const tx = ownX + dir * Math.min(4, 1.5 + Math.abs(ex - ownX) * 0.15);
      const ty = Math.max(-2.2, Math.min(2.2, ey * 0.4));
      // If the egg is close, clear it, but only from the goal side, so it goes away from our net.
      if (Math.abs(ex - ownX) < 5 && Math.hypot(ex - x, ey - y) < 2.5) {
        const goalSide = (x - ex) * dir < -0.3;
        if (goalSide) return this.steer(ex - x, ey - y);
        return this.steerAround(x, y, ex - dir * 1.3, ey + (y > ey ? 1 : -1) * 0.9, ex, ey);
      }
      return this.steerAround(x, y, tx, ty, ex, ey);
    }

    // Everyone else: support a few steps behind the play, spread across the pitch.
    const lane = ((mates.findIndex((m) => m.i === me) % 3) - 1) * 4.5;
    // Stay out of our own box (that's the keeper's), and don't park in theirs either.
    const tx = Math.max(-HALF_W + 5.5, Math.min(HALF_W - 5.5, ex - dir * 3.5));
    // Knock an opponent off the egg if one is right there.
    const rival = v.birds.findIndex((b, i) => b.team !== team && Math.hypot(s.b[i][0] - ex, s.b[i][1] - ey) < 1.6);
    if (rival >= 0 && Math.hypot(s.b[rival][0] - x, s.b[rival][1] - y) < 3 && (this.eggLive?.d ?? 0) >= 1 && Math.random() < SKILL.aggro * 0.5) {
      this.steer(s.b[rival][0] - x, s.b[rival][1] - y);
      this.pad.d++;
      return;
    }
    this.steerAround(x, y, tx, lane, ex, ey, 0.8);
  }

  /**
   * Walk toward (tx, ty) without barging through the egg on the way (that's how bots used to
   * knock it into their own net). If the egg is in the way, aim to pass beside it.
   */
  private steerAround(x: number, y: number, tx: number, ty: number, ex: number, ey: number, speed = 1) {
    const dx = tx - x;
    const dy = ty - y;
    const len = Math.hypot(dx, dy);
    if (len > 0.3) {
      const ux = dx / len;
      const uy = dy / len;
      const along = (ex - x) * ux + (ey - y) * uy;
      const off = (ex - x) * -uy + (ey - y) * ux;
      if (along > 0 && along < len + 1 && Math.abs(off) < 1.6) {
        const side = off > 0 ? -1 : 1; // pass on the side we're already on
        return this.steer(ex + -uy * side * 1.9 - x, ey + ux * side * 1.9 - y, speed);
      }
    }
    this.steer(dx, dy, len > 0.4 ? speed : 0);
  }

  private steer(dx: number, dy: number, speed = 1) {
    const m = Math.hypot(dx, dy) || 1;
    // Imperfect aim, worse for easier bots.
    const a = Math.atan2(dy, dx) + (Math.random() - 0.5) * SKILL.aim;
    this.pad.x = Math.cos(a) * speed * Math.min(1, m);
    this.pad.y = Math.sin(a) * speed * Math.min(1, m);
  }

  private think(s: Snap, v: HostView, me: number, now: number) {
    const map = MAPS.find((m) => m.id === v.mapId) ?? MAPS[0];
    const [x, y, , , flags] = s.b[me];
    const go = v.phase === 'play';

    // Ghost: drift toward the nearest living bird and BOO it.
    if (flags & F.ghost) {
      const t = nearest(s, me, x, y);
      if (t) {
        this.steer(t.x - x, t.y - y, 0.9);
        if (t.d < 2.2 && (this.live?.d ?? 0) >= 1 && Math.random() < 0.5) this.pad.d++;
      } else this.steer(Math.cos(now / 900 + this.wobble), Math.sin(now / 900 + this.wobble), 0.5);
      return;
    }
    if (!(flags & F.alive)) return;
    if (!go) {
      this.pad.x = this.pad.y = 0;
      return;
    }

    // How the floor will look a little from now (smarter bots look further ahead).
    const future = shrinkAt(s.t + SKILL.caution);
    const safe = safeSpots(map, future);
    const inDanger = !onFloor(map, future, x, y) || !safe.some(([sx, sy]) => Math.hypot(sx - x, sy - y) < 1.6);
    if (inDanger && safe.length) {
      // Head for the nearest safe floor. Cancel any shove charge; it slows you down.
      let best = safe[0];
      let bestD = Infinity;
      for (const p of safe) {
        const d = Math.hypot(p[0] - x, p[1] - y);
        if (d < bestD) [best, bestD] = [p, d];
      }
      this.pad.s = false;
      this.steer(best[0] - x, best[1] - y);
      return;
    }

    const t = nearest(s, me, x, y);
    if (!t || Math.random() > SKILL.aggro) {
      // Mill about near safe floor.
      this.steer(Math.cos(now / 700 + this.wobble), Math.sin(now / 700 + this.wobble), 0.4);
      return;
    }
    // Don't chase anyone off a cliff: only step where the floor will still be.
    const dx = t.x - x;
    const dy = t.y - y;
    const stepX = x + (dx / t.d) * 1.2;
    const stepY = y + (dy / t.d) * 1.2;
    if (!onFloor(map, future, stepX, stepY)) {
      this.pad.x = this.pad.y = 0;
      return;
    }
    this.steer(dx, dy);
    const dashReady = (this.live?.d ?? 0) >= 1;
    if (t.d < 3.4 && t.d > 1.4 && dashReady && Math.random() < SKILL.aggro * 0.6) {
      this.pad.d++; // ram them
    } else if (t.d < 2.1 && !this.pad.s && Math.random() < SKILL.aggro) {
      // Shove: sometimes a quick tap, sometimes a big charged one.
      this.pad.s = true;
      this.pad.n++;
      this.shoveUntil = now + (Math.random() < 0.5 ? 80 : 350 + Math.random() * 600);
    }
  }
}

function nearest(s: Snap, me: number, x: number, y: number) {
  let best: { x: number; y: number; d: number } | null = null;
  s.b.forEach((b, i) => {
    if (i === me || !(b[4] & F.alive)) return;
    const d = Math.hypot(b[0] - x, b[1] - y) || 0.001;
    if (!best || d < best.d) best = { x: b[0], y: b[1], d };
  });
  return best as { x: number; y: number; d: number } | null;
}

// ------------------------------------------------------------------------------------ go

console.log(`\n  Sending ${COUNT} ${LEVEL} bot${COUNT === 1 ? '' : 's'} to ${URL}. Ctrl+C to remove them.\n`);
const bots: Bot[] = [];
watcher.on('connect', () => {
  if (bots.length) return;
  for (let i = 0; i < COUNT; i++) bots.push(new Bot(NAMES[i]));
});
const quit = () => {
  for (const b of bots) b.leave();
  setTimeout(() => process.exit(0), 300);
};
process.on('SIGINT', quit);
process.on('SIGTERM', quit);
