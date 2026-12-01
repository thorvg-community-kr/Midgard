// The training ground. The user, 2026-12-02: "Not the way units get stronger [through level cards]. Let units get
// stronger through buildings: a training ground." So the strengthenings the level cards gave the tree children (`units:`
// rows of `odin-perks.ts`: every unit's health and blows, workers' speed, each kind's strength, the blows' areas, the
// shields, the masteries, stone and iron gear) are bought here, with the stores' wood and stone, at the training yard
// (`Structure.TrainingYard`, the residents' old yard and its art, opened by the Training set). A level bought is one
// `train:<row>` entry of `town.told`, read wherever the row's level is read (`perkCount`), so a save stays compatible
// and the `perk:units:*` entries an older save earned by its cards keep their effect. Every living and future unit of
// the kind takes it at once.
import { Product, Structure } from './building-catalog';
import { fromPool } from './odin-pouch';
import { canTrain, perkCount, perkRows, refreshPerks, trainMark, birthMake, type PerkSpec } from './odin-perks';
import { isPlayerBuilding } from './faction';
import { isTreeBorn } from './sprout-rules';
import { raiseGear, restoreBirthGear } from './sprout-gear';
import type { Town } from './town';

export const trainingRules = {
  /** The first level's wood and stone, and how much dearer each further level of the same row is (rounded to fives). */
  wood: 20,
  stone: 10,
  rise: 1.5,
  /** A skill drill's first level (`units:skill-<kind>`), rising the same way. */
  drillWood: 40,
  drillStone: 30,
  /** Gear is dearer: stone gear, then iron gear. */
  gear: { 'units:stone': [60, 60], 'units:iron': [120, 160] } as Record<string, readonly [number, number]>,
};
/** A standing training yard of Odin's: the upgrades can be bought. */
export const trainingOpen = (town: Town): boolean =>
  town.placed.some((b) => b.kind === Structure.TrainingYard && b.built() && isPlayerBuilding(b));
/** The rows the training ground offers now, in the catalog's order. */
export const trainingRows = (town: Town): PerkSpec[] => perkRows().filter((row) => row.kind === 'units' && canTrain(town, row));
/** The wood and stone the next level of `row` costs. */
export function trainingCost(town: Town, row: PerkSpec): { wood: number; stone: number } {
  const gear = trainingRules.gear[row.id];
  if (gear) return { wood: gear[0], stone: gear[1] };
  const k = Math.pow(trainingRules.rise, perkCount(town, row.id)), drill = row.id.startsWith('units:skill-'),
    five = (n: number) => Math.round(n / 5) * 5;
  return {
    wood: five((drill ? trainingRules.drillWood : trainingRules.wood) * k),
    stone: five((drill ? trainingRules.drillStone : trainingRules.stone) * k),
  };
}
/** True when the stores hold the next level's cost. */
export function affordable(town: Town, row: PerkSpec): boolean {
  const cost = trainingCost(town, row), stock = town.stock();
  return stock.wood >= cost.wood && stock.stone >= cost.stone;
}
/** Buys the next level of `row`: pays from the stores and takes it at once. False when it cannot be bought now. */
export function train(town: Town, id: string): boolean {
  const row = trainingRows(town).find((r) => r.id === id);
  if (!row || !trainingOpen(town) || !affordable(town, row)) return false;
  const cost = trainingCost(town, row);
  fromPool(town, Product.Wood, cost.wood);
  fromPool(town, Product.Stone, cost.stone);
  town.told.push(trainMark + id);
  if (id === 'units:stone' || id === 'units:iron')
    for (const p of town.folk) if (isTreeBorn(p) && p.health > 0) raiseGear(p, birthMake(town));
  if (id === 'units:shields') restoreBirthGear(town);
  refreshPerks(town);
  return true;
}
