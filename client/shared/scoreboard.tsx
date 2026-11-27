// TV components every game can reuse: who we're waiting on, the scoreboard, the podium.

import type { ScoreRow, Who } from '../../shared/protocol.ts';
import { Chicken, PlayerChip } from './ui.tsx';

export function Waiting({ who, label = 'Still waiting on' }: { who: Who[]; label?: string }) {
  if (!who.length) return null;
  return (
    <div className="waiting">
      <p className="muted">{label}</p>
      <div className="chips">
        {who.map((w) => (
          <PlayerChip key={w.id} name={w.name} color={w.color} />
        ))}
      </div>
    </div>
  );
}

export function Scoreboard({ rows, kicker, title = 'The Pecking Order' }: { rows: ScoreRow[]; kicker?: string; title?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.score));
  return (
    <div className="scores-screen">
      {kicker && <p className="kicker">{kicker}</p>}
      <h1>{title}</h1>
      <ol className="score-list">
        {rows.map((r, i) => (
          <li key={r.id} style={{ ['--c' as string]: r.color, animationDelay: `${i * 90}ms` }}>
            <span className="rank">{i + 1}</span>
            <Chicken color={r.color} size={48} />
            <span className="name">{r.name}</span>
            <span className="bar">
              <span style={{ width: `${(r.score / max) * 100}%` }} />
            </span>
            <span className="score">{r.score.toLocaleString()}</span>
            {r.delta > 0 ? <span className="delta">+{r.delta}</span> : <span />}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function Podium({ rows, title = ['TOP', 'CHICKEN'] }: { rows: ScoreRow[]; title?: [string, string] }) {
  const [first, second, third] = rows;
  const rest = rows.slice(3);
  const step = (r: ScoreRow | undefined, place: number) =>
    r && (
      <div className={`podium-step p${place}`}>
        <Chicken color={r.color} size={place === 1 ? 170 : 120} hat={place === 1} className="bob" />
        <span className="name">{r.name}</span>
        <span className="score">{r.score.toLocaleString()}</span>
        <div className="block">{place}</div>
      </div>
    );
  return (
    <div className="podium-screen">
      <p className="kicker">VIP: tap Home to pick the next game</p>
      <h1>
        {title[0]} <span>{title[1]}</span>
      </h1>
      <div className="podium">
        {step(second, 2)}
        {step(first, 1)}
        {step(third, 3)}
      </div>
      {rest.length > 0 && (
        <div className="chips">
          {rest.map((r, i) => (
            <span key={r.id} className="chip">
              {i + 4}. <Chicken color={r.color} size={28} /> {r.name} · {r.score.toLocaleString()}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
