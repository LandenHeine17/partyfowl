// Keep the phone's screen on during a game. Motion games (Barnyard Games) can go a minute
// without a touch, which is long enough for most phones to lock.
//
// HTTPS pages (the online address) use the Screen Wake Lock API. The plain-http Wi-Fi address
// can't, so there we play a tiny silent looping video, which phones also keep awake for.
// Both need a tap first, so we start on the first touch after joining.

import { useEffect } from 'react';

/** 2 seconds of 16x16 black H.264 with a silent audio track (~1.7 KB). */
const VIDEO = 'data:video/mp4;base64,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';

type Sentinel = { released: boolean; release(): Promise<void>; addEventListener(t: 'release', fn: () => void): void };
type WakeLockApi = { request(type: 'screen'): Promise<Sentinel> };

class StayAwake {
  private wanted = false;
  private sentinel: Sentinel | null = null;
  private asking = false; // a request is on its way (two quick taps mustn't take two locks)
  private video: HTMLVideoElement | null = null;
  private readonly native = typeof window !== 'undefined' && window.isSecureContext && 'wakeLock' in navigator;

  constructor() {
    if (typeof document === 'undefined') return;
    // Any tap is a user gesture we can use to (re)start. Cheap when we already hold the lock.
    document.addEventListener('pointerdown', () => this.kick(), { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.kick();
    });
  }

  set(on: boolean) {
    this.wanted = on;
    if (on) this.kick();
    else this.stop();
  }

  private kick() {
    if (!this.wanted || document.visibilityState !== 'visible') return;
    if (this.native) {
      if ((this.sentinel && !this.sentinel.released) || this.asking) return;
      this.asking = true;
      (navigator as unknown as { wakeLock: WakeLockApi }).wakeLock
        .request('screen')
        .then((s) => {
          this.sentinel = s;
          if (!this.wanted) void s.release();
        })
        .catch(() => this.playVideo()) // not allowed yet (no gesture) or blocked: try the video
        .finally(() => {
          this.asking = false;
        });
      return;
    }
    this.playVideo();
  }

  private playVideo() {
    if (!this.video) {
      const v = document.createElement('video');
      v.setAttribute('playsinline', '');
      v.setAttribute('muted', '');
      v.muted = true;
      v.loop = true;
      v.src = VIDEO;
      // Browsers only keep the screen on for a video that's actually on screen, so it's a real
      // size, just nearly invisible (and the controls sit on top of it).
      Object.assign(v.style, { position: 'fixed', width: '64px', height: '64px', opacity: '0.02', pointerEvents: 'none', left: '0', bottom: '0' });
      document.body.appendChild(v);
      this.video = v;
    }
    if (this.video.paused) this.video.play().catch(() => {}); // fine: the next tap tries again
  }

  private stop() {
    void this.sentinel?.release().catch(() => {});
    this.sentinel = null;
    this.video?.pause();
  }
}

const stayAwake = new StayAwake();

/** Keep the screen on while `active`. */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    stayAwake.set(active);
    return () => stayAwake.set(false);
  }, [active]);
}
