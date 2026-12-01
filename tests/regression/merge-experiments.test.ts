// The experiments of merging fours, random births and mashing (`experiments.ts`), each switched on here.
import { afterEach, describe, expect, it } from 'vitest';
import { setExperiments } from '../../packages/engine/src/experiments';
import { distance, point } from '../../packages/engine/src/geometry';
import { actOn, performAct } from '../../packages/engine/src/odin-act';
import { choosePerk, refreshPerks } from '../../packages/engine/src/odin-perks';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { carryLimit, packLimit } from '../../packages/engine/src/carried-resources';
import { birthPair, bornType, holdGiveLife, isSprout, pressGiveLife, makeSprout, sproutCount, TreeSpecies, treeSpecies } from '../../packages/engine/src/sprouts';
import { toggleType } from '../../packages/engine/src/unit-types';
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
afterEach(() => setExperiments({ arena: false, merge: false, randomBirth: false, mashing: false }));

describe('merging fours', () => {
  it('makes four workers standing together one of the next tier, freeing three places', () => {
    setExperiments({ arena: false, merge: true, randomBirth: false, mashing: false });
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      at = town.grid.nearestWalkable(point(odin.position.x + 3, odin.position.y));
    for (let i = 0; i < 4; ++i) makeSprout(town, TreeSpecies.GreenFir, at, 'worker');
    advance(town, 1.5);
    const kids = town.folk.filter((p) => isSprout(p) && p.health > 0);
    expect(kids.length).toBe(1);
    expect(sproutTier(kids[0])).toBe(2);
    // Three and a half times a worker's health, and it carries four.
    expect(kids[0].unitStats!.health).toBeCloseTo(1.4, 5);
    expect(packLimit(kids[0])).toBe(4);
    expect(carryLimit(kids[0])).toBeGreaterThan(0);
  });
  it('merges nothing of different kinds, and nothing with the switch off', () => {
    setExperiments({ arena: false, merge: true, randomBirth: false, mashing: false });
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      at = town.grid.nearestWalkable(point(odin.position.x + 3, odin.position.y));
    for (const type of ['worker', 'worker', 'worker', 'warrior'] as const) makeSprout(town, TreeSpecies.GreenFir, at, type);
    advance(town, 1.5);
    expect(sproutCount(town)).toBe(4);
    setExperiments({ arena: false, merge: false, randomBirth: false, mashing: false });
    makeSprout(town, TreeSpecies.GreenFir, at, 'warrior');
    makeSprout(town, TreeSpecies.GreenFir, at, 'warrior');
    makeSprout(town, TreeSpecies.GreenFir, at, 'warrior');
    advance(town, 1.5);
    expect(sproutCount(town)).toBe(7);
  });
  it('loads an older tree child as the first tier and keeps a merged one', () => {
    setExperiments({ arena: false, merge: true, randomBirth: false, mashing: false });
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      p = makeSprout(town, TreeSpecies.GreenFir, odin.position, 'warrior');
    expect(sproutTier(p)).toBe(1);
    p.level = 3;
    refreshPerks(town);
    expect(sproutTier(p)).toBe(3);
    setExperiments({ arena: false, merge: false, randomBirth: false, mashing: false });
    expect(sproutTier(p)).toBe(1);
  });
});

describe('random births', () => {
  it('gives workers while they are fewer than a third, then the chosen of the two kinds drawn for the day', () => {
    setExperiments({ arena: false, merge: false, randomBirth: true, mashing: false });
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    expect(bornType(town)).toBe('worker');
    choosePerk(town, 'type:warrior');
    choosePerk(town, 'type:archer');
    for (let i = 0; i < 6; ++i) makeSprout(town, TreeSpecies.GreenFir, odin.position, 'warrior');
    expect(bornType(town)).toBe('worker');
    for (let i = 0; i < 3; ++i) makeSprout(town, TreeSpecies.GreenFir, odin.position, 'worker');
    // The user, 2026-12-01: "Let's have 2 candidates come out at random." Two kinds, and the chosen one is born.
    const pair = birthPair(town);
    expect(pair[0]).not.toBe(pair[1]);
    toggleType(town, pair[1]);
    expect(bornType(town)).toBe(pair[1]);
  });
});

describe('mashing', () => {
  // The user, 2026-12-01: "the one where mashing builds buildings or gives life → make it the default."
  it('gives a tree life by four presses, a step each, and a giving let go eases back unpressed', () => {
    setExperiments({ arena: false, merge: false, randomBirth: false, mashing: true });
    const town = newOdinTown(5),
      cell = byTree(town);
    performAct(town, actOn(town, 'tree', cell)!);
    holdGiveLife(town, false);
    advance(town, 0.2);
    for (let i = 1; i <= 3; ++i) {
      expect(pressGiveLife(town, cell)).toBe(true);
      advance(town, 0.2);
      expect(town.giving?.done).toBe(i / 4);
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
    expect(town.giving?.done).toBe(0.25);
    advance(town, 1);
    expect(town.giving).toBeNull();
    expect(sproutCount(town)).toBe(1);
  });
  it('gives a tree life by the earlier hold with mashing on, and never by himself', () => {
    setExperiments({ arena: false, merge: false, randomBirth: false, mashing: true });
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
  it('fells a tree at the sixth stroke, and Odin left be fells nothing', () => {
    setExperiments({ arena: false, merge: false, randomBirth: false, mashing: true });
    const town = newOdinTown(5),
      cell = byTree(town),
      trees = town.world.tiles[cell].trees;
    // With no mana left, a press on the tree fells it.
    odinOf(town)!.purse = 1e6;
    const act = actOn(town, 'tree', cell)!;
    expect(act.kind).toBe('fell');
    advance(town, 3);
    expect(town.world.tiles[cell].trees).toBe(trees);
    for (let i = 0; i < 5; ++i) press(town, cell);
    expect(town.world.tiles[cell].trees).toBe(trees);
    press(town, cell);
    expect(town.world.tiles[cell].trees).toBe(trees - 1);
  });
  it('counts no more than about eight presses a second', () => {
    setExperiments({ arena: false, merge: false, randomBirth: false, mashing: true });
    const town = newOdinTown(5),
      cell = byTree(town);
    odinOf(town)!.purse = 1e6;
    const trees = town.world.tiles[cell].trees;
    // Six presses within one tick land one stroke.
    for (let i = 0; i < 6; ++i) performAct(town, actOn(town, 'tree', cell)!);
    advance(town, 0.2);
    for (let i = 0; i < 4; ++i) press(town, cell);
    expect(town.world.tiles[cell].trees).toBe(trees);
    press(town, cell);
    expect(town.world.tiles[cell].trees).toBe(trees - 1);
  });
});
