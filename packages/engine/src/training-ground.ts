// The training ground. The user, 2026-12-02: "Not the way units get stronger [through level cards]. Let units get
// stronger through buildings: a training ground.", then "Training ground → just make it separate attack/health upgrades,
// simply." So it sells two rows for every tree child, Attack (`units:blow`) and Health (`units:health`), without end, with
// the stores' wood and stone at the training yard (`Structure.TrainingYard`, opened by the Training set); every other
// strengthening is a level card of its kind (`odin-perks.ts`). A level bought is one `train:<row>` entry of `town.told`,
// read wherever the row's level is read (`perkCount`), so an older save's `train:` entries of any row keep counting.
import { Product, Structure } from './building-catalog';
import { fromPool } from './odin-pouch';
import { canTrain, perkCount, perkRows, refreshPerks, trainMark, type PerkSpec } from './odin-perks';
import { isPlayerBuilding } from './faction';
import type { Town } from './town';

export const trainingRules = {
  /** The first level's wood and stone, and how much dearer each further level of the same row is (rounded to fives). */
  wood: 20,
  stone: 10,
  rise: 1.5,
};
/** A standing training yard of Odin's: the upgrades can be bought. */
export const trainingOpen = (town: Town): boolean =>
  town.placed.some((b) => b.kind === Structure.TrainingYard && b.built() && isPlayerBuilding(b));
/** The rows the training ground offers now, in the catalog's order. */
export const trainingRows = (town: Town): PerkSpec[] => perkRows().filter((row) => canTrain(town, row));
/** The wood and stone the next level of `row` costs. */
export function trainingCost(town: Town, row: PerkSpec): { wood: number; stone: number } {
  const k = Math.pow(trainingRules.rise, perkCount(town, row.id)), five = (n: number) => Math.round(n / 5) * 5;
  return { wood: five(trainingRules.wood * k), stone: five(trainingRules.stone * k) };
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
  refreshPerks(town);
  return true;
}
