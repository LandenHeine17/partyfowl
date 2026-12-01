// Server-side game registry. To add a game: create games/<id>/server.ts and add it here
// (and add its views to games/client.ts). The launcher shows games in this order.

import type { GameDefinition } from '../server/sdk/types.ts';
import cluckOff from './cluck-off/server.ts';
import fakeWiki from './fake-wiki/server.ts';
import whoSaidThat from './who-said-that/server.ts';
import surveyUs from './survey-us/server.ts';
import spinCycle from './spin-cycle/server.ts';
import oddOneOut from './odd-one-out/server.ts';
import foxCoop from './fox-coop/server.ts';
import objection from './objection/server.ts';
import scribbleRelay from './scribble-relay/server.ts';
import pitchMeeting from './pitch-meeting/server.ts';
import phoneBrawl from './phone-brawl/server.ts';
import flockOff from './flock-off/server.ts';
import eggBall from './egg-ball/server.ts';
import barnyardGames from './barnyard-games/server.ts';

export const serverGames: GameDefinition[] = [
  cluckOff,
  fakeWiki,
  whoSaidThat,
  surveyUs,
  spinCycle,
  oddOneOut,
  foxCoop,
  objection,
  scribbleRelay,
  pitchMeeting,
  phoneBrawl,
  flockOff,
  eggBall,
  barnyardGames,
];
