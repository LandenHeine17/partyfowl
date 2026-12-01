// Fox in the Coop: who gets to know what. Run with: npm test
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import definition from './server.ts';
import type { GameContext, GameInstance } from '../../server/sdk/types.ts';
import type { World } from './sim.ts';
import type { CoopLive, CoopView, HostView, PlayerView } from './types.ts';

const IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

/** A game context with just enough to run the game (everything else does nothing). Records live packets. */
function fakeCtx(ids: string[]) {
  const players = ids.map((id, i) => ({ id, name: id.toUpperCase(), color: `#00000${i}` }));
  let onTimer: (() => void) | null = null;
  const live: { host: unknown; phones: Map<string, unknown> }[] = [];
  const base = {
    players,
    player: (id: string) => players.find((p) => p.id === id),
    isGone: () => false,
    isConnected: () => true,
    activeIds: () => ids,
    setTimer: (_s: number, fn: () => void) => void (onTimer = fn),
    clearTimer: () => void (onTimer = null),
    fireTimer: () => onTimer?.(),
    stream: (host: unknown, per?: (id: string) => unknown) => live.push({ host, phones: new Map(ids.map((id) => [id, per?.(id)])) }),
    live,
  };
  return new Proxy(base, { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => '') }) as unknown as GameContext & typeof base;
}

/** Start a 7-player game and get it to play (intro, then everyone ready at the how-to). */
function playing() {
  const ctx = fakeCtx(IDS);
  const g = definition.create(ctx);
  void g.start();
  ctx.fireTimer(); // intro over: how-to
  assert.equal((g.playerView('a') as PlayerView).screen, 'coop-howto');
  for (const id of IDS) g.onAction(id, { type: 'ready' });
  const world = (g as unknown as { world: World }).world;
  const foxes = world.hens.filter((h) => h.fox).map((h) => h.id);
  const crew = IDS.filter((id) => !foxes.includes(id));
  const hen = (id: string) => world.hens.find((h) => h.id === id)!;
  const put = (id: string, x: number, y: number) => Object.assign(hen(id), { x, y });
  const index = (id: string) => IDS.indexOf(id);
  /** Let the server tick for a bit and return each phone's latest live packet. */
  const tick = (ms = 100) => {
    mock.timers.tick(ms);
    return ctx.live[ctx.live.length - 1].phones as Map<string, CoopLive | null>;
  };
  return { ctx, g, world, foxes, crew, hen, put, index, tick };
}

function withTimers(fn: (games: GameInstance[]) => void) {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 1_000_000 });
  const games: GameInstance[] = [];
  try {
    fn(games);
  } finally {
    for (const g of games) g.dispose?.();
    mock.timers.reset();
  }
}

test('only foxes know who the foxes are, and the TV is never told where anyone is', () =>
  withTimers((games) => {
    const { g, foxes, crew, tick, ctx } = playing();
    games.push(g);
    assert.equal(foxes.length, 2, '7 players: 2 foxes');
    for (const id of IDS) {
      const v = g.playerView(id) as CoopView;
      assert.equal(v.screen, 'coop');
      assert.equal(v.crew.length, 7);
      if (foxes.includes(id)) assert.deepEqual(v.partners, foxes.filter((f) => f !== id).map((f) => f.toUpperCase()));
      else {
        assert.equal(v.fox, false);
        assert.deepEqual(v.partners, [], 'crew never learn who the foxes are');
      }
    }
    const phones = tick(200);
    for (const id of crew) {
      const p = phones.get(id)!;
      assert.ok(p, `${id} gets live packets`);
      assert.ok(!/"fox"/.test(JSON.stringify(p)), 'no fox flag in crew packets');
      assert.equal(p.k, null);
      assert.equal(p.sb, null);
    }
    for (const id of foxes) assert.ok(phones.get(id)!.k, 'foxes get the snatch meter');
    // The TV: no stream, no roles and no positions anywhere in what it's sent.
    assert.ok(ctx.live.length > 0 && ctx.live.every((l) => l.host == null), 'nothing streamed to the TV');
    const host = JSON.stringify(g.hostView());
    assert.ok(!/"fox":true/.test(host) && !/"[xy]"/.test(host) && !/"room"/.test(host), host);
    assert.equal((g.hostView() as HostView).result, null);
  }));

test('phones only hear about chickens they can see; the living never see ghosts', () =>
  withTimers((games) => {
    const { g, crew, foxes, put, hen, index, tick } = playing();
    games.push(g);
    const [a, b, c, d] = crew;
    for (const id of [...crew, ...foxes]) put(id, 40, 26); // everyone else out of the way, in the south hall
    put(a, 11.5, 8.5); // Incubator
    put(b, 11.5, 13.5); // Galley: just through the wall
    put(c, 8.5, 8.5); // Incubator
    put(d, 9.5, 7.5); // Incubator, but a ghost
    hen(d).alive = false;
    const phones = tick(200);
    const seen = (id: string) => phones.get(id)!.o.map((o) => o[0]).sort();
    assert.deepEqual(seen(a), [index(c)], 'b is behind a wall, d is a ghost');
    assert.ok(!seen(b).includes(index(a)));
    assert.ok(seen(d).includes(index(a)) && seen(d).includes(index(b)), 'ghosts see everyone');
    for (const id of crew.filter((x) => x !== d)) assert.ok(!seen(id).includes(index(d)), `${id} saw a ghost`);
  }));

test('a snatch turns the victim into a ghost and tells both phones (and only them)', () =>
  withTimers((games) => {
    const { g, crew, foxes, put, hen, tick } = playing();
    games.push(g);
    const [fox] = foxes;
    const [victim] = crew;
    for (const id of [...crew, ...foxes]) put(id, 40, 26);
    put(fox, 24.5, 13.5);
    put(victim, 25.5, 13.5);
    hen(fox).snatchAt = 0;
    g.onInput!(fox, { x: 0, y: 0, s: false, d: 1, n: 0 });
    const phones = tick(200);
    assert.equal(hen(victim).alive, false);
    assert.equal((g.playerView(victim) as CoopView).alive, false);
    assert.deepEqual(phones.get(victim)!.e.map((e) => e.k), ['died']);
    assert.deepEqual(phones.get(fox)!.e.map((e) => [e.k, e.name]), [['snatched', victim.toUpperCase()]]);
    for (const id of crew.slice(1)) assert.deepEqual(phones.get(id)!.e, []);
    // Still there a moment later (packets can drop), gone after a second.
    assert.equal(tick(500).get(victim)!.e.length, 1);
    assert.equal(tick(1000).get(victim)!.e.length, 0);
    assert.equal((g.hostView() as HostView).phase, 'play', 'nothing on the TV');
  }));

test('pressing USE next to feathers calls a meeting; presses from before play are ignored', () =>
  withTimers((games) => {
    const ctx = fakeCtx(IDS);
    const g = definition.create(ctx);
    games.push(g);
    void g.start();
    ctx.fireTimer();
    g.onInput!('a', { x: 0, y: 0, s: false, d: 4, n: 5 }); // mashing during the how-to
    ctx.fireTimer(); // how-to over: play
    const world = (g as unknown as { world: World }).world;
    const a = world.hens.find((h) => h.id === 'a')!;
    assert.equal(a.seenN, 5);
    Object.assign(a, { x: 24.5, y: 13.5 });
    world.feathers.push({ victim: 'b', x: 25.5, y: 14.5, room: 0 });
    mock.timers.tick(200);
    assert.equal((g.hostView() as HostView).phase, 'play', 'old presses did nothing');
    g.onInput!('a', { x: 0, y: 0, s: false, d: 4, n: 6 });
    mock.timers.tick(100);
    const h = g.hostView() as HostView;
    assert.equal(h.phase, 'meeting');
    assert.equal(h.meeting!.reason, 'feathers');
    assert.deepEqual([h.meeting!.caller.id, h.meeting!.found!.who.id, h.meeting!.found!.room], ['a', 'b', 'Bridge']);
    const v = g.playerView('c');
    assert.deepEqual(v, { screen: 'meeting', caller: 'A', reason: 'feathers', victim: 'B', room: 'Bridge', alive: true });
    // No more live packets during the meeting.
    const n = ctx.live.length;
    mock.timers.tick(500);
    assert.equal(ctx.live.length, n);
  }));

test('a snatch on the same tick as a report still counts (and can win it for the foxes)', () =>
  withTimers((games) => {
    const { g, crew, foxes, put, hen } = playing();
    games.push(g);
    const [fox] = foxes;
    const [reporter, victim, other, dead1, dead2] = crew;
    for (const id of [...crew, ...foxes]) put(id, 40, 26);
    // Two crew already snatched: one more and the foxes (2) match the crew (2).
    hen(dead1).alive = false;
    hen(dead2).alive = false;
    void other;
    put(reporter, 40, 26.5);
    (g as unknown as { world: World }).world.feathers.push({ victim: dead1, x: 40.5, y: 26.5, room: -1 });
    put(fox, 24.5, 13.5);
    put(victim, 25.5, 13.5);
    hen(fox).snatchAt = 0;
    g.onInput!(reporter, { x: 0, y: 0, s: false, d: 0, n: 1 });
    g.onInput!(fox, { x: 0, y: 0, s: false, d: 1, n: 0 });
    mock.timers.tick(100);
    assert.equal(hen(victim).alive, false);
    const h = g.hostView() as HostView;
    assert.equal(h.phase, 'over');
    assert.equal(h.result!.winner, 'foxes');
  }));
