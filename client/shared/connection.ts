import { useEffect, useRef, useState, useCallback } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { Ack, Command } from '../../shared/protocol.ts';

const TOKEN_KEY = 'partyfowl.token';

function storage(key: string, value?: string | null): string | null {
  try {
    if (value === undefined) return localStorage.getItem(key);
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* private mode etc. */
  }
  return null;
}

export const savedName = {
  get: () => storage('partyfowl.name') ?? '',
  set: (v: string) => storage('partyfowl.name', v),
};

/** Server clock offset so countdowns match the TV even if phone clocks drift. */
let offset = 0;
export const serverNow = () => Date.now() + offset;

export function useConnection<P extends { now: number }>(role: 'host' | 'player') {
  const [payload, setPayload] = useState<P | null>(null);
  const [connected, setConnected] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const liveListeners = useRef(new Set<(data: unknown) => void>());

  useEffect(() => {
    const token = role === 'player' ? storage(TOKEN_KEY) : null;
    const socket = io({
      auth: { role, token },
      transports: ['websocket', 'polling'],
      reconnectionDelay: 300,
      reconnectionDelayMax: 2000,
    });
    socketRef.current = socket;

    // Phones freeze the page when locked or backgrounded. The moment it's back,
    // reconnect right away instead of waiting for the retry backoff.
    const wake = () => {
      if (document.visibilityState === 'visible' && !socket.connected) socket.connect();
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    window.addEventListener('pageshow', wake);
    window.addEventListener('online', wake);
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('state', (p: P) => {
      offset = p.now - Date.now();
      setPayload(p);
    });
    // Real-time packets skip React state: 20 a second would re-render the whole app.
    socket.on('live', (data: unknown) => {
      for (const fn of liveListeners.current) fn(data);
    });
    const forget = (msg: string) => () => {
      storage(TOKEN_KEY, null);
      socket.auth = { role };
      setNotice(msg);
    };
    socket.on('kicked', forget('You were removed from the game.'));
    socket.on('left', forget('You left the game.'));
    socket.on('refused', (msg: string) => {
      setNotice(String(msg));
      setPayload(null); // show the notice, not a frozen old screen
      socket.io.opts.reconnection = false; // asking again won't change the answer
    });
    return () => {
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
      window.removeEventListener('pageshow', wake);
      window.removeEventListener('online', wake);
      socket.disconnect();
    };
  }, [role]);

  const join = useCallback(
    (name: string, color: string, code?: string) =>
      new Promise<Ack<{ token: string }>>((resolve) => {
        const socket = socketRef.current;
        if (!socket) return resolve({ ok: false, error: 'Not connected' });
        socket.timeout(5000).emit('join', { name, color, code }, (err: unknown, res: Ack<{ token: string }>) => {
          if (err) return resolve({ ok: false, error: 'Server did not answer. Try again!' });
          if (res.ok) {
            storage(TOKEN_KEY, res.token);
            socket.auth = { role, token: res.token }; // so reconnects resume this seat
            setNotice(null);
          }
          resolve(res);
        });
      }),
    [role],
  );

  const command = useCallback(
    (cmd: Command) =>
      new Promise<Ack>((resolve) => {
        socketRef.current?.timeout(5000).emit('cmd', cmd, (err: unknown, res: Ack) =>
          resolve(err ? { ok: false, error: 'No answer from server' } : res),
        );
      }),
    [],
  );

  /** Lobby feedback, saved on the laptop in data/feedback.jsonl. */
  const feedback = useCallback(
    (text: string) =>
      new Promise<Ack>((resolve) => {
        socketRef.current?.timeout(5000).emit('feedback', { text }, (err: unknown, res: Ack) =>
          resolve(err ? { ok: false, error: 'No answer from server. Try again!' } : res),
        );
      }),
    [],
  );

  const send = useCallback((action: unknown) => socketRef.current?.emit('action', action), []);
  const leave = useCallback(() => socketRef.current?.emit('leave'), []);
  /** Real-time games: send controller state (does not trigger a state push). */
  const input = useCallback((data: unknown) => socketRef.current?.volatile.emit('input', data), []);
  /** Real-time games: listen for ctx.stream() packets. Returns the unsubscribe function. */
  const onLive = useCallback((fn: (data: any) => void) => {
    liveListeners.current.add(fn);
    return () => void liveListeners.current.delete(fn);
  }, []);

  return { payload, connected, notice, join, command, send, leave, input, onLive, feedback };
}
