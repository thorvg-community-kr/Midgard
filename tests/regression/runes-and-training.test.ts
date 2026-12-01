// Odin's own upgrades are runes, and the tree children grow stronger at the training ground, never by a level card
// (the user, 2026-12-02). An older save's `perk:odin:*`, `perk:mana:*` and `perk:units:*` entries keep their effect.
import { afterEach, describe, expect, it } from 'vitest';
import { Product, Structure } from '../../packages/engine/src/building-catalog';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { point } from '../../packages/engine/src/geometry';
import { intoPool } from '../../packages/engine/src/odin-pouch';
import { canTake, perkRows, perkSpec, refreshPerks } from '../../packages/engine/src/odin-perks';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { runeLevel } from '../../packages/engine/src/odin-runes';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { train, trainingCost } from '../../packages/engine/src/training-ground';
import { Building } from '../../packages/engine/src/town-models';

const only = (on: Record<string, boolean> = {}) =>
  setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), ...on });
afterEach(() => only());

describe('runes', () => {
  it("counts an older save's Odin rows as levels of the rune they now belong to", () => {
    const town = newOdinTown(5), odin = odinOf(town)!;
    town.told.push('perk:odin:health', 'perk:rune:healing', 'perk:odin:pull', 'perk:mana:most');
    refreshPerks(town);
    expect([runeLevel(town, 'rune:healing'), runeLevel(town, 'rune:gather'), runeLevel(town, 'rune:mana')]).toEqual([2, 1, 1]);
    expect(odin.boost?.health).toBe(1.5);
  });
  it('offers runes on the level cards and never a row that strengthens the tree children', () => {
    const town = newOdinTown(5);
    expect(canTake(town, perkSpec('rune:quick')!)).toBe(true);
    expect(perkRows().filter((row) => row.kind === 'units').some((row) => canTake(town, row))).toBe(false);
    expect(canTake(town, perkSpec('odin:health')!)).toBe(false);
  });
});
describe('the training ground', () => {
  it('raises every tree child at once, paid with the stores, and only with a training yard standing', () => {
    const town = newOdinTown(5), odin = odinOf(town)!;
    const child = makeSprout(town, TreeSpecies.GreenFir, { ...odin.position }, 'worker');
    intoPool(town, Product.Wood, 100);
    intoPool(town, Product.Stone, 100);
    expect(train(town, 'units:health')).toBe(false);
    const yard = new Building(town.nextId++, Structure.TrainingYard, town.grid.nearestWalkable(point(odin.position.x + 4, odin.position.y)), 0, 0);
    yard.progress = 1;
    town.placed.push(yard);
    const before = child.vitalityMultiplier(), wood = town.stock().wood;
    expect(trainingCost(town, perkSpec('units:health')!)).toEqual({ wood: 20, stone: 10 });
    expect(train(town, 'units:health')).toBe(true);
    expect(+(child.vitalityMultiplier() / before).toFixed(2)).toBe(1.25);
    expect(wood - town.stock().wood).toBe(20);
    // The next level costs half again.
    expect(trainingCost(town, perkSpec('units:health')!)).toEqual({ wood: 30, stone: 15 });
  });
});
