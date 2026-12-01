// FOX IN THE COOP rules: the constants, votes and who has won. Pure: no sockets or timers.
//
// A chicken crew flies a space coop; one or two of them are foxes in chicken suits. Crew walk
// the ship doing tasks. Foxes fake their tasks, sabotage the ship, and snatch chickens nobody
// else is watching. Feathers left behind can be reported, or anyone can hit the big red button
// on the Bridge: everyone meets, argues, and votes someone out the hatch.
//
// The moment-to-moment ship (walking, seeing, snatching, sabotage) lives in sim.ts.

import type { World } from './sim.ts';

export const COOP = {
  tasksEach: 5,
  snatchCooldownMs: 35_000,
  /** Lights out and overheat share this cooldown. */
  sabotageCooldownMs: 45_000,
  lightsMs: 30_000,
  overheatMs: 45_000,
  doorsMs: 10_000,
  doorsCooldownMs: 25_000,
  /** After a meeting (and at the start), nobody can press the button for this long. */
  buttonCooldownMs: 20_000,
};

export type TaskKind = 'wires' | 'swipe' | 'pattern' | 'pump' | 'eggs';
export const TASK_KINDS: TaskKind[] = ['wires', 'swipe', 'pattern', 'pump', 'eggs'];
export const TASK_NAMES: Record<TaskKind, string> = {
  wires: 'Fix the wiring',
  swipe: 'Swipe your keycard',
  pattern: 'Reset the lights',
  pump: 'Pump the water',
  eggs: 'Count the eggs',
};

/** Lights out and overheat are crises (one at a time); doors just slam one room shut. */
export type SabotageKind = 'lights' | 'overheat' | 'doors';
export type CrisisKind = 'lights' | 'overheat';

export const foxCount = (players: number) => (players >= 7 ? 2 : 1);

/**
 * Crew tasks done / all crew tasks. Foxes' tasks don't count, and nor do the tasks of crew who
 * were sent out the hatch or left the game (nobody can finish those any more).
 */
export function taskProgress(w: World, gone: (id: string) => boolean = () => false): { done: number; total: number } {
  const tasks = w.hens.filter((c) => !c.fox && !c.ejected && !gone(c.id)).flatMap((c) => c.tasks);
  return { done: tasks.filter((t) => t.done).length, total: tasks.length };
}

/** Count votes: the most votes is sent out, unless it's a tie or Skip wins. */
export function tally(votes: ReadonlyMap<string, string>): string | null {
  const counts = new Map<string, number>();
  for (const v of votes.values()) counts.set(v, (counts.get(v) ?? 0) + 1);
  const sorted = [...counts].sort((a, b) => b[1] - a[1]);
  if (!sorted.length || sorted[0][0] === 'skip' || (sorted[1] && sorted[1][1] === sorted[0][1])) return null;
  return sorted[0][0];
}

/** Sent out the hatch at a meeting. */
export function eject(w: World, id: string) {
  const c = w.hens.find((h) => h.id === id);
  if (!c) return;
  c.alive = false;
  c.ejected = true;
  c.vent = null;
  c.open = null;
  c.holding = null;
}

/** Who has won, if anyone. `gone` = players who left the game (they don't count either way). */
export function winner(w: World, gone: (id: string) => boolean = () => false): 'crew' | 'foxes' | null {
  if (w.meltdown) return 'foxes';
  const alive = w.hens.filter((c) => c.alive && !gone(c.id));
  const foxes = alive.filter((c) => c.fox).length;
  const hens = alive.length - foxes;
  if (!foxes) return 'crew';
  if (foxes >= hens) return 'foxes';
  const t = taskProgress(w, gone);
  if (t.total && t.done >= t.total) return 'crew';
  return null;
}
