// Host personalities. A host is a voice + a way of talking + sound effects + mic FX.
// Game-specific lines for each host live in games/<game>/lines.ts.

export type HostId = 'hype' | 'sarcastic' | 'cartoon' | 'dj' | 'you';

/** Moments a game can punctuate with a sound. Each host maps them to its own sounds. */
export type Cue = 'start' | 'reveal' | 'sweep' | 'tie' | 'lie' | 'truth' | 'winner' | 'roast' | 'nobody' | 'timesup';

/** Procedural sound effects available on the TV (client/shared/sound.ts). */
export type Sfx =
  | 'drumroll'
  | 'cymbal'
  | 'applause'
  | 'rimshot'
  | 'slideWhistle'
  | 'slideDown'
  | 'airhorn'
  | 'crickets'
  | 'recordScratch'
  | 'jingle'
  | 'bawk'
  | 'boing'
  | 'sadTrombone'
  | 'fanfare'
  | 'buzz';

export type VoiceEngine = 'kokoro' | 'chatterbox' | 'browser';

export interface VoiceConfig {
  engine: VoiceEngine;
  /** Kokoro voice id (e.g. am_puck) or Chatterbox reference name. */
  voice: string;
  /** Speaking speed (1 = normal). */
  speed: number;
  /** Chatterbox only: 0.25 calm … 1 dramatic (capped: see MAX_EXAGGERATION). */
  exaggeration?: number;
}

/**
 * Chatterbox gets unstable above this: words it hasn't seen, like player names, can come out as
 * gibberish (and that clip then sits in the voice cache).
 */
export const MAX_EXAGGERATION = 1;

export function clampExaggeration(x: number | undefined): number | undefined {
  if (x === undefined) return undefined;
  return Math.min(MAX_EXAGGERATION, Math.max(0, Number.isFinite(x) ? x : 0.5));
}

/** TV-side "microphone" processing for the voice. */
export interface VoiceFx {
  /** Playback rate: >1 higher and faster (cartoon), <1 deeper (radio DJ). */
  rate: number;
  /** Presence boost around 3 kHz, in dB. */
  presence: number;
  /** Low-end warmth around 150 Hz, in dB. */
  warmth: number;
  /** Reverb mix 0..1. */
  reverb: number;
  /** Compression 0..1 (broadcast punch). */
  compress: number;
}

export interface HostInfo {
  id: HostId;
  name: string;
  emoji: string;
  blurb: string;
  voice: VoiceConfig;
  fx: VoiceFx;
  cues: Partial<Record<Cue, Sfx[]>>;
  /** Spoken when the TV starts up. */
  welcome: string[];
  /** Spoken when a player joins. {name} is replaced. */
  joined: string[];
  /** Short audition script that shows off the personality. */
  sample: string[];
  /** Personality instructions for AI-written quips. */
  aiStyle: string;
}

export const HOSTS: HostInfo[] = [
  {
    id: 'hype',
    name: 'Hype Host',
    emoji: '🎤',
    blurb: 'Big, warm game-show energy. Drumrolls, applause, OHHH moments.',
    voice: { engine: 'kokoro', voice: 'am_puck', speed: 1.05 },
    fx: { rate: 1.0, presence: 4, warmth: 1, reverb: 0.14, compress: 0.7 },
    cues: {
      start: ['jingle'],
      reveal: ['drumroll', 'cymbal'],
      sweep: ['airhorn', 'applause'],
      tie: ['boing'],
      lie: ['buzz'],
      truth: ['cymbal', 'applause'],
      winner: ['fanfare', 'applause'],
      roast: ['rimshot'],
      nobody: ['crickets'],
      timesup: ['airhorn'],
    },
    welcome: [
      "Welcome, welcome, WELCOME to Party Fowl! Grab your phones... it's time to get loud!",
      "Ladies and gentlemen... the coop is OPEN! Welcome to Party Fowl!",
    ],
    joined: ['Give it up for {name}!', '{name} is in the house!', 'Here comes {name}!', '{name} has entered the coop!'],
    sample: [
      "Welcome, welcome, WELCOME to Party Fowl!",
      'A rejected name for a breakfast cereal!',
      'Is it... Crunchy Regret? ... Or... Toast Flakes?',
      "OHHHH! A CLEAN SWEEP! That's FOWL PLAY, baby!",
      "Nugget... buddy... we love you... but that answer? Yikes.",
      'Give it up for DRUMSTICK!',
    ],
    aiStyle: 'You are an over-the-top, warm, high-energy game show host. Big exclamations, hype everyone up, playful.',
  },
  {
    id: 'sarcastic',
    name: 'Sarcastic Comedian',
    emoji: '🙄',
    blurb: 'Dry, deadpan, roasts everyone. Rimshots and crickets.',
    voice: { engine: 'kokoro', voice: 'bm_george', speed: 0.98 },
    fx: { rate: 0.98, presence: 2, warmth: 2, reverb: 0.03, compress: 0.4 },
    cues: {
      reveal: ['rimshot'],
      sweep: ['applause'],
      tie: ['crickets'],
      lie: ['sadTrombone'],
      truth: ['rimshot'],
      winner: ['applause'],
      roast: ['rimshot'],
      nobody: ['crickets'],
      timesup: ['buzz'],
    },
    welcome: [
      "Oh. You're here. Welcome to Party Fowl, I suppose. Phones out.",
      'Welcome to Party Fowl. Lower your expectations. Then lower them again.',
    ],
    joined: ['{name} has arrived. How exciting.', 'Oh look. {name}.', '{name} joined. Bold choice.', 'And {name}. Wonderful. Truly.'],
    sample: [
      'Welcome to Party Fowl. Lower your expectations.',
      'A rejected name for a breakfast cereal.',
      'Crunchy Regret... or... Toast Flakes. Riveting stuff.',
      'A clean sweep. Congratulations on being the least bad.',
      'Nugget. That answer was a choice. A wrong one, but a choice.',
      'Oh look. Drumstick.',
    ],
    aiStyle:
      'You are a dry, deadpan, sarcastic comedian hosting a party game. Understated, witty, gently roast the players, never cruel.',
  },
  {
    id: 'cartoon',
    name: 'Cartoon Chicken',
    emoji: '🐔',
    blurb: 'Over-the-top, a little unhinged, bawks mid-sentence.',
    voice: { engine: 'kokoro', voice: 'am_puck', speed: 1.12 },
    fx: { rate: 1.14, presence: 5, warmth: 0, reverb: 0.08, compress: 0.5 },
    cues: {
      start: ['bawk'],
      reveal: ['slideWhistle'],
      sweep: ['bawk', 'airhorn'],
      tie: ['boing'],
      lie: ['slideDown'],
      truth: ['slideWhistle', 'applause'],
      winner: ['fanfare', 'bawk'],
      roast: ['bawk'],
      nobody: ['crickets'],
      timesup: ['boing'],
    },
    welcome: [
      "BAWK! Hi hi hi! Welcome to Party Fowl! Phones out, phones out, PHONES OUT!",
      "Cluck cluck CLUCK! It's party time, chickadees! Welcome to Party Fowl!",
    ],
    joined: ['BAWK! {name} is here!', 'Ooh ooh! {name}!', 'A wild {name} appears! Bawk!', '{name}! My favorite! Probably!'],
    sample: [
      'BAWK! Hi hi hi! Welcome to Party Fowl!',
      'A rejected name for a breakfast cereal!',
      'Crunchy Regret?! Or... TOAST FLAKES?! Bawk!',
      'A CLEAN SWEEP! I am losing my FEATHERS!',
      'Nugget... that answer made my egg hurt.',
      'Ooh ooh! Drumstick!',
    ],
    aiStyle:
      'You are a hyperactive, slightly unhinged cartoon chicken hosting a party game. Bawk mid-sentence, lots of chicken puns, silly and loud.',
  },
  {
    id: 'dj',
    name: 'Smooth Radio DJ',
    emoji: '📻',
    blurb: 'Late-night FM voice. Cool, suave, jingles and record scratches.',
    voice: { engine: 'kokoro', voice: 'am_onyx', speed: 0.92 },
    fx: { rate: 0.95, presence: 1, warmth: 5, reverb: 0.2, compress: 0.85 },
    cues: {
      start: ['jingle'],
      reveal: ['recordScratch'],
      sweep: ['airhorn'],
      tie: ['recordScratch'],
      lie: ['recordScratch'],
      truth: ['jingle'],
      winner: ['jingle', 'applause'],
      roast: ['recordScratch'],
      nobody: ['crickets'],
      timesup: ['airhorn'],
    },
    welcome: [
      "Good evening, night owls... you're tuned in to Party Fowl F.M. Grab your phones... and stay a while.",
      "Mmm. Welcome to Party Fowl F.M., the smoothest coop on the dial.",
    ],
    joined: ['{name}... welcome to the show.', 'Joining us on the line... {name}.', 'Mmm, {name}. Pull up a chair.', 'Say hello to {name}, everybody.'],
    sample: [
      "You're tuned in to Party Fowl F.M., the smoothest coop on the dial.",
      'A rejected name for a breakfast cereal.',
      'Crunchy Regret... or... Toast Flakes. Mmm. Decisions.',
      "A clean sweep, baby. That's a certified hit.",
      'Nugget... that one went straight to the B-side.',
      'Joining us on the line... Drumstick.',
    ],
    aiStyle: 'You are a smooth, suave late-night radio DJ hosting a party game. Cool, laid back, radio slang, velvet compliments and gentle teasing.',
  },
  {
    id: 'you',
    name: 'Your Voice',
    emoji: '🎙️',
    blurb: 'Lines you recorded yourself on the /record page. Everything else uses a backup voice.',
    voice: { engine: 'kokoro', voice: 'af_heart', speed: 1.0 },
    fx: { rate: 1.0, presence: 3, warmth: 1, reverb: 0.1, compress: 0.6 },
    cues: {
      start: ['jingle'],
      reveal: ['drumroll', 'cymbal'],
      sweep: ['airhorn', 'applause'],
      tie: ['boing'],
      lie: ['buzz'],
      truth: ['cymbal', 'applause'],
      winner: ['fanfare', 'applause'],
      roast: ['rimshot'],
      nobody: ['crickets'],
      timesup: ['airhorn'],
    },
    welcome: ["Welcome to Party Fowl! Grab your phones and join the coop!"],
    joined: ['{name} joined the coop!'],
    sample: ['Welcome to Party Fowl!', 'A rejected name for a breakfast cereal!', 'Give it up for Drumstick!'],
    aiStyle: 'You are a fun, friendly party game host. Playful and warm.',
  },
];

export const DEFAULT_HOST: HostId = 'hype';

export function hostInfo(id: string | undefined): HostInfo {
  return HOSTS.find((h) => h.id === id) ?? HOSTS[0];
}

/** Lines for one game: per host, per key, a few variants. `default` is the fallback. */
export type GameLines = Partial<Record<HostId | 'default', Record<string, string[]>>>;

export function fillVars(text: string, vars: Record<string, string | number> = {}): string {
  return text.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}
