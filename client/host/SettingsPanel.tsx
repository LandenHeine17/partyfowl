import { HOSTS, type HostId } from '../../shared/hosts.ts';
import type { Ack, Command, RoomInfo } from '../../shared/protocol.ts';
import { narrator } from '../shared/narrator.ts';

export function SettingsPanel({ room, command, onClose }: { room: RoomInfo; command: (c: Command) => Promise<Ack>; onClose: () => void }) {
  const s = room.settings;

  const chooseHost = async (id: HostId) => {
    await command({ type: 'settings', settings: { host: id } });
    // Give the new host a moment to take over, then let them introduce themselves.
    const host = HOSTS.find((h) => h.id === id)!;
    setTimeout(() => {
      narrator.host = id;
      narrator.say(host.sample[0], true);
    }, 120);
  };

  const toggle = (key: 'musicOn' | 'narratorOn' | 'familyFriendly') => () => command({ type: 'settings', settings: { [key]: !s[key] } });

  return (
    <div className="settings-overlay" onClick={onClose}>
      <div className="settings-panel" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Settings</h2>
          <button className="btn small" onClick={onClose}>
            Done
          </button>
        </header>

        <h3>Host</h3>
        <div className="host-grid">
          {HOSTS.map((h) => (
            <button key={h.id} className={`host-card ${s.host === h.id ? 'selected' : ''}`} onClick={() => chooseHost(h.id)}>
              <span className="host-emoji">{h.emoji}</span>
              <strong>{h.name}</strong>
              <small>{h.blurb}</small>
            </button>
          ))}
        </div>
        {!room.voiceReady && <p className="muted">The voice model is still loading. Until it's ready, the narrator uses the browser voice.</p>}

        <h3>Sound &amp; content</h3>
        <div className="settings-toggles">
          <label className="toggle">
            <input type="checkbox" checked={s.musicOn} onChange={toggle('musicOn')} />
            <span>Background music</span>
          </label>
          <label className="toggle">
            <input type="checkbox" checked={s.narratorOn} onChange={toggle('narratorOn')} />
            <span>Narrator voice</span>
          </label>
          <label className="toggle">
            <input type="checkbox" checked={s.familyFriendly} onChange={toggle('familyFriendly')} />
            <span>Family friendly prompts</span>
          </label>
        </div>

        <h3>Voices</h3>
        <div className="settings-links">
          <a className="btn small" href="/voices" target="_blank" rel="noreferrer">
            🎧 Audition &amp; tune voices
          </a>
          <a className="btn small" href="/record" target="_blank" rel="noreferrer">
            🎙️ Record your own voice
          </a>
        </div>
        <p className="muted small">Keys: H switches host, O opens settings, M music, N narrator.</p>
      </div>
    </div>
  );
}
