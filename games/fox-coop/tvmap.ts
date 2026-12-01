// FOX IN THE COOP, the TV's ship map. Draws SPACE_COOP from above: rooms, halls, tables and
// stations, plus the alarms. It never draws a chicken or a feather: who is where is secret.
// Pure canvas code: Host.tsx owns the canvas, the sizing and the animation loop.

import { SPACE_COOP, ROOM, type Rect, type Room } from "./map.ts";

export interface ShipState {
  /** Lights out. */
  dark: boolean;
  /** Overheat: which heat stations are held. */
  heat: { a: boolean; b: boolean } | null;
  /** Server ms the current crisis ends, and the server clock now. */
  endsAt: number | null;
  now: number;
  /** Rooms slammed shut, until when (server ms). */
  doors: { room: number; until: number }[];
  camsOn: boolean;
}

/** Does this state need a frame loop (pulses, countdowns)? */
export const shipAnimates = (s: ShipState) =>
  s.dark || !!s.heat || s.doors.length > 0 || s.camsOn;

const ROOM_COLORS: Record<number, [string, string]> = {
  [ROOM.bridge]: ["#3b4a8f", "#aab8ff"],
  [ROOM.lookout]: ["#2f6f73", "#9ee6e8"],
  [ROOM.incubator]: ["#8a4f2a", "#ffc58f"],
  [ROOM.galley]: ["#7a3d62", "#f3a9d3"],
  [ROOM.roost]: ["#4d7a35", "#c4ee9d"],
  [ROOM.feed]: ["#8c7326", "#f2dc84"],
  [ROOM.hatch]: ["#555e73", "#c3cbe0"],
  [ROOM.engine]: ["#8a3535", "#ffa3a3"],
};
const HALL = "#2a2447";
const WALL = "#0d0820";
const HEAT_ROOMS: number[] = [ROOM.incubator, ROOM.engine];

interface Fit {
  s: number;
  ox: number;
  oy: number;
}

export function fit(w: number, h: number): Fit {
  const pad = Math.min(w, h) * 0.03;
  const s = Math.min(
    (w - pad * 2) / SPACE_COOP.w,
    (h - pad * 2) / SPACE_COOP.h,
  );
  return { s, ox: (w - SPACE_COOP.w * s) / 2, oy: (h - SPACE_COOP.h * s) / 2 };
}

export function drawShip(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  st: ShipState,
  t: number,
) {
  ctx.clearRect(0, 0, w, h);
  const { s, ox, oy } = fit(w, h);
  const X = (x: number) => ox + x * s;
  const Y = (y: number) => oy + y * s;
  const rect = (r: Rect, fill: string, grow = 0) => {
    ctx.fillStyle = fill;
    ctx.fillRect(
      X(r.x) - grow,
      Y(r.y) - grow,
      r.w * s + grow * 2,
      r.h * s + grow * 2,
    );
  };
  const pulse = 0.5 + 0.5 * Math.sin(t / 160);
  const hot = !!st.heat;

  // Hull
  ctx.fillStyle = WALL;
  ctx.fillRect(X(0), Y(0), SPACE_COOP.w * s, SPACE_COOP.h * s);
  ctx.save();
  ctx.lineJoin = "round";
  for (const hl of SPACE_COOP.halls) rect(hl, HALL, s * 0.25);
  for (const r of SPACE_COOP.rooms) rect(r.rect, "#0d0820", s * 0.3);
  for (const hl of SPACE_COOP.halls) rect(hl, HALL);
  // Hall floor stripes
  ctx.strokeStyle = "rgba(255,255,255,0.06)";
  ctx.lineWidth = Math.max(1, s * 0.08);
  ctx.setLineDash([s * 0.6, s * 0.6]);
  for (const hl of SPACE_COOP.halls) {
    ctx.beginPath();
    if (hl.w >= hl.h) {
      ctx.moveTo(X(hl.x), Y(hl.y + hl.h / 2));
      ctx.lineTo(X(hl.x + hl.w), Y(hl.y + hl.h / 2));
    } else {
      ctx.moveTo(X(hl.x + hl.w / 2), Y(hl.y));
      ctx.lineTo(X(hl.x + hl.w / 2), Y(hl.y + hl.h));
    }
    ctx.stroke();
  }
  ctx.restore();

  // Rooms
  for (const r of SPACE_COOP.rooms) {
    const [dark, light] = ROOM_COLORS[r.id] ?? ["#444", "#ccc"];
    const overheating = hot && HEAT_ROOMS.includes(r.id);
    rect(
      r.rect,
      overheating ? mixHex(dark, "#c1121f", 0.35 + 0.4 * pulse) : dark,
    );
    // floor tiles
    ctx.strokeStyle = "rgba(255,255,255,0.05)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < r.rect.w; i++) {
      ctx.moveTo(X(r.rect.x + i), Y(r.rect.y));
      ctx.lineTo(X(r.rect.x + i), Y(r.rect.y + r.rect.h));
    }
    for (let j = 1; j < r.rect.h; j++) {
      ctx.moveTo(X(r.rect.x), Y(r.rect.y + j));
      ctx.lineTo(X(r.rect.x + r.rect.w), Y(r.rect.y + j));
    }
    ctx.stroke();
    ctx.strokeStyle = overheating
      ? `rgba(255,${80 + 100 * pulse},60,1)`
      : light;
    ctx.lineWidth = Math.max(2, s * (overheating ? 0.4 : 0.22));
    ctx.strokeRect(X(r.rect.x), Y(r.rect.y), r.rect.w * s, r.rect.h * s);
  }
  // Doorways glow a little so you can see the connections.
  for (const r of SPACE_COOP.rooms) for (const d of r.doors) rect(d, HALL);

  // Tables and crates
  for (const b of SPACE_COOP.blocks) {
    rect(b, "#5a3b22");
    ctx.strokeStyle = "#2d1c0e";
    ctx.lineWidth = Math.max(2, s * 0.15);
    ctx.strokeRect(X(b.x), Y(b.y), b.w * s, b.h * s);
  }

  // Vents: subtle grates
  for (const v of SPACE_COOP.vents) {
    const x = X(v.x);
    const y = Y(v.y);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fillRect(x - s * 0.6, y - s * 0.4, s * 1.2, s * 0.8);
    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.lineWidth = Math.max(1, s * 0.08);
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(x - s * 0.45, y + i * s * 0.22);
      ctx.lineTo(x + s * 0.45, y + i * s * 0.22);
      ctx.stroke();
    }
  }

  // Stations
  for (const st2 of SPACE_COOP.stations) {
    const x = X(st2.x);
    const y = Y(st2.y);
    if (st2.kind === "task") {
      ctx.fillStyle = "rgba(255,255,255,0.14)";
      ctx.beginPath();
      ctx.arc(x, y, s * 0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      ctx.font = `900 ${s * 0.8}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("!", x, y + s * 0.05);
    } else if (st2.kind === "button") {
      ctx.fillStyle = "#3a0d12";
      ctx.beginPath();
      ctx.arc(x, y, s * 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffd60a";
      ctx.lineWidth = s * 0.2;
      ctx.stroke();
      ctx.fillStyle = "#ff2d3d";
      ctx.beginPath();
      ctx.arc(x, y - s * 0.1, s * 1.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.beginPath();
      ctx.ellipse(
        x - s * 0.35,
        y - s * 0.55,
        s * 0.4,
        s * 0.22,
        -0.5,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    } else if (st2.kind === "cams") {
      ctx.fillStyle = "#10142b";
      roundRect(ctx, x - s * 1.1, y - s * 0.8, s * 2.2, s * 1.6, s * 0.3);
      ctx.fill();
      ctx.strokeStyle = st.camsOn ? "#ffd60a" : "#9ee6e8";
      ctx.lineWidth = s * 0.15;
      ctx.stroke();
      ctx.fillStyle = st.camsOn ? "#ffd60a" : "#37b6bd";
      ctx.beginPath();
      ctx.arc(x, y, s * 0.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (st2.kind === "fuse") {
      const glow = st.dark ? 0.5 + 0.5 * pulse : 0;
      if (glow) {
        ctx.fillStyle = `rgba(255,214,10,${0.25 * glow})`;
        ctx.beginPath();
        ctx.arc(x, y, s * (2 + 1.5 * glow), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = "#2b2b3a";
      roundRect(ctx, x - s * 0.9, y - s * 1.1, s * 1.8, s * 2.2, s * 0.25);
      ctx.fill();
      ctx.strokeStyle = glow ? "#ffd60a" : "#8d93b0";
      ctx.lineWidth = s * 0.15;
      ctx.stroke();
      ctx.fillStyle = glow ? "#ffd60a" : "#c8cce0";
      ctx.font = `900 ${s * 1.3}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("⚡", x, y + s * 0.05);
    } else if (st2.kind === "heat") {
      const on = hot && (st2.heat === "a" ? st.heat!.a : st.heat!.b);
      ctx.fillStyle = hot
        ? on
          ? "#4ade80"
          : `rgba(255,${60 + 60 * pulse},40,1)`
        : "#4a3a3a";
      ctx.beginPath();
      ctx.arc(x, y, s * 1.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffd60a";
      ctx.lineWidth = s * 0.15;
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.font = `900 ${s * 1.3}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("🔥", x, y + s * 0.05);
    }
  }

  // Room names
  for (const r of SPACE_COOP.rooms) {
    const [, light] = ROOM_COLORS[r.id] ?? ["#444", "#ccc"];
    label(ctx, r, X, Y, s, light);
  }

  // Overheat: held-station marks
  if (st.heat) {
    for (const [room, held] of [
      [ROOM.incubator, st.heat.a],
      [ROOM.engine, st.heat.b],
    ] as const) {
      const r = SPACE_COOP.rooms[room];
      bigText(
        ctx,
        held ? "✅" : "⬜",
        X(r.rect.x + r.rect.w / 2),
        Y(r.rect.y + r.rect.h / 2 + 0.5),
        s * 3.2,
      );
      bigText(
        ctx,
        held ? "HELD" : "HOLD IT!",
        X(r.rect.x + r.rect.w / 2),
        Y(r.rect.y + r.rect.h / 2 + 3),
        s * 1.2,
        held ? "#4ade80" : "#fff",
      );
    }
  }

  // Slammed doors
  for (const d of st.doors) {
    const r: Room | undefined = SPACE_COOP.rooms[d.room];
    if (!r) continue;
    for (const dr of r.doors) {
      ctx.fillStyle = `rgba(230,30,50,${0.75 + 0.2 * pulse})`;
      ctx.fillRect(X(dr.x), Y(dr.y), dr.w * s, dr.h * s);
      ctx.strokeStyle = "#ffd60a";
      ctx.lineWidth = Math.max(1, s * 0.12);
      ctx.strokeRect(X(dr.x), Y(dr.y), dr.w * s, dr.h * s);
      if (dr.w === 1) {
        for (let j = 1; j < dr.h; j++) {
          ctx.beginPath();
          ctx.moveTo(X(dr.x), Y(dr.y + j));
          ctx.lineTo(X(dr.x + 1), Y(dr.y + j));
          ctx.stroke();
        }
      }
    }
    const secs = Math.max(0, Math.ceil((d.until - st.now) / 1000));
    bigText(
      ctx,
      `LOCKED ${secs}s`,
      X(r.rect.x + r.rect.w / 2),
      Y(r.rect.y + r.rect.h - 1.4),
      s * 1.4,
      "#ff6b7a",
    );
  }

  // Cameras in use: a lit eye over the Lookout
  if (st.camsOn) {
    const r = SPACE_COOP.rooms[ROOM.lookout];
    const cx = X(r.rect.x + r.rect.w / 2);
    const cy = Y(r.rect.y + 3.1);
    const k = 1 + 0.06 * pulse;
    ctx.save();
    ctx.shadowColor = "#ffd60a";
    ctx.shadowBlur = s * 1.5;
    ctx.fillStyle = "#fff8e7";
    ctx.beginPath();
    ctx.ellipse(cx, cy, s * 2.4 * k, s * 1.3 * k, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "#1a0b2e";
    ctx.lineWidth = s * 0.2;
    ctx.stroke();
    ctx.fillStyle = "#e63946";
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.95, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#1a0b2e";
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.45, 0, Math.PI * 2);
    ctx.fill();
    bigText(ctx, "CAMERAS IN USE", cx, cy + s * 2.1, s * 1.1, "#ffd60a");
  }

  // Lights out: dim everything, then let the fuse box shine through.
  if (st.dark) {
    ctx.fillStyle = "rgba(2,0,12,0.72)";
    ctx.fillRect(0, 0, w, h);
    const f = SPACE_COOP.stations.find((x) => x.kind === "fuse");
    if (f) {
      const g = ctx.createRadialGradient(
        X(f.x),
        Y(f.y),
        0,
        X(f.x),
        Y(f.y),
        s * 5,
      );
      g.addColorStop(0, `rgba(255,214,10,${0.35 + 0.3 * pulse})`);
      g.addColorStop(1, "rgba(255,214,10,0)");
      ctx.fillStyle = g;
      ctx.fillRect(X(f.x) - s * 5, Y(f.y) - s * 5, s * 10, s * 10);
      ctx.fillStyle = "#ffd60a";
      ctx.font = `900 ${s * 1.3}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("⚡", X(f.x), Y(f.y) + s * 0.05);
      bigText(ctx, "FUSE BOX", X(f.x), Y(f.y) + s * 2.2, s * 1.0, "#ffd60a");
    }
  }
}

function label(
  ctx: CanvasRenderingContext2D,
  r: Room,
  X: (n: number) => number,
  Y: (n: number) => number,
  s: number,
  color: string,
) {
  ctx.font = `${s * 1.5}px 'Lilita One', 'Arial Rounded MT Bold', system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = s * 0.35;
  ctx.strokeStyle = "rgba(10,6,30,0.85)";
  const x = X(r.rect.x + r.rect.w / 2);
  const y = Y(r.rect.y + 1.2);
  ctx.strokeText(r.name.toUpperCase(), x, y);
  ctx.fillStyle = color;
  ctx.fillText(r.name.toUpperCase(), x, y);
}

function bigText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  color = "#fff",
) {
  ctx.font = `${size}px 'Lilita One', 'Arial Rounded MT Bold', system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = size * 0.22;
  ctx.strokeStyle = "rgba(10,6,30,0.9)";
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function mixHex(a: string, b: string, k: number): string {
  const p = (h: string, i: number) =>
    parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const c = (i: number) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * k);
  return `rgb(${c(0)},${c(1)},${c(2)})`;
}
