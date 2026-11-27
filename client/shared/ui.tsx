import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { haptic } from './sound.ts';
import { serverNow } from './connection.ts';

const INK = '#1a0b2e';

/** The Party Fowl chicken. Every player is one, tinted their color. */
export function Chicken({
  color = '#ffd60a',
  size = 64,
  hat = false,
  style,
  className = '',
}: {
  color?: string;
  size?: number;
  hat?: boolean;
  style?: CSSProperties;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} style={style} className={`chicken ${className}`} aria-hidden>
      <g stroke="#f59e0b" strokeWidth="4" strokeLinecap="round" fill="none">
        <path d="M43 80 L41 94 M41 94 L35 97 M41 94 L46 98" />
        <path d="M57 80 L59 94 M59 94 L54 98 M59 94 L65 97" />
      </g>
      <path d="M24 52 q-12 -8 -8 -20 q6 6 10 5 q-3 -9 4 -14 q3 9 8 13 z" fill={color} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
      <ellipse cx="48" cy="60" rx="29" ry="24" fill={color} stroke={INK} strokeWidth="2.5" />
      <path d="M30 58 q14 -12 27 3 q-11 15 -27 -3 z" fill={INK} opacity="0.15" />
      <path d="M53 22 q1 -11 8 -6 q3 -9 9 -1 q7 -4 6 7 z" fill="#ef4444" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <circle cx="62" cy="36" r="16" fill={color} stroke={INK} strokeWidth="2.5" />
      <path d="M76 44 q4 8 -1 10 q-4 -4 1 -10 z" fill="#ef4444" stroke={INK} strokeWidth="1.5" />
      <path d="M76 33 L91 38 L76 43 z" fill="#f59e0b" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <circle cx="67" cy="32" r="3.6" fill={INK} />
      <circle cx="68.3" cy="30.8" r="1.2" fill="#fff" />
      {hat && (
        <g transform="rotate(-14 60 18)">
          <path d="M50 22 L60 -6 L70 22 z" fill="#4361ee" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
          <path d="M53.5 14 L66.5 14 M56.5 5 L63.5 5" stroke="#ffd60a" strokeWidth="3" />
          <circle cx="60" cy="-6" r="4" fill="#ff4d6d" stroke={INK} strokeWidth="1.5" />
        </g>
      )}
    </svg>
  );
}

/** The host chicken with a speech bubble, shown on the TV during games. */
export function Mascot({ speech }: { speech: string | null }) {
  return (
    <div className="mascot">
      <Chicken color="#ffd60a" size={150} hat className="bob" />
      {speech && (
        <div className="bubble" key={speech}>
          {speech}
        </div>
      )}
    </div>
  );
}

export function Logo({ size = 'big' }: { size?: 'big' | 'small' }) {
  return (
    <div className={`logo logo-${size}`}>
      <Chicken size={size === 'big' ? 120 : 48} hat className="bob" />
      <div className="logo-text">
        <span>PARTY</span>
        <span>FOWL</span>
      </div>
    </div>
  );
}

/** Re-render on an interval, for countdowns. */
export function useTick(ms = 250) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

export function secondsLeft(deadline: number | null): number | null {
  if (!deadline) return null;
  return Math.max(0, Math.ceil((deadline - serverNow()) / 1000));
}

/** Circular countdown that drains toward the deadline. */
export function TimerRing({ deadline, size = 120, onTick }: { deadline: number | null; size?: number; onTick?: (s: number) => void }) {
  useTick(200);
  const [total, setTotal] = useState<number | null>(null);
  const left = secondsLeft(deadline);
  useEffect(() => {
    setTotal(deadline ? Math.max(1, Math.ceil((deadline - serverNow()) / 1000)) : null);
  }, [deadline]);
  useEffect(() => {
    if (left !== null) onTick?.(left);
  }, [left]); // eslint-disable-line react-hooks/exhaustive-deps
  if (left === null || total === null) return null;
  const r = 44;
  const c = 2 * Math.PI * r;
  const frac = Math.max(0, Math.min(1, (deadline! - serverNow()) / (total * 1000)));
  const urgent = left <= 5;
  return (
    <div className={`timer ${urgent ? 'urgent' : ''}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" width={size} height={size}>
        <circle cx="50" cy="50" r={r} fill="rgba(0,0,0,.35)" stroke="rgba(255,255,255,.15)" strokeWidth="8" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={urgent ? '#ff4d6d' : '#ffd60a'}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
          transform="rotate(-90 50 50)"
          style={{ transition: 'stroke-dashoffset .2s linear' }}
        />
      </svg>
      <span style={{ fontSize: size * 0.36 }}>{left}</span>
    </div>
  );
}

/** Large centered countdown for the TV while people are answering on their phones. */
export function BigTimer({ deadline }: { deadline: number | null }) {
  if (!deadline) return null;
  return (
    <div className="big-timer">
      <TimerRing deadline={deadline} size={190} />
    </div>
  );
}

/** Small countdown text for phones. */
export function Countdown({ deadline }: { deadline: number | null }) {
  useTick(250);
  const left = secondsLeft(deadline);
  if (left === null) return null;
  return <span className={`countdown ${left <= 5 ? 'urgent' : ''}`}>{left}s</span>;
}

export function PlayerChip({ name, color, dim = false }: { name: string; color: string; dim?: boolean }) {
  return (
    <span className={`chip ${dim ? 'dim' : ''}`}>
      <Chicken color={color} size={28} />
      {name}
    </span>
  );
}

/** Big draining countdown bar for phones while people are answering. Buzzes at 10s. */
export function AnswerTimer({ deadline }: { deadline: number | null }) {
  useTick(100);
  const [total, setTotal] = useState<number | null>(null);
  useEffect(() => {
    setTotal(deadline ? Math.max(1000, deadline - serverNow()) : null);
  }, [deadline]);
  const left = secondsLeft(deadline);
  const buzzed = useRef(false);
  useEffect(() => {
    if (left === 10 && !buzzed.current) {
      buzzed.current = true;
      haptic(200);
    }
  }, [left]);
  if (left === null || !total || !deadline) return null;
  const frac = Math.max(0, Math.min(1, (deadline - serverNow()) / total));
  return (
    <div className={`answer-timer ${left <= 10 ? 'urgent' : ''}`}>
      <div className="answer-timer-bar">
        <span style={{ width: `${frac * 100}%` }} />
      </div>
      <span className="answer-timer-secs">{left}s</span>
    </div>
  );
}

/**
 * Run fn shortly before the deadline, e.g. to send a half-typed answer instead of
 * losing it when time runs out. fn should do nothing if there's nothing to send.
 */
export function useBeforeDeadline(deadline: number | null, fn: () => void, marginMs = 1200) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!deadline) return;
    const t = setTimeout(() => ref.current(), Math.max(0, deadline - serverNow() - marginMs));
    return () => clearTimeout(t);
  }, [deadline, marginMs]);
}
