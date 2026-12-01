import { Suspense, useEffect, useRef, useState } from 'react';
import type { HostPayload } from '../../shared/protocol.ts';
import { fillVars, hostInfo, HOSTS } from '../../shared/hosts.ts';
import { clientGames } from '../../games/client.ts';
import { useConnection } from '../shared/connection.ts';
import { music } from '../shared/music.ts';
import { narrator } from '../shared/narrator.ts';
import { playSfx, sfx, unlockAudio } from '../shared/sound.ts';
import { Chicken, Logo, Mascot, TimerRing } from '../shared/ui.tsx';
import { Lobby } from './Lobby.tsx';
import { SettingsPanel } from './SettingsPanel.tsx';

const pickOne = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

export function HostApp() {
  const { payload, connected, notice, command, onLive } = useConnection<HostPayload>('host');
  const [started, setStarted] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const room = payload?.room;
  const game = payload?.game ?? null;

  // ---- sound: music mood, narrator, join clucks --------------------------------
  const musicOn = room?.settings.musicOn ?? true;
  const mood = game ? game.mood : 'lobby';
  useEffect(() => {
    if (started) music.setMood(musicOn ? mood : null);
  }, [started, musicOn, mood]);

  const hostId = room?.settings.host ?? 'hype';
  useEffect(() => {
    narrator.enabled = room?.settings.narratorOn ?? true;
    narrator.serverReady = room?.voiceReady ?? false;
    narrator.host = hostId;
    if (!narrator.enabled) narrator.stop();
  }, [room?.settings.narratorOn, room?.voiceReady, hostId]);

  // Sound cues from the game (drumrolls, rimshots...), played in this host's style.
  const cuedUpTo = useRef<number | null>(null);
  const lastCue = game?.cues.at(-1)?.id ?? 0;
  useEffect(() => {
    if (!payload) return;
    if (cuedUpTo.current === null) {
      cuedUpTo.current = lastCue;
      return;
    }
    if (!started || !game) return;
    for (const c of game.cues) if (c.id > cuedUpTo.current) playSfx(hostInfo(hostId).cues[c.cue]);
    cuedUpTo.current = Math.max(cuedUpTo.current, lastCue);
  }, [!!payload, started, lastCue]); // eslint-disable-line react-hooks/exhaustive-deps

  // New host line: cut off whatever was being said and read it.
  useEffect(() => {
    if (started && game?.speech) narrator.say(game.speech, true);
  }, [started, game?.speechId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Narration (prompts, answers) queues up after the host line. Each line is spoken once.
  const spokenUpTo = useRef<number | null>(null);
  const lastNarration = game?.narration.at(-1)?.id ?? 0;
  const hasPayload = !!payload;
  useEffect(() => {
    if (!hasPayload) return;
    if (spokenUpTo.current === null) {
      spokenUpTo.current = lastNarration; // first state we see: don't replay old lines
      return;
    }
    if (!started || !game) return;
    for (const n of game.narration) if (n.id > spokenUpTo.current) narrator.say(n.text);
    spokenUpTo.current = Math.max(spokenUpTo.current, lastNarration);
  }, [hasPayload, started, lastNarration]); // eslint-disable-line react-hooks/exhaustive-deps

  // Back to the launcher: stop talking.
  const inGame = !!game;
  useEffect(() => {
    if (!inGame) narrator.stop();
  }, [inGame]);

  // Cluck and announce when someone joins.
  const names = room?.players.map((p) => p.name) ?? [];
  const prevNames = useRef<string[] | null>(null);
  useEffect(() => {
    const prev = prevNames.current;
    prevNames.current = names;
    if (!prev || !started) return;
    const joined = names.filter((n) => !prev.includes(n));
    if (joined.length) {
      sfx.cluck();
      if (!inGame) narrator.say(fillVars(pickOne(hostInfo(hostId).joined), { name: joined.join(' and ') }));
    }
  }, [names.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- laptop keyboard: S skip, Esc Esc home, F fullscreen, M music, N narrator --
  const lastEsc = useRef(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      if (k === 's') void command({ type: 'skip' });
      if (k === 'f') toggleFullscreen();
      if (k === 'm' && room) void command({ type: 'settings', settings: { musicOn: !room.settings.musicOn } });
      if (k === 'n' && room) void command({ type: 'settings', settings: { narratorOn: !room.settings.narratorOn } });
      if (k === 'h' && room) {
        const i = HOSTS.findIndex((h) => h.id === room.settings.host);
        void command({ type: 'settings', settings: { host: HOSTS[(i + 1) % HOSTS.length].id } });
      }
      if (e.key === ',' || k === 'o') setSettingsOpen((o) => !o);
      if (e.key === 'Escape') {
        if (Date.now() - lastEsc.current < 1500) void command({ type: 'end' });
        lastEsc.current = Date.now();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [command, room]);

  if (!started) {
    return (
      <div
        className="host-splash"
        onClick={() => {
          unlockAudio();
          sfx.fanfare();
          toggleFullscreen(true);
          setStarted(true);
          narrator.say(pickOne(hostInfo(hostId).welcome));
        }}
      >
        <Logo />
        <p className="pulse">Click anywhere to start the party</p>
        <p className="hint">
          Turns on sound and fullscreen. Keys: F fullscreen · M music · N narrator · H host · O settings · S skip · Esc Esc home
        </p>
      </div>
    );
  }

  if (!payload || !room) {
    return (
      <div className="host-splash">
        <Chicken size={160} className="bob" />
        <p>{notice ?? (connected ? 'Loading...' : 'Connecting to the coop...')}</p>
      </div>
    );
  }

  const views = game && clientGames[game.id];
  const toggles = (
    <div className="sound-toggles">
      <button
        className={room.settings.musicOn ? 'on' : ''}
        title="Music (M)"
        onClick={() => command({ type: 'settings', settings: { musicOn: !room.settings.musicOn } })}
      >
        🎵
      </button>
      <button
        className={room.settings.narratorOn ? 'on' : ''}
        title="Narrator (N)"
        onClick={() => command({ type: 'settings', settings: { narratorOn: !room.settings.narratorOn } })}
      >
        🗣️
      </button>
      <button className="on" title="Settings (O)" onClick={() => setSettingsOpen(true)}>
        ⚙️
      </button>
    </div>
  );

  return (
    <div className="host">
      {!connected && <div className="offline-banner">Lost connection to the server, reconnecting...</div>}
      {game && views ? (
        <div className="host-game">
          <header className="host-header">
            <Logo size="small" />
            <h2 className="game-title">{game.name}</h2>
            <div className="header-right">
              {toggles}
              <TimerRing deadline={game.deadline} onTick={(s) => s > 0 && s <= 5 && sfx.tick()} />
            </div>
          </header>
          <main className="host-main">
            <Suspense fallback={<div className="host-splash"><Chicken size={160} className="bob" /></div>}>
              <views.Host view={game.view} game={game} room={room} onLive={onLive} />
            </Suspense>
          </main>
          <Mascot speech={game.speech} />
        </div>
      ) : (
        <>
          <Lobby room={room} command={command} />
          <div className="lobby-toggles">
            <span className="host-badge">
              {hostInfo(hostId).emoji} {hostInfo(hostId).name}
            </span>
            {toggles}
          </div>
        </>
      )}
      {settingsOpen && <SettingsPanel room={room} command={command} onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}

function toggleFullscreen(on?: boolean) {
  const el = document.documentElement;
  const isFs = !!document.fullscreenElement;
  if (on === undefined ? !isFs : on && !isFs) el.requestFullscreen?.().catch(() => {});
  else if (!on && isFs) void document.exitFullscreen();
}
