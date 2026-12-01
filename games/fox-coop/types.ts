// What Fox in the Coop sends where. The TV gets HostView (never positions or roles mid-game);
// each phone gets PlayerView (slow-changing info) plus a CoopLive packet ~15 times a second
// during play with only what that phone's chicken can see.

import type { ScoreRow, Who } from '../../shared/protocol.ts';
import type { EndView } from '../../server/sdk/base.ts';
import type { CrisisKind, SabotageKind, TaskKind } from './rules.ts';
export type { ScoreRow, Who };

export type Phase = 'intro' | 'howto' | 'play' | 'meeting' | 'vote' | 'eject' | 'over' | 'end';

/** A room slammed shut by a fox, until when (server ms). */
export interface ShutDoor {
  room: number;
  until: number;
}

/** What the TV shows. Never where anyone is, and never who the foxes are (until it's over). */
export interface HostView {
  phase: Phase;
  tasks: { done: number; total: number };
  /** Lights out or overheat. `held`: which heat station (a = Incubator, b = Engine Room) someone is holding. */
  sabotage: { kind: CrisisKind; endsAt: number; held: { a: boolean; b: boolean } } | null;
  doors: ShutDoor[];
  /** Someone is watching the cameras. */
  camsOn: boolean;
  /** How-to step: phones that said they're ready. */
  ready: { done: number; total: number } | null;
  meeting: {
    caller: Who;
    reason: 'feathers' | 'button';
    /** Feathers: whose, and in which room (or hallway). */
    found: { who: Who; room: string } | null;
    /** Everyone still in the game: alive, snatched (revealed at meetings) or ejected. */
    players: { who: Who; state: 'alive' | 'snatched' | 'ejected'; voted: boolean; votes: number | null }[];
    endsAt: number | null;
  } | null;
  /** The vote's result (during 'eject'). */
  ejected: { who: Who; fox: boolean } | null | 'nobody';
  /** At the end: who won, and who the foxes were. */
  result: { winner: 'crew' | 'foxes'; why: string; foxes: Who[] } | null;
  foxCount: number;
  scores: ScoreRow[];
}

export interface PhoneTask {
  id: string;
  kind: TaskKind;
  name: string;
  /** Station id on the map (map.ts SPACE_COOP.stations). */
  station: string;
  /** Room name, for the list. */
  room: string;
  done: boolean;
}

/** The phone during play: the slow-changing part. Positions come in CoopLive. */
export interface CoopView {
  screen: 'coop';
  /** Goes up at every play start (after each meeting): reset prediction and ignore older live packets. */
  key: number;
  /** Only you see this. */
  fox: boolean;
  /** Fox partners' names (foxes only). */
  partners: string[];
  alive: boolean;
  /** Everyone in the game, in a fixed order. CoopLive refers to chickens by index into this. */
  crew: Who[];
  /** Your index in `crew`. */
  me: number;
  /** Your tasks (a fox's are fake: they look real but don't count). */
  tasks: PhoneTask[];
  sabotage: { kind: CrisisKind; endsAt: number } | null;
  doors: ShutDoor[];
  /** The big red button: used it already, and when it's next ready (server ms). */
  button: { used: boolean; readyAt: number };
  foxCount: number;
}

export interface HowtoView {
  screen: 'coop-howto';
  fox: boolean;
  partners: string[];
  foxCount: number;
  /** You pressed Ready. */
  ready: boolean;
}

export type PlayerView =
  | { screen: 'role'; fox: boolean; partners: string[] }
  | HowtoView
  | CoopView
  | { screen: 'meeting'; caller: string; reason: 'feathers' | 'button'; victim: string | null; room: string | null; alive: boolean }
  | { screen: 'vote'; key: string; options: Who[]; voted: string | null; canVote: boolean; hint: string }
  | { screen: 'wait'; title: string; subtitle?: string }
  | { screen: 'over'; won: boolean; winner: 'crew' | 'foxes'; why: string; fox: boolean; foxes: Who[] }
  | EndView;

export type Action =
  /** Finished a task minigame (must still be at its station). */
  | { type: 'task'; id: string }
  /** Finished the fuse box minigame during lights out. */
  | { type: 'fixLights' }
  | { type: 'closeCams' }
  /** Closed a task or the fuse box without finishing. */
  | { type: 'closeTask' }
  | { type: 'sabotage'; kind: SabotageKind; room?: number }
  | { type: 'vote'; target: string }
  /** Done with the how-to. */
  | { type: 'ready' };

// ------------------------------------------------------------------ the live packet

/** What the one USE button would do right now. */
export type UseCode = 'hold' | 'report' | 'fix' | 'button' | 'cams' | 'vent' | 'task' | 'none';

/** What's open on a phone: a task minigame, the fuse box, or the cameras. */
export type Open = { kind: 'task'; id: string } | { kind: 'cams' } | { kind: 'fuse' };

/** A one-shot moment for one phone. Repeated for about a second (packets can drop); ignore ids you've seen. */
export interface LiveEvent {
  i: number;
  /** died: you were snatched. snatched: you (a fox) snatched `name`. */
  k: 'died' | 'snatched';
  name?: string;
}

/** Sent to each phone ~15 times a second during play. Only what that chicken can see. */
export interface CoopLive {
  /** Same as CoopView.key. Ignore packets from another play session. */
  s: number;
  /** Server time it was made (ms). */
  t: number;
  /** You. */
  x: number;
  y: number;
  /** The vent you're hiding in, or null. */
  v: string | null;
  alive: boolean;
  /** Others you can see: [crew index, x, y, ghost 0/1]. The living never see ghosts. */
  o: number[][];
  /** Feathers you can see: [crew index of who was snatched, x, y]. */
  f: number[][];
  /** Rooms slammed shut right now. */
  sh: number[];
  /** How far you can see (shrinks for crew during lights out). */
  vr: number;
  /** The USE button: code, ready, label, and why not (e.g. "ready in 12s"). */
  u: { c: UseCode; r: boolean; l: string; w: string | null };
  /** Foxes only: snatch cooldown fill (1 = ready) and who's in reach (crew index, -1 = nobody). */
  k: { f: number; t: number } | null;
  /** Foxes only: sabotage cooldown fill, 1 = ready. `crisis` is 0 while one is already on. */
  sb: { crisis: number; doors: number } | null;
  /** In a vent: the vents you can hop to (push the stick their way). */
  vl: { id: string; x: number; y: number }[] | null;
  /** During an overheat: is each heat station (a, b) held right now? */
  ht: [boolean, boolean] | null;
  op: Open | null;
  /** Only while the cameras are open: per camera (map order), [crew index, x, y] of who's there. */
  cam: number[][][] | null;
  e: LiveEvent[];
}
