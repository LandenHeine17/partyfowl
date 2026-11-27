// The real-time phone controller: a joystick that appears wherever the left thumb lands, plus
// a hold button (SHOVE, KICK...) and a DASH button. It covers the whole screen and works in
// portrait or landscape. On a computer: WASD/arrows move, J or Space dashes, K or Shift holds.
//
// The game decides what the buttons say and how full their meters are (from its own onLive
// data); this component handles touches and sends the input.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PadInput } from '../../shared/pad.ts';
import { haptic } from './sound.ts';

const STICK_RADIUS = 60; // px of thumb travel for full speed

export interface PadButton {
  label: string;
  hint?: string;
  /** Meter behind the label, 0..1 (cooldown for DASH, charge for the hold button). */
  fill: number;
}

export function Pad({
  color,
  input,
  status,
  hold,
  dash,
  theme,
}: {
  color: string;
  input: (d: unknown) => void;
  /** The strip along the top: name, score, power-up... */
  status: ReactNode;
  hold: PadButton;
  dash: PadButton;
  /** Extra class on the whole pad, e.g. 'ghost'. */
  theme?: string;
}) {
  const state = useRef<PadInput>({ x: 0, y: 0, s: false, d: 0, n: 0 });
  const holdPointer = useRef<number | null>(null);
  const keys = useRef(new Set<string>()); // movement keys held down on a keyboard
  const stick = useRef<{ id: number; ox: number; oy: number } | null>(null);
  const [knob, setKnob] = useState<{ ox: number; oy: number; dx: number; dy: number } | null>(null);
  const [holding, setHolding] = useState(false);
  const send = useRef(input);
  send.current = input;
  const flush = () => send.current({ ...state.current, x: +state.current.x.toFixed(2), y: +state.current.y.toFixed(2) });

  // Send the controller state 20 times a second, plus right away on every button press.
  useEffect(() => {
    const t = setInterval(flush, 50);
    return () => {
      clearInterval(t);
      send.current({ x: 0, y: 0, s: false, d: state.current.d, n: state.current.n });
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const doDash = () => {
    state.current.d++;
    haptic(15);
    flush();
  };
  const setHold = (on: boolean) => {
    if (state.current.s === on) return;
    state.current.s = on;
    if (on) state.current.n++;
    setHolding(on);
    if (!on) haptic(25);
    flush();
  };

  // Phone locked or app switched mid-touch: the finger-up never arrives, so let go of everything.
  useEffect(() => {
    const letGo = () => {
      if (document.visibilityState === 'visible' && document.hasFocus()) return;
      stick.current = null;
      holdPointer.current = null;
      keys.current.clear(); // a key let go while we weren't looking would otherwise stay "held"
      state.current.x = 0;
      state.current.y = 0;
      setKnob(null);
      setHold(false);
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
      if (e.repeat) return;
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

  return (
    <div className={`rt-pad ${theme ?? ''}`} style={{ ['--me' as string]: color }}>
      <div className="rt-pad-status">{status}</div>
      <div className="rt-pad-body">
        <div
          className="rt-stick-zone"
          onPointerDown={(e) => {
            if (stick.current) return;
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
            className="rt-btn hold"
            style={{ ['--fill' as string]: hold.fill }}
            data-on={holding}
            onPointerDown={(e) => {
              e.preventDefault();
              if (holdPointer.current !== null) return;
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
          <button
            className="rt-btn dash"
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
        </div>
      </div>
    </div>
  );
}
