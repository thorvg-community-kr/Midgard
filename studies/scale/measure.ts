// Measures an engine tick with many tree children at work and following, by part. Not a test: run by hand.
//   studies/scale/run.sh [ticks]
import { performance } from 'node:perf_hooks';
import { Town } from '../../packages/engine/src/town';
import { newOdinTown, odinOf, walkOdin } from '../../packages/engine/src/odin-player';
import { Activity, Calling, Monster, Race, Role, type Person } from '../../packages/engine/src/person';
import { Structure } from '../../packages/engine/src/building-catalog';
import { point, type Point } from '../../packages/engine/src/geometry';
import { tickProbe } from '../../packages/engine/src/town-tick';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { hardenRaider, rankMonster } from '../../packages/engine/src/monster-ranks';
import { planRaiderApproach } from '../../packages/engine/src/monster-navigation';
import { addInventory } from '../../packages/engine/src/equipment';
import * as band from '../../packages/engine/src/odin-band';

const dt = 1 / 60,
  ticks = Number(process.argv[2] ?? 1200),
  kinds = ['wooden-axe', 'wooden-sword', 'short-bow', ''];

function scene(count: number, monsters: number): Town {
  const town = newOdinTown(5),
    odin = odinOf(town)!,
    camp = town.world.camp();
  town.place(Structure.Camp, camp, 0);
  for (const b of town.placed) b.progress = 1;
  ++town.changes;
  town.stock().wood = 30;
  town.stock().food = 4000;
  for (let i = 0; i < count; ++i) {
    const at = town.grid.nearestWalkable(point(camp.x + Math.cos(i * 2.4) * (1.5 + 0.45 * Math.sqrt(i)), camp.y + Math.sin(i * 2.4) * (1.5 + 0.45 * Math.sqrt(i)))),
      p = town.makePerson(Role.Resident, Calling.Settler, at, Race.TreeBorn),
      item = kinds[i % 4];
    // A tree child is what it holds: an axe, a sword, a bow or nothing.
    if (item && addInventory(p, item)) p.equipment[item === 'wooden-axe' ? 'tool1' : 'weapon'] = p.inventory.findIndex((stack) => stack?.item === item) + 1;
    p.autoMode = true;
    town.folk.push(p);
  }
  // Work for those who stay: two sites near the camp.
  for (const [kind, dx, dy] of [[Structure.Tent, 5, 3], [Structure.Tent, -5, 4]] as const)
    for (let r = 0; r < 6 && !town.place(kind, point(camp.x + dx + r, camp.y + dy), 0); ++r);
  town.reveal(camp.x, camp.y, 30);
  const seat = town.camp();
  for (let i = 0; i < monsters; ++i) {
    const at = town.grid.nearestWalkable(point(camp.x + 9 + (i % 15) * 0.5, camp.y - 6 + Math.floor(i / 15) * 0.5)),
      m = new Monster(town.nextMonster++, 0, at);
    m.raider = true;
    m.home = { ...at };
    m.prey = seat?.id ?? -1;
    m.level = 4;
    m.health = m.vigor = 60;
    m.strength = 0.02;
    rankMonster(m, MonsterRank.Swarmer, false);
    hardenRaider(m);
    town.beasts.push(m);
    planRaiderApproach(town, m);
  }
  // Half follow Odin: by the share where the build has it, by a rally of everyone before.
  const share = (band as unknown as { setShare?: (town: Town, share: number) => void }).setShare;
  if (share) share(town, 0.5);
  else {
    const order = [Calling.Warrior, Calling.Ranger, Calling.Mage, Calling.Settler],
      followers = town.folk
        .filter((p) => p !== odin)
        .sort((a, b) => order.indexOf(a.calling) - order.indexOf(b.calling) || a.id - b.id)
        .slice(0, count / 2);
    for (const p of followers) p.autoMode = false;
    town.band.members = followers.map((p) => p.id);
  }
  return town;
}
function run(count: number, monsters: number): void {
  const town = scene(count, monsters),
    odin = odinOf(town)!,
    camp = town.world.camp(),
    parts = new Map<string, number>();
  let last = 0,
    name = '';
  const methods = ['fight', 'scheduleAutomatic', 'walk', 'walkTo', 'think', 'resumeOrder'] as const,
    inside = new Map<string, number>(),
    proto = Town.prototype as unknown as Record<string, (...args: unknown[]) => unknown>,
    saved = methods.map((m) => proto[m]);
  let depth = 0;
  methods.forEach((m, i) => {
    proto[m] = function (this: unknown, ...args: unknown[]) {
      const outer = depth++ === 0,
        t = performance.now();
      try {
        return saved[i].apply(this, args);
      } finally {
        --depth;
        if (outer) inside.set(m, (inside.get(m) ?? 0) + performance.now() - t);
      }
    };
  });
  const grid = town.grid as unknown as { path: (...args: unknown[]) => unknown },
    path = grid.path.bind(grid);
  let searches = 0,
    searching = 0;
  grid.path = (...args: unknown[]) => {
    const t = performance.now(),
      result = path(...args);
    searching += performance.now() - t;
    ++searches;
    return result;
  };
  const walks = town.grid as unknown as { rebuild: (...args: unknown[]) => unknown },
    rebuild = walks.rebuild.bind(walks);
  let rebuilds = 0,
    rebuilding = 0;
  walks.rebuild = (...args: unknown[]) => {
    const t = performance.now(),
      result = rebuild(...args);
    rebuilding += performance.now() - t;
    ++rebuilds;
    return result;
  };
  const stops: Point[] = [point(camp.x + 7, camp.y + 1), point(camp.x + 2, camp.y + 8), point(camp.x - 7, camp.y + 2), point(camp.x, camp.y - 3)];
  const warm = 240;
  let total = 0,
    worst = 0;
  for (let i = 0; i < warm + ticks; ++i) {
    if (i % 300 === 0) walkOdin(town, town.grid.nearestWalkable(stops[(i / 300) % stops.length]));
    if (i === warm) {
      inside.clear();
      searches = searching = rebuilds = rebuilding = 0;
      tickProbe.lap = (part) => {
        const now = performance.now();
        if (name) parts.set(name, (parts.get(name) ?? 0) + now - last);
        last = now;
        name = part === 'start' ? 'monsters and upkeep' : part === 'monsters and upkeep' ? 'band' : part === 'band' ? 'people' : part === 'people' ? 'separate people' : 'end of tick';
      };
    }
    // The settlement uses what is brought, so that there is always room to gather more.
    if (i % 60 === 0) town.stock().wood = town.stock().stone = 0;
    const t = performance.now();
    town.advance(dt);
    const took = performance.now() - t;
    if (i >= warm) {
      total += took;
      worst = Math.max(worst, took);
    }
  }
  tickProbe.lap = null;
  methods.forEach((m, i) => (proto[m] = saved[i]));
  const ms = (v: number) => (v / ticks).toFixed(3).padStart(7);
  const alive = town.folk.filter((p: Person) => p.health > 0).length - 1,
    following = town.band.members.length;
  console.log(`\n${count} tree children (${alive} alive, ${following} follow), ${monsters} monsters (${town.beasts.filter((m) => m.health > 0).length} alive), Odin at ${odin.position.x.toFixed(1)},${odin.position.y.toFixed(1)}`);
  const doing = new Map<string, number>();
  for (const p of town.folk) if (p !== odin && p.health > 0) doing.set(Activity[p.activity], (doing.get(Activity[p.activity]) ?? 0) + 1);
  console.log(`  sites: ${town.placed.map((b) => `${Structure[b.kind]} ${b.progress.toFixed(2)}`).join(", ")}; wood ${town.stock().wood}`);
  console.log(`  doing: ${[...doing].map(([k, v]) => `${k} ${v}`).join(', ')}`);
  console.log(`  tick ${ms(total)} ms mean, ${worst.toFixed(2)} ms worst`);
  for (const [part, v] of parts) if (part !== 'end of tick') console.log(`    ${part.padEnd(22)} ${ms(v)}`);
  console.log('  inside the people part:');
  for (const [m, v] of inside) console.log(`    ${m.padEnd(22)} ${ms(v)}`);
  console.log(`  walk grid rebuilt ${rebuilds} times, ${(rebuilding / Math.max(1, rebuilds)).toFixed(2)} ms each (${ms(rebuilding).trim()} ms a tick)`);
  console.log(`    path searches          ${ms(searching)}  (${(searches / ticks).toFixed(2)} a tick)`);
}
const only = process.argv[3]?.split(",").map(Number);
if (only) run(only[0], only[1]);
else for (const monsters of [0, 150]) for (const count of [40, 80, 160]) run(count, monsters);
