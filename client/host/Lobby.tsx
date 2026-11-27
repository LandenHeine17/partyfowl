import { useEffect, useRef, useState } from 'react';
import { MAX_PLAYERS, type Ack, type Command, type GameInfo, type RoomInfo } from '../../shared/protocol.ts';
import { sfx } from '../shared/sound.ts';
import { Chicken, Logo } from '../shared/ui.tsx';

export function Lobby({ room, command }: { room: RoomInfo; command: (c: Command) => Promise<Ack> }) {
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  const shelf = useRef<HTMLDivElement>(null);
  // Keep the selected tile visible when there are more games than fit on screen.
  // (Scroll only the shelf: scrollIntoView would also scroll the whole page sideways.)
  useEffect(() => {
    const box = shelf.current;
    const tile = box?.children[selected] as HTMLElement | undefined;
    if (!box || !tile) return;
    const r = tile.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.left < b.left) box.scrollBy({ left: r.left - b.left - 48, behavior: 'smooth' });
    else if (r.right > b.right) box.scrollBy({ left: r.right - b.right + 48, behavior: 'smooth' });
  }, [selected]);
  const connected = room.players.filter((p) => p.connected).length;
  const empty = Math.max(0, MAX_PLAYERS - room.players.length);
  const vip = room.players.find((p) => p.isVip);

  const start = async (g: GameInfo) => {
    const res = await command({ type: 'start', gameId: g.id });
    if (res.ok) sfx.fanfare();
    else sfx.buzz();
    setError(res.ok ? null : res.error);
  };

  // Laptop keyboard: arrows choose, Enter launches.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      const n = room.games.length;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') setSelected((i) => (i + 1) % n);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') setSelected((i) => (i - 1 + n) % n);
      else if (e.key === 'Enter') void start(room.games[selected]);
      else return;
      sfx.pop();
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="lobby">
      <section className="lobby-top">
        <div className="lobby-join">
          <Logo />
          <div className="join-card">
            <img src={room.qr} alt="QR code to join" className="qr" />
            <div className="join-text">
              <p className="join-label">Scan or go to</p>
              <p className="join-url">{room.joinUrl.replace(/^https?:\/\//, '')}</p>
              {room.code ? (
                <>
                  <p className="join-alt">
                    Room code <strong className="join-code">{room.code}</strong>
                  </p>
                  <p className="join-hint">
                    Works on any network{room.altUrl ? ` · on this Wi-Fi: ${room.altUrl.replace(/^https?:\/\//, '')}` : ''}
                  </p>
                </>
              ) : (
                <>
                  {room.altUrl && <p className="join-alt">or {room.altUrl.replace(/^https?:\/\//, '')}</p>}
                  <p className="join-hint">Same Wi-Fi as this laptop</p>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="lobby-players">
          <h2>
            The Coop <span className="muted">({room.players.length}/{MAX_PLAYERS})</span>
          </h2>
          <div className="coop">
            {room.players.map((p) => (
              <div key={p.id} className={`coop-slot filled ${p.connected ? '' : 'away'}`}>
                <Chicken color={p.color} size={60} hat={p.isVip} className="pop-in" />
                <span className="coop-name">{p.name}</span>
                {p.isVip && <span className="badge">VIP</span>}
                {!p.connected && <span className="badge away">away</span>}
              {p.asleep && <span className="badge away">💤</span>}
                <button className="kick" title="Remove player" onClick={() => command({ type: 'kick', playerId: p.id })}>
                  ×
                </button>
              </div>
            ))}
            {Array.from({ length: empty }, (_, i) => (
              <div key={`e${i}`} className="coop-slot">
                <div className="egg" />
              </div>
            ))}
          </div>
          <p className="muted vip-hint">
            {vip ? `👑 ${vip.name} is the VIP and can launch games from their phone.` : 'The first player to join becomes the VIP.'}
          </p>
        </div>
      </section>

      <section className="launcher">
        <div className="launcher-head">
          <h2>Pick a game</h2>
          <span className="muted">← → to choose · Enter to play · or click a tile</span>
        </div>
        <div className="shelf" ref={shelf}>
          {room.games.map((g, i) => {
            const need = g.minPlayers - connected;
            return (
              <button
                key={g.id}
                className={`tile ${i === selected ? 'selected' : ''} ${need > 0 ? 'locked' : ''}`}
                style={{ ['--accent' as string]: g.accent }}
                onMouseEnter={() => setSelected(i)}
                onClick={() => start(g)}
              >
                <span className="tile-emoji">{g.emoji}</span>
                <span className="tile-name">{g.name}</span>
                <span className="tile-tagline">{g.tagline}</span>
                <span className="tile-players">
                  {need > 0 ? `Need ${need} more player${need === 1 ? '' : 's'}` : `${g.minPlayers}–${g.maxPlayers} players`}
                </span>
              </button>
            );
          })}
        </div>
        <div className="settings-row">
          {error && <span className="pill error-pill">{error}</span>}
          <span className={`pill ${room.settings.familyFriendly ? 'on' : ''}`}>
            {room.settings.familyFriendly ? 'Family friendly' : 'Spicy prompts on'}
          </span>
          {room.aiAvailable && (
            <span className={`pill ${room.settings.aiEnabled ? 'on' : ''}`}>
              AI mode {room.settings.aiEnabled ? `on${room.settings.aiTheme ? `: "${room.settings.aiTheme}"` : ''}` : 'off'}
            </span>
          )}
        </div>
      </section>
    </div>
  );
}
