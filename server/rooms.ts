// The one and only room: the TV, the players, and the running game.

import { randomUUID } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import {
  COLORS,
  MAX_NAME_LENGTH,
  MAX_PLAYERS,
  type Ack,
  type Command,
  type HostPayload,
  type JoinRequest,
  type Mood,
  type PlayerPayload,
  type PublicPlayer,
  type RoomInfo,
  type RoomSettings,
} from '../shared/protocol.ts';
import type { Ai } from './ai.ts';
import type { Store } from './store.ts';
import type { VoiceService } from './voice/index.ts';
import { fillVars, hostInfo, HOSTS, type Cue, type HostId } from '../shared/hosts.ts';
import { fixedLines } from './voice/lines.ts';
import type { GameContext, GameDefinition, GameInstance, GamePlayer } from './sdk/types.ts';
import { viaTunnel, visitorIp } from './net.ts';

/**
 * Grace period: phones lock and people tab out. A player only counts as gone
 * (marked away, skipped by games, loses VIP) after being disconnected this long.
 */
const GRACE_MS = 60_000;

/** Wrong room-code guesses allowed per window: per visitor, and from the whole internet. */
/** Real-time input packets a phone may send per second (a controller sends about 20). */
const MAX_INPUTS_PER_SEC = 60;

const GUESS_WINDOW_MS = 10 * 60_000;
const GUESSES_PER_IP = 8;
const GUESSES_TOTAL = 3000; // with a 6-letter code that's a 1-in-60,000 chance per window
/** Internet visitors who are connected but haven't joined yet. */
const MAX_WAITING = 40;
const MAX_WAITING_PER_IP = 4;
const WAITING_TIMEOUT_MS = 3 * 60_000;
/** Game actions a phone may send per second. Each one re-sends views to everyone. */
const MAX_ACTIONS_PER_SEC = 30;
const FEEDBACK_MAX = 1000;
const FEEDBACK_GAP_MS = 10_000;

/** Allows `max` calls per second. */
function limiter(max: number) {
  let windowStart = 0;
  let n = 0;
  return () => {
    const now = Date.now();
    if (now - windowStart >= 1000) {
      windowStart = now;
      n = 0;
    }
    return ++n <= max;
  };
}

/** Phones can send anything as the "reply" callback; only call it if it really is one. */
const replier = <T,>(ack: unknown): ((a: T) => void) => (typeof ack === 'function' ? (ack as (a: T) => void) : () => {});

interface Player {
  id: string;
  token: string;
  name: string;
  color: string;
  connected: boolean;
  disconnectedAt: number;
  sockets: Set<string>;
}

interface RunningGame {
  def: GameDefinition;
  instance: GameInstance;
  ctx: GameContext;
  roster: GamePlayer[];
  timer: NodeJS.Timeout | null;
  timerFn: (() => void) | null;
  deadline: number | null;
  speech: string | null;
  speechId: number;
  narration: { id: number; text: string }[];
  cues: { id: number; cue: Cue }[];
  mood: Mood | null;
  lastLine: Map<string, string>; // line key -> last variant used, to avoid repeats
}

export interface Urls {
  joinUrl: string;
  altUrl: string | null;
  qr: string;
  /** Room code for internet joins, or null when playing on Wi-Fi only. */
  code: string | null;
}

export class Room {
  private players: Player[] = [];
  private hosts = new Set<Socket>();
  private phoneSockets = new Map<string, Socket>(); // socket.id -> socket
  private socketPlayer = new Map<string, string>(); // socket.id -> player id
  private game: RunningGame | null = null;
  private broadcastQueued = false;
  /** The last game started, so feedback notes say what people had just played. */
  private lastGame: string | null = null;
  private settings: RoomSettings;
  private speechCounter = 0;
  private remote = new Map<string, string>(); // socket id -> visitor ip, for sockets that came in through the tunnel
  private guesses = new Map<string, { count: number; resetAt: number }>(); // wrong room codes, per visitor ip ('*' = everyone)

  constructor(
    private games: GameDefinition[],
    private ai: Ai,
    private urls: Urls,
    private store: Store,
    private voice: VoiceService,
    private opts: { allowTunnel: boolean } = { allowTunnel: false },
  ) {
    this.settings = store.settings();
  }

  /** Re-send state (e.g. once the voice model finishes loading). */
  refresh() {
    this.broadcast();
  }

  /** Pre-render a host's fixed lines in the background so they play instantly. */
  warmHost(host: HostId = this.settings.host) {
    const texts = [...fixedLines(host, this.games).map((l) => l.text), ...hostInfo(host).sample];
    const t = Date.now();
    void this.voice.prerender(host, texts).then((made) => {
      if (made) console.log(`[voice] pre-rendered ${made} lines for the ${host} host in ${((Date.now() - t) / 1000).toFixed(0)}s`);
    });
  }

  /** Disconnected for longer than the grace period. */
  private isGone(p: Player | undefined): boolean {
    return !p || (!p.connected && Date.now() - p.disconnectedAt >= GRACE_MS);
  }

  // ---------------------------------------------------------------- sockets

  attach(io: Server) {
    io.on('connection', (socket) => {
      const auth = socket.handshake.auth as { role?: string; token?: string };
      const remote = viaTunnel(socket.handshake.headers);
      // From the internet you can only ever be a phone, and only when online play is switched on.
      // The TV (which controls everything and sees every secret) stays on the laptop and the Wi-Fi.
      if (remote && (auth?.role === 'host' || !this.opts.allowTunnel)) {
        socket.emit('refused', auth?.role === 'host' ? 'The TV screen only opens on the host laptop.' : 'This party is not open to the internet.');
        socket.disconnect(true);
        return;
      }
      if (auth?.role === 'host') this.onHostConnect(socket);
      else this.onPhoneConnect(socket, typeof auth?.token === 'string' ? auth.token : undefined, remote);
    });
  }

  private onHostConnect(socket: Socket) {
    this.hosts.add(socket);
    socket.on('cmd', (cmd: Command, ack?: unknown) => this.safely(() => replier<Ack>(ack)(this.command(cmd))));
    socket.on('disconnect', () => this.hosts.delete(socket));
    this.broadcast();
  }

  private onPhoneConnect(socket: Socket, token: string | undefined, remote: boolean) {
    const existing = token ? this.players.find((p) => p.token === token) : undefined;
    if (remote && !existing) {
      // An internet visitor who hasn't joined (yet). Keep the waiting room small, and don't let them linger.
      const ip = visitorIp(socket.handshake.headers);
      const waiting = [...this.remote].filter(([sid]) => !this.socketPlayer.has(sid));
      if (waiting.length >= MAX_WAITING || waiting.filter(([, v]) => v === ip).length >= MAX_WAITING_PER_IP) {
        socket.emit('refused', 'Too many people are trying to join. Try again in a minute.');
        socket.disconnect(true);
        return;
      }
      setTimeout(() => {
        if (!this.socketPlayer.has(socket.id)) socket.disconnect(true);
      }, WAITING_TIMEOUT_MS);
    }
    this.phoneSockets.set(socket.id, socket);
    if (remote) this.remote.set(socket.id, visitorIp(socket.handshake.headers));
    if (existing) this.bindSocket(existing, socket);

    socket.on('join', (req: JoinRequest, ack?: unknown) => {
      this.safely(() => replier<Ack<{ token: string }>>(ack)(this.join(socket, req)));
    });
    socket.on('cmd', (cmd: Command, ack?: unknown) => {
      this.safely(() => {
        const reply = replier<Ack>(ack);
        const pid = this.socketPlayer.get(socket.id);
        if (!pid || this.vipId() !== pid) return reply({ ok: false, error: 'Only the VIP can do that' });
        reply(this.command(cmd));
      });
    });
    // Feedback from the lobby, saved to data/feedback.jsonl with the player's name.
    let lastFeedback = 0;
    socket.on('feedback', (req: { text?: unknown } | null, ack?: unknown) => {
      this.safely(() => {
        const reply = replier<Ack>(ack);
        const pid = this.socketPlayer.get(socket.id);
        const p = pid && this.players.find((x) => x.id === pid);
        if (!p) return reply({ ok: false, error: 'Join the game first' });
        const text = String(req?.text ?? '').trim().slice(0, FEEDBACK_MAX);
        if (!text) return reply({ ok: false, error: 'Type something first!' });
        if (Date.now() - lastFeedback < FEEDBACK_GAP_MS) return reply({ ok: false, error: 'Slow down a sec!' });
        lastFeedback = Date.now();
        const saved = this.store.addFeedback({
          at: new Date().toISOString(),
          name: p.name,
          color: p.color,
          online: this.remote.has(socket.id),
          lastGame: this.lastGame,
          text,
        });
        if (!saved) return reply({ ok: false, error: "Couldn't save it, sorry!" });
        console.log(`[party-fowl] feedback from ${p.name} (see data/feedback.jsonl)`);
        reply({ ok: true });
      });
    });
    const actionOk = limiter(MAX_ACTIONS_PER_SEC);
    socket.on('action', (action: unknown) => {
      if (!actionOk()) return;
      const pid = this.socketPlayer.get(socket.id);
      const g = this.game;
      if (!pid || !g || !g.roster.some((p) => p.id === pid)) return;
      this.safely(() => g.instance.onAction(pid, action));
      this.broadcast();
    });
    // Real-time controllers: straight to the game, no broadcast.
    const inputOk = limiter(MAX_INPUTS_PER_SEC);
    socket.on('input', (input: unknown) => {
      if (!inputOk()) return;
      const pid = this.socketPlayer.get(socket.id);
      const g = this.game;
      if (!pid || !g?.instance.onInput || !g.roster.some((p) => p.id === pid)) return;
      this.safely(() => g.instance.onInput!(pid, input));
    });
    socket.on('leave', () => {
      const pid = this.socketPlayer.get(socket.id);
      if (pid) this.safely(() => this.removePlayer(pid, false));
    });
    socket.on('disconnect', () => {
      this.phoneSockets.delete(socket.id);
      this.remote.delete(socket.id);
      const pid = this.socketPlayer.get(socket.id);
      this.socketPlayer.delete(socket.id);
      const p = pid && this.players.find((x) => x.id === pid);
      if (!p) return; // never joined: nobody else needs to hear about it
      p.sockets.delete(socket.id);
      if (p.sockets.size === 0) {
        p.connected = false;
        p.disconnectedAt = Date.now();
        this.playerStatus(p.id);
        setTimeout(() => {
          if (!p.connected && this.players.includes(p)) {
            this.playerStatus(p.id);
            this.broadcast(); // flip them to "away" on the TV
          }
        }, GRACE_MS + 100);
      }
      this.broadcast();
    });
    // A returning player changes what everyone sees; a newcomer only needs their own first screen.
    if (existing) this.broadcast();
    else this.sendTo(socket);
  }

  private bindSocket(p: Player, socket: Socket) {
    p.sockets.add(socket.id);
    this.socketPlayer.set(socket.id, p.id);
    const wasConnected = p.connected;
    p.connected = true;
    if (!wasConnected) this.playerStatus(p.id);
  }

  private join(socket: Socket, req: JoinRequest): Ack<{ token: string }> {
    const name = String(req?.name ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase()
      .slice(0, MAX_NAME_LENGTH);
    if (!name) return { ok: false, error: 'Pick a name!' };
    if (this.socketPlayer.has(socket.id)) return { ok: false, error: 'Already joined' };
    if (this.remote.has(socket.id)) {
      const denied = this.checkCode(socket, req?.code);
      if (denied) return { ok: false, error: denied };
    }

    const same = this.players.find((p) => p.name === name);
    if (same) {
      // Same name, and that player's phone is gone: assume it's them on a new browser.
      // Over the internet, wait until they've really left (a locked phone isn't up for grabs).
      const free = this.remote.has(socket.id) ? this.isGone(same) : !same.connected;
      if (!free) return { ok: false, error: 'That name is taken' };
      this.bindSocket(same, socket);
      this.broadcast();
      return { ok: true, token: same.token };
    }
    if (this.players.length >= MAX_PLAYERS) return { ok: false, error: 'The coop is full (8 players max)' };

    const taken = new Set(this.players.map((p) => p.color));
    const wanted = COLORS.includes(req?.color as (typeof COLORS)[number]) ? req.color : '';
    const color = wanted && !taken.has(wanted) ? wanted : (COLORS.find((c) => !taken.has(c)) ?? COLORS[0]);

    const p: Player = {
      id: randomUUID().slice(0, 8),
      token: randomUUID(),
      name,
      color,
      connected: false,
      disconnectedAt: 0,
      sockets: new Set(),
    };
    this.players.push(p);
    this.bindSocket(p, socket);
    this.broadcast();
    return { ok: true, token: p.token };
  }

  /** Internet joins must know the code on the TV. Returns an error message, or null if it's right. */
  private checkCode(socket: Socket, given: unknown): string | null {
    const now = Date.now();
    const ip = this.remote.get(socket.id) ?? 'unknown';
    const busy = 'Too many wrong codes. Wait a few minutes.';
    const count = (key: string) => {
      const b = this.guesses.get(key);
      return b && b.resetAt > now ? b.count : 0;
    };
    if (count(ip) >= GUESSES_PER_IP || count('*') >= GUESSES_TOTAL) return busy;
    const code = String(given ?? '').trim().toUpperCase();
    if (this.urls.code && code === this.urls.code) return null;

    // Wrong: remember it. Entries are only made for wrong guesses, and only expired ones are dropped.
    const miss = (key: string) => {
      const b = this.guesses.get(key);
      if (b && b.resetAt > now) b.count++;
      else this.guesses.set(key, { count: 1, resetAt: now + GUESS_WINDOW_MS });
    };
    if (this.guesses.size > 5000) {
      for (const [k, b] of this.guesses) if (b.resetAt <= now) this.guesses.delete(k);
      if (this.guesses.size > 5000) return busy;
    }
    miss(ip);
    miss('*');
    return code ? 'Wrong room code. Check the TV.' : 'Enter the room code from the TV.';
  }

  private removePlayer(id: string, kicked: boolean) {
    const p = this.players.find((x) => x.id === id);
    if (!p) return;
    this.players = this.players.filter((x) => x !== p);
    for (const sid of p.sockets) {
      this.socketPlayer.delete(sid);
      this.phoneSockets.get(sid)?.emit(kicked ? 'kicked' : 'left');
    }
    p.connected = false;
    p.disconnectedAt = 0; // counts as gone immediately
    this.playerStatus(id);
    this.broadcast();
  }

  private playerStatus(id: string) {
    const g = this.game;
    if (g?.roster.some((p) => p.id === id)) {
      this.safely(() => g.instance.onPlayerStatus?.(id));
      this.broadcast();
    }
  }

  // --------------------------------------------------------------- commands

  private command(cmd: Command): Ack {
    switch (cmd?.type) {
      case 'start':
        return this.startGame(cmd.gameId);
      case 'end':
        this.endGame();
        return { ok: true };
      case 'skip': {
        const g = this.game;
        if (!g) return { ok: false, error: 'No game running' };
        if (g.instance.onSkip) this.safely(() => g.instance.onSkip!());
        else if (g.timerFn) this.fireTimer(g);
        this.broadcast();
        return { ok: true };
      }
      case 'kick':
        this.removePlayer(cmd.playerId, true);
        return { ok: true };
      case 'settings': {
        const s = cmd.settings ?? {};
        if (typeof s.aiEnabled === 'boolean') this.settings.aiEnabled = s.aiEnabled && this.ai.available;
        if (typeof s.aiTheme === 'string') this.settings.aiTheme = s.aiTheme.slice(0, 60);
        if (typeof s.familyFriendly === 'boolean') this.settings.familyFriendly = s.familyFriendly;
        if (typeof s.musicOn === 'boolean') this.settings.musicOn = s.musicOn;
        if (typeof s.narratorOn === 'boolean') this.settings.narratorOn = s.narratorOn;
        if (typeof s.host === 'string' && HOSTS.some((h) => h.id === s.host) && s.host !== this.settings.host) {
          this.settings.host = s.host;
          this.warmHost(s.host);
        }
        this.store.saveSettings(this.settings);
        this.broadcast();
        return { ok: true };
      }
      default:
        return { ok: false, error: 'Unknown command' };
    }
  }

  private startGame(gameId: string): Ack {
    if (this.game) return { ok: false, error: 'A game is already running' };
    const def = this.games.find((g) => g.id === gameId);
    if (!def) return { ok: false, error: 'No such game' };
    const roster = this.players
      .filter((p) => !this.isGone(p))
      .slice(0, def.maxPlayers)
      .map((p) => ({ id: p.id, name: p.name, color: p.color }));
    if (roster.length < def.minPlayers) {
      return { ok: false, error: `${def.name} needs at least ${def.minPlayers} players` };
    }
    this.lastGame = def.name;

    const room = this;
    const settings = { ...this.settings };
    let running: RunningGame;
    const live = () => room.game === running; // ignore calls from a game that already ended
    const ctx: GameContext = {
      players: roster,
      player: (id) => roster.find((p) => p.id === id),
      isConnected: (id) => !!room.players.find((p) => p.id === id)?.connected,
      isGone: (id) => room.isGone(room.players.find((x) => x.id === id)),
      activeIds: () => roster.filter((p) => room.players.some((x) => x.id === p.id)).map((p) => p.id),
      update: () => live() && room.broadcast(),
      setTimer: (seconds, fn) => {
        if (!live()) return;
        if (running.timer) clearTimeout(running.timer);
        running.timerFn = fn;
        running.deadline = Date.now() + seconds * 1000;
        running.timer = setTimeout(() => room.fireTimer(running), seconds * 1000);
        room.broadcast();
      },
      clearTimer: () => {
        if (running.timer) clearTimeout(running.timer);
        running.timer = null;
        running.timerFn = null;
        running.deadline = null;
      },
      say: (text) => {
        if (!live()) return;
        running.speech = text;
        running.speechId = ++room.speechCounter;
        if (text && room.settings.narratorOn) room.voice.warm(room.settings.host, text);
        room.broadcast();
      },
      narrate: (text) => {
        if (!live() || !text.trim()) return;
        running.narration = [...running.narration, { id: ++room.speechCounter, text }].slice(-6);
        if (room.settings.narratorOn) room.voice.warm(room.settings.host, text);
        room.broadcast();
      },
      prepare: (text) => {
        if (live() && room.settings.narratorOn && text.trim()) room.voice.warm(room.settings.host, text);
      },
      line: (key, vars) => {
        const lines = def.lines ?? {};
        const host = room.settings.host;
        const options = lines[host]?.[key] ?? (host === 'you' ? lines.hype?.[key] : undefined) ?? lines.default?.[key] ?? lines.hype?.[key];
        if (!options?.length) {
          console.warn(`[party-fowl] ${def.id}: no line for "${key}"`);
          return '';
        }
        const last = running?.lastLine.get(key);
        const pool = options.length > 1 ? options.filter((o) => o !== last) : options;
        const chosen = pool[Math.floor(Math.random() * pool.length)];
        running?.lastLine.set(key, chosen);
        const text = fillVars(chosen, vars);
        ctx.say(text);
        return text;
      },
      cue: (cue) => {
        if (!live()) return;
        running.cues = [...running.cues, { id: ++room.speechCounter, cue }].slice(-6);
        room.broadcast();
      },
      get hostStyle() {
        return hostInfo(room.settings.host).aiStyle;
      },
      music: (mood) => {
        if (!live()) return;
        running.mood = mood;
        room.broadcast();
      },
      stream: (hostData, perPlayer) => {
        if (!live()) return;
        if (hostData != null) for (const s of room.hosts) s.volatile.emit('live', hostData);
        if (!perPlayer) return;
        for (const [sid, socket] of room.phoneSockets) {
          const pid = room.socketPlayer.get(sid);
          if (!pid || !roster.some((p) => p.id === pid)) continue;
          let data: unknown = null;
          room.safely(() => (data = perPlayer(pid)));
          if (data != null) socket.volatile.emit('live', data);
        }
      },
      settings,
      ai: this.ai,
      aiOn: settings.aiEnabled && this.ai.available,
      isVip: (id) => room.vipId() === id,
      end: () => live() && room.endGame(),
    };

    let instance: GameInstance;
    try {
      instance = def.create(ctx);
    } catch (err) {
      console.error(`[party-fowl] ${def.id} failed to create:`, err);
      return { ok: false, error: 'That game crashed while starting' };
    }
    running = {
      def,
      instance,
      ctx,
      roster,
      timer: null,
      timerFn: null,
      deadline: null,
      speech: null,
      speechId: 0,
      narration: [],
      cues: [],
      mood: 'lobby',
      lastLine: new Map(),
    };
    this.game = running;
    this.safely(() => {
      const r = instance.start();
      if (r instanceof Promise) r.catch((err) => console.error(`[party-fowl] ${def.id} start error:`, err));
    });
    this.broadcast();
    return { ok: true };
  }

  private fireTimer(g: RunningGame) {
    const fn = g.timerFn;
    if (g.timer) clearTimeout(g.timer);
    g.timer = null;
    g.timerFn = null;
    g.deadline = null;
    if (fn && this.game === g) {
      this.safely(fn);
      this.broadcast();
    }
  }

  private endGame() {
    const g = this.game;
    if (!g) return;
    if (g.timer) clearTimeout(g.timer);
    this.game = null;
    this.safely(() => g.instance.dispose?.());
    this.broadcast();
  }

  private safely(fn: () => void) {
    try {
      fn();
    } catch (err) {
      console.error('[party-fowl] game error:', err);
    }
  }

  // -------------------------------------------------------------- broadcast

  /** The first player who hasn't left. A locked phone keeps its crown during the grace period. */
  private vipId(): string | null {
    return (this.players.find((p) => !this.isGone(p)) ?? this.players[0])?.id ?? null;
  }

  private publicPlayers(): PublicPlayer[] {
    const vip = this.vipId();
    return this.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      connected: !this.isGone(p),
      asleep: !p.connected && !this.isGone(p),
      isVip: p.id === vip,
    }));
  }

  private roomInfo(): RoomInfo {
    return {
      ...this.urls,
      players: this.publicPlayers(),
      settings: this.settings,
      aiAvailable: this.ai.available,
      voiceReady: this.voice.ready,
      games: this.games.map(({ id, name, tagline, emoji, accent, minPlayers, maxPlayers }) => ({ id, name, tagline, emoji, accent, minPlayers, maxPlayers })),
      vipId: this.vipId(),
    };
  }

  /** Coalesces many state changes in one tick into one push. */
  broadcast() {
    if (this.broadcastQueued) return;
    this.broadcastQueued = true;
    queueMicrotask(() => {
      this.broadcastQueued = false;
      this.flush();
    });
  }

  private flush() {
    const now = Date.now();
    const room = this.roomInfo();
    const g = this.game;
    const base = g && {
      id: g.def.id,
      name: g.def.name,
      deadline: g.deadline,
      speech: g.speech,
      speechId: g.speechId,
      narration: g.narration,
      cues: g.cues,
      mood: g.mood,
    };

    if (this.hosts.size) {
      let view: unknown = null;
      if (g) this.safely(() => (view = g.instance.hostView()));
      const payload: HostPayload = { now, room, game: base ? { ...base, view } : null };
      for (const s of this.hosts) s.emit('state', payload);
    }

    const ctx = this.phoneContext(room);
    for (const [sid, socket] of this.phoneSockets) socket.emit('state', this.phonePayload(sid, now, ctx, base));
  }

  /** Send one phone its current state (used when it first connects). */
  private sendTo(socket: Socket) {
    const g = this.game;
    const base = g && {
      id: g.def.id,
      name: g.def.name,
      deadline: g.deadline,
      speech: g.speech,
      speechId: g.speechId,
      narration: g.narration,
      cues: g.cues,
      mood: g.mood,
    };
    socket.emit('state', this.phonePayload(socket.id, Date.now(), this.phoneContext(this.roomInfo()), base));
  }

  private phoneContext(room: RoomInfo) {
    return {
      // Phones never show the QR or the code.
      room: { ...room, qr: '', code: null } as RoomInfo,
      // An internet visitor who hasn't joined learns only which chicken colors are taken.
      stranger: {
        joinUrl: '',
        altUrl: null,
        qr: '',
        code: null,
        players: room.players.map((p, i) => ({ id: String(i), name: '', color: p.color, connected: true, asleep: false, isVip: false })),
        settings: { ...room.settings, aiTheme: '' },
        aiAvailable: false,
        voiceReady: false,
        games: [],
        vipId: null,
      } as RoomInfo,
      publicById: new Map(room.players.map((p) => [p.id, p])),
    };
  }

  private phonePayload(
    sid: string,
    now: number,
    ctx: ReturnType<Room['phoneContext']>,
    base: Omit<NonNullable<PlayerPayload['game']>, 'view'> | null,
  ): PlayerPayload {
    const pid = this.socketPlayer.get(sid);
    const me = (pid && ctx.publicById.get(pid)) || null;
    if (!me && this.remote.has(sid)) return { now, room: ctx.stranger, me: null, game: null, needCode: true };
    const g = this.game;
    let view: unknown = null;
    if (g && me && g.roster.some((p) => p.id === me.id)) this.safely(() => (view = g.instance.playerView(me.id)));
    return { now, room: ctx.room, me, game: base ? { ...base, view } : null };
  }
}
