// The simulation, tick for tick: a seeded fight of 160 tree children against raiders, run on the engine of a given
// tree, every tick hashed (time, every unit's place, health, act, path, every monster's). Two trees that hash alike
// at every tick play the same. Run through `tests/perf-tmp/determinism.test.ts` (not part of the suite) or import it.
type Engine = {
  odinPlayer: typeof import('../../packages/engine/src/odin-player');
  sprouts: typeof import('../../packages/engine/src/sprouts');
  band: typeof import('../../packages/engine/src/odin-band');
  catalog: typeof import('../../packages/engine/src/building-catalog');
  monsters: typeof import('../../packages/engine/src/town-monsters');
  events: typeof import('../../packages/engine/src/combat-events');
  raids: typeof import('../../packages/engine/src/raid-progression');
  gates: typeof import('../../packages/engine/src/gate-progression');
};
export async function engineAt(root: string): Promise<Engine> {
  const at = (file: string) => import(/* @vite-ignore */ `${root}/packages/engine/src/${file}.ts`);
  return {
    odinPlayer: await at('odin-player'),
    sprouts: await at('sprouts'),
    band: await at('odin-band'),
    catalog: await at('building-catalog'),
    monsters: await at('town-monsters'),
    events: await at('combat-events'),
    raids: await at('raid-progression'),
    gates: await at('gate-progression'),
  };
}
const view = new DataView(new ArrayBuffer(8));
function mix(h: number, v: number | bigint): number {
  view.setFloat64(0, Number(v));
  h = Math.imul(h ^ view.getUint32(0), 16777619);
  return Math.imul(h ^ view.getUint32(4), 16777619);
}
/** Hashes of the town after every tick: `ticks` ticks of `seconds` each. */
export function playFight(e: Engine, { seed = 5, raiders = 240, ticks = 1200, seconds = 1 / 60, stream = true, battle = false } = {}): number[] {
  if (battle) return playBattle(e, { seed, raiders, ticks });
  e.raids.resetInvasionDials();
  if (!stream) e.raids.setInvasionDials({ stream: false });
  const t = e.odinPlayer.newOdinTown(seed),
    S = e.catalog.Structure,
    R = e.events.MonsterRank;
  e.odinPlayer.ensureOdin(t);
  const odin = t.folk[0];
  const campAt = t.grid.nearestWalkable(t.world.camp());
  for (let i = 0; i < 400 && !t.placed.some((b) => b.kind === S.Camp); ++i)
    t.place(S.Camp, { x: campAt.x + Math.cos(i * 2.39996) * i * 0.05, y: campAt.y + Math.sin(i * 2.39996) * i * 0.05 }, 0);
  for (const b of t.placed) b.progress = 1;
  for (const id of ['homes', 'stores', 'defence', 'workshops', 'type:warrior', 'type:archer', 'type:mage', 'type:breaker'])
    t.told.push(`perk:${id.includes(':') ? id : `set:${id}`}`);
  odin.level = 9;
  const gate = t.world.dungeons().findIndex((d) => d.kind !== undefined),
    site = t.world.dungeons()[gate];
  site.discovered = true;
  t.open[gate] = 1;
  const mouth = t.grid.nearestWalkable(e.monsters.monsterEntrance(site)),
    way = [...t.grid.path(t.world.camp(), mouth)].reverse();
  // In the defence no hostile place stands and the way to where one lay may be no way at all: Odin then stands there.
  odin.position = t.grid.nearestWalkable(way[Math.min(way.length - 1, 6)] ?? mouth);
  odin.path = [];
  const kinds = ['warrior', 'warrior', 'archer', 'breaker', 'mage', 'warrior', 'archer', 'worker'] as const;
  for (let i = 0; i < 160; ++i) {
    const r = 0.6 + 4.4 * Math.sqrt((i + 0.5) / 160);
    e.sprouts.makeSprout(t, i % 2, t.grid.nearestWalkable({ x: odin.position.x + Math.cos(i * 2.39996) * r, y: odin.position.y + Math.sin(i * 2.39996) * r }), kinds[i % kinds.length]);
  }
  e.band.setShare(t, 1);
  ++t.changes;
  const send = (n: number) => {
    const list = [];
    for (let i = 0; i < n; ++i) list.push(i % 11 === 0 ? R.Brute : i % 7 === 0 ? R.Spitter : i % 3 === 0 ? R.Grunt : R.Swarmer);
    for (let k = 0; k < list.length; k += 40) e.monsters.sendRanks(t, gate, list.slice(k, k + 40));
  };
  send(raiders);
  const out: number[] = [];
  for (let tick = 0; tick < ticks; ++tick) {
    if (tick % 300 === 299) send(Math.max(0, raiders - t.beasts.filter((m) => m.health > 0 && m.animal === null).length));
    t.advance(seconds, 1 / 60);
    let h = mix(2166136261, t.time);
    h = mix(h, t.folk.length);
    h = mix(h, t.beasts.length);
    for (const p of t.folk) {
      h = mix(mix(mix(mix(mix(h, p.id), p.position.x), p.position.y), p.health), p.activity);
      h = mix(mix(h, p.path.length), p.path.length ? p.path[0].x + p.path[0].y * 1e3 : 0);
    }
    for (const m of t.beasts) {
      h = mix(mix(mix(mix(h, m.id), m.position.x), m.position.y), m.health);
      h = mix(mix(h, m.path.length), m.prey);
    }
    h = mix(h, t.changes);
    out.push(h >>> 0);
  }
  return out;
}

/**
 * A melee at the camp, as `battle<N>` of `frame.browser.mjs` stages it: 160 tree children round the camp (half follow
 * Odin), raiders of the stream's mix sent by the first way in, eight every quarter second while fewer than `raiders`
 * stand afield; nobody of Odin's side falls. Hashed every tick as `playFight` does.
 */
function playBattle(e: Engine, { seed, raiders, ticks }: { seed: number; raiders: number; ticks: number }): number[] {
  e.raids.resetInvasionDials();
  e.raids.setInvasionDials({ stream: false });
  const t = e.odinPlayer.newOdinTown(seed),
    S = e.catalog.Structure,
    R = e.events.MonsterRank;
  e.odinPlayer.ensureOdin(t);
  const odin = t.folk[0];
  const campAt = t.grid.nearestWalkable(t.world.camp());
  for (let i = 0; i < 400 && !t.placed.some((b) => b.kind === S.Camp); ++i)
    t.place(S.Camp, { x: campAt.x + Math.cos(i * 2.39996) * i * 0.05, y: campAt.y + Math.sin(i * 2.39996) * i * 0.05 }, 0);
  for (const b of t.placed) b.progress = 1;
  for (const id of ['homes', 'stores', 'defence', 'workshops', 'type:warrior', 'type:archer', 'type:mage', 'type:breaker'])
    t.told.push(`perk:${id.includes(':') ? id : `set:${id}`}`);
  odin.level = 9;
  const kinds = ['warrior', 'warrior', 'archer', 'worker', 'breaker', 'mage', 'worker', 'archer'] as const;
  for (let i = 0; i < 160; ++i) {
    const spread = 2 + 0.45 * Math.sqrt(i);
    e.sprouts.makeSprout(t, i % 2, t.grid.nearestWalkable({ x: campAt.x + Math.cos(i * 2.4) * spread, y: campAt.y + Math.sin(i * 2.4) * spread }), kinds[i % kinds.length]);
  }
  e.band.setShare(t, 0.5);
  odin.position = t.grid.nearestWalkable({ x: campAt.x, y: campAt.y + 1 });
  odin.path = [];
  ++t.changes;
  const gate = e.gates.gateOrder(t)[0],
    mix8 = [R.Swarmer, R.Grunt, R.Swarmer, R.Brute, R.Swarmer, R.Grunt, R.Spitter, R.Swarmer];
  let group = 0;
  const out: number[] = [];
  for (let tick = 0; tick < ticks; ++tick) {
    if (tick % 15 === 0) {
      const afield = t.beasts.filter((m) => m.raider && m.health > 0).length;
      if (afield < raiders) e.monsters.sendRanks(t, gate, Array.from({ length: Math.min(8, raiders - afield) }, (_, k) => mix8[(group + k) % mix8.length]));
      ++group;
    }
    for (const p of t.folk) {
      if (p.health < 0.5) p.health = 1;
      p.downedAt = -1;
    }
    t.advance(1 / 60);
    let h = mix(2166136261, t.time);
    h = mix(h, t.folk.length);
    h = mix(h, t.beasts.length);
    for (const p of t.folk) {
      h = mix(mix(mix(mix(mix(h, p.id), p.position.x), p.position.y), p.health), p.activity);
      h = mix(mix(h, p.path.length), p.path.length ? p.path[0].x + p.path[0].y * 1e3 : 0);
      h = mix(h, p.foe);
    }
    for (const m of t.beasts) {
      h = mix(mix(mix(mix(h, m.id), m.position.x), m.position.y), m.health);
      h = mix(mix(h, m.path.length), m.prey);
    }
    h = mix(h, t.changes);
    out.push(h >>> 0);
  }
  return out;
}
