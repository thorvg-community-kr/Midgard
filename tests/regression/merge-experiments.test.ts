// Merging, worker and fighter births, and mashing (`experiments.ts`, `fighter-births.ts`).
import { afterEach, describe, expect, it } from 'vitest';
import { setExperiments } from '../../packages/engine/src/experiments';
import { distance, point } from '../../packages/engine/src/geometry';
import { actOn, performAct } from '../../packages/engine/src/odin-act';
import { choosePerk, refreshPerks } from '../../packages/engine/src/odin-perks';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { holdGiveLife, pressGiveLife, makeSprout, sproutCount, TreeSpecies, treeSpecies } from '../../packages/engine/src/sprouts';
import { chooseBirth, unitTypeOf } from '../../packages/engine/src/unit-types';
import { Product } from '../../packages/engine/src/building-catalog';
import { intoPool, poolAmount } from '../../packages/engine/src/odin-pouch';
import { mergeKey } from '../../packages/engine/src/sprout-merge';
import { fighterKind } from '../../packages/engine/src/fighter-births';
import { sproutTier } from '../../packages/engine/src/sprout-merge';
import { Town } from '../../packages/engine/src/town';
import { treePosition } from '../../packages/engine/src/world-map';

const advance = (town: Town, seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 10); ++i) town.advance(0.1);
};
/** Odin beside the nearest green fir: its cell. */
function byTree(town: Town): number {
  const map = town.world,
    odin = odinOf(town)!;
  let best = -1,
    gap = Infinity,
    foot = point();
  for (let y = 0; y < map.height(); y++)
    for (let x = 0; x < map.width(); x++) {
      const trees = map.at(x, y).trees;
      if (!trees || treeSpecies(map, x, y, trees - 1) !== TreeSpecies.GreenFir) continue;
      const at = treePosition(map, x, y, trees - 1),
        d = distance(at, odin.position);
      if (d < gap) [best, gap, foot] = [y * map.width() + x, d, at];
    }
  odin.position = town.grid.nearestWalkable(point(foot.x + 0.6, foot.y + 0.6));
  town.beasts.length = 0;
  return best;
}
const press = (town: Town, cell: number) => {
  const act = actOn(town, 'tree', cell)!;
  performAct(town, act);
  advance(town, 0.2);
};
afterEach(() => setExperiments({ arena: false, merge: false, mashing: false }));

describe('merging fours', () => {
  it('loads an older tree child as the first tier and keeps a merged one', () => {
    setExperiments({ arena: false, merge: true, mashing: false });
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      p = makeSprout(town, TreeSpecies.GreenFir, odin.position, 'warrior');
    expect(sproutTier(p)).toBe(1);
    p.level = 3;
    refreshPerks(town);
    expect(sproutTier(p)).toBe(3);
    // A tier counts with the merging switched off: a child may be born at it (`bornTier`).
    setExperiments({ arena: false, merge: false, mashing: false });
    expect(sproutTier(p)).toBe(3);
  });
});

describe('worker and fighter births', () => {
  // The user, 2026-12-03: "Fighter → costs resources / worker → no resource cost."
  it('gives a worker free, and a fighter only when the stores pay 6 wood and 2 stone, the tree kept when they cannot', () => {
    setExperiments({ arena: false, merge: false, mashing: false });
    const town = newOdinTown(5);
    let cell = byTree(town);
    performAct(town, actOn(town, 'tree', cell)!);
    advance(town, 1.5);
    expect(sproutCount(town)).toBe(1);
    chooseBirth(town, 'fighter');
    cell = byTree(town);
    const act = actOn(town, 'tree', cell)!;
    expect(act.note).toBe('Not enough wood');
    expect(performAct(town, act)).toBe(false);
    advance(town, 1.5);
    expect(sproutCount(town)).toBe(1);
    expect(town.world.at(cell % town.world.width(), Math.floor(cell / town.world.width())).trees).toBeGreaterThan(0);
    intoPool(town, Product.Wood, 7);
    intoPool(town, Product.Stone, 2);
    performAct(town, actOn(town, 'tree', cell)!);
    advance(town, 1.5);
    expect(sproutCount(town)).toBe(2);
    expect(poolAmount(town, Product.Wood)).toBe(1);
    expect(poolAmount(town, Product.Stone)).toBe(0);
    expect(town.folk.filter((p) => p.health > 0 && unitTypeOf(p) !== 'worker' && p !== odinOf(town)).length).toBe(1);
  });
  it('draws fighters by the kinds alone until a god joins, then favours what the god favours', () => {
    const town = newOdinTown(5),
      mages = () => Array.from({ length: 300 }, (_, i) => fighterKind(town, 10_000 + i)).filter((k) => k === 'mage').length;
    const plain = mages();
    expect(plain).toBeGreaterThan(70);
    expect(plain).toBeLessThan(130);
    town.told.push('aesir:loki');
    expect(mages()).toBeGreaterThan(plain * 1.3);
  });
  it('merges fighters only with the same weapon', () => {
    const town = newOdinTown(5),
      at = odinOf(town)!.position,
      kids = Array.from({ length: 40 }, () => makeSprout(town, TreeSpecies.GreenFir, at, 'warrior')),
      keys = new Set(kids.map((p) => mergeKey(town, p)));
    // Four weapons by lot: a sword never merges with an axe.
    expect(keys.size).toBe(4);
  });
});

describe('mashing', () => {
  // The user, 2026-12-01: "the one where mashing builds buildings or gives life → make it the default."
  it('gives a tree life by eight presses, a step each, and a giving let go eases back unpressed', () => {
    setExperiments({ arena: false, merge: false, mashing: true });
    const town = newOdinTown(5),
      cell = byTree(town);
    performAct(town, actOn(town, 'tree', cell)!);
    holdGiveLife(town, false);
    advance(town, 0.2);
    for (let i = 1; i <= 7; ++i) {
      expect(pressGiveLife(town, cell)).toBe(true);
      advance(town, 0.2);
      expect(town.giving?.done).toBe(i / 8);
    }
    expect(sproutCount(town)).toBe(0);
    pressGiveLife(town, cell);
    advance(town, 0.2);
    expect(sproutCount(town)).toBe(1);
    // Two presses on the next tree, then let be: it is kept a moment, then nothing is given.
    const next = byTree(town);
    performAct(town, actOn(town, 'tree', next)!);
    holdGiveLife(town, false);
    advance(town, 0.2);
    pressGiveLife(town, next);
    advance(town, 0.3);
    expect(town.giving?.done).toBe(0.125);
    advance(town, 1);
    expect(town.giving).toBeNull();
    expect(sproutCount(town)).toBe(1);
  });
  it('gives a tree life by the earlier hold with mashing on, and never by himself', () => {
    setExperiments({ arena: false, merge: false, mashing: true });
    const town = newOdinTown(5),
      cell = byTree(town);
    performAct(town, actOn(town, 'tree', cell)!);
    advance(town, 0.5);
    expect(sproutCount(town)).toBe(0);
    advance(town, 1);
    expect(sproutCount(town)).toBe(1);
    // Left be beside another tree, he gives it no life (the user: "The only thing done automatically is attacking.").
    byTree(town);
    advance(town, 3);
    expect(sproutCount(town)).toBe(1);
  });
});
