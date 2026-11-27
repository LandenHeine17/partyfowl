// Every fixed (non-templated) line a host can say: what the /record page lists and
// what `npm run voices:render` pre-renders.

import { hostInfo, type HostId } from '../../shared/hosts.ts';
import type { GameDefinition } from '../sdk/types.ts';

export interface FixedLine {
  group: string; // e.g. "Lobby", "Cluck Off · vote"
  text: string;
}

const hasVars = (t: string) => /\{\w+\}/.test(t);

export function fixedLines(host: HostId, games: GameDefinition[]): FixedLine[] {
  const info = hostInfo(host);
  const out: FixedLine[] = [];
  const add = (group: string, texts: string[] = []) => {
    for (const text of texts) if (!hasVars(text) && !out.some((l) => l.text === text)) out.push({ group, text });
  };
  add('Lobby', info.welcome);
  for (const g of games) {
    const lines = g.lines ?? {};
    const keys = new Set([...Object.keys(lines.default ?? {}), ...Object.keys(lines.hype ?? {}), ...Object.keys(lines[host] ?? {})]);
    for (const key of keys) {
      // Same fallback order as ctx.line() in server/rooms.ts
      const texts = lines[host]?.[key] ?? (host === 'you' ? lines.hype?.[key] : undefined) ?? lines.default?.[key] ?? lines.hype?.[key];
      add(`${g.name} · ${key}`, texts);
    }
  }
  return out;
}
