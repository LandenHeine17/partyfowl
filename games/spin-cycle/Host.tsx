import { useEffect, useRef } from 'react';
import type { HostProps } from '../client.ts';
import { serverNow } from '../../client/shared/connection.ts';
import { Podium } from '../../client/shared/scoreboard.tsx';
import { tone } from '../../client/shared/sound.ts';
import { Intro, PlayerBadge, StageBanner } from '../../client/shared/stage.tsx';
import { Chicken } from '../../client/shared/ui.tsx';
import { WHEEL } from './rules.ts';
import type { HostView, SpinView } from './types.ts';
import { SLOT_DEG, Wheel } from './Wheel.tsx';

export function SpinCycleHost({ view, game }: HostProps<HostView>) {
  if (view.phase === 'intro')
    return (
      <Intro
        title={['SPIN', 'CYCLE']}
        accent="#f4a261"
        rules={[
          <>Answer trivia on your phone. Right answers earn <em>wedges</em>.</>,
          <>Put your wedges on the wheel: claim empty slots or make your own bigger.</>,
          <>The best answerer flicks to <em>spin</em>. Wherever it lands pays the owner, and the slots next to it a little. First to {view.target.toLocaleString('en-US')}!</>,
        ]}
      />
    );
  if (view.phase === 'end') return <Podium rows={view.scores} title={['SPIN', 'CHAMPION']} />;

  const hit = view.phase === 'result' && view.outcome ? Math.floor(view.pos) % WHEEL.slots : null;
  return (
    <div className="sc-stage">
      <SpinningWheel view={view} hit={hit} />
      <div className="sc-side">
        <Panel view={view} deadline={game.deadline} />
        <ol className="sc-scores">
          {view.scores.map((s) => (
            <li key={s.id}>
              <Chicken color={s.color} size={26} />
              <span>{s.name}</span>
              <b>{s.score.toLocaleString('en-US')}</b>
              <i style={{ width: `${Math.min(100, (s.score / view.target) * 100)}%`, background: s.color }} />
            </li>
          ))}
        </ol>
        <p className="muted sc-target">First to {view.target.toLocaleString('en-US')}</p>
      </div>
    </div>
  );
}

/** The wheel, turning from the spin's start time with an ease-out, ticking past each slot. */
function SpinningWheel({ view, hit }: { view: HostView; hit: number | null }) {
  const group = useRef<SVGGElement>(null);
  const spin = useRef<SpinView | null>(view.spin);
  spin.current = view.spin;
  const rest = useRef(view.pos);
  rest.current = view.pos;
  useEffect(() => {
    let raf = 0;
    let lastSlot = Math.floor(rest.current);
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const s = spin.current;
      let pos = rest.current;
      if (s) {
        const t = Math.max(0, Math.min(1, (serverNow() - s.startAt) / s.ms));
        pos = s.from + (s.to - s.from) * (1 - (1 - t) ** 3);
      }
      const slot = Math.floor(pos);
      if (s && slot !== lastSlot) tone(1500, 0.025, 'square', 0.04);
      lastSlot = slot;
      group.current?.setAttribute('transform', `rotate(${-pos * SLOT_DEG})`);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <Wheel ref={group} slots={view.wheel} pos={view.pos} hit={hit} className="sc-tv-wheel" />;
}

function Panel({ view, deadline }: { view: HostView; deadline: number | null }) {
  const q = view.question;
  switch (view.phase) {
    case 'question':
      return (
        <StageBanner kicker={`Round ${view.round} · ${kindName(q?.kind)}`} title={q?.q} big deadline={deadline} waitingOn={view.waitingOn}>
          {q?.options && (
            <ul className="sc-options">
              {q.options.map((o) => (
                <li key={o}>{o}</li>
              ))}
            </ul>
          )}
          {q?.items && (
            <p className="muted">
              {q.from} → {q.to}: {q.items.join(' · ')}
            </p>
          )}
        </StageBanner>
      );
    case 'reveal':
      return (
        <div className="sc-panel">
          <p className="kicker">{q?.q}</p>
          <h1 className="sc-answer pop-in">{view.answer}</h1>
          <ul className="sc-earned">
            {view.earned.map((e) => (
              <li key={e.who.id} className={e.wedges ? 'good' : ''}>
                <Chicken color={e.who.color} size={24} />
                <span className="sc-said">{e.said}</span>
                <b>{e.wedges ? `+${e.wedges} wedge${e.wedges === 1 ? '' : 's'}` : '—'}</b>
              </li>
            ))}
          </ul>
        </div>
      );
    case 'place':
      return <StageBanner kicker="Wedge time" title="Put your wedges on the wheel!" sub="Claim an empty slot, or tap your own to make it bigger." deadline={deadline} waitingOn={view.waitingOn} />;
    case 'spin':
      return (
        <div className="sc-panel">
          <p className="kicker">Round {view.round}</p>
          {view.spinner && <PlayerBadge who={view.spinner} size={90} />}
          <h1 className="stage-title">{view.spin ? 'Spinning...' : `${view.spinner?.name ?? 'Someone'}, flick to spin!`}</h1>
        </div>
      );
    case 'result': {
      const o = view.outcome;
      return (
        <div className="sc-panel">
          <h1 className="sc-answer pop-in">
            {o?.rotten ? '🥚 ROTTEN EGG!' : o?.kind === 'steal' ? '🦝 STEAL!' : o?.kind === 'golden' && o.pays.some((p) => p.why === 'landed') ? '★ GOLDEN!' : o?.pays.length ? 'Ka-ching!' : 'Empty slot!'}
          </h1>
          {o?.rotten && <p className="stage-title">{o.rotten.name} loses all their wedges!</p>}
          <ul className="sc-earned">
            {o?.pays.map((p, i) => (
              <li key={i} className={p.points > 0 ? 'good' : 'bad'}>
                <Chicken color={p.who.color} size={24} />
                <span className="sc-said">
                  {p.who.name} {p.why === 'next' ? '(next door)' : ''}
                </span>
                <b>
                  {p.points > 0 ? '+' : ''}
                  {p.points}
                </b>
              </li>
            ))}
          </ul>
        </div>
      );
    }
    default:
      return null;
  }
}

const kindName = (k?: string) => (k === 'choice' ? 'Pick one' : k === 'pickAll' ? 'Pick ALL that are right' : k === 'closest' ? 'Closest number wins' : k === 'order' ? 'Put in order' : '');
