// Fox in the Coop on the phone. During play the phone is a joystick controller with the
// ship drawn behind it: your chicken in the middle, only what it can see, fog everywhere else.
// The live packet (CoopLive, ~15 a second) stays in refs and is drawn every animation frame;
// the buttons and status strip are refreshed about 5 times a second.
//
// Your own chicken is predicted locally with the server's own movement code (sim.ts moveHen)
// and eased back toward where the server says it is; everyone else is drawn a little in the
// past, blended between packets.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { OnLive, PlayerProps } from '../client.ts';
import { ChoiceList, EndScreen, useInputBuzz, WaitScreen } from '../../client/shared/phone.tsx';
import { Pad, type PadButton } from '../../client/shared/pad.tsx';
import { haptic } from '../../client/shared/sound.ts';
import { serverNow } from '../../client/shared/connection.ts';
import { Chicken } from '../../client/shared/ui.tsx';
import { mix, RENDER_DELAY_MS, SnapBuffer } from '../../client/shared/arena.ts';
import { parsePad, type PadInput } from '../../shared/pad.ts';
import type { PublicPlayer } from '../../shared/protocol.ts';
import { buildGrid, PRACTICE_MAP, SPACE_COOP, type CoopMap, type Grid } from './map.ts';
import { COOP, type SabotageKind } from './rules.ts';
import { createWorld, doTask, henById, liveFor, moveHen, step, type World } from './sim.ts';
import { drawHen, drawRegion, drawScene, mapArt, shutSet, targetOf, type HenArt } from './draw.ts';
import { Pattern, TaskGame } from './tasks.tsx';
import type { Action, CoopLive, CoopView, HowtoView, Open, PlayerView } from './types.ts';

const GRID = buildGrid(SPACE_COOP);
const PRACTICE_GRID = buildGrid(PRACTICE_MAP);
const NO_PAD: PadInput = { x: 0, y: 0, s: false, d: 0, n: 0 };

export function FoxCoopPlayer({ view, me, send, input, onLive, game }: PlayerProps<PlayerView>) {
  const act = (a: Action) => send(a);
  useInputBuzz(view.screen === 'vote' ? view.key : view.screen, view.screen === 'vote' && !view.voted && view.canVote);

  switch (view.screen) {
    case 'role':
      return (
        <div className={`fc-role ${view.fox ? 'fox' : 'crew'}`}>
          <p className="muted">Keep your screen hidden!</p>
          <div className="fc-role-icon">{view.fox ? '🦊' : '🐔'}</div>
          <h1>{view.fox ? 'You are a FOX' : 'You are CREW'}</h1>
          {view.partners.length > 0 && <p>Your fox partner: {view.partners.join(', ')}</p>}
          <p className="muted">{view.fox ? 'Blend in. Snatch chickens when nobody is looking.' : 'Do your tasks. Watch your back.'}</p>
        </div>
      );
    case 'coop-howto':
      return <Howto view={view} me={me} onReady={() => act({ type: 'ready' })} />;
    case 'coop':
      return <CoopPlay view={view} me={me} act={act} input={input} onLive={onLive} />;
    case 'meeting':
      return (
        <div className="center fc-meeting">
          <div className="fc-siren">🚨</div>
          <h2>MEETING!</h2>
          <p className="fc-meeting-why">
            {view.reason === 'feathers' && view.victim ? (
              <>
                <b>{view.caller}</b> found <b>{view.victim}</b>'s feathers in the <b>{view.room}</b>.
              </>
            ) : (
              <>
                <b>{view.caller}</b> hit the big red button.
              </>
            )}
          </p>
          <p className="fc-talk">{view.alive ? 'Talk it out! Who was where? Who is the fox?' : "You're a ghost 👻: no talking, no hints!"}</p>
        </div>
      );
    case 'vote':
      if (!view.canVote) return <WaitScreen color={me.color} title="Voting..." subtitle="Ghosts don't vote 👻" />;
      return (
        <ChoiceList
          deadline={game.deadline}
          options={[...view.options.map((o) => ({ id: o.id, label: o.name, color: o.color })), { id: 'skip', label: 'Skip (nobody)' }]}
          choice={view.voted}
          onChoose={(id) => !view.voted && act({ type: 'vote', target: id })}
          doneNote="Vote locked in!"
        >
          <p className="phone-prompt">Who goes out the hatch?</p>
          <p className="muted">{view.hint}</p>
        </ChoiceList>
      );
    case 'over':
      return (
        <div className={`center fc-over ${view.winner}`}>
          <h1>{view.won ? 'You won! 🎉' : 'You lost!'}</h1>
          <p className="fc-over-why">
            {view.winner === 'crew' ? '🐔 The crew win.' : '🦊 The foxes win.'} {view.why}
          </p>
          <p className="muted">The fox{view.foxes.length > 1 ? 'es were' : ' was'}:</p>
          <div className="fc-over-foxes">
            {view.foxes.map((f) => (
              <div key={f.id} className="fc-over-fox">
                <Chicken color={f.color} size={64} />
                <b style={{ color: f.color }}>{f.name} 🦊</b>
              </div>
            ))}
          </div>
        </div>
      );
    case 'wait':
      return <WaitScreen color={me.color} title={view.title} subtitle={view.subtitle} />;
    case 'end':
      return <EndScreen color={me.color} rank={view.rank} score={view.score} players={view.players} />;
  }
}

// ------------------------------------------------------------------ shared bits

/** Call fn every animation frame (dt in seconds), stopped while the page is hidden. */
function useFrameLoop(fn: (dt: number, t: number) => void) {
  const f = useRef(fn);
  f.current = fn;
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      try {
        f.current(dt, now / 1000);
      } catch (err) {
        console.error('[fox-coop] frame failed:', err);
      }
      raf = requestAnimationFrame(loop);
    };
    const start = () => {
      if (raf || document.visibilityState !== 'visible') return;
      last = performance.now();
      raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };
    const vis = () => (document.visibilityState === 'visible' ? start() : stop());
    start();
    document.addEventListener('visibilitychange', vis);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);
}

/** What the buttons and status strip need: refreshed ~5 times a second from the live data. */
interface Hud {
  alive: boolean;
  u: CoopLive['u'];
  k: CoopLive['k'];
  sb: CoopLive['sb'];
  op: Open | null;
  ht: CoopLive['ht'];
  vent: boolean;
  sh: number[];
  /** Seconds left on the sabotage. */
  secs: number | null;
}

const NO_USE: CoopLive['u'] = { c: 'none', r: false, l: 'USE', w: null };

function hudFrom(L: Omit<CoopLive, 's' | 't' | 'e'> | null, alive: boolean, endsAt: number | null): Hud {
  return {
    alive: L ? L.alive : alive,
    u: L?.u ?? NO_USE,
    k: L?.k ?? null,
    sb: L?.sb ?? null,
    op: L?.op ?? null,
    ht: L?.ht ?? null,
    vent: !!L?.v,
    sh: L?.sh ?? [],
    secs: endsAt === null ? null : Math.max(0, Math.ceil((endsAt - serverNow()) / 1000)),
  };
}

function useHud(read: () => Hud) {
  const r = useRef(read);
  r.current = read;
  const [hud, setHud] = useState<Hud>(() => read());
  const sig = useRef('');
  useEffect(() => {
    const t = setInterval(() => {
      const h = r.current();
      const s = JSON.stringify(h);
      if (s === sig.current) return;
      sig.current = s;
      setHud(h);
    }, 200);
    return () => clearInterval(t);
  }, []);
  return hud;
}

function buttonLabels(hud: Hud, fox: boolean, crew: { name: string }[]) {
  const u = hud.u;
  const hold: PadButton = {
    label: u.l,
    hint: !u.r ? (u.w ?? (u.c === 'none' ? 'nothing here' : undefined)) : u.c === 'hold' ? 'keep holding!' : hud.vent ? 'stick = hop' : undefined,
    fill: 1,
    disabled: !u.r,
    tone: u.c === 'report' || u.c === 'button' ? 'fc-tone-red' : u.c === 'hold' ? 'fc-tone-hot' : u.c === 'none' ? undefined : 'fc-tone-go',
  };
  const k = hud.k;
  const dash: PadButton =
    fox && hud.alive && k
      ? {
          label: 'SNATCH',
          hint: k.f < 1 ? `${Math.ceil(((1 - k.f) * COOP.snatchCooldownMs) / 1000)}s` : k.t >= 0 ? (crew[k.t]?.name ?? 'snatch!') : 'get closer',
          fill: k.f,
          disabled: k.f < 1 || k.t < 0,
          tone: 'fc-tone-snatch',
        }
      : { label: 'MAP', fill: 1, tone: 'fc-tone-map' };
  return { hold, dash };
}

/** The strip along the top: who you are. Tap it to hide (someone looking over your shoulder). */
function Strip({ hidden, toggle, children }: { hidden: boolean; toggle: () => void; children: ReactNode }) {
  return (
    <div className="fc-strip" onClick={toggle}>
      {hidden ? <span className="muted">👁 Tap to show</span> : children}
    </div>
  );
}

function SabotageChip({ sb, onOpen }: { sb: CoopLive['sb']; onOpen: () => void }) {
  const fill = sb ? Math.max(sb.crisis, sb.doors) : 0;
  return (
    <button
      className={`fc-chip ${fill >= 1 ? 'ready' : ''}`}
      style={{ ['--fill' as string]: fill }}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
    >
      🛠 SABOTAGE
    </button>
  );
}

const secsLeft = (fill: number, spanMs: number) => Math.ceil(((1 - fill) * spanMs) / 1000);

/** The fox's sabotage menu: lights out, overheat, or slam a room's doors (tap it on the map). */
function SabotageSheet({ sb, shut, onPick, onClose }: { sb: CoopLive['sb']; shut: readonly number[]; onPick: (kind: SabotageKind, room?: number) => void; onClose: () => void }) {
  const crisis = sb?.crisis ?? 0;
  const doors = sb?.doors ?? 0;
  const crisisNote = crisis >= 1 ? 'ready' : crisis === 0 && sb ? 'one is on now' : `ready in ${secsLeft(crisis, COOP.sabotageCooldownMs)}s`;
  return (
    <div className="fc-overlay" onClick={onClose}>
      <div className="fc-sheet fc-sab" onClick={(e) => e.stopPropagation()}>
        <div className="fc-head">
          <b>🛠 Sabotage</b>
          <button className="btn small" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="fc-sab-body">
          <div className="fc-sab-crisis">
            <button className="fc-sab-btn" disabled={crisis < 1} onClick={() => onPick('lights')}>
              💡 Lights out
              <small>Crew can barely see. {crisisNote}</small>
            </button>
            <button className="fc-sab-btn hot" disabled={crisis < 1} onClick={() => onPick('overheat')}>
              🔥 Overheat
              <small>Two must fix it in {COOP.overheatMs / 1000}s or foxes win. {crisisNote}</small>
            </button>
          </div>
          <div className="fc-sab-doors">
            <p className="muted small">🚪 Slam a room's doors for {COOP.doorsMs / 1000}s{doors < 1 ? ` · ready in ${secsLeft(doors, COOP.doorsCooldownMs)}s` : ': tap a room'}</p>
            <ShipMini map={SPACE_COOP} grid={GRID}>
              {SPACE_COOP.rooms.map((r) => (
                <button
                  key={r.id}
                  className={`fc-mini-room ${shut.includes(r.id) ? 'shut' : ''}`}
                  style={rectStyle(SPACE_COOP, r.rect)}
                  disabled={!r.lockable || doors < 1 || shut.includes(r.id)}
                  onClick={() => onPick('doors', r.id)}
                >
                  {r.lockable ? r.name : `${r.name} (can't lock)`}
                </button>
              ))}
            </ShipMini>
          </div>
        </div>
      </div>
    </div>
  );
}

const rectStyle = (map: CoopMap, r: { x: number; y: number; w: number; h: number }) => ({
  left: `${(r.x / map.w) * 100}%`,
  top: `${(r.y / map.h) * 100}%`,
  width: `${(r.w / map.w) * 100}%`,
  height: `${(r.h / map.h) * 100}%`,
});

/** The whole ship, small, with HTML on top positioned in map percentages. `draw` adds markers each frame. */
function ShipMini({ map, grid, draw, children }: { map: CoopMap; grid: Grid; draw?: (ctx: CanvasRenderingContext2D, t: number) => void; children?: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useFrameLoop((_, t) => {
    const c = canvas.current;
    if (!c) return;
    const r = drawRegion(c, mapArt(map, grid), map, { x: 0, y: 0, w: map.w, h: map.h });
    if (r && draw) draw(r.ctx, t);
  });
  return (
    <div className="fc-mini" style={{ aspectRatio: `${map.w} / ${map.h}` }}>
      <canvas ref={canvas} />
      {children}
    </div>
  );
}

/** Full ship map (crew and ghosts): your task stations and where you are. */
function MapOverlay({ view, where, onClose }: { view: CoopView; where: () => { x: number; y: number }; onClose: () => void }) {
  const todo = view.tasks.filter((t) => !t.done);
  const stations = SPACE_COOP.stations;
  const sab = view.sabotage;
  return (
    <div className="fc-overlay" onClick={onClose}>
      <div className="fc-sheet fc-mapsheet" onClick={(e) => e.stopPropagation()}>
        <div className="fc-head">
          <b>🗺 The Space Coop</b>
          <button className="btn small" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="fc-mapsheet-body">
          <ShipMini
            map={SPACE_COOP}
            grid={GRID}
            draw={(ctx, t) => {
              const pulse = 0.7 + Math.sin(t * 6) * 0.3;
              for (const task of todo) {
                const s = stations.find((x) => x.id === task.station);
                if (!s) continue;
                ctx.beginPath();
                ctx.arc(s.x, s.y, 0.9 * pulse + 0.3, 0, Math.PI * 2);
                ctx.strokeStyle = '#ffd60a';
                ctx.lineWidth = 0.3;
                ctx.stroke();
              }
              if (sab)
                for (const s of stations)
                  if ((sab.kind === 'lights' && s.kind === 'fuse') || (sab.kind === 'overheat' && s.kind === 'heat')) {
                    ctx.beginPath();
                    ctx.arc(s.x, s.y, 1.2 * pulse + 0.3, 0, Math.PI * 2);
                    ctx.strokeStyle = '#ff4d4d';
                    ctx.lineWidth = 0.35;
                    ctx.stroke();
                  }
              const p = where();
              drawHen(ctx, { x: p.x, y: p.y, face: 0, color: view.crew[view.me]?.color ?? '#fff', ghost: !view.alive }, t);
              ctx.beginPath();
              ctx.arc(p.x, p.y, 1.1, 0, Math.PI * 2);
              ctx.strokeStyle = '#fff';
              ctx.lineWidth = 0.18;
              ctx.stroke();
            }}
          />
          <ul className="fc-tasks">
            {view.tasks.map((t) => (
              <li key={t.id} className={t.done ? 'done' : ''}>
                <span>
                  {t.done ? '✅' : '🟡'} {t.name}
                </span>
                <small>{t.room}</small>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

/** The cameras: a 2x2 grid of hallway feeds. */
function CamsOverlay({ live, crew, onClose }: { live: { current: CoopLive | null }; crew: { color: string; name: string }[]; onClose: () => void }) {
  const refs = useRef<(HTMLCanvasElement | null)[]>([]);
  useFrameLoop((_, t) => {
    const feed = live.current?.cam ?? null;
    SPACE_COOP.cams.forEach((cam, i) => {
      const c = refs.current[i];
      if (!c) return;
      const r = { x: cam.rect.x - 1, y: cam.rect.y - 1.5, w: cam.rect.w + 2, h: cam.rect.h + 3 };
      const d = drawRegion(c, mapArt(SPACE_COOP, GRID), SPACE_COOP, r);
      if (!d) return;
      for (const [idx, x, y] of feed?.[i] ?? []) drawHen(d.ctx, { x, y, face: 0, color: crew[idx]?.color ?? '#fff', name: crew[idx]?.name }, t);
      // Scan lines.
      d.ctx.fillStyle = 'rgba(120, 255, 160, 0.06)';
      for (let yy = r.y; yy < r.y + r.h; yy += 0.5) d.ctx.fillRect(r.x, yy, r.w, 0.2);
    });
  });
  return (
    <div className="fc-overlay">
      <div className="fc-sheet fc-cams">
        <div className="fc-head">
          <b>📹 Cameras</b>
          <button className="btn small" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="fc-cams-grid">
          {SPACE_COOP.cams.map((cam, i) => (
            <div key={cam.id} className="fc-cam">
              <canvas ref={(el) => void (refs.current[i] = el)} />
              <span>
                <i className="fc-rec" /> {cam.name}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function FuseOverlay({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  return (
    <div className="fc-overlay">
      <div className="fc-sheet">
        <div className="fc-task">
          <div className="fc-head">
            <b>⚡ Fuse box: get the lights back on</b>
            <button className="btn small" onClick={onClose}>
              Close
            </button>
          </div>
          <Pattern done={onDone} />
        </div>
      </div>
    </div>
  );
}

function DeathOverlay({ onClose }: { onClose: () => void }) {
  return (
    <div className="fc-overlay fc-death" onClick={onClose}>
      <div className="fc-death-feathers" aria-hidden>
        🪶🪶🪶
      </div>
      <h1>SNATCHED!</h1>
      <p>You're a ghost now. Keep doing tasks — no talking!</p>
      <button className="btn big" onClick={onClose}>
        OK 👻
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ play

const roomOf = (kind: 'fuse' | 'heat', heat?: 'a' | 'b') => {
  const s = SPACE_COOP.stations.find((x) => x.kind === kind && (!heat || x.heat === heat));
  return s ? (SPACE_COOP.rooms[s.room]?.name ?? 'hallway') : '?';
};

function CoopPlay({ view, me, act, input, onLive }: { view: CoopView; me: PublicPlayer; act: (a: Action) => void; input: (d: unknown) => void; onLive: OnLive }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pad = useRef<PadInput>(NO_PAD);
  const live = useRef<CoopLive | null>(null);
  const snaps = useRef(new SnapBuffer<CoopLive>());
  const pred = useRef({ x: 0, y: 0, face: 0, ready: false });
  const faces = useRef(new Map<number, { x: number; y: number; face: number }>());
  const seen = useRef(new Set<number>());
  const died = useRef(!view.alive);
  const viewRef = useRef(view);
  viewRef.current = view;

  const [death, setDeath] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [finished, markFinished] = useFinished();
  const [fuseDone, setFuseDone] = useState(false);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const die = () => {
    if (died.current) return;
    died.current = true;
    haptic([300, 100, 300]);
    setDeath(true);
    setSheet(false);
  };
  const dieRef = useRef(die);
  dieRef.current = die;

  // A new play session (after a meeting, everyone's back at the Bridge): start over.
  useEffect(() => {
    live.current = null;
    snaps.current = new SnapBuffer<CoopLive>();
    pred.current.ready = false;
    faces.current.clear();
    markFinished(null);
  }, [view.key]);

  useEffect(() => {
    if (!view.alive) dieRef.current();
  }, [view.alive]);

  useEffect(
    () => () => {
      if (bannerTimer.current) clearTimeout(bannerTimer.current);
    },
    [],
  );

  useEffect(
    () =>
      onLive((d: CoopLive) => {
        if (!d || typeof d.x !== 'number' || d.s !== viewRef.current.key) return;
        const prev = live.current;
        live.current = d;
        snaps.current.push(d);
        const p = pred.current;
        if (!p.ready) {
          p.x = d.x;
          p.y = d.y;
          p.ready = true;
        }
        for (const e of d.e ?? []) {
          if (seen.current.has(e.i)) continue;
          seen.current.add(e.i);
          if (e.k === 'died') dieRef.current();
          else if (e.k === 'snatched') {
            haptic(120);
            setBanner(`You snatched ${e.name ?? 'a chicken'}. Get away!`);
            if (bannerTimer.current) clearTimeout(bannerTimer.current);
            bannerTimer.current = setTimeout(() => setBanner(null), 3500);
          }
        }
        if (prev?.alive && !d.alive) dieRef.current();
      }),
    [onLive],
  );

  useFrameLoop((dt, t) => {
    const c = canvas.current;
    const L = live.current;
    const v = viewRef.current;
    if (!c || !L) return;
    const p = pred.current;
    const ghost = !L.alive;
    const shut = shutSet(L.sh);
    const mx = pad.current.x;
    const my = pad.current.y;
    const moving = Math.hypot(mx, my) > 0.05;
    if (L.v) {
      p.x = L.x;
      p.y = L.y;
    } else {
      moveHen(GRID, shut, p, mx, my, dt, ghost);
      if (moving) p.face = Math.atan2(my, mx);
      // Ease toward the server. While walking, allow a little lead (the server is behind us).
      const ex = L.x - p.x;
      const ey = L.y - p.y;
      const err = Math.hypot(ex, ey);
      if (err > 2.5) {
        p.x = L.x;
        p.y = L.y;
      } else {
        const slack = moving ? 0.6 : 0;
        if (err > slack) {
          const s = ((err - slack) / err) * (1 - Math.exp(-dt * (moving ? 4 : 9)));
          p.x += ex * s;
          p.y += ey * s;
        }
      }
    }

    // Everyone else, drawn a little in the past.
    const around = snaps.current.around(performance.now() - RENDER_DELAY_MS);
    const others: HenArt[] = [];
    if (around) {
      for (const o of around.b.o) {
        const [i, bx, by, g] = o;
        const a = around.a?.o.find((x) => x[0] === i);
        const x = a ? mix(a[1], bx, around.k) : bx;
        const y = a ? mix(a[2], by, around.k) : by;
        const f = faces.current.get(i);
        let face = f?.face ?? Math.PI / 2;
        if (f && Math.hypot(x - f.x, y - f.y) > 0.01) face = Math.atan2(y - f.y, x - f.x);
        faces.current.set(i, { x, y, face });
        const who = v.crew[i];
        others.push({ x, y, face, color: who?.color ?? '#fff', name: who?.name, ghost: g === 1 });
      }
    }
    const todo = v.tasks.filter((x) => !x.done).map((x) => x.station);
    drawScene(c, {
      map: SPACE_COOP,
      grid: GRID,
      art: mapArt(SPACE_COOP, GRID),
      me: { x: p.x, y: p.y, face: p.face, color: me.color, ghost },
      vent: !!L.v,
      ventLinks: L.vl,
      alive: L.alive,
      others,
      feathers: L.f.map(([i, x, y]) => ({ x, y, color: v.crew[i]?.color ?? '#fff' })),
      shut: L.sh,
      vr: L.vr,
      glow: L.u.c !== 'none' ? targetOf(SPACE_COOP, L.u.c, p.x, p.y, { taskStations: todo, feathers: L.f }) : null,
      tasks: SPACE_COOP.stations.filter((s) => todo.includes(s.id)),
      t,
    });
  });

  const hud = useHud(() => hudFrom(live.current, viewRef.current.alive, viewRef.current.sabotage?.endsAt ?? null));
  const op = hud.op;
  useEffect(() => {
    if (op?.kind !== 'fuse') setFuseDone(false);
    if (op?.kind !== 'task') markFinished(null);
  }, [op?.kind]);

  const fox = view.fox;
  const task = !death && op?.kind === 'task' && op.id !== finished ? view.tasks.find((x) => x.id === op.id && !x.done) : undefined;
  const fuse = !death && op?.kind === 'fuse' && !fuseDone;
  const cams = !death && op?.kind === 'cams';
  const canSabotage = fox && hud.alive;
  const overlayOpen = death || !!task || fuse || cams || showMap || (sheet && canSabotage);
  const { hold, dash } = buttonLabels(hud, fox, view.crew);
  const done = view.tasks.filter((x) => x.done).length;

  const status = (
    <Strip hidden={hidden} toggle={() => setHidden((h) => !h)}>
      {fox ? (
        <>
          <b>{hud.alive ? '🦊 FOX' : '👻 FOX (ghost)'}</b>
          <span>{view.partners.length ? `partner: ${view.partners.join(', ')}` : 'solo fox'}</span>
          <span className="muted">fake tasks {done}/{view.tasks.length}</span>
          {canSabotage && <SabotageChip sb={hud.sb} onOpen={() => setSheet(true)} />}
        </>
      ) : (
        <>
          <b>{hud.alive ? '🐔 CREW' : '👻 GHOST'}</b>
          <span>
            tasks {done}/{view.tasks.length}
          </span>
          {!hud.alive && <span className="muted">no talking!</span>}
        </>
      )}
    </Strip>
  );

  const s = view.sabotage;
  const crewSide = !fox;
  return (
    <>
      <Pad
        color={me.color}
        input={(d) => {
          pad.current = d as PadInput;
          input(d);
        }}
        status={status}
        theme={`fc-pad ${hud.alive ? '' : 'ghost'}`}
        landscape="require"
        background={<canvas ref={canvas} />}
        hold={hold}
        dash={dash}
        paused={overlayOpen}
        onPress={(b) => {
          if (b === 'dash' && !(fox && hud.alive)) setShowMap(true);
        }}
      />
      {(s || banner || hud.vent) && !overlayOpen && (
        <div className="fc-banners">
          {s && (
            <div className={`fc-alarm-banner ${s.kind}`}>
              {s.kind === 'lights' ? (
                crewSide ? (
                  <>
                    💡 LIGHTS OUT! Fix the fuse box in the {roomOf('fuse')} · <b>{hud.secs}s</b>
                  </>
                ) : (
                  <>
                    💡 Lights out: the crew can barely see · <b>{hud.secs}s</b>
                  </>
                )
              ) : (
                <>
                  🔥 OVERHEAT! {crewSide ? `Two chickens must HOLD the stations in the ${roomOf('heat', 'a')} and the ${roomOf('heat', 'b')} at once` : 'If nobody fixes it, the foxes win'} ·{' '}
                  <b>{hud.secs}s</b>
                  {hud.ht && (
                    <small>
                      {hud.ht[0] ? '✅' : '⬜'} {roomOf('heat', 'a')} {hud.ht[1] ? '✅' : '⬜'} {roomOf('heat', 'b')}
                    </small>
                  )}
                </>
              )}
            </div>
          )}
          {banner && <div className="fc-fox-banner">🦊 {banner}</div>}
          {hud.vent && <div className="fc-hint-banner">In the vent: push the stick toward an arrow to hop. USE to climb out.</div>}
        </div>
      )}
      {task && (
        <div className="fc-overlay">
          <div className="fc-sheet">
            <TaskGame
              key={task.id}
              kind={task.kind}
              name={`${task.name} · ${task.room}`}
              done={() => {
                haptic([20, 40, 20]);
                markFinished(task.id);
                act({ type: 'task', id: task.id });
              }}
              close={() => {
                markFinished(task.id);
                act({ type: 'closeTask' });
              }}
            />
          </div>
        </div>
      )}
      {fuse && (
        <FuseOverlay
          onDone={() => {
            setFuseDone(true);
            act({ type: 'fixLights' });
          }}
          onClose={() => {
            setFuseDone(true);
            act({ type: 'closeTask' });
          }}
        />
      )}
      {cams && <CamsOverlay live={live} crew={view.crew} onClose={() => act({ type: 'closeCams' })} />}
      {showMap && !death && <MapOverlay view={view} where={() => pred.current} onClose={() => setShowMap(false)} />}
      {sheet && canSabotage && !death && (
        <SabotageSheet
          sb={hud.sb}
          shut={hud.sh}
          onClose={() => setSheet(false)}
          onPick={(kind, room) => {
            haptic(30);
            act(room === undefined ? { type: 'sabotage', kind } : { type: 'sabotage', kind, room });
            setSheet(false);
          }}
        />
      )}
      {death && <DeathOverlay onClose={() => setDeath(false)} />}
    </>
  );
}

// ------------------------------------------------------------------ how-to

function Howto({ view, me, onReady }: { view: HowtoView; me: PublicPlayer; onReady: () => void }) {
  const [practice, setPractice] = useState(false);
  if (practice) return <Practice fox={view.fox} me={me} ready={view.ready} onReady={onReady} onBack={() => setPractice(false)} />;
  return (
    <div className={`fc-howto ${view.fox ? 'fox' : 'crew'}`}>
      <div className="fc-howto-role">
        <div className="fc-role-icon">{view.fox ? '🦊' : '🐔'}</div>
        <h2>{view.fox ? 'You are a FOX' : 'You are CREW'}</h2>
        {view.partners.length > 0 && <p>Fox partner: {view.partners.join(', ')}</p>}
        <p className="muted">{view.foxCount > 1 ? `There are ${view.foxCount} foxes.` : 'There is 1 fox.'} Keep your screen hidden!</p>
      </div>
      <div className="fc-howto-info">
        <div className={`fc-win-card ${view.fox ? '' : 'mine'}`}>
          <b>🐔 Crew win</b> by filling the task bar or voting out every fox.
        </div>
        <div className={`fc-win-card ${view.fox ? 'mine' : ''}`}>
          <b>🦊 Foxes win</b> by outnumbering the crew or letting the overheat run out.
        </div>
        <ul className="fc-howto-controls">
          <li>
            <b>Left thumb:</b> drag to walk
          </li>
          <li>
            <b>USE:</b> tasks, report feathers, the big red button, cameras
          </li>
          {view.fox ? (
            <li>
              <b>SNATCH</b> a chicken up close · hop <b>vents</b> · tap <b>SABOTAGE</b>
            </li>
          ) : (
            <li>
              <b>MAP:</b> see where your tasks are
            </li>
          )}
        </ul>
        <div className="fc-howto-btns">
          <button className="btn" onClick={() => setPractice(true)}>
            Practice 🎮
          </button>
          <button className={`btn ${view.ready ? '' : 'fc-ready-btn'}`} disabled={view.ready} onClick={onReady}>
            {view.ready ? 'Waiting for others...' : "I'm ready ✅"}
          </button>
        </div>
      </div>
    </div>
  );
}

type Check = { id: string; label: string };
const CREW_CHECKS: Check[] = [
  { id: 'move', label: 'Walk around' },
  { id: 'task', label: 'Walk to the glowing station, press USE, do the task' },
  { id: 'report', label: 'Find the feathers and REPORT them' },
];
const FOX_CHECKS: Check[] = [
  { id: 'move', label: 'Walk around' },
  { id: 'snatch', label: 'Sneak up on the dummy and SNATCH it' },
  { id: 'vent', label: 'Jump in a vent (USE), push the stick to hop' },
  { id: 'sabotage', label: 'Tap SABOTAGE up top' },
];

/** A practice world on the phone: the real sim, the real controls, the little practice room. */
function makePractice(fox: boolean, now: number): World {
  const w = createWorld(PRACTICE_MAP, ['me', 'dummy'], now);
  const meHen = w.hens[0];
  const dummy = w.hens[1];
  meHen.fox = fox;
  dummy.fox = false;
  meHen.snatchAt = now + 1500;
  if (!fox) {
    // Someone's been snatched already: the dummy is a ghost (you can't see it), its feathers are here.
    dummy.alive = false;
    w.feathers.push({ victim: 'dummy', x: 4.5, y: 5.5, room: 0 });
  }
  return w;
}

function Practice({ fox, me, ready, onReady, onBack }: { fox: boolean; me: PublicPlayer; ready: boolean; onReady: () => void; onBack: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pad = useRef<PadInput>(NO_PAD);
  const world = useRef<World | null>(null);
  const last = useRef<ReturnType<typeof liveFor>>(null);
  const face = useRef(0);
  const moved = useRef(0);
  const [checks, setChecks] = useState<Set<string>>(() => new Set());
  const [sheet, setSheet] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [finished, markFinished] = useFinished();
  const list = fox ? FOX_CHECKS : CREW_CHECKS;
  const tick = (id: string) =>
    setChecks((c) => {
      if (c.has(id)) return c;
      haptic(30);
      const n = new Set(c);
      n.add(id);
      return n;
    });
  const tickRef = useRef(tick);
  tickRef.current = tick;

  useFrameLoop((_, t) => {
    const now = performance.now();
    if (!world.current) world.current = makePractice(fox, now);
    const w = world.current;
    const h = henById(w, 'me')!;
    const bx = h.x;
    const by = h.y;
    const p = parsePad(pad.current) ?? { mx: 0, my: 0, hold: false, dashN: 0, holdN: 0 };
    const evs = step(w, new Map([['me', p]]), now);
    for (const e of evs) {
      if (e.k === 'snatch') {
        tickRef.current('snatch');
        setNote('Snatched! In a real game, get away before anyone sees.');
      }
      if (e.k === 'report') {
        tickRef.current('report');
        setNote('Reported! In a real game that calls a meeting.');
        w.feathers = [];
      }
    }
    if (h.vent) tickRef.current('vent');
    if (!h.vent) {
      moved.current += Math.hypot(h.x - bx, h.y - by);
      if (Math.hypot(p.mx, p.my) > 0.05) face.current = Math.atan2(p.my, p.mx);
    }
    if (moved.current > 3) tickRef.current('move');
    const L = liveFor(w, 'me', now);
    last.current = L;
    if (!L || !canvas.current) return;
    const todo = h.tasks.filter((x) => !x.done).map((x) => x.station);
    drawScene(canvas.current, {
      map: PRACTICE_MAP,
      grid: PRACTICE_GRID,
      art: mapArt(PRACTICE_MAP, PRACTICE_GRID),
      me: { x: h.x, y: h.y, face: face.current, color: me.color, ghost: !h.alive },
      vent: !!h.vent,
      ventLinks: L.vl,
      alive: L.alive,
      others: L.o.map(([, x, y, g]) => ({ x, y, face: Math.PI, color: '#adb5bd', name: 'Dummy', ghost: g === 1 })),
      feathers: L.f.map(([, x, y]) => ({ x, y, color: '#adb5bd' })),
      shut: [],
      vr: L.vr,
      glow: L.u.c !== 'none' ? targetOf(PRACTICE_MAP, L.u.c, h.x, h.y, { taskStations: todo, feathers: L.f }) : null,
      tasks: PRACTICE_MAP.stations.filter((s) => todo.includes(s.id)),
      t,
    });
  });

  const hud = useHud(() => hudFrom(last.current, true, null));
  const op = hud.op;
  useEffect(() => {
    if (op?.kind !== 'task') markFinished(null);
  }, [op?.kind]);
  const w = world.current;
  const task = op?.kind === 'task' && op.id !== finished ? w?.hens[0].tasks.find((x) => x.id === op.id && !x.done) : undefined;
  const { hold, dash } = buttonLabels(hud, fox, [{ name: 'me' }, { name: 'Dummy' }]);
  const allDone = list.every((c) => checks.has(c.id));

  const status = (
    <div className="fc-strip">
      <b>PRACTICE {fox ? '🦊' : '🐔'}</b>
      {fox && <SabotageChip sb={{ crisis: 1, doors: 1 }} onOpen={() => setSheet(true)} />}
      <span className="fc-strip-gap" />
      <button
        className="btn small"
        onClick={(e) => {
          e.stopPropagation();
          onBack();
        }}
      >
        Back
      </button>
      <button
        className={`btn small ${ready ? '' : 'fc-ready-btn'}`}
        disabled={ready}
        onClick={(e) => {
          e.stopPropagation();
          onReady();
        }}
      >
        {ready ? 'Waiting for others...' : "I'm ready"}
      </button>
    </div>
  );

  return (
    <>
      <Pad
        color={me.color}
        input={(d) => (pad.current = d as PadInput)}
        status={status}
        theme="fc-pad"
        landscape="require"
        background={<canvas ref={canvas} />}
        hold={hold}
        dash={dash}
        paused={!!task || sheet}
        onPress={(b) => {
          if (b === 'dash' && !fox) setNote('MAP shows the whole ship and your tasks (in the real game).');
        }}
      />
      <div className="fc-checklist">
        {list.map((c) => (
          <div key={c.id} className={checks.has(c.id) ? 'done' : ''}>
            {checks.has(c.id) ? '✅' : '⬜'} {c.label}
          </div>
        ))}
        {allDone && <div className="fc-check-all">All done! Press “I'm ready”.</div>}
        {note && !allDone && <div className="muted">{note}</div>}
      </div>
      {task && w && (
        <div className="fc-overlay">
          <div className="fc-sheet">
            <TaskGame
              key={task.id}
              kind={task.kind}
              name="Practice task"
              done={() => {
                markFinished(task.id);
                doTask(w, 'me', task.id);
                tick('task');
              }}
              close={() => {
                markFinished(task.id);
                w.hens[0].open = null;
                w.hens[0].openAt = null;
              }}
            />
          </div>
        </div>
      )}
      {sheet && (
        <SabotageSheet
          sb={{ crisis: 1, doors: 1 }}
          shut={[]}
          onClose={() => {
            setSheet(false);
            tick('sabotage');
          }}
          onPick={(kind, room) => {
            tick('sabotage');
            setSheet(false);
            setNote(kind === 'doors' ? `In a real game: the ${SPACE_COOP.rooms[room ?? 0]?.name} doors slam shut.` : kind === 'lights' ? 'In a real game: the lights go out.' : 'In a real game: the coop starts to overheat.');
          }}
        />
      )}
    </>
  );
}


/**
 * The task we just finished or closed: its overlay stays hidden until the server catches up. The
 * guard wears off by itself, so a rejected finish or a quick reopen can never lock a task away.
 */
function useFinished(): [string | null, (id: string | null) => void] {
  const [finished, setFinished] = useState<string | null>(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const mark = (id: string | null) => {
    clearTimeout(timer.current);
    setFinished(id);
    if (id) timer.current = window.setTimeout(() => setFinished(null), 1200);
  };
  return [finished, mark];
}
