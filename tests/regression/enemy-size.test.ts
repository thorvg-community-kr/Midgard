import { describe, expect, it } from 'vitest';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { point } from '../../packages/engine/src/geometry';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { Monster } from '../../packages/engine/src/person';
import type { Town } from '../../packages/engine/src/town';
import { DungeonKind } from '../../packages/engine/src/world-types';
import { monsterHeight } from '../../packages/native-renderer/src/monster-rank-look';

/** A monster of a place of `kind` (the map's own if it has one, else a place lent that kind). */
function monster(town: Town, kind: DungeonKind, rank: MonsterRank): Monster {
  const places = town.map().dungeons();
  let lair = places.findIndex((d) => d.kind === kind);
  if (lair < 0) (places[(lair = places.length - 1)] as { kind: DungeonKind }).kind = kind;
  const m = new Monster(town.nextMonster++, lair, point(10, 10));
  m.rank = rank;
  return m;
}

describe('enemy size', () => {
  it('stands a plain enemy about a tree child tall in a tree-born game, the ranks larger from there', () => {
    const town = newOdinTown(5),
      treeChild = 11.4,
      odin = 34.3;
    for (const kind of [DungeonKind.Cave, DungeonKind.Crypt, DungeonKind.Ruin, DungeonKind.Portal]) {
      const plain = monsterHeight(town, monster(town, kind, MonsterRank.Grunt));
      expect(plain).toBeGreaterThan(treeChild * 0.8);
      expect(plain).toBeLessThan(treeChild * 1.1);
      expect(monsterHeight(town, monster(town, kind, MonsterRank.Brute))).toBeGreaterThan(plain * 1.15);
    }
    expect(monsterHeight(town, monster(town, DungeonKind.Cave, MonsterRank.Guardian))).toBeGreaterThan(odin * 1.4);
  });
});
