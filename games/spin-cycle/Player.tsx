import { useRef, useState } from 'react';
import type { PlayerProps } from '../client.ts';
import { ChoiceList, EndScreen, RankPicker, useInputBuzz, WaitScreen } from '../../client/shared/phone.tsx';
import { haptic } from '../../client/shared/sound.ts';
import { AnswerTimer } from '../../client/shared/ui.tsx';
import { canPlace, newWheel } from './rules.ts';
import type { Action, PlayerView, PublicQuestion, WheelSlot } from './types.ts';
import { Wheel } from './Wheel.tsx';

export function SpinCyclePlayer({ view, me, send, game }: PlayerProps<PlayerView>) {
  const act = (a: Action) => send(a);
  const asking = view.screen === 'question' || view.screen === 'place' || view.screen === 'spin';
  useInputBuzz(asking ? view.key : view.screen, asking);

  switch (view.screen) {
    case 'wait':
      return <WaitScreen color={me.color} title={view.title} subtitle={view.subtitle} />;
    case 'question':
      return <Question key={view.key} q={view.question} deadline={game.deadline} answer={(answer) => act({ type: 'answer', answer })} />;
    case 'place':
      return <Place view={view} deadline={game.deadline} place={(slot) => act({ type: 'place', slot })} />;
    case 'spin':
      return <SpinPad key={view.key} spin={(strength) => act({ type: 'spin', strength })} />;
    case 'result':
      return (
        <WaitScreen color={me.color} title="" subtitle={view.subtitle}>
          <h1 className={`fw-result ${view.title.startsWith('+') && view.title !== '+0' ? 'good' : ''}`}>{view.title}</h1>
        </WaitScreen>
      );
    case 'end':
      return <EndScreen color={me.color} rank={view.rank} score={view.score} players={view.players} />;
  }
}

function Question({ q, deadline, answer }: { q: PublicQuestion; deadline: number | null; answer: (a: unknown) => void }) {
  const [picked, setPicked] = useState<number[]>([]);
  const [num, setNum] = useState('');
  const [sent, setSent] = useState(false);
  const once = (a: unknown) => {
    if (sent) return;
    setSent(true);
    haptic(40);
    answer(a);
  };
  const title = <p className="phone-prompt">{q.q}</p>;
  switch (q.kind) {
    case 'choice':
      return (
        <ChoiceList deadline={deadline} options={(q.options ?? []).map((o, i) => ({ id: String(i), label: o }))} choice={null} onChoose={(id) => once(Number(id))} doneNote="Locked in!">
          {title}
        </ChoiceList>
      );
    case 'pickAll':
      return (
        <div className="sc-q">
          <AnswerTimer deadline={deadline} />
          {title}
          <p className="su-howto">Tap EVERY right answer (wrong ones cost you)</p>
          <div className="su-choices">
            {(q.options ?? []).map((o, i) => (
              <button
                key={o}
                className={`su-choice ${picked.includes(i) ? 'picked' : ''}`}
                onClick={() => {
                  haptic(15);
                  setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]));
                }}
                disabled={sent}
              >
                {picked.includes(i) && <span className="su-badge">✓</span>}
                {o}
              </button>
            ))}
          </div>
          <button className="btn big" disabled={!picked.length || sent} onClick={() => once(picked)}>
            {sent ? 'Locked in!' : `Lock in ${picked.length || ''}`}
          </button>
        </div>
      );
    case 'closest':
      return (
        <form
          className="sc-q"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number(num.replace(/,/g, ''));
            if (num.trim() && Number.isFinite(n)) once(n);
          }}
        >
          <AnswerTimer deadline={deadline} />
          {title}
          <p className="su-howto">Closest guess wins{q.unit ? ` (in ${q.unit})` : ''}</p>
          <label className="field">
            <input value={num} onChange={(e) => setNum(e.target.value)} inputMode="decimal" placeholder="Your guess" autoFocus disabled={sent} />
          </label>
          <button className="btn big" disabled={!num.trim() || sent}>
            {sent ? 'Locked in!' : 'Lock in'}
          </button>
        </form>
      );
    case 'order':
      return (
        <RankPicker choices={q.items ?? []} count={(q.items ?? []).length} deadline={deadline} onLock={(order) => once(order)}>
          {title}
          <p className="su-howto">
            Tap them in order: {q.from} first, {q.to} last
          </p>
        </RankPicker>
      );
  }
}

function Place({ view, deadline, place }: { view: Extract<PlayerView, { screen: 'place' }>; deadline: number | null; place: (slot: number) => void }) {
  // The server's wheel uses player ids; rebuild owners from the view to check what's tappable.
  const local = newWheel().map((s, i) => ({ ...s, owner: view.wheel[i].owner?.id ?? null, level: view.wheel[i].level }));
  const tappable = (i: number) => canPlace(local, view.me, i);
  return (
    <div className="sc-q">
      <AnswerTimer deadline={deadline} />
      <p className="phone-prompt">
        Place {view.left} wedge{view.left === 1 ? '' : 's'}
      </p>
      <p className="su-howto">Tap an empty slot to claim it, or your own to make it bigger</p>
      <Wheel
        slots={view.wheel}
        onTap={(i) => {
          haptic(25);
          place(i);
        }}
        canTap={tappable}
        className="sc-phone-wheel"
      />
      <Legend wheel={view.wheel} />
    </div>
  );
}

function Legend({ wheel }: { wheel: WheelSlot[] }) {
  const values = [...new Set(wheel.filter((s) => s.value).map((s) => s.value))].sort((a, b) => a - b);
  return <p className="muted small">Bigger wedges pay more{values.length ? ` (up to ${values.at(-1)})` : ''}. ★ pays double. Avoid STEAL and ROTTEN.</p>;
}

/** Flick up to spin: a harder flick spins longer. */
function SpinPad({ spin }: { spin: (strength: number) => void }) {
  const path = useRef<{ y: number; t: number }[]>([]);
  const [sent, setSent] = useState(false);
  const down = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    path.current = [{ y: e.clientY, t: performance.now() }];
  };
  const move = (e: React.PointerEvent) => {
    if (path.current.length) path.current.push({ y: e.clientY, t: performance.now() });
  };
  const up = (e: React.PointerEvent) => {
    const p = path.current;
    path.current = [];
    if (sent || p.length < 2) return;
    const end = { y: e.clientY, t: performance.now() };
    const recent = p.filter((q) => q.t >= end.t - 120)[0] ?? p[0];
    const v = (recent.y - end.y) / Math.max(16, end.t - recent.t); // px per ms, upward
    if (p[0].y - end.y < 50 || v < 0.2) return;
    setSent(true);
    haptic(60);
    spin(Math.max(0, Math.min(1, (v - 0.3) / 2.5)));
  };
  return (
    <div className="sc-spin" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => (path.current = [])}>
      <p className="phone-prompt">{sent ? 'Spinning! Watch the TV!' : 'You get the spin!'}</p>
      {!sent && <div className="sc-flick">⬆ FLICK UP ⬆</div>}
      {!sent && <p className="muted">Harder flick = longer spin</p>}
    </div>
  );
}
