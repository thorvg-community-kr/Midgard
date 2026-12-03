import { describe, expect, it } from 'vitest';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { DungeonKind } from '../../packages/engine/src/world-types';
import { peopleNear, unitsMoved } from '../../packages/engine/src/nearby-units';
import { point } from '../../packages/engine/src/geometry';
import type { Person } from '../../packages/engine/src/person';
import type { TownState } from '../../packages/engine/src/town-state';
import { monsterKind } from '../../packages/native-renderer/src/monster-figures';
import { SceneNode, ShapeNode } from '../../packages/native-renderer/src/paint';

// What keeps a frame of the endless defence within its budget, told without timing (studies/perf/frame.browser.mjs).
describe('frame budget', () => {
  it('a horde of one kind and rank shares its art, so its pictures are shared (monster-cards.ts)', () => {
    for (const lair of [DungeonKind.Cave, DungeonKind.Ruin, DungeonKind.Portal, DungeonKind.Crypt])
      for (const rank of [MonsterRank.Swarmer, MonsterRank.Grunt, MonsterRank.Brute, MonsterRank.Spitter]) {
        const kinds = new Set<string | null>();
        for (let id = 0; id < 200; ++id) kinds.add(monsterKind(lair, rank).dress(id, rank).skin.signature());
        expect(kinds.has(null)).toBe(false);
        expect(kinds.size).toBeLessThanOrEqual(3);
      }
  });
  it('a paint given the place and opacity it already has is not changed, so nothing above it is sent again', () => {
    const scene = new SceneNode(),
      shape = new ShapeNode().moveTo(0, 0).lineTo(4, 0).lineTo(0, 4).close();
    scene.add(shape);
    shape.transform([1, 0, 3, 0, 1, 5, 0, 0, 1]).opacity(200);
    const version = shape.version;
    shape.transform([1, 0, 3, 0, 1, 5, 0, 0, 1]).opacity(200);
    expect(shape.version).toBe(version);
    shape.transform([1, 0, 3.5, 0, 1, 5, 0, 0, 1]);
    expect(shape.version).toBe(version + 1);
  });
  it('a raider looking for prey offers only those within its scent to its test', () => {
    const folk = [1, 3.999, 4, 4.001, 5.5, 7].map((x, id) => ({ id, position: point(10 + x, 10) }) as unknown as Person);
    const town = { folk, beasts: [], animals: [] } as unknown as TownState,
      at = point(10, 10),
      offered: number[] = [];
    const prey = (p: Person) => {
      offered.push(p.id);
      return true;
    };
    expect(peopleNear(town, at, 4, prey, true).map((p) => p.id)).toEqual([0, 1]);
    expect(offered).toEqual([0, 1]);
  });
  it('finds live prey in roster order across 32-person boundaries', () => {
    const folk = Array.from({ length: 100 }, (_, id) => ({
      id, health: 1, position: point(id % 2 ? 20 : -20, id % 3 ? -20 : 20),
    }) as Person);
    for (const id of [0, 31, 32, 63, 64, 95, 96, 99]) folk[id].position = point(id % 2 ? -1 : 1, 0);
    folk[98].position = point(4, 0);
    const town = { folk, beasts: [], animals: [] } as unknown as TownState;
    const nearby = () => peopleNear(town, point(0, 0), 4, p => p.health > 0, true).map(p => p.id);
    expect(nearby()).toEqual([0, 31, 32, 63, 64, 95, 96, 99]);
    folk[32].health = 0;
    folk[98].position = point(3.5, 0);
    expect(nearby()).toEqual([0, 31, 63, 64, 95, 96, 98, 99]);
    expect(peopleNear(town, point(50, 0), 1, undefined, true)).toEqual([]);
  });
  it('preserves roster order and excludes unindexed people until the next spatial update', () => {
    const folk = [8, 1, NaN, 5].map((x, id) => ({ id, position: point(x, 1) } as Person));
    const town = { folk, beasts: [], animals: [] } as unknown as TownState;
    const crowd = () => peopleNear(town, point(4, 1), 12).map(p => p.id);
    expect(crowd()).toEqual([0, 1, 3]);
    folk[2].position = point(3, 1);
    expect(crowd()).toEqual([0, 1, 3]);
    unitsMoved(town);
    expect(crowd()).toEqual([0, 1, 2, 3]);
    expect(peopleNear(town, point(1, 1), 0).map(p => p.id)).toEqual([1, 2]);
  });
});
