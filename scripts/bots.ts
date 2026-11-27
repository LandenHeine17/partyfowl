// Practice bots: fake players that join from this laptop so you can try games without friends.
//
//   npm run bots            3 bots
//   npm run bots -- 6       6 bots
//   npm run bots -- 4 hard  4 bots that react faster and aim better (easy | normal | hard)
//
// Join from your own phone FIRST so you're the VIP, then start the bots. Ctrl+C removes them.
// They really play Flock Off and Egg Ball. In the other games they just sit there and let the timers run.

import { io, type Socket } from 'socket.io-client';
import { MAPS, onFloor, shrinkAt, WORLD_H, WORLD_W, type MapDef } from '../games/flock-off/maps.ts';
import { F, type HostView, type PadLive, type Snap } from '../games/flock-off/types.ts';
import { HALF_W } from '../games/egg-ball/fields.ts';
import type { HostView as EggView, PadLive as EggLive, Snap as EggSnap } from '../games/egg-ball/types.ts';
import type { PadInput } from '../shared/pad.ts';
import type { Ack, HostPayload, PlayerPayload } from '../shared/protocol.ts';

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
watcher.on('live', (s: Snap & EggSnap) => {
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
  private shoveUntil = 0;
  private nextThink = 0;
  private wobble = Math.random() * Math.PI * 2;

  constructor(private name: string) {
    this.socket = io(URL, { auth: { role: 'player' }, transports: ['websocket'] });
    this.socket.on('connect', () => this.join());
    this.socket.on('state', (p: PlayerPayload) => (this.id = p.me?.id ?? this.id));
    this.socket.on('live', (d: PadLive & EggLive) => {
      if (eggView) this.eggLive = d;
      else this.live = d;
    });
    this.socket.on('kicked', () => console.log(`${this.name} was kicked`));
    setInterval(() => this.tick(), 50);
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
