import type { Mood, RoomSettings } from '../../shared/protocol.ts';
import type { Cue, GameLines } from '../../shared/hosts.ts';
import type { Ai } from '../ai.ts';

export interface GamePlayer {
  id: string;
  name: string;
  color: string;
}

/** Everything a game can use to talk to the room. Handed to `create()`. */
export interface GameContext {
  /** Roster frozen at game start (late joiners watch until the next game). */
  readonly players: readonly GamePlayer[];
  player(id: string): GamePlayer | undefined;
  /** Connected right now. */
  isConnected(id: string): boolean;
  /** Disconnected longer than the grace period (a locked phone is not gone). Safe to stop waiting on. */
  isGone(id: string): boolean;
  /** Ids of roster players who have not left. */
  activeIds(): string[];

  /** Push fresh views to the TV and all phones. Called for you after actions and timers. */
  update(): void;
  /** Start the single phase timer. The TV and phones show the countdown. Replaces any running timer. */
  setTimer(seconds: number, onExpire: () => void): void;
  clearTimer(): void;
  /** Make the mascot say something on the TV (null to clear). It is also read aloud. */
  say(text: string | null): void;
  /** Read something aloud without a speech bubble, e.g. a prompt or the answers. Queued after say(). */
  narrate(text: string): void;
  /** Start rendering a line you'll narrate soon (e.g. every matchup's answers), so it plays instantly later. */
  prepare(text: string): void;
  /** Switch the background music mood (null = silence). */
  music(mood: Mood | null): void;
  /**
   * Say a line in the current host's personality: picks a variant of `key` from the game's
   * lines.ts (avoiding repeats), fills {vars}, shows the bubble and reads it aloud.
   */
  line(key: string, vars?: Record<string, string | number>): string;
  /** Punctuate a moment with the host's sound effect (drumroll, rimshot, airhorn...). */
  cue(cue: Cue): void;
  /** The current host's personality, for AI prompts. */
  readonly hostStyle: string;

  readonly settings: Readonly<RoomSettings>;
  /** Optional AI. Check `ai.enabled` and always have a fallback. */
  readonly ai: Ai;
  /** Is AI mode switched on for this game? */
  readonly aiOn: boolean;

  /**
   * Real-time games only: send a small packet straight to the TV (and optionally one per phone)
   * without the full room state. Receive it with `onLive` in Host.tsx / Player.tsx. Packets may be
   * dropped when a connection is slow, so send whole snapshots, never "what changed".
   * Pass null as hostData to send to the phones only.
   */
  stream(hostData: unknown, perPlayer?: (playerId: string) => unknown): void;

  /** Is this player the VIP (the one who picks games and options)? */
  isVip(id: string): boolean;

  /** Finish the game and return everyone to the lobby. */
  end(): void;
}

export interface GameInstance {
  start(): void | Promise<void>;
  onAction(playerId: string, action: unknown): void;
  /**
   * Real-time games only: a phone's `input()` (joystick, held buttons). Unlike onAction this
   * does not push new views to everyone, so it's cheap enough to send 20 times a second.
   */
  onInput?(playerId: string, input: unknown): void;
  /** VIP pressed skip. Defaults to firing the current timer right away. */
  onSkip?(): void;
  /** A player connected, disconnected or became "gone". */
  onPlayerStatus?(playerId: string): void;
  hostView(): unknown;
  /** Return null if this player has nothing to do with this game. */
  playerView(playerId: string): unknown;
  dispose?(): void;
}

export interface GameDefinition {
  id: string;
  name: string;
  tagline: string;
  emoji: string;
  accent: string;
  minPlayers: number;
  maxPlayers: number;
  /** Host lines for ctx.line(), per personality. */
  lines?: GameLines;
  create(ctx: GameContext): GameInstance;
}
