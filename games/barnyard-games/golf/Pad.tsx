// Mini golf on the phone: drag to aim (the TV shows the line), then putt.
//   Motion: hold the phone upright like a putter grip, keep still, swing gently back and through.
//   Touch: pull down on the putter pad and let go (farther = harder).

import { useEffect, useRef, useState } from 'react';
import { motion, useMotionMode } from '../../../client/shared/motion.ts';
import { haptic } from '../../../client/shared/sound.ts';
import { PuttTracker, type PuttReset, type PuttState } from '../../../shared/gestures.ts';
import { Meter } from '../grip.tsx';
import type { Action, GolfInput, GolfPhone, GolferPose } from '../types.ts';

/** Short, kid-sized reasons a swing didn't count. */
const RESET_HINT: Record<PuttReset, string> = {
  tilted: '↩️ Keep it upright!',
  tooGentle: '💪 Swing a bit harder!',
  moved: '✋ Hold still first',
};

/** Big, simple words for each step of a motion putt. */
export const SWING_TEXT: Record<PuttState, string> = {
  notUpright: '📱 Hold phone straight up',
  ready: '✓ READY! Swing back… and through',
  swinging: '🏌️ Swing through!',
};

/**
 * Sends the golfer's pose (and aim, if any) to the TV at most ~15 times a second, with a
 * trailing send so the last value always arrives. `pose.current` is what to send next.
 */
export function useGolfSender(input: (d: unknown) => void, aim?: () => number) {
  const inputRef = useRef(input);
  inputRef.current = input;
  const aimRef = useRef(aim);
  aimRef.current = aim;
  const pose = useRef<GolferPose>({ state: 'touch', arm: 0 });
  const s = useRef({ at: 0, timer: 0 });
  const send = useRef(() => {});
  send.current = () => {
    s.current.at = performance.now();
    const a = aimRef.current?.();
    inputRef.current({ ...(a === undefined ? {} : { aim: a }), state: pose.current.state, arm: pose.current.arm } satisfies Partial<GolfInput>);
  };
  const schedule = useRef(() => {
    const st = s.current;
    clearTimeout(st.timer);
    const wait = 66 - (performance.now() - st.at);
    if (wait <= 0) send.current();
    else st.timer = window.setTimeout(() => send.current(), wait);
  }).current;
  useEffect(() => () => clearTimeout(s.current.timer), []);
  /** Update the pose; sends if it changed enough to see on the TV. */
  const setPose = (state: GolferPose['state'], arm: number) => {
    const p = pose.current;
    if (p.state === state && Math.abs(p.arm - arm) < 2 && !(arm === 0 && p.arm !== 0)) return;
    pose.current = { state, arm };
    schedule();
  };
  return { schedule, setPose };
}

/**
 * Motion putting: runs a PuttTracker on the phone's sensors while `active`. Streams the pose,
 * buzzes when ready, and reports the live power and why a swing didn't count.
 */
export function usePutting(active: boolean, key: unknown, sender: ReturnType<typeof useGolfSender>, onPutt: (power: number) => void) {
  const [stroke, setStroke] = useState<PuttState>('notUpright');
  const strokeRef = useRef(stroke);
  strokeRef.current = stroke;
  const [live, setLive] = useState(0);
  const [hint, setHint] = useState<{ text: string; n: number } | null>(null);
  const puttRef = useRef(onPutt);
  puttRef.current = onPutt;
  useEffect(() => {
    if (!active) return;
    motion.clear();
    const tracker = new PuttTracker();
    let resets = 0;
    let lastLive = 0;
    setStroke('notUpright');
    sender.setPose('notUpright', 0);
    const t = setInterval(() => {
      const power = tracker.feed(motion.samples);
      if (tracker.state !== strokeRef.current) {
        if (tracker.state === 'ready') haptic(12);
        setStroke(tracker.state);
      }
      if (Math.abs(tracker.live - lastLive) > 0.03 || (tracker.live === 0 && lastLive !== 0)) setLive((lastLive = tracker.live));
      if (tracker.resets !== resets) {
        resets = tracker.resets;
        if (tracker.lastReset) setHint({ text: RESET_HINT[tracker.lastReset], n: resets });
      }
      sender.setPose(tracker.state, Math.round(tracker.angle));
      if (power !== null) puttRef.current(power);
    }, 33);
    return () => clearInterval(t);
  }, [active, key]); // eslint-disable-line react-hooks/exhaustive-deps
  // The reason fades after a moment.
  useEffect(() => {
    if (!hint) return;
    const id = setTimeout(() => setHint(null), 1800);
    return () => clearTimeout(id);
  }, [hint]);
  return { stroke, strokeRef, live, hint: hint?.text ?? null };
}

/** The motion-putt panel: big step words, a live power meter and any "that didn't count" reason. */
export function SwingBox({ stroke, live, hint, children }: { stroke: PuttState; live: number; hint: string | null; children?: React.ReactNode }) {
  return (
    <div className={`gf-swing ${stroke}`}>
      <span className="gf-swing-text">{SWING_TEXT[stroke]}</span>
      {stroke !== 'notUpright' && <Meter label="Power" value={live} />}
      <span className={`gf-hint${hint ? ' show' : ''}`} role="status">
        {hint ?? ''}
      </span>
      {children}
    </div>
  );
}

/** Radians of aim per pixel dragged. */
const AIM_PER_PX = 0.006;

export function GolfPad({ view, act, input }: { view: Extract<GolfPhone, { screen: 'golf' }>; act: (a: Action) => void; input: (d: unknown) => void }) {
  const { mode } = useMotionMode();
  const canPutt = view.state === 'still' && !view.between;
  const [aim, setAim] = useState(view.aim);
  const aimRef = useRef(aim);
  aimRef.current = aim;
  // Each time the ball stops, start aimed at the cup again.
  useEffect(() => setAim(view.aim), [view.aimKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tell the TV where we're aiming and how the golfer is swinging (a few times a second at most).
  const sender = useGolfSender(input, () => aimRef.current);
  useEffect(() => {
    if (canPutt) sender.schedule();
  }, [aim, canPutt]); // eslint-disable-line react-hooks/exhaustive-deps

  const putt = (power: number, viaMotion: boolean) => {
    haptic(30);
    act({ type: 'putt', aim: aimRef.current, power, motion: viaMotion });
  };

  // Motion: watch for a putting stroke while it's our turn to putt.
  const { stroke, strokeRef, live, hint } = usePutting(mode === 'motion' && canPutt, view.aimKey, sender, (p) => putt(p, true));
  // Aim strip: drag left/right. (Locked while a stroke is under way.)
  const drag = useRef<{ id: number; x: number; aim: number } | null>(null);
  const aimDown = (e: React.PointerEvent) => {
    if (!canPutt || drag.current) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, aim };
  };
  const aimMove = (e: React.PointerEvent) => {
    if (!drag.current || e.pointerId !== drag.current.id || strokeRef.current === 'swinging') return;
    const a = drag.current.aim + (e.clientX - drag.current.x) * AIM_PER_PX;
    setAim(Math.atan2(Math.sin(a), Math.cos(a))); // keep it within ±180°
  };
  const aimUp = (e: React.PointerEvent) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };
  const d = aim - view.aim;
  const off = Math.round((Math.atan2(Math.sin(d), Math.cos(d)) * 180) / Math.PI);

  // Touch: pull down on the putter pad and let go.
  const pad = useRef<HTMLDivElement>(null);
  const pull = useRef<{ id: number; y: number } | null>(null);
  const [power, setPower] = useState(0);
  // Touch players show a "touch" golfer, pulling the putter back as they drag.
  useEffect(() => {
    if (mode === 'motion' || !canPutt) return;
    sender.setPose('touch', Math.round(power * 70));
  }, [mode, canPutt, power]); // eslint-disable-line react-hooks/exhaustive-deps

  // The putt became impossible mid-drag (ball knocked, hole over): forget the drags.
  useEffect(() => {
    pull.current = null;
    drag.current = null;
    setPower(0);
  }, [canPutt]);
  const padDown = (e: React.PointerEvent) => {
    if (!canPutt || pull.current) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pull.current = { id: e.pointerId, y: e.clientY };
    setPower(0);
  };
  const padMove = (e: React.PointerEvent) => {
    if (!pull.current || e.pointerId !== pull.current.id || !pad.current) return;
    const h = pad.current.getBoundingClientRect().height;
    setPower(Math.max(0, Math.min(1, (e.clientY - pull.current.y) / (h * 0.8))));
  };
  const padUp = (e: React.PointerEvent) => {
    if (!pull.current || e.pointerId !== pull.current.id) return;
    pull.current = null;
    if (power > 0.03 && canPutt) putt(power, false);
    setPower(0);
  };

  const status = view.between
    ? 'Hole done! Next one coming up…'
    : view.state === 'moving'
      ? 'Rolling...'
      : view.state === 'holed'
        ? `In the hole! ${view.strokes} stroke${view.strokes === 1 ? '' : 's'} 🎉`
        : view.state === 'out'
          ? 'Out of strokes on this hole'
          : null;

  return (
    <div className="gf-pad">
      <div className="bg-bowl-head">
        <span>
          Hole <b>{view.hole + 1}</b>/{view.holes} · Par {view.par}
        </span>
        <span>
          Stroke <b>{Math.min(view.maxStrokes, view.strokes + (canPutt ? 1 : 0))}</b>/{view.maxStrokes}
        </span>
      </div>
      {status ? (
        <p className="gf-status">{status}</p>
      ) : (
        <>
          <div className="gf-aim" onPointerDown={aimDown} onPointerMove={aimMove} onPointerUp={aimUp} onPointerCancel={aimUp}>
            <span className="gf-aim-arrow" style={{ transform: `rotate(${off}deg)` }}>
              ⬆
            </span>
            <span className="gf-aim-words">↔️ Drag to aim</span>
            <small>{off === 0 ? 'Aimed at the hole 🎯' : `${Math.abs(off)}° ${off < 0 ? 'left' : 'right'} of the hole`}</small>
            {off !== 0 && (
              <button className="link small" onPointerDown={(e) => e.stopPropagation()} onClick={() => setAim(view.aim)}>
                Aim at the hole
              </button>
            )}
          </div>
          {mode === 'motion' ? (
            <SwingBox stroke={stroke} live={live} hint={hint}>
              <button className="link small" onClick={() => motion.useTouch()}>
                Putt with touch instead
              </button>
            </SwingBox>
          ) : (
            <div className="gf-putter" ref={pad} onPointerDown={padDown} onPointerMove={padMove} onPointerUp={padUp} onPointerCancel={padUp}>
              <div className="gf-power" style={{ height: `${Math.round(power * 100)}%` }} />
              <span>{power > 0 ? `${Math.round(power * 100)}% power, let go!` : '👇 Pull down, then let go'}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
