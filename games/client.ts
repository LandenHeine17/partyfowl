// Client-side game registry: maps a game id to its TV view and phone view.

import { lazy, type ComponentType } from 'react';
import type { ActiveGame, PublicPlayer, RoomInfo } from '../shared/protocol.ts';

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

/**
 * Each game's views load on demand, so a phone only downloads the game being played.
 * Render these inside <Suspense>.
 */
function view<M extends Record<string, unknown>>(load: () => Promise<M>, name: keyof M & string) {
  return lazy(() =>
    load().then(
      (m) => {
        safeSession((s) => s.removeItem(RELOAD_KEY));
        return { default: m[name] as ComponentType<any> };
      },
      (err) => {
        // A page left open across a rebuild asks for chunk files that no longer exist: reload once.
        if (!safeSession((s) => s.getItem(RELOAD_KEY))) {
          safeSession((s) => s.setItem(RELOAD_KEY, '1'));
          location.reload();
        }
        throw err;
      },
    ),
  );
}

const RELOAD_KEY = 'pf-chunk-reload';
function safeSession<T>(fn: (s: Storage) => T): T | undefined {
  try {
    return fn(sessionStorage);
  } catch {
    return undefined;
  }
}

export const clientGames: Record<string, ClientGame> = {
  'cluck-off': {
    Host: view(() => import('./cluck-off/Host.tsx'), 'CluckOffHost'),
    Player: view(() => import('./cluck-off/Player.tsx'), 'CluckOffPlayer'),
  },
  'fake-wiki': {
    Host: view(() => import('./fake-wiki/Host.tsx'), 'FakeWikiHost'),
    Player: view(() => import('./fake-wiki/Player.tsx'), 'FakeWikiPlayer'),
  },
  'who-said-that': {
    Host: view(() => import('./who-said-that/Host.tsx'), 'WhoSaidThatHost'),
    Player: view(() => import('./who-said-that/Player.tsx'), 'WhoSaidThatPlayer'),
  },
  'survey-us': {
    Host: view(() => import('./survey-us/Host.tsx'), 'SurveyUsHost'),
    Player: view(() => import('./survey-us/Player.tsx'), 'SurveyUsPlayer'),
  },
  'spin-cycle': {
    Host: view(() => import('./spin-cycle/Host.tsx'), 'SpinCycleHost'),
    Player: view(() => import('./spin-cycle/Player.tsx'), 'SpinCyclePlayer'),
  },
  'odd-one-out': {
    Host: view(() => import('./odd-one-out/Host.tsx'), 'OddOneOutHost'),
    Player: view(() => import('./odd-one-out/Player.tsx'), 'OddOneOutPlayer'),
  },
  'fox-coop': {
    Host: view(() => import('./fox-coop/Host.tsx'), 'FoxCoopHost'),
    Player: view(() => import('./fox-coop/Player.tsx'), 'FoxCoopPlayer'),
  },
  objection: {
    Host: view(() => import('./objection/Host.tsx'), 'ObjectionHost'),
    Player: view(() => import('./objection/Player.tsx'), 'ObjectionPlayer'),
  },
  'scribble-relay': {
    Host: view(() => import('./scribble-relay/Host.tsx'), 'ScribbleRelayHost'),
    Player: view(() => import('./scribble-relay/Player.tsx'), 'ScribbleRelayPlayer'),
  },
  'pitch-meeting': {
    Host: view(() => import('./pitch-meeting/Host.tsx'), 'PitchMeetingHost'),
    Player: view(() => import('./pitch-meeting/Player.tsx'), 'PitchMeetingPlayer'),
  },
  'phone-brawl': {
    Host: view(() => import('./phone-brawl/Host.tsx'), 'PhoneBrawlHost'),
    Player: view(() => import('./phone-brawl/Player.tsx'), 'PhoneBrawlPlayer'),
  },
  'flock-off': {
    Host: view(() => import('./flock-off/Host.tsx'), 'FlockOffHost'),
    Player: view(() => import('./flock-off/Player.tsx'), 'FlockOffPlayer'),
  },
  'egg-ball': {
    Host: view(() => import('./egg-ball/Host.tsx'), 'EggBallHost'),
    Player: view(() => import('./egg-ball/Player.tsx'), 'EggBallPlayer'),
  },
  'barnyard-games': {
    Host: view(() => import('./barnyard-games/Host.tsx'), 'BarnyardGamesHost'),
    Player: view(() => import('./barnyard-games/Player.tsx'), 'BarnyardGamesPlayer'),
  },
};
