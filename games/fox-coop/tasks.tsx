// Fox in the Coop task minigames, shown on the phone when you USE a task station. Each one
// calls done() when finished (the phone then sends the 'task' action) or close() to give up.

import { useEffect, useRef, useState } from 'react';
import { haptic } from '../../client/shared/sound.ts';
import type { TaskKind } from './rules.ts';

export function TaskGame({ kind, name, done, close }: { kind: TaskKind; name: string; done: () => void; close: () => void }) {
  return (
    <div className="fc-task">
      <div className="fc-head">
        <b>{name}</b>
        <button className="btn small" onClick={close}>
          Close
        </button>
      </div>
      {kind === 'wires' && <Wires done={done} />}
      {kind === 'swipe' && <Swipe done={done} />}
      {kind === 'pattern' && <Pattern done={done} />}
      {kind === 'pump' && <Pump done={done} />}
      {kind === 'eggs' && <Eggs done={done} />}
    </div>
  );
}

const WIRE_COLORS = ['#e63946', '#ffd60a', '#4361ee', '#2ec46a'];
const mixed = <T,>(a: T[]) => [...a].sort(() => Math.random() - 0.5);

/** Tap a wire on the left, then the same colour on the right. */
function Wires({ done }: { done: () => void }) {
  const [left] = useState(() => mixed(WIRE_COLORS));
  const [right] = useState(() => mixed(WIRE_COLORS));
  const [pick, setPick] = useState<string | null>(null);
  const [joined, setJoined] = useState<string[]>([]);
  useEffect(() => {
    if (joined.length === WIRE_COLORS.length) done();
  }, [joined.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="fc-game">
      <p className="muted">Tap a wire on the left, then the same colour on the right.</p>
      <div className="fc-wires">
        <div>
          {left.map((c) => (
            <button key={c} className={`fc-wire ${pick === c ? 'on' : ''} ${joined.includes(c) ? 'joined' : ''}`} style={{ background: c }} onClick={() => !joined.includes(c) && setPick(c)} />
          ))}
        </div>
        <div>
          {right.map((c) => (
            <button
              key={c}
              className={`fc-wire ${joined.includes(c) ? 'joined' : ''}`}
              style={{ background: c }}
              onClick={() => {
                if (pick === c) {
                  haptic(20);
                  setJoined((j) => [...j, c]);
                } else if (pick) haptic([30, 30, 30]);
                setPick(null);
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

/** Slide the card across: not too fast, not too slow. */
function Swipe({ done }: { done: () => void }) {
  const track = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; t: number } | null>(null);
  const [x, setX] = useState(0);
  const [msg, setMsg] = useState('Slide the card across at a steady speed');
  return (
    <div className="fc-game">
      <p className="muted">{msg}</p>
      <div
        className="fc-track"
        ref={track}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId);
          start.current = { x: e.clientX, t: performance.now() };
        }}
        onPointerMove={(e) => {
          if (!start.current || !track.current) return;
          setX(Math.max(0, Math.min(1, (e.clientX - start.current.x) / (track.current.clientWidth * 0.8))));
        }}
        onPointerUp={() => {
          const s = start.current;
          start.current = null;
          if (!s) return;
          const ms = performance.now() - s.t;
          if (x < 0.95) setMsg('All the way across!');
          else if (ms < 350) setMsg('Too fast! Try again.');
          else if (ms > 1500) setMsg('Too slow! Try again.');
          else return done();
          haptic([30, 30, 30]);
          setX(0);
        }}
      >
        <div className="fc-card" style={{ left: `${x * 80}%` }}>
          🪪
        </div>
      </div>
    </div>
  );
}

/** Watch the lights, then tap them in the same order. */
export function Pattern({ done }: { done: () => void }) {
  const [seq, setSeq] = useState(() => Array.from({ length: 4 }, () => Math.floor(Math.random() * 9)));
  const [showing, setShowing] = useState<number | null>(null);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);
  useEffect(() => {
    if (!playing) return;
    let i = 0;
    const t = setInterval(() => {
      if (i < seq.length * 2) {
        setShowing(i % 2 === 0 ? seq[i / 2] : null);
        i++;
      } else {
        clearInterval(t);
        setShowing(null);
        setPlaying(false);
      }
    }, 350);
    return () => clearInterval(t);
  }, [playing, seq]);
  const tap = (c: number) => {
    if (playing) return;
    if (c !== seq[step]) {
      haptic([30, 30, 30]);
      setSeq(Array.from({ length: 4 }, () => Math.floor(Math.random() * 9)));
      setStep(0);
      setPlaying(true);
      return;
    }
    haptic(15);
    if (step + 1 === seq.length) done();
    else setStep(step + 1);
  };
  return (
    <div className="fc-game">
      <p className="muted">{playing ? 'Watch...' : `Now tap them in order (${step}/${seq.length})`}</p>
      <div className="fc-grid">
        {Array.from({ length: 9 }, (_, c) => (
          <button key={c} className={`fc-cell ${showing === c ? 'on' : ''}`} onClick={() => tap(c)} />
        ))}
      </div>
    </div>
  );
}

/** Hold the pump until the tank is full. */
function Pump({ done }: { done: () => void }) {
  const [level, setLevel] = useState(0);
  const holding = useRef(false);
  const lvl = useRef(0);
  useEffect(() => {
    const t = setInterval(() => {
      lvl.current = Math.max(0, Math.min(1, lvl.current + (holding.current ? 0.04 : -0.015)));
      setLevel(lvl.current);
      if (lvl.current >= 1) {
        clearInterval(t);
        done();
      }
    }, 100);
    return () => clearInterval(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="fc-game fc-side">
      <p className="muted">Hold the pump until the tank is full.</p>
      <div className="fc-tank">
        <i style={{ height: `${level * 100}%` }} />
      </div>
      <button
        className="btn big"
        onPointerDown={() => (holding.current = true)}
        onPointerUp={() => (holding.current = false)}
        onPointerLeave={() => (holding.current = false)}
        onPointerCancel={() => (holding.current = false)}
      >
        HOLD
      </button>
    </div>
  );
}

/** Count the eggs. */
function Eggs({ done }: { done: () => void }) {
  const make = () => {
    const n = 5 + Math.floor(Math.random() * 5);
    return { n, spots: Array.from({ length: n }, () => [8 + Math.random() * 80, 8 + Math.random() * 80]), options: mixed([n, n - 1, n + 1]) };
  };
  const [round, setRound] = useState(make);
  return (
    <div className="fc-game fc-side">
      <p className="muted">How many eggs?</p>
      <div className="fc-eggs">
        {round.spots.map(([x, y], i) => (
          <span key={i} style={{ left: `${x}%`, top: `${y}%` }}>
            🥚
          </span>
        ))}
      </div>
      <div className="fc-tool-row">
        {round.options.map((o) => (
          <button key={o} className="btn" onClick={() => (o === round.n ? done() : (haptic([30, 30, 30]), setRound(make())))}>
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}
