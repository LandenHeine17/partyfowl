// Phone motion sensors for games you play by swinging the phone (Barnyard Games).
//
// Phones only share motion data with HTTPS pages, and iPhones also need a tap on a button
// before they'll ask permission. Everything else (laptops, the plain-http Wi-Fi address,
// "Don't allow") falls back to touch controls, so the game always works.
//
// One shared recorder for the whole page, so permission is asked once, not once per event.

import { useSyncExternalStore } from 'react';
import type { Sample } from '../../shared/gestures.ts';

export type MotionMode =
  /** Still finding out (sensors start, or we're waiting for a tap on iPhone). */
  | 'checking'
  /** iPhone: needs a tap on "Enable motion" first. */
  | 'ask'
  /** Sensors are working. */
  | 'motion'
  /** No sensors here (or not allowed): use touch controls. */
  | 'touch';

/** Why we're on touch controls, to show a helpful hint. */
export type TouchReason = 'insecure' | 'unsupported' | 'denied' | 'silent' | null;

const KEEP_MS = 5000; // long enough for a grip, a pause, and a whole swing

type PermissionApi = { requestPermission?: () => Promise<'granted' | 'denied'> };

class MotionRecorder {
  mode: MotionMode = 'checking';
  reason: TouchReason = null;
  /** Recent samples, oldest first (the last few seconds). */
  samples: Sample[] = [];
  /** Left/right lean in degrees (from deviceorientation gamma): negative = left side down. */
  lean = 0;
  /** Forward/back tilt in degrees (deviceorientation beta). */
  pitch = 0;
  private listeners = new Set<() => void>();
  private started = false;
  /** Bumped whenever mode changes, for React. */
  version = 0;

  constructor() {
    if (typeof window === 'undefined') return;
    if (!window.isSecureContext) this.set('touch', 'insecure');
    else if (!('DeviceMotionEvent' in window)) this.set('touch', 'unsupported');
    else if (typeof (DeviceMotionEvent as unknown as PermissionApi).requestPermission === 'function') this.set('ask');
    else this.start();
  }

  /** iPhone: call from a tap. */
  async enable() {
    try {
      const m = await (DeviceMotionEvent as unknown as PermissionApi).requestPermission?.();
      const o = await (window.DeviceOrientationEvent as unknown as PermissionApi | undefined)?.requestPermission?.().catch(() => 'denied');
      if (m !== 'granted') return this.set('touch', 'denied');
      void o;
      this.start();
    } catch {
      this.set('touch', 'denied');
    }
  }

  /** Give up on motion for this page (the player chose touch). */
  useTouch() {
    this.set('touch', null);
  }

  /** Forget samples (e.g. at the start of a throw, so an earlier wave isn't counted). */
  clear() {
    this.samples = [];
  }

  private start() {
    if (this.started) return;
    this.started = true;
    this.set('checking');
    let real = 0;
    window.addEventListener('devicemotion', (e) => {
      const a = e.acceleration;
      const ag = e.accelerationIncludingGravity;
      const r = e.rotationRate;
      // Laptops fire this event with empty readings. Only real numbers count.
      if (!r || r.alpha === null || r.beta === null || r.gamma === null) return;
      real++;
      if (this.mode !== 'motion' && real > 5 && this.mode !== 'touch') this.set('motion');
      const t = performance.now();
      this.samples.push({
        t,
        ax: a?.x ?? 0,
        ay: a?.y ?? 0,
        az: a?.z ?? 0,
        // W3C: beta is around x, gamma around y, alpha around z.
        rx: r.beta ?? 0,
        ry: r.gamma ?? 0,
        rz: r.alpha ?? 0,
        // Gravity (which way is up) = with gravity minus without, when the phone gives both.
        ...(ag && a && ag.x !== null && a.x !== null
          ? { gx: (ag.x ?? 0) - (a.x ?? 0), gy: (ag.y ?? 0) - (a.y ?? 0), gz: (ag.z ?? 0) - (a.z ?? 0) }
          : {}),
      });
      while (this.samples.length && this.samples[0].t < t - KEEP_MS) this.samples.shift();
    });
    window.addEventListener('deviceorientation', (e) => {
      if (e.gamma !== null) this.lean = e.gamma;
      if (e.beta !== null) this.pitch = e.beta;
    });
    // No real readings after a moment: this device doesn't have the sensors.
    setTimeout(() => {
      if (this.mode === 'checking') this.set('touch', 'silent');
    }, 1500);
  }

  private set(mode: MotionMode, reason: TouchReason = null) {
    this.mode = mode;
    this.reason = reason;
    this.version++;
    for (const l of this.listeners) l();
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
}

export const motion = new MotionRecorder();

/** The current motion mode, re-rendering when it changes. */
export function useMotionMode(): { mode: MotionMode; reason: TouchReason } {
  useSyncExternalStore(motion.subscribe, () => motion.version);
  return { mode: motion.mode, reason: motion.reason };
}
