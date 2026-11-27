// Types shared by the server, the TV (host) and the phones (players).

import type { Cue, HostId } from './hosts.ts';

export const COLORS = [
  '#ff4d6d', // red
  '#ff9f1c', // orange
  '#ffd60a', // yellow
  '#4ade80', // green
  '#22d3ee', // cyan
  '#4361ee', // blue
  '#b5179e', // purple
  '#f8f9fa', // white
] as const;

export const MAX_NAME_LENGTH = 12;
export const MAX_PLAYERS = 8;

export interface PublicPlayer {
  id: string;
  name: string;
  color: string;
  /** False only once a phone has been gone longer than the grace period. */
  connected: boolean;
  /** Phone locked or tabbed out, but still within the grace period. */
  asleep: boolean;
  isVip: boolean;
}

/** Background music moods. Games pick one per phase with ctx.music(). */
export type Mood = 'lobby' | 'think' | 'tense' | 'party';

export interface RoomSettings {
  aiEnabled: boolean;
  aiTheme: string;
  familyFriendly: boolean;
  musicOn: boolean;
  narratorOn: boolean;
  /** Which host personality narrates. */
  host: HostId;
}

export interface GameInfo {
  id: string;
  name: string;
  tagline: string;
  emoji: string; // big icon on the launcher tile
  accent: string; // tile color
  minPlayers: number;
  maxPlayers: number;
}

/** A player as games show them (name + chicken color). */
export interface Who {
  id: string;
  name: string;
  color: string;
}

/** One row of a scoreboard. delta = points gained since the last scoreboard. */
export interface ScoreRow extends Who {
  score: number;
  delta: number;
}

export interface RoomInfo {
  joinUrl: string;
  altUrl: string | null; // e.g. http://partyfowl.local:3000
  qr: string; // data: URL of the QR code for joinUrl (empty on phones)
  /** Room code for joining over the internet. Null when playing on Wi-Fi only, and always null on phones. */
  code: string | null;
  players: PublicPlayer[];
  settings: RoomSettings;
  aiAvailable: boolean;
  /** The server's neural voice (Kokoro) is loaded. Until then the TV uses browser voices. */
  voiceReady: boolean;
  games: GameInfo[];
  vipId: string | null;
}

export interface ActiveGame<V = unknown> {
  id: string;
  name: string;
  deadline: number | null; // server epoch ms when the current timer ends
  speech: string | null; // what the mascot is currently saying (shown + read aloud)
  speechId: number; // changes every time the mascot says something
  /** Recent read-aloud-only lines (prompts, answers). The TV speaks each id once, in order. */
  narration: { id: number; text: string }[];
  /** Recent sound cues (drumroll moments etc.). The TV plays each id once. */
  cues: { id: number; cue: Cue }[];
  mood: Mood | null;
  view: V;
}

export interface HostPayload {
  now: number;
  room: RoomInfo;
  game: ActiveGame | null;
}

export interface PlayerPayload {
  now: number;
  room: RoomInfo;
  me: PublicPlayer | null; // null until this phone has joined
  /** This phone came in over the internet and must give the room code to join. */
  needCode?: boolean;
  // view is null when this player is not part of the running game (joined late)
  game: ActiveGame | null;
}

export type Command =
  | { type: 'start'; gameId: string }
  | { type: 'end' }
  | { type: 'skip' }
  | { type: 'kick'; playerId: string }
  | { type: 'settings'; settings: Partial<RoomSettings> };

export interface JoinRequest {
  name: string;
  color: string;
  /** Room code, needed when joining over the internet. */
  code?: string;
}

export type Ack<T = {}> = ({ ok: true } & T) | { ok: false; error: string };
