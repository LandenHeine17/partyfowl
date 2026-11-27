// Client-side game registry: maps a game id to its TV view and phone view.

import type { ComponentType } from 'react';
import type { ActiveGame, PublicPlayer, RoomInfo } from '../shared/protocol.ts';
import { CluckOffHost } from './cluck-off/Host.tsx';
import { CluckOffPlayer } from './cluck-off/Player.tsx';
import { FakeWikiHost } from './fake-wiki/Host.tsx';
import { FakeWikiPlayer } from './fake-wiki/Player.tsx';
import { WhoSaidThatHost } from './who-said-that/Host.tsx';
import { WhoSaidThatPlayer } from './who-said-that/Player.tsx';
import { SurveyUsHost } from './survey-us/Host.tsx';
import { SurveyUsPlayer } from './survey-us/Player.tsx';
import { OddOneOutHost } from './odd-one-out/Host.tsx';
import { OddOneOutPlayer } from './odd-one-out/Player.tsx';
import { ObjectionHost } from './objection/Host.tsx';
import { ObjectionPlayer } from './objection/Player.tsx';
import { ScribbleRelayHost } from './scribble-relay/Host.tsx';
import { ScribbleRelayPlayer } from './scribble-relay/Player.tsx';
import { PitchMeetingHost } from './pitch-meeting/Host.tsx';
import { PitchMeetingPlayer } from './pitch-meeting/Player.tsx';
import { PhoneBrawlHost } from './phone-brawl/Host.tsx';
import { PhoneBrawlPlayer } from './phone-brawl/Player.tsx';
import { FlockOffHost } from './flock-off/Host.tsx';
import { FlockOffPlayer } from './flock-off/Player.tsx';
import { EggBallHost } from './egg-ball/Host.tsx';
import { EggBallPlayer } from './egg-ball/Player.tsx';

/** Subscribe to real-time packets sent with ctx.stream(). Returns the unsubscribe function. */
export type OnLive = (fn: (data: any) => void) => () => void;

export interface HostProps<V = any> {
  view: V;
  game: ActiveGame<V>;
  room: RoomInfo;
  onLive: OnLive;
}

export interface PlayerProps<V = any> {
  view: V;
  game: ActiveGame<V>;
  room: RoomInfo;
  me: PublicPlayer;
  send: (action: unknown) => void;
  /** Real-time controller state, delivered to the game's onInput(). Cheap; fine at 20 Hz. */
  input: (data: unknown) => void;
  onLive: OnLive;
}

export interface ClientGame {
  Host: ComponentType<HostProps>;
  Player: ComponentType<PlayerProps>;
}

export const clientGames: Record<string, ClientGame> = {
  'cluck-off': { Host: CluckOffHost, Player: CluckOffPlayer },
  'fake-wiki': { Host: FakeWikiHost, Player: FakeWikiPlayer },
  'who-said-that': { Host: WhoSaidThatHost, Player: WhoSaidThatPlayer },
  'survey-us': { Host: SurveyUsHost, Player: SurveyUsPlayer },
  'odd-one-out': { Host: OddOneOutHost, Player: OddOneOutPlayer },
  objection: { Host: ObjectionHost, Player: ObjectionPlayer },
  'scribble-relay': { Host: ScribbleRelayHost, Player: ScribbleRelayPlayer },
  'pitch-meeting': { Host: PitchMeetingHost, Player: PitchMeetingPlayer },
  'phone-brawl': { Host: PhoneBrawlHost, Player: PhoneBrawlPlayer },
  'flock-off': { Host: FlockOffHost, Player: FlockOffPlayer },
  'egg-ball': { Host: EggBallHost, Player: EggBallPlayer },
};
