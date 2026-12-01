// Fox in the Coop canvas helpers for the phone: the ship pre-rendered once to an offscreen
// canvas (rooms, names, stations, vents, crates), and per-frame drawing on top of it (doors,
// glowing USE target, feathers, chickens, fog). Everything per-frame is drawn in world units
// (1 unit = 1 tile) after setting a camera transform.

import { drawChicken, INK, label } from '../../client/shared/arena.ts';
import { castFog, WALL, type CoopMap, type Grid, type Rect, type Station } from './map.ts';
import type { UseCode } from './types.ts';

/** Pixels per tile in the pre-rendered map (the phone draws ~35 css px per tile at 2x density). */
export const MAP_PX = 48;

/** One colour per room, in map order (rooms past the end wrap round). */
export const ROOM_COLORS = ['#3d5a80', '#2a6f97', '#7a4e9c', '#a0522d', '#5a7d3a', '#8a6d1f', '#7b2d42', '#4a5568'];
const HALL = '#2b3044';
const VOID = '#07080f';
const WALL_C = '#141826';
const WALL_EDGE = '#5d6b8a';

export const STATION_ICON: Record<Station['kind'], string> = { task: '🔧', button: '🚨', cams: '📹', fuse: '⚡', heat: '🔥' };

/**
 * The whole ship as an image, `px` pixels per tile: floors coloured by room, walls, crates,
 * vents, stations and room names. Doors are drawn per frame (they open and shut).
 */
export function renderMap(map: CoopMap, grid: Grid, px = MAP_PX): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = map.w * px;
  c.height = map.h * px;
  const g = c.getContext('2d')!;
  g.scale(px, px);
  g.fillStyle = VOID;
  g.fillRect(0, 0, map.w, map.h);
  const fillRect = (r: Rect, color: string) => {
    g.fillStyle = color;
    g.fillRect(r.x, r.y, r.w, r.h);
  };
  // Floors.
  for (const h of map.halls) fillRect(h, HALL);
  map.rooms.forEach((room, i) => fillRect(room.rect, ROOM_COLORS[i % ROOM_COLORS.length]));
  // Floor grid lines.
  g.strokeStyle = 'rgba(255, 255, 255, 0.05)';
  g.lineWidth = 0.04;
  for (let ty = 0; ty < map.h; ty++)
    for (let tx = 0; tx < map.w; tx++) if (grid.cells[ty * map.w + tx] !== WALL) g.strokeRect(tx + 0.02, ty + 0.02, 0.96, 0.96);
  // Walls: any wall tile touching floor gets a thick, lit edge.
  const wall = (tx: number, ty: number) => tx < 0 || ty < 0 || tx >= map.w || ty >= map.h || grid.cells[ty * map.w + tx] === WALL;
  for (let ty = 0; ty < map.h; ty++)
    for (let tx = 0; tx < map.w; tx++) {
      if (!wall(tx, ty)) continue;
      let touches = false;
      for (let oy = -1; oy <= 1 && !touches; oy++) for (let ox = -1; ox <= 1; ox++) if (!wall(tx + ox, ty + oy)) touches = true;
      if (!touches) continue;
      g.fillStyle = WALL_C;
      g.fillRect(tx, ty, 1, 1);
    }
  g.strokeStyle = WALL_EDGE;
  g.lineWidth = 0.14;
  g.lineCap = 'round';
  g.beginPath();
  for (let ty = 0; ty < map.h; ty++)
    for (let tx = 0; tx < map.w; tx++) {
      if (wall(tx, ty)) continue;
      if (wall(tx, ty - 1)) g.moveTo(tx, ty), g.lineTo(tx + 1, ty);
      if (wall(tx, ty + 1)) g.moveTo(tx, ty + 1), g.lineTo(tx + 1, ty + 1);
      if (wall(tx - 1, ty)) g.moveTo(tx, ty), g.lineTo(tx, ty + 1);
      if (wall(tx + 1, ty)) g.moveTo(tx + 1, ty), g.lineTo(tx + 1, ty + 1);
    }
  g.stroke();
  // Tables and crates.
  for (const b of map.blocks) {
    g.fillStyle = '#6b4f2a';
    g.fillRect(b.x + 0.08, b.y + 0.08, b.w - 0.16, b.h - 0.16);
    g.strokeStyle = INK;
    g.lineWidth = 0.08;
    g.strokeRect(b.x + 0.08, b.y + 0.08, b.w - 0.16, b.h - 0.16);
    g.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    g.beginPath();
    g.moveTo(b.x + 0.2, b.y + 0.2);
    g.lineTo(b.x + b.w - 0.2, b.y + b.h - 0.2);
    g.stroke();
  }
  // Vents: a grate.
  for (const v of map.vents) {
    g.fillStyle = '#1b1f2e';
    g.strokeStyle = '#8d99ae';
    g.lineWidth = 0.07;
    g.fillRect(v.x - 0.4, v.y - 0.3, 0.8, 0.6);
    g.strokeRect(v.x - 0.4, v.y - 0.3, 0.8, 0.6);
    g.beginPath();
    for (let i = 1; i < 4; i++) g.moveTo(v.x - 0.4 + i * 0.2, v.y - 0.25), g.lineTo(v.x - 0.4 + i * 0.2, v.y + 0.25);
    g.stroke();
  }
  // Stations: a console with an icon.
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const s of map.stations) {
    const big = s.kind === 'button';
    g.beginPath();
    g.arc(s.x, s.y, big ? 0.48 : 0.42, 0, Math.PI * 2);
    g.fillStyle = big ? '#c1121f' : s.kind === 'heat' ? '#9c2a00' : '#22283a';
    g.fill();
    g.lineWidth = 0.08;
    g.strokeStyle = s.kind === 'task' ? '#ffd60a' : '#fff';
    g.stroke();
    g.font = `${big ? 0.5 : 0.44}px sans-serif`;
    g.fillText(STATION_ICON[s.kind], s.x, s.y + 0.03);
  }
  // Room names.
  map.rooms.forEach((room) => {
    const size = Math.min(0.9, room.rect.w / Math.max(4, room.name.length) * 1.3);
    g.font = `${size}px 'Lilita One', 'Arial Rounded MT Bold', sans-serif`;
    g.lineWidth = size * 0.22;
    g.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    g.fillStyle = 'rgba(255, 255, 255, 0.55)';
    // Along the top of the room, clear of tables in the middle.
    const x = room.rect.x + room.rect.w / 2;
    const y = room.rect.y + Math.min(1.1, room.rect.h / 2);
    g.strokeText(room.name.toUpperCase(), x, y);
    g.fillText(room.name.toUpperCase(), x, y);
  });
  return c;
}

const artCache = new Map<string, HTMLCanvasElement>();
/** renderMap, once per map. */
export function mapArt(map: CoopMap, grid: Grid): HTMLCanvasElement {
  let a = artCache.get(map.id);
  if (!a) artCache.set(map.id, (a = renderMap(map, grid)));
  return a;
}

/** Draw the pre-rendered map (only the part inside the world rect x0..x1, y0..y1). */
export function drawMapArt(ctx: CanvasRenderingContext2D, art: HTMLCanvasElement, map: CoopMap, x0: number, y0: number, x1: number, y1: number) {
  const ax = Math.max(0, Math.floor(x0));
  const ay = Math.max(0, Math.floor(y0));
  const bx = Math.min(map.w, Math.ceil(x1));
  const by = Math.min(map.h, Math.ceil(y1));
  if (bx <= ax || by <= ay) return;
  const k = art.width / map.w;
  ctx.drawImage(art, ax * k, ay * k, (bx - ax) * k, (by - ay) * k, ax, ay, bx - ax, by - ay);
}

/** Red bars across the doorways of rooms slammed shut. */
export function drawDoors(ctx: CanvasRenderingContext2D, map: CoopMap, shut: readonly number[], t: number) {
  for (const id of shut) {
    const room = map.rooms[id];
    if (!room) continue;
    for (const d of room.doors) {
      ctx.fillStyle = `rgba(230, 57, 70, ${0.75 + Math.sin(t * 6) * 0.15})`;
      ctx.fillRect(d.x, d.y, d.w, d.h);
      ctx.strokeStyle = '#ffd6d6';
      ctx.lineWidth = 0.08;
      ctx.beginPath();
      const across = d.w >= d.h;
      const n = Math.max(d.w, d.h) * 3;
      for (let i = 0; i <= n; i++) {
        const k = i / n;
        if (across) ctx.moveTo(d.x + k * d.w, d.y), ctx.lineTo(d.x + k * d.w, d.y + d.h);
        else ctx.moveTo(d.x, d.y + k * d.h), ctx.lineTo(d.x + d.w, d.y + k * d.h);
      }
      ctx.stroke();
    }
  }
}

/** A pulsing ring: the thing USE would act on, or one of your tasks. */
export function drawGlow(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, color = '#ffd60a', strong = true) {
  const p = (Math.sin(t * 5) + 1) / 2;
  ctx.beginPath();
  ctx.arc(x, y, 0.6 + p * 0.25, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.globalAlpha = strong ? 0.6 + p * 0.4 : 0.35 + p * 0.2;
  ctx.lineWidth = strong ? 0.14 : 0.08;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** A pile of feathers in a chicken's colour. */
export function drawFeathers(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4;
    const d = 0.12 + (i % 3) * 0.13;
    ctx.save();
    ctx.translate(Math.cos(a) * d, Math.sin(a) * d * 0.7);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.26, 0.09, 0, 0, Math.PI * 2);
    ctx.fillStyle = i % 2 ? color : '#f8f9fa';
    ctx.fill();
    ctx.lineWidth = 0.04;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

export interface HenArt {
  x: number;
  y: number;
  face: number;
  color: string;
  name?: string;
  ghost?: boolean;
}

/** A chicken, with its name above it. Ghosts are see-through and grey. */
export function drawHen(ctx: CanvasRenderingContext2D, h: HenArt, t: number) {
  ctx.globalAlpha = h.ghost ? 0.45 : 1;
  drawChicken(ctx, { x: h.x, y: h.y + (h.ghost ? Math.sin(t * 3) * 0.08 : 0), face: h.face, r: 0.42, color: h.ghost ? '#c9d1e0' : h.color, shadow: !h.ghost, time: t });
  ctx.globalAlpha = 1;
  if (h.name) label(ctx, h.name, h.x, h.y - 0.62, 0.38, h.ghost ? '#c9d1e0' : h.color);
}

/**
 * Fog of war: everything outside what you can see from (x, y) within r is covered, as an
 * even-odd fill of the view rect with the sight polygon cut out. The polygon is pushed a
 * little past walls so their edges show.
 */
export function drawFog(ctx: CanvasRenderingContext2D, grid: Grid, shut: { has(room: number): boolean }, x: number, y: number, r: number, view: { x0: number; y0: number; x1: number; y1: number }) {
  const poly = castFog(grid, shut, x, y, r, 120);
  ctx.beginPath();
  ctx.rect(view.x0 - 1, view.y0 - 1, view.x1 - view.x0 + 2, view.y1 - view.y0 + 2);
  for (let i = 0; i < poly.length; i += 2) {
    let px = poly[i];
    let py = poly[i + 1];
    const dx = px - x;
    const dy = py - y;
    const d = Math.hypot(dx, dy);
    if (d > 1e-3 && d < r - 0.01) {
      const ext = Math.min(0.45, r - d);
      px += (dx / d) * ext;
      py += (dy / d) * ext;
    }
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(5, 6, 12, 0.9)';
  ctx.fill('evenodd');
  // Soft edge.
  const g = ctx.createRadialGradient(x, y, r * 0.65, x, y, r);
  g.addColorStop(0, 'rgba(5, 6, 12, 0)');
  g.addColorStop(1, 'rgba(5, 6, 12, 0.75)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r + 0.05, 0, Math.PI * 2);
  ctx.fill();
}

/** Where the thing USE acts on is, for the glow: nearest matching station, vent or feather. */
export function targetOf(
  map: CoopMap,
  code: UseCode,
  x: number,
  y: number,
  opts: { taskStations: readonly string[]; feathers: readonly number[][] },
): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  let bestD = 9; // within 3 units
  const consider = (p: { x: number; y: number }) => {
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d < bestD) (bestD = d), (best = { x: p.x, y: p.y });
  };
  switch (code) {
    case 'report':
      for (const f of opts.feathers) consider({ x: f[1], y: f[2] });
      break;
    case 'vent':
      map.vents.forEach(consider);
      break;
    case 'task':
      map.stations.filter((s) => opts.taskStations.includes(s.id)).forEach(consider);
      break;
    case 'hold':
    case 'fix':
    case 'button':
    case 'cams': {
      const kind = code === 'hold' ? 'heat' : code === 'fix' ? 'fuse' : code;
      map.stations.filter((s) => s.kind === kind).forEach(consider);
      break;
    }
    case 'none':
      break;
  }
  return best;
}

// ------------------------------------------------------------------ the phone's camera view

export interface SceneData {
  map: CoopMap;
  grid: Grid;
  art: HTMLCanvasElement;
  /** Your chicken (the camera follows it). */
  me: HenArt;
  /** In a vent: hide your chicken, show arrows to the linked vents. */
  vent: boolean;
  ventLinks: { x: number; y: number }[] | null;
  alive: boolean;
  others: HenArt[];
  feathers: { x: number; y: number; color: string }[];
  shut: readonly number[];
  vr: number;
  glow: { x: number; y: number } | null;
  /** Your unfinished task stations (faint rings). */
  tasks: { x: number; y: number }[];
  t: number;
}

/** World units visible top to bottom. */
export const VIEW_UNITS = 11;
/** Where your chicken sits across the screen (so the buttons on the right don't cover it). */
export const ANCHOR_X = 0.4;

const shutSetCache = new WeakMap<readonly number[], Set<number>>();
export function shutSet(list: readonly number[]): Set<number> {
  let s = shutSetCache.get(list);
  if (!s) shutSetCache.set(list, (s = new Set(list)));
  return s;
}

/**
 * Size the canvas (pixel ratio capped at 2) and draw one frame of the phone's view.
 */
export function drawScene(canvas: HTMLCanvasElement, s: SceneData) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.round(canvas.clientWidth * dpr);
  const H = Math.round(canvas.clientHeight * dpr);
  if (!W || !H) return;
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = VOID;
  ctx.fillRect(0, 0, W, H);
  const k = H / VIEW_UNITS;
  const ox = W * ANCHOR_X - s.me.x * k;
  const oy = H * 0.55 - s.me.y * k;
  ctx.setTransform(k, 0, 0, k, ox, oy);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const view = { x0: -ox / k, y0: -oy / k, x1: (W - ox) / k, y1: (H - oy) / k };

  drawMapArt(ctx, s.art, s.map, view.x0, view.y0, view.x1, view.y1);
  drawDoors(ctx, s.map, s.shut, s.t);
  for (const p of s.tasks) drawGlow(ctx, p.x, p.y, s.t, '#ffd60a', false);
  if (s.glow) drawGlow(ctx, s.glow.x, s.glow.y, s.t, '#fff');
  for (const f of s.feathers) drawFeathers(ctx, f.x, f.y, f.color);
  for (const o of s.others) drawHen(ctx, o, s.t);

  if (s.alive) drawFog(ctx, s.grid, shutSet(s.shut), s.me.x, s.me.y, s.vr, view);
  else {
    // Ghost: no fog, the whole world a little grey.
    ctx.fillStyle = 'rgba(140, 150, 170, 0.22)';
    ctx.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0);
  }

  if (s.vent) {
    // Peeking out of the vent: eyes, and arrows toward where you can hop.
    for (const l of s.ventLinks ?? []) {
      const a = Math.atan2(l.y - s.me.y, l.x - s.me.x);
      const d = 1.3 + ((Math.sin(s.t * 4) + 1) / 2) * 0.25;
      ctx.save();
      ctx.translate(s.me.x + Math.cos(a) * d, s.me.y + Math.sin(a) * d);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(0.35, 0);
      ctx.lineTo(-0.2, -0.3);
      ctx.lineTo(-0.2, 0.3);
      ctx.closePath();
      ctx.fillStyle = '#ffd60a';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.07;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = '#fff';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(s.me.x + side * 0.13, s.me.y - 0.02, 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.beginPath();
    ctx.arc(s.me.x, s.me.y, 0.62, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 0.06;
    ctx.stroke();
    drawHen(ctx, { ...s.me, name: undefined }, s.t);
  }
}

/** A still picture of a world rect into a canvas (mini maps, camera feeds). Returns world -> canvas scale and offset. */
export function drawRegion(canvas: HTMLCanvasElement, art: HTMLCanvasElement, map: CoopMap, r: Rect) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.round(canvas.clientWidth * dpr);
  const H = Math.round(canvas.clientHeight * dpr);
  if (!W || !H) return null;
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = VOID;
  ctx.fillRect(0, 0, W, H);
  const k = Math.min(W / r.w, H / r.h);
  const ox = (W - r.w * k) / 2 - r.x * k;
  const oy = (H - r.h * k) / 2 - r.y * k;
  ctx.setTransform(k, 0, 0, k, ox, oy);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  drawMapArt(ctx, art, map, r.x, r.y, r.x + r.w, r.y + r.h);
  return { ctx, k, ox, oy };
}
