import { describe, expect, it } from 'vitest';
import { newOdinTown, odinOf, steerOdin } from '../../packages/engine/src/odin-player';
import { postBand, setShare } from '../../packages/engine/src/odin-band';
import { Calling, Monster, Race, Role, type Person } from '../../packages/engine/src/person';
import { Structure } from '../../packages/engine/src/building-catalog';
import { point, type Point } from '../../packages/engine/src/geometry';
import { addInventory } from '../../packages/engine/src/equipment';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { hardenRaider, rankMonster } from '../../packages/engine/src/monster-ranks';
import { planRaiderApproach } from '../../packages/engine/src/monster-navigation';
import { meleeContact } from '../../packages/engine/src/monster-engagement';
import { WalkGrid } from '../../packages/engine/src/walk-paths';
import { WorldMap } from '../../packages/engine/src/world-map';
import { RoadNetwork } from '../../packages/engine/src/road-network';
import { Terrain } from '../../packages/engine/src/world-types';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { monsterFacing } from '../../packages/native-renderer/src/monster-facing';
import { beforeTick, forgetTicks, presentBetweenTicks, shownPosition } from '../../apps/web/src/native/presented-motion';
import { makeSprout } from '../../packages/engine/src/sprouts';
import type { Town } from '../../packages/engine/src/town';

const dt = 1 / 60;
function shore(count: number, weapon: string): { town: Town; odin: Person; units: Person[] } {
  const town = newOdinTown(5),
    odin = odinOf(town)!,
    camp = town.world.camp();
  town.place(Structure.Tent, camp, 0);
  for (const b of town.placed) b.progress = 1;
  ++town.changes;
  town.stock().food = 4000;
  odin.position = town.grid.nearestWalkable(point(camp.x + 3, camp.y + 1));
  const units = Array.from({ length: count }, (_, i) => {
    const p = town.makePerson(Role.Resident, Calling.Settler, town.grid.nearestWalkable(point(odin.position.x + Math.cos(i * 2.4) * (0.6 + 0.4 * Math.sqrt(i)), odin.position.y + Math.sin(i * 2.4) * (0.6 + 0.4 * Math.sqrt(i)))), Race.TreeBorn);
    expect(addInventory(p, weapon)).toBe(true);
    p.equipment.weapon = p.inventory.findIndex((stack) => stack?.item === weapon) + 1;
    p.autoMode = true;
    town.folk.push(p);
    return p;
  });
  setShare(town, 1);
  return { town, odin, units };
}

describe('units move without jitter', () => {
  it('keeps a crowd following Odin on a straight walk moving on at an even pace, never stopping or stepping back', () => {
    // No raider comes meanwhile, so that only the steering is measured.
    setInvasionDials({ stream: false });
    const { town, odin, units } = shore(12, 'wooden-sword');
    // From the play area's landward side, so that the walk ends before its rim; the crowd comes along.
    const from = town.grid.nearestWalkable(point(town.world.camp().x - 5, town.world.camp().y + 2));
    for (const p of units) p.position = point(p.position.x + from.x - odin.position.x, p.position.y + from.y - odin.position.y);
    odin.position = from;
    // Open grass the whole way (a wood and a crag lie ahead on the shore), so that only the steering is measured.
    for (let y = Math.floor(odin.position.y) - 4; y < odin.position.y + 6; ++y)
      for (let x = Math.floor(odin.position.x) - 4; x < odin.position.x + 18; ++x)
        Object.assign(town.world.at(x, y), { terrain: Terrain.Grass, trees: 0 });
    ++town.changes;
    const last = new Map<Person, Point>(),
      step = new Map<Person, Point>();
    let stops = 0,
      reversals = 0,
      jolt = 0;
    // A crowd that has not settled anywhere yet trails him from his first step (a settled one keeps its ground until he
    // has walked out of it: `unit-behaviour.test.ts`).
    town.band.formedAt = null;
    for (let i = 0; i < 300; ++i) {
      steerOdin(town, point(1, 0.15));
      town.advance(dt);
      // Once the crowd has fallen in behind him (two seconds), every follower walks on with him, at his pace.
      for (const p of units) {
        const was = last.get(p);
        last.set(p, { ...p.position });
        if (!was || i < 120) continue;
        const s = point(p.position.x - was.x, p.position.y - was.y),
          before = step.get(p);
        if (Math.hypot(s.x, s.y) < 0.002) ++stops;
        else if (before && s.x * before.x + s.y * before.y < 0) ++reversals;
        if (before) jolt = Math.max(jolt, Math.hypot(s.x - before.x, s.y - before.y) / Math.hypot(before.x, before.y));
        step.set(p, s);
      }
    }
    resetInvasionDials();
    if (process.env.SHOW_JOLT) console.log('jolt', jolt, stops, reversals);
    expect(stops).toBe(0);
    expect(reversals).toBe(0);
    // From one tick to the next a follower's step changes by less than a twentieth.
    expect(jolt).toBeLessThan(0.05);
  });

  it('leaves monsters that strike from their places round a line standing still', () => {
    const { town, odin } = shore(10, 'wooden-sword');
    for (let i = 0; i < 60; ++i) town.advance(dt);
    postBand(town);
    for (let i = 0; i < 30; ++i) {
      const m = new Monster(town.nextMonster++, 0, town.grid.nearestWalkable(point(odin.position.x + 4 + (i % 6) * 0.5, odin.position.y - 3 + Math.floor(i / 6) * 0.5)));
      m.raider = true;
      m.home = { ...m.position };
      m.prey = town.placed[0].id;
      m.health = m.vigor = 60;
      m.strength = 0.01;
      rankMonster(m, MonsterRank.Swarmer, false);
      hardenRaider(m);
      town.beasts.push(m);
      planRaiderApproach(town, m);
    }
    let planted = 0,
      shoved = 0;
    const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y,
      held = new Map<Monster, { foe: Person; foeAt: Point; at: Point }>();
    for (let i = 0; i < 600; ++i) {
      for (const p of town.folk) if (p.health > 0) { p.health = 1; p.downedAt = -1; }
      town.advance(dt);
      for (const m of town.beasts) {
        const foe = meleeContact(m),
          was = held.get(m);
        // Planted against the same foe, who has not moved: the monster has not moved either.
        if (foe && was && was.foe === foe && same(foe.position, was.foeAt)) {
          ++planted;
          if (!same(m.position, was.at)) ++shoved;
        }
        if (foe) held.set(m, { foe, foeAt: { ...foe.position }, at: { ...m.position } });
        else held.delete(m);
      }
    }
    expect(planted).toBeGreaterThan(300);
    expect(shoved).toBe(0);
  });

  it('cuts the corners of a way across a forest where a straight walk costs no more', () => {
    const map = WorldMap.generate(5, 96, 96);
    for (const tile of map.tiles) {
      tile.terrain = Terrain.Grass;
      tile.trees = 0;
    }
    map.passageCells = undefined;
    // A belt of forest three tiles wide across the way.
    for (let y = 0; y < 30; ++y) for (let x = 14; x < 17; ++x) map.tiles[y * 96 + x].trees = 3;
    const grid = new WalkGrid();
    grid.rebuild(map, new RoadNetwork());
    const from = point(10.5, 8.5),
      to = point(19.5, 13.5);
    expect(grid.path(from, to, true)).toEqual([from, to]);
  });
});

describe('how a monster is drawn', () => {
  it('keeps facing what it strikes while the crowd jostles it from side to side', () => {
    const state = { facing: 1, last: null as Point | null },
      foe = point(11, 9.6);
    const sides: number[] = [];
    for (let i = 0; i < 40; ++i) {
      // Shoved across the vertical line through the figure and back, with no path of its own.
      const at = point(10 + (i % 2 ? 0.04 : -0.04), 10 + (i % 2 ? -0.04 : 0.04));
      sides.push(monsterFacing(state, { position: at, path: [], swingAt: -1, ready: 0, windupUntil: -1 }, i / 60, foe).facing);
    }
    expect(new Set(sides)).toEqual(new Set([1]));
  });

  it('steps without turning while the crowd jostles it slowly with no path of its own', () => {
    const state = { facing: 1, last: null as Point | null },
      // Pushed toward the screen's left at a fifth of a tile a second: a slow jostle, not a walk.
      frames = Array.from({ length: 6 }, (_, i) =>
        monsterFacing(state, { position: point(10 - i * 0.0035, 10 + i * 0.0035), path: [], swingAt: -1, ready: 0, windupUntil: -1 }, i / 60, null));
    expect(frames.slice(1).map((f) => f.walking)).toEqual([true, true, true, true, true]);
    expect(frames.map((f) => f.facing)).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it('turns a walker only for a clear walk the other way', () => {
    const state = { facing: 1, last: null as Point | null };
    // Walking down the screen (toward +x +y), wobbling a hair either side of straight down.
    const sides = Array.from({ length: 20 }, (_, i) => {
      const at = point(10 + i * 0.03, 10 + i * 0.03);
      return monsterFacing(state, { position: at, path: [point(at.x + 1 + (i % 2 ? 0.05 : -0.05), at.y + 1)], swingAt: -1, ready: 0, windupUntil: -1 }, i / 60, null).facing;
    });
    expect(new Set(sides)).toEqual(new Set([1]));
    // Then off to the left of the screen (toward -x): it turns.
    const at = point(11, 11);
    expect(monsterFacing(state, { position: at, path: [point(10, 11.2)], swingAt: -1, ready: 0, windupUntil: -1 }, 1, null).facing).toBe(-1);
  });
});

describe('drawing between ticks', () => {
  it('keeps a displayed point stable and drops old samples across an absence or a reset', () => {
    const town = newOdinTown(5), monster = new Monster(101, -1, point(10, 10));
    town.beasts.push(monster);
    beforeTick(town);
    monster.position = point(10.5, 10);
    presentBetweenTicks(town, .5)();
    const displayed = shownPosition(town, monster);
    expect(displayed).toEqual(point(10.25, 10));
    presentBetweenTicks(town, .75)();
    expect(displayed).toEqual(point(10.25, 10));
    expect(shownPosition(town, monster)).toEqual(point(10.375, 10));

    town.beasts.pop();
    beforeTick(town);
    town.beasts.push(monster);
    presentBetweenTicks(town, .5)();
    expect(shownPosition(town, monster)).toBe(monster.position);
    beforeTick(town);
    monster.position = point(11, 10);
    forgetTicks(town);
    presentBetweenTicks(town, .5)();
    expect(shownPosition(town, monster)).toBe(monster.position);
  });

  it('interpolates the feet of small units along with Odin and guardians', () => {
    const town = newOdinTown(5), odin = odinOf(town)!, at = { ...odin.position };
    const child = makeSprout(town, 0, { ...at });
    const small = new Monster(101, -1, { ...at }), boss = new Monster(102, -1, { ...at });
    boss.rank = MonsterRank.Guardian;
    town.beasts.push(small, boss);
    beforeTick(town);
    for (const unit of [odin, child, small, boss]) unit.position = point(at.x + .2, at.y);
    const restore = presentBetweenTicks(town, .5);
    for (const unit of [odin, child, small, boss]) expect(unit.position.x).toBeCloseTo(at.x + .1, 4);
    restore();
    for (const unit of [odin, child, small, boss]) expect(unit.position.x).toBeCloseTo(at.x + .2);
  });
  it('draws a walker part of the way through its last step and puts it back', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      start = { ...odin.position };
    beforeTick(town);
    odin.position = point(start.x + 0.04, start.y);
    const back = presentBetweenTicks(town, 0.25);
    expect(odin.position.x).toBeCloseTo(start.x + 0.01, 4);
    back();
    expect(odin.position).toEqual(point(start.x + 0.04, start.y));
    // A leap (a return to the camp) is drawn where it lands.
    beforeTick(town);
    odin.position = point(start.x + 5, start.y);
    presentBetweenTicks(town, 0.25)();
    const leapt = presentBetweenTicks(town, 0.25);
    expect(odin.position).toEqual(point(start.x + 5, start.y));
    leapt();
  });
});
