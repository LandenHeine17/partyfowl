import { useEffect, useRef } from "react";
import type { HostProps } from "../client.ts";
import { serverNow } from "../../client/shared/connection.ts";
import { Podium } from "../../client/shared/scoreboard.tsx";
import { Chicken, useTick } from "../../client/shared/ui.tsx";
import { drawShip, shipAnimates, type ShipState } from "./tvmap.ts";
import type { HostView } from "./types.ts";
import "./host.css";

const ACCENT = "#e76f51";

export function FoxCoopHost({ view }: HostProps<HostView>) {
  useTick(250);
  const foxes =
    view.foxCount === 1 ? "1 fox aboard" : `${view.foxCount} foxes aboard`;
  switch (view.phase) {
    case "intro":
      return (
        <div className="stage">
          <h1
            className="game-intro-title"
            style={{ ["--accent" as string]: ACCENT }}
          >
            FOX IN THE <span>COOP</span>
          </h1>
          <p className="stage-title fc-intro-sub">
            The TV won't show anyone. Your phone is your eyes.
          </p>
          <Goals />
          <p className="kicker">🦊 {foxes}</p>
        </div>
      );
    case "howto": {
      const r = view.ready;
      return (
        <div className="stage">
          <h1
            className="game-intro-title"
            style={{ ["--accent" as string]: ACCENT }}
          >
            HOW TO <span>PLAY</span>
          </h1>
          <div className="fc-howto">
            <div className="fc-goal crew">
              <h3>🐔 Crew</h3>
              <ul>
                <li>Joystick to walk</li>
                <li>
                  USE does tasks, reports feathers, hits the button, watches
                  cameras and fixes the ship
                </li>
                <li>MAP shows the ship</li>
              </ul>
            </div>
            <div className="fc-goal fox">
              <h3>🦊 Fox</h3>
              <ul>
                <li>SNATCH a chicken when you're close and alone</li>
                <li>VENT to hop between hiding spots</li>
                <li>SABOTAGE: lights out, overheat or slam the doors</li>
              </ul>
            </div>
          </div>
          <Goals />
          <p className="fc-ready">📱 Turn your phone sideways!</p>
          {r && (
            <>
              <div className="fc-ready-bar">
                <i
                  style={{ width: `${(r.done / Math.max(1, r.total)) * 100}%` }}
                />
              </div>
              <p className="muted">
                Ready: {r.done}/{r.total}
              </p>
            </>
          )}
        </div>
      );
    }
    case "play":
      return <Play view={view} foxes={foxes} />;
    case "meeting":
    case "vote": {
      const m = view.meeting!;
      return (
        <div className="stage fc-meeting">
          <p className="kicker">
            {view.phase === "vote" ? "Vote on your phones!" : "Talk it out!"}
          </p>
          <h1 className="fc-meeting-title">🚨 MEETING</h1>
          <p className="stage-title">
            {m.found ? (
              <>
                {m.caller.name} found {m.found.who.name}'s feathers in the{" "}
                {m.found.room}!
              </>
            ) : (
              <>{m.caller.name} hit the big red button!</>
            )}
          </p>
          {m.endsAt && (
            <p className="fc-meeting-clock">
              {Math.max(0, Math.ceil((m.endsAt - serverNow()) / 1000))}s
            </p>
          )}
          {view.phase === "vote" && (
            <p className="muted">
              {m.players.filter((p) => p.voted).length} of{" "}
              {m.players.filter((p) => p.state === "alive").length} voted
            </p>
          )}
          <div className="fc-crew">
            {m.players.map((p) => (
              <div key={p.who.id} className={`fc-crewmate ${p.state}`}>
                <Chicken color={p.who.color} size={100} />
                <span>{p.who.name}</span>
                <small>
                  {p.state === "snatched"
                    ? "🪶 snatched"
                    : p.state === "ejected"
                      ? "🚀 ejected"
                      : view.phase === "vote" && p.voted
                        ? "✅ voted"
                        : ""}
                </small>
              </div>
            ))}
          </div>
        </div>
      );
    }
    case "eject": {
      const e = view.ejected;
      return (
        <div className="fc-tv fc-eject">
          <Stars />
          <div className="fc-hatch" aria-hidden />
          {e && e !== "nobody" && (
            <div className="fc-floater">
              <Chicken color={e.who.color} size={120} />
            </div>
          )}
          <h1 className="fc-eject-text">
            {e === "nobody" || !e
              ? "Nobody was sent out."
              : e.fox
                ? `${e.who.name} was a FOX! 🦊`
                : `${e.who.name} was a chicken. 🐔`}
          </h1>
          {view.meeting && (
            <div className="fc-votes">
              {view.meeting.players
                .filter((p) => p.votes)
                .map((p) => (
                  <span key={p.who.id}>
                    {p.who.name}: {p.votes} vote{p.votes === 1 ? "" : "s"}
                  </span>
                ))}
            </div>
          )}
        </div>
      );
    }
    case "over": {
      const r = view.result!;
      return (
        <div className="stage fc-over">
          <h1 className={`fc-win ${r.winner}`}>
            {r.winner === "crew" ? "🐔 THE CREW WINS!" : "🦊 THE FOXES WIN!"}
          </h1>
          <p className="stage-title">{r.why}</p>
          <p className="kicker">
            The fox{r.foxes.length > 1 ? "es were" : " was"}
          </p>
          <div className="fc-crew">
            {r.foxes.map((f) => (
              <div key={f.id} className="fc-crewmate">
                <Chicken color={f.color} size={90} />
                <span>🦊 {f.name}</span>
              </div>
            ))}
          </div>
        </div>
      );
    }
    case "end":
      return <Podium rows={view.scores} title={["COOP", "CHAMPS"]} />;
  }
}

function Goals() {
  return (
    <div className="fc-goals">
      <div className="fc-goal crew">
        <h3>🐔 Crew win by</h3>
        Filling the task bar, or voting out every fox.
      </div>
      <div className="fc-goal fox">
        <h3>🦊 Foxes win by</h3>
        Outnumbering the crew, or letting the overheat run out.
      </div>
    </div>
  );
}

const secs = (t: number) => Math.max(0, Math.ceil((t - serverNow()) / 1000));

function Play({ view, foxes }: { view: HostView; foxes: string }) {
  useTick(250);
  const sab = view.sabotage;
  const state: ShipState = {
    dark: sab?.kind === "lights",
    heat: sab?.kind === "overheat" ? sab.held : null,
    endsAt: sab?.endsAt ?? null,
    now: serverNow(),
    doors: view.doors,
    camsOn: view.camsOn,
  };
  const pct = (view.tasks.done / Math.max(1, view.tasks.total)) * 100;
  const door = view.doors.length
    ? Math.max(...view.doors.map((d) => secs(d.until)))
    : 0;
  return (
    <div className="fc-play">
      <div className="fc-bar">
        <span className="fc-bar-name">Crew tasks — fill it to win</span>
        <div>
          <i style={{ width: `${pct}%` }} />
        </div>
        <b>
          {view.tasks.done}/{view.tasks.total}
        </b>
      </div>
      <div className="fc-mapwrap">
        <ShipCanvas state={state} />
      </div>
      {sab?.kind === "lights" && (
        <div className="fc-banner dark">
          🌑 LIGHTS OUT! {secs(sab.endsAt)}s
          <small>Find the glowing fuse box to fix it</small>
        </div>
      )}
      {sab?.kind === "overheat" && (
        <div className="fc-banner hot">
          🔥 OVERHEAT! {secs(sab.endsAt)}s
          <small>
            Hold both together: Incubator {sab.held.a ? "✅" : "⬜"} · Engine
            Room {sab.held.b ? "✅" : "⬜"}
          </small>
        </div>
      )}
      {!sab && door > 0 && (
        <div className="fc-banner doors">🚪 DOORS SLAMMED {door}s</div>
      )}
      <div className="fc-foot">
        <span>
          🐔 Crew: fill the task bar or vote out every fox · 🦊 Foxes: outnumber
          the crew or let the overheat run out
        </span>
        <span>
          <b>{foxes}</b>
        </span>
      </div>
    </div>
  );
}

/** The ship map: DPR-aware, resizes with its box, and only runs a frame loop while something animates. */
function ShipCanvas({ state }: { state: ShipState }) {
  const wrap = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const redraw = useRef<() => void>(() => {});
  const animating = shipAnimates(state);

  useEffect(() => {
    const canvas = wrap.current!;
    const ctx = canvas.getContext("2d")!;
    let raf = 0;
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return;
      if (
        canvas.width !== Math.round(w * dpr) ||
        canvas.height !== Math.round(h * dpr)
      ) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const st = { ...stateRef.current, now: serverNow() };
      drawShip(ctx, w, h, st, performance.now());
      raf = shipAnimates(st) ? requestAnimationFrame(draw) : 0;
    };
    redraw.current = () => {
      cancelAnimationFrame(raf);
      draw();
    };
    const ro = new ResizeObserver(() => redraw.current());
    ro.observe(canvas);
    document.fonts?.ready.then(() => redraw.current());
    redraw.current();
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
      redraw.current = () => {};
    };
  }, []);

  // View changed (or the loop should start/stop): draw again.
  useEffect(() => {
    redraw.current();
  }, [
    animating,
    state.dark,
    state.heat?.a,
    state.heat?.b,
    state.camsOn,
    state.doors.length,
    state.endsAt,
  ]);

  return <canvas ref={wrap} aria-label="Map of the ship. Nobody is shown." />;
}

function Stars() {
  return (
    <div className="fc-stars" aria-hidden>
      {Array.from({ length: 60 }, (_, i) => (
        <i
          key={i}
          style={{
            left: `${(i * 37) % 100}%`,
            top: `${(i * 53) % 100}%`,
            animationDelay: `${(i % 7) * 0.4}s`,
          }}
        />
      ))}
    </div>
  );
}
