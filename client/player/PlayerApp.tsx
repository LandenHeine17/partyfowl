import { Suspense, useEffect, useState } from 'react';
import { COLORS, MAX_NAME_LENGTH, type Ack, type Command, type PlayerPayload, type RoomInfo } from '../../shared/protocol.ts';
import { clientGames } from '../../games/client.ts';
import { savedName, useConnection } from '../shared/connection.ts';
import { Chicken, Countdown } from '../shared/ui.tsx';
import { HOSTS } from '../../shared/hosts.ts';
import { useWakeLock } from '../shared/wakelock.ts';

export function PlayerApp() {
  const { payload, connected, notice, join, command, send, leave, input, onLive, feedback } = useConnection<PlayerPayload>('player');
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  // Keep the screen on once you've joined (motion games can go a while without a touch).
  useWakeLock(!!payload?.me);

  if (!payload) {
    return (
      <div className="phone center">
        <Chicken size={120} className="bob" />
        <p>{notice ?? (connected ? 'Loading...' : 'Finding the party...')}</p>
      </div>
    );
  }

  const { me, room, game } = payload;
  if (!me) return <JoinScreen room={room} join={join} notice={notice} needCode={!!payload.needCode} />;

  const views = game && clientGames[game.id];
  return (
    <div className="phone" style={{ ['--me' as string]: me.color }}>
      {!connected && <div className="offline-banner">Reconnecting...</div>}
      <header className="phone-header">
        <Chicken color={me.color} size={36} hat={me.isVip} />
        <span className="phone-name">{me.name}</span>
        {game && <Countdown deadline={game.deadline} />}
      </header>
      <main className="phone-main">
        {game && views ? (
          game.view === null ? (
            <div className="center">
              <Chicken color={me.color} size={120} className="bob" />
              <h2>Game in progress</h2>
              <p className="muted">You'll be in the next one. Enjoy the show on the TV!</p>
            </div>
          ) : (
            <Suspense fallback={<div className="center"><Chicken color={me.color} size={120} className="bob" /></div>}>
              <views.Player view={game.view} game={game} room={room} me={me} send={send} input={input} onLive={onLive} />
            </Suspense>
          )
        ) : (
          <PhoneLobby room={room} isVip={me.isVip} command={command} myColor={me.color} />
        )}
      </main>
      {me.isVip && game && !isRealtime(game.view) && <VipBar command={command} />}
      {!game && (
        <footer className="phone-footer">
          <button className="link" onClick={() => setFeedbackOpen(true)}>
            💬 Feedback
          </button>
          <button className="link" onClick={leave}>
            Leave game
          </button>
        </footer>
      )}
      {feedbackOpen && !game && <FeedbackBox send={feedback} onClose={() => setFeedbackOpen(false)} />}
    </div>
  );
}

/** A little box for telling the host what you think. Saved with your name on the laptop. */
function FeedbackBox({ send, onClose }: { send: (text: string) => Promise<Ack>; onClose: () => void }) {
  const [text, setText] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'thanks'>('idle');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (state !== 'thanks') return;
    const t = setTimeout(onClose, 1500);
    return () => clearTimeout(t);
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async () => {
    setState('sending');
    const res = await send(text);
    if (res.ok) return setState('thanks');
    setError(res.error);
    setState('idle');
  };
  return (
    <div className="feedback-backdrop" onClick={(e) => e.target === e.currentTarget && state !== 'sending' && onClose()}>
      <div className="feedback-box">
        {state === 'thanks' ? (
          <h2>Thanks! 🐔</h2>
        ) : (
          <>
            <h2>Tell us what you think!</h2>
            <textarea
              autoFocus
              maxLength={FEEDBACK_MAX}
              rows={5}
              value={text}
              placeholder="What was fun? What was confusing? Ideas?"
              onChange={(e) => setText(e.target.value)}
            />
            {text.length > FEEDBACK_MAX - 150 && <p className="muted small">{FEEDBACK_MAX - text.length} left</p>}
            {error && <p className="error">{error}</p>}
            <div className="feedback-buttons">
              <button className="link" onClick={onClose} disabled={state === 'sending'}>
                Cancel
              </button>
              <button className="btn" onClick={submit} disabled={state === 'sending' || !text.trim()}>
                {state === 'sending' ? 'Sending...' : 'Send'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
const FEEDBACK_MAX = 1000;

/** Hide VIP buttons on frantic real-time screens so a mashing thumb can't hit Skip. */
function isRealtime(view: unknown) {
  const screen = (view as { screen?: string } | null)?.screen;
  return screen === 'mash' || screen === 'egg' || screen === 'peck' || screen === 'pad' || screen === 'bowl' || screen === 'coop' || screen === 'coop-howto';
}

function JoinScreen({
  room,
  join,
  notice,
  needCode,
}: {
  room: RoomInfo;
  join: (name: string, color: string, code?: string) => Promise<Ack<{ token: string }>>;
  notice: string | null;
  needCode: boolean;
}) {
  // The QR code carries the room code (?c=ABCD); people who typed the address enter it by hand.
  const [code, setCode] = useState(() => (new URLSearchParams(location.search).get('c') ?? '').toUpperCase().slice(0, 6));
  const [askCode, setAskCode] = useState(() => !code);
  const taken = new Set(room.players.map((p) => p.color));
  const [name, setName] = useState(savedName.get());
  const [color, setColor] = useState<string>(COLORS.find((c) => !taken.has(c)) ?? COLORS[0]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (taken.has(color)) setColor(COLORS.find((c) => !taken.has(c)) ?? color);
  }, [room.players.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await join(name, color, needCode ? code : undefined);
    setBusy(false);
    if (res.ok) savedName.set(name);
    else {
      setError(res.error);
      if (needCode) setAskCode(true); // the code from the link was wrong or out of date
    }
  };

  return (
    <form className="phone join" onSubmit={submit}>
      <div className="join-logo">
        <Chicken color={color} size={130} className="bob" hat />
        <h1>
          PARTY <span>FOWL</span>
        </h1>
      </div>
      {notice && <p className="notice">{notice}</p>}
      <label className="field">
        <span>Your name</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value.toUpperCase())}
          maxLength={MAX_NAME_LENGTH}
          placeholder="NUGGET"
          autoComplete="off"
          autoCapitalize="characters"
          enterKeyHint="go"
        />
      </label>
      {needCode && askCode && (
        <label className="field">
          <span>Room code (on the TV)</span>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
            maxLength={6}
            placeholder="ABCDEF"
            autoComplete="off"
            autoCapitalize="characters"
          />
        </label>
      )}
      <div className="field">
        <span>Your chicken</span>
        <div className="swatches">
          {COLORS.map((c) => (
            <button
              type="button"
              key={c}
              className={`swatch ${c === color ? 'selected' : ''}`}
              style={{ background: c }}
              disabled={taken.has(c)}
              onClick={() => setColor(c)}
              aria-label={`color ${c}`}
            />
          ))}
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      <button className="btn big" disabled={busy || !name.trim() || (needCode && code.length < 6)}>
        {busy ? 'Joining...' : 'Join the coop'}
      </button>
    </form>
  );
}

function PhoneLobby({
  room,
  isVip,
  command,
  myColor,
}: {
  room: RoomInfo;
  isVip: boolean;
  command: (c: Command) => Promise<Ack>;
  myColor: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useState(room.settings.aiTheme);
  const connected = room.players.filter((p) => p.connected).length;

  if (!isVip) {
    const vip = room.players.find((p) => p.isVip);
    return (
      <div className="center">
        <Chicken color={myColor} size={140} className="bob" />
        <h2>You're in!</h2>
        <p className="muted">Look at the TV. {vip ? `${vip.name} picks the game.` : ''}</p>
        <p className="muted small">{room.players.length} in the coop</p>
      </div>
    );
  }

  const run = async (cmd: Command) => {
    const res = await command(cmd);
    setError(res.ok ? null : res.error);
  };

  return (
    <div className="vip-lobby">
      <h2>You're the VIP 👑</h2>
      <p className="muted">Everyone in? Tap a game to launch it on the TV.</p>
      <div className="phone-shelf">
        {room.games.map((g) => {
          const need = g.minPlayers - connected;
          return (
            <button
              key={g.id}
              className="phone-tile"
              style={{ ['--accent' as string]: g.accent }}
              disabled={need > 0}
              onClick={() => run({ type: 'start', gameId: g.id })}
            >
              <span className="emoji">{g.emoji}</span>
              <strong>{g.name}</strong>
              <small>{need > 0 ? `Need ${need} more` : `${g.minPlayers}–${g.maxPlayers} players`}</small>
            </button>
          );
        })}
      </div>
      {error && <p className="error">{error}</p>}

      <h3>Host</h3>
      <div className="phone-hosts">
        {HOSTS.map((h) => (
          <button
            key={h.id}
            className={`phone-host ${room.settings.host === h.id ? 'selected' : ''}`}
            onClick={() => run({ type: 'settings', settings: { host: h.id } })}
          >
            <span>{h.emoji}</span>
            <small>{h.name}</small>
          </button>
        ))}
      </div>

      <h3>Settings</h3>
      <label className="toggle">
        <input
          type="checkbox"
          checked={room.settings.musicOn}
          onChange={(e) => run({ type: 'settings', settings: { musicOn: e.target.checked } })}
        />
        <span>Background music</span>
      </label>
      <label className="toggle">
        <input
          type="checkbox"
          checked={room.settings.narratorOn}
          onChange={(e) => run({ type: 'settings', settings: { narratorOn: e.target.checked } })}
        />
        <span>Narrator voice</span>
      </label>
      <label className="toggle">
        <input
          type="checkbox"
          checked={room.settings.familyFriendly}
          onChange={(e) => run({ type: 'settings', settings: { familyFriendly: e.target.checked } })}
        />
        <span>Family friendly prompts</span>
      </label>
      {room.aiAvailable && (
        <>
          <label className="toggle">
            <input
              type="checkbox"
              checked={room.settings.aiEnabled}
              onChange={(e) => run({ type: 'settings', settings: { aiEnabled: e.target.checked } })}
            />
            <span>AI mode (fresh prompts + a sassy host)</span>
          </label>
          {room.settings.aiEnabled && (
            <label className="field">
              <span>Prompt theme (optional)</span>
              <input
                value={theme}
                maxLength={60}
                placeholder="e.g. our trip to Florida"
                onChange={(e) => setTheme(e.target.value)}
                onBlur={() => run({ type: 'settings', settings: { aiTheme: theme } })}
              />
            </label>
          )}
        </>
      )}
    </div>
  );
}

function VipBar({ command }: { command: (c: Command) => Promise<Ack> }) {
  const [confirmHome, setConfirmHome] = useState(false);
  useEffect(() => {
    if (!confirmHome) return;
    const t = setTimeout(() => setConfirmHome(false), 3000);
    return () => clearTimeout(t);
  }, [confirmHome]);

  return (
    <footer className="vip-bar">
      <button className="btn small" onClick={() => command({ type: 'skip' })}>
        Skip ⏭
      </button>
      <button
        className="btn small danger"
        onClick={() => {
          if (!confirmHome) return setConfirmHome(true);
          setConfirmHome(false);
          void command({ type: 'end' });
        }}
      >
        {confirmHome ? 'Tap again to quit' : 'Home 🏠'}
      </button>
    </footer>
  );
}
