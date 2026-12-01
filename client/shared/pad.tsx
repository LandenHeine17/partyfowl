// The real-time phone controller: a joystick that appears wherever the left thumb lands, plus
// a hold button (SHOVE, KICK...) and a DASH button. It covers the whole screen. On a computer:
// WASD/arrows move, J or Space dashes, K or Shift holds.
//
// `landscape` asks for the phone to be held sideways. Android goes fullscreen and locks the
// rotation on the first touch; iPhones can't be locked from a web page, so in portrait we show
// a "turn your phone sideways" card instead.
//
// The game decides what the buttons say and how full their meters are (from its own onLive
// data); this component handles touches and sends the input. A game with its own view (Fox in
// the Coop) can draw it behind the controls with `background`.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PadInput } from '../../shared/pad.ts';
import { haptic } from './sound.ts';

const STICK_RADIUS = 60; // px of thumb travel for full speed

export interface PadButton {
  label: string;
  hint?: string;
  /** Meter behind the label, 0..1 (cooldown for DASH, charge for the hold button). */
  fill: number;
  /** Greyed out. Presses still count (the game decides what they do). */
  disabled?: boolean;
  /** Extra class for colour, e.g. 'danger'. */
  tone?: string;
}

export type PadButtonId = 'hold' | 'dash';

export function Pad({
  color,
  input,
  status,
  hold,
  dash,
  theme,
  background,
  onPress,
  paused = false,
  landscape,
}: {
  color: string;
  input: (d: unknown) => void;
  /** The strip along the top: name, score, power-up... */
  status: ReactNode;
  hold: PadButton;
  /** null hides the second button. */
  dash: PadButton | null;
  /** Extra class on the whole pad, e.g. 'ghost'. */
  theme?: string;
  /** Drawn behind the controls (e.g. a canvas). The controls go see-through and compact. */
  background?: ReactNode;
  /** Told about every button press, for things the phone handles itself (e.g. open a map). */
  onPress?: (b: PadButtonId) => void;
  /** Let go of everything and ignore touches (e.g. while a menu is open on top). */
  paused?: boolean;
  /** Ask to be held sideways: 'require' blocks portrait with a card, 'prefer' just suggests it. */
  landscape?: 'prefer' | 'require';
}) {
  const state = useRef<PadInput>({ x: 0, y: 0, s: false, d: 0, n: 0 });
  const holdPointer = useRef<number | null>(null);
  const keys = useRef(new Set<string>()); // movement keys held down on a keyboard
  const stick = useRef<{ id: number; ox: number; oy: number } | null>(null);
  const [knob, setKnob] = useState<{ ox: number; oy: number; dx: number; dy: number } | null>(null);
  const [holding, setHolding] = useState(false);
  const send = useRef(input);
  send.current = input;
  const press = useRef(onPress);
  press.current = onPress;
  const sideways = useSideways(landscape);
  const flush = () => send.current({ ...state.current, x: +state.current.x.toFixed(2), y: +state.current.y.toFixed(2) });

  // Send the controller state 20 times a second, plus right away on every button press.
  useEffect(() => {
    const t = setInterval(flush, 50);
    return () => {
      clearInterval(t);
      send.current({ x: 0, y: 0, s: false, d: state.current.d, n: state.current.n });
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const doDash = () => {
    if (pausedRef.current) return;
    state.current.d++;
    haptic(15);
    press.current?.('dash');
    flush();
  };
  const setHold = (on: boolean) => {
    if (state.current.s === on || (on && pausedRef.current)) return;
    state.current.s = on;
    if (on) {
      state.current.n++;
      press.current?.('hold');
    }
    setHolding(on);
    if (!on) haptic(25);
    flush();
  };
  const releaseAll = () => {
    stick.current = null;
    holdPointer.current = null;
    keys.current.clear(); // a key let go while we weren't looking would otherwise stay "held"
    state.current.x = 0;
    state.current.y = 0;
    setKnob(null);
    setHold(false);
  };

  // Paused (a menu opened over the pad): let go of the stick and the button.
  useEffect(() => {
    if (paused) releaseAll();
  }, [paused]); // eslint-disable-line react-hooks/exhaustive-deps

  // Phone locked or app switched mid-touch: the finger-up never arrives, so let go of everything.
  useEffect(() => {
    const letGo = () => {
      if (document.visibilityState === 'visible' && document.hasFocus()) return;
      releaseAll();
    };
    document.addEventListener('visibilitychange', letGo);
    window.addEventListener('blur', letGo);
    return () => {
      document.removeEventListener('visibilitychange', letGo);
      window.removeEventListener('blur', letGo);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard, for playing (or testing) from a computer.
  useEffect(() => {
    const held = keys.current;
    const axis = () => {
      const x = (held.has('d') || held.has('arrowright') ? 1 : 0) - (held.has('a') || held.has('arrowleft') ? 1 : 0);
      const y = (held.has('s') || held.has('arrowdown') ? 1 : 0) - (held.has('w') || held.has('arrowup') ? 1 : 0);
      const m = Math.hypot(x, y) || 1;
      state.current.x = x / m;
      state.current.y = y / m;
    };
    const down = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (e.repeat || pausedRef.current) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (k === 'j' || k === ' ') doDash();
      else if (k === 'k' || k === 'shift') setHold(true);
      else held.add(k), axis();
      if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'k' || k === 'shift') setHold(false);
      else held.delete(k), axis();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const moveStick = (e: React.PointerEvent) => {
    const s = stick.current;
    if (!s || s.id !== e.pointerId) return;
    let dx = (e.clientX - s.ox) / STICK_RADIUS;
    let dy = (e.clientY - s.oy) / STICK_RADIUS;
    const m = Math.hypot(dx, dy);
    if (m > 1) {
      dx /= m;
      dy /= m;
    }
    state.current.x = dx;
    state.current.y = dy;
    setKnob({ ox: s.ox, oy: s.oy, dx, dy });
  };
  const dropStick = (e: React.PointerEvent) => {
    if (stick.current?.id !== e.pointerId) return;
    stick.current = null;
    state.current.x = 0;
    state.current.y = 0;
    setKnob(null);
    flush();
  };
  const releaseHold = (e: React.PointerEvent) => {
    if (e.pointerId !== holdPointer.current) return;
    holdPointer.current = null;
    setHold(false);
  };

  const btnClass = (b: PadButton) => `${b.tone ?? ''} ${b.disabled ? 'disabled' : ''}`;
  return (
    <div
      className={`rt-pad ${theme ?? ''} ${background ? 'has-bg' : ''} ${paused ? 'paused' : ''} ${dash ? '' : 'one-btn'}`}
      style={{ ['--me' as string]: color }}
      onPointerUpCapture={sideways.lock}
    >
      {background && <div className="rt-pad-bg">{background}</div>}
      <div className="rt-pad-status">{status}</div>
      <div className="rt-pad-body">
        <div
          className="rt-stick-zone"
          onPointerDown={(e) => {
            if (stick.current || pausedRef.current) return;
            e.currentTarget.setPointerCapture?.(e.pointerId);
            stick.current = { id: e.pointerId, ox: e.clientX, oy: e.clientY };
            setKnob({ ox: e.clientX, oy: e.clientY, dx: 0, dy: 0 });
          }}
          onPointerMove={moveStick}
          onPointerUp={dropStick}
          onPointerCancel={dropStick}
        >
          {knob ? (
            <div className="rt-stick" style={{ left: knob.ox, top: knob.oy }}>
              <span style={{ transform: `translate(${knob.dx * STICK_RADIUS}px, ${knob.dy * STICK_RADIUS}px)` }} />
            </div>
          ) : (
            <p className="rt-stick-hint">
              Drag here
              <br />
              to move
            </p>
          )}
        </div>
        <div className="rt-buttons">
          <button
            className={`rt-btn hold ${btnClass(hold)}`}
            style={{ ['--fill' as string]: hold.fill }}
            data-on={holding}
            onPointerDown={(e) => {
              e.preventDefault();
              if (holdPointer.current !== null || pausedRef.current) return;
              holdPointer.current = e.pointerId;
              e.currentTarget.setPointerCapture?.(e.pointerId);
              setHold(true);
            }}
            onPointerUp={releaseHold}
            onPointerCancel={releaseHold}
            onContextMenu={(e) => e.preventDefault()}
          >
            {hold.label}
            {hold.hint && <small>{hold.hint}</small>}
          </button>
          {dash && (
            <button
              className={`rt-btn dash ${btnClass(dash)}`}
              style={{ ['--fill' as string]: dash.fill }}
              data-ready={dash.fill >= 1}
              onPointerDown={(e) => {
                e.preventDefault();
                doDash();
              }}
              onContextMenu={(e) => e.preventDefault()}
            >
              {dash.label}
              {dash.hint && <small>{dash.hint}</small>}
            </button>
          )}
        </div>
      </div>
      {sideways.ask && (
        <div className={`rt-rotate ${landscape}`}>
          <div className="rt-rotate-phone" aria-hidden />
          <h2>Turn your phone sideways</h2>
          {sideways.canLock ? (
            <button className="btn" onClick={sideways.lock}>
              Go sideways
            </button>
          ) : (
            <p className="muted">If it won't turn, switch off rotation lock in Control Center.</p>
          )}
          <button className="link small" onClick={sideways.dismiss}>
            Play upright anyway
          </button>
        </div>
      )}
    </div>
  );
}

type OrientationApi = { lock?: (o: 'landscape') => Promise<void>; unlock?: () => void };

/** "Play upright anyway" sticks for the rest of the visit (the pad comes and goes between rounds). */
let uprightOk = false;

/**
 * Sideways play. Where the browser allows it (Android Chrome), a tap goes fullscreen and locks the
 * rotation; everywhere else we ask while the phone is upright. (Fullscreen needs a finished tap,
 * so this runs on pointerup, not pointerdown.)
 */
function useSideways(mode: 'prefer' | 'require' | undefined) {
  const query = typeof window !== 'undefined' && mode ? window.matchMedia('(orientation: portrait) and (pointer: coarse)') : null;
  const [portrait, setPortrait] = useState(() => !!query?.matches);
  const [dismissed, setDismissed] = useState(uprightOk);
  const busy = useRef(false);
  const entered = useRef(false); // we put the page in fullscreen (so we take it out again)
  const locked = useRef(false);
  const orientation = (typeof screen !== 'undefined' ? screen.orientation : undefined) as OrientationApi | undefined;
  const canLock = !!orientation?.lock && !!document.documentElement.requestFullscreen;

  useEffect(() => {
    if (!query) return;
    const on = () => setPortrait(query.matches);
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving the controller: hand the phone back as it was.
  useEffect(
    () => () => {
      if (locked.current) {
        try {
          orientation?.unlock?.();
        } catch {
          /* not locked */
        }
      }
      if (entered.current && document.fullscreenElement) document.exitFullscreen().catch(() => {});
      locked.current = entered.current = false;
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const lock = () => {
    if (!mode || dismissed || locked.current || busy.current || !canLock || !matchMedia('(pointer: coarse)').matches) return;
    busy.current = true;
    const full = document.fullscreenElement
      ? Promise.resolve()
      : document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => {
          entered.current = true;
        });
    full
      .then(() => orientation!.lock!('landscape'))
      .then(() => {
        locked.current = true;
      })
      .catch(() => {})
      .finally(() => {
        busy.current = false;
      });
  };

  // While we ask, things a game floats over the pad (banners...) would cover the card.
  const ask = !!mode && portrait && !dismissed;
  useEffect(() => {
    document.body.classList.toggle('rt-rotating', ask);
    return () => document.body.classList.remove('rt-rotating');
  }, [ask]);

  return {
    ask,
    canLock,
    lock,
    dismiss: () => {
      uprightOk = true;
      setDismissed(true);
    },
  };
}
