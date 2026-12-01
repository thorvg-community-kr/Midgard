// What the engine's tick costs in a melee, without a browser: `battle<N>` of `frame.browser.mjs` played tick by tick in
// Node, each tick timed. Bundle and run (a CPU profile with `--cpu-prof`):
//   npx esbuild studies/perf/tick-cost.ts --bundle --platform=node --format=esm --outfile=/tmp/tick-cost.mjs
//   node [--cpu-prof] /tmp/tick-cost.mjs [raiders] [ticks] [children]
import * as odinPlayer from '../../packages/engine/src/odin-player';
import * as sprouts from '../../packages/engine/src/sprouts';
import * as band from '../../packages/engine/src/odin-band';
import * as catalog from '../../packages/engine/src/building-catalog';
import * as monsters from '../../packages/engine/src/town-monsters';
import * as events from '../../packages/engine/src/combat-events';
import * as raids from '../../packages/engine/src/raid-progression';
import * as gates from '../../packages/engine/src/gate-progression';

const raiders = Number(process.argv[2] ?? 240),
  ticks = Number(process.argv[3] ?? 4500),
  children = Number(process.argv[4] ?? 160);
raids.resetInvasionDials();
raids.setInvasionDials({ stream: false });
const t = odinPlayer.newOdinTown(5),
  S = catalog.Structure,
  R = events.MonsterRank;
odinPlayer.ensureOdin(t);
const odin = t.folk[0];
const campAt = t.grid.nearestWalkable(t.world.camp());
for (let i = 0; i < 400 && !t.placed.some((b) => b.kind === S.Camp); ++i)
  t.place(S.Camp, { x: campAt.x + Math.cos(i * 2.39996) * i * 0.05, y: campAt.y + Math.sin(i * 2.39996) * i * 0.05 }, 0);
// The settlement of `frame.browser.mjs`: some 24 buildings round the camp.
const list = [S.Tent, S.Storehouse, S.Watchtower, S.Tent, S.WoodStore, S.StoneStore, S.Lumberyard, S.Quarry,
  S.Sawmill, S.Stoneworks, S.Tent, S.Campfire, S.Tent, S.Torch];
for (let i = 0, placed = 0; i < 1500 && placed < 24; ++i) {
  const r = 5 + 14 * Math.sqrt(i / 1500);
  if (t.place(list[i % list.length], { x: campAt.x + Math.cos(i * 2.39996) * r, y: campAt.y + Math.sin(i * 2.39996) * r }, 0)) placed++;
}
for (const b of t.placed) b.progress = 1;
for (const id of ['homes', 'stores', 'defence', 'workshops', 'type:warrior', 'type:archer', 'type:mage', 'type:breaker'])
  t.told.push(`perk:${id.includes(':') ? id : `set:${id}`}`);
odin.level = 9;
const kinds = ['warrior', 'warrior', 'archer', 'worker', 'breaker', 'mage', 'worker', 'archer'] as const;
for (let i = 0; i < children; ++i) {
  const spread = 2 + 0.45 * Math.sqrt(i);
  sprouts.makeSprout(t, i % 2, t.grid.nearestWalkable({ x: campAt.x + Math.cos(i * 2.4) * spread, y: campAt.y + Math.sin(i * 2.4) * spread }), kinds[i % kinds.length]);
}
band.setShare(t, 0.5);
odin.position = t.grid.nearestWalkable({ x: campAt.x, y: campAt.y + 1 });
odin.path = [];
++t.changes;
const gate = gates.gateOrder(t)[0],
  mix8 = [R.Swarmer, R.Grunt, R.Swarmer, R.Brute, R.Swarmer, R.Grunt, R.Spitter, R.Swarmer];
let group = 0;
const times: number[] = [];
for (let tick = 0; tick < ticks; ++tick) {
  if (tick % 15 === 0) {
    const afield = t.beasts.filter((m) => m.raider && m.health > 0).length;
    if (afield < raiders) monsters.sendRanks(t, gate, Array.from({ length: Math.min(8, raiders - afield) }, (_, k) => mix8[(group + k) % mix8.length]));
    ++group;
  }
  for (const p of t.folk) {
    if (p.health < 0.5) p.health = 1;
    p.downedAt = -1;
  }
  // Half a minute in, Odin among the raiders near the camp, as the browser's scene sets him: the band follows him in.
  if (tick === 1800) {
    const close = t.beasts.filter((b) => b.health > 0 && Math.hypot(b.position.x - campAt.x, b.position.y - campAt.y) < 20);
    if (close.length) {
      odin.position = t.grid.nearestWalkable({ x: close.reduce((a, b) => a + b.position.x, 0) / close.length, y: close.reduce((a, b) => a + b.position.y, 0) / close.length });
      odin.path = [];
    }
  }
  const from = performance.now();
  t.advance(1 / 60);
  times.push(performance.now() - from);
}
// The melee: from Odin's coming in.
const held = times.slice(Math.min(2100, Math.floor(ticks / 2))).sort((a, b) => a - b),
  at = (q: number) => held[Math.min(held.length - 1, Math.floor(q * held.length))].toFixed(2);
console.log(
  `${children} children, ${raiders} raiders, ${ticks} ticks: afield ${t.beasts.filter((m) => m.raider && m.health > 0).length}, slain ${t.chronicle.monstersSlain}` +
    ` | tick median ${at(0.5)} p95 ${at(0.95)} p99 ${at(0.99)} max ${held[held.length - 1].toFixed(2)} mean ${(held.reduce((a, b) => a + b, 0) / held.length).toFixed(2)} ms`,
);
