// Workers and fighters (the user, 2026-12-03: "Should fighters all come out random?" ... "Fighter → costs resources /
// worker → no resource cost."). Odin gives a tree life as a worker, free, or as a fighter, paid from the stores for every
// child the tree gives, at the moment they stand up. A fighter's kind is drawn at its birth among the open fighting
// kinds, by `hash01` of the world's seed and its id, each kind weighted 1 and a quarter more for every pick the player
// has made of that kind's own rows, so taking a kind's cards tilts the births toward it. Nothing is saved.
import { Product } from './building-catalog';
import { hash01 } from './numeric';
import { favourOf } from './hero-favour';
import { armsVariety, varietyFor } from './kind-varieties';
import { sproutGearRules } from './sprout-gear';
import { openTypes, perkCount, perkRows, breakerRows } from './odin-perks';
import { fromPool, poolAmount } from './odin-pouch';
import type { Town } from './town';
import type { TownState } from './town-state';
import { birthChoice, fighterTypes, type BirthChoice, type UnitType } from './unit-types';

export const fighterRules = {
  /** What one fighter costs from the stores; a worker costs nothing. Wood only since 2026-12-06: the play area's few
   * rocks left the stores short of stone by day 5 with wood piling up, so no fighter could be made (it was 3 wood, 1 stone). */
  cost: { wood: 3, stone: 0 },
  /** A tree that gives several at once costs this much more for each further child (the user, 2026-12-05). */
  more: 1.5,
  /** Each open fighting kind's weight, and what each pick of its own rows adds. */
  weight: 1,
  perPick: 0.25,
};
/** How many picks the player has made of a kind's own rows: its strength row, its Tough, Fleet and Quick rows, its
 * skill drill, Disengage, mastery and the rows only that kind can use. */
export function kindPicks(town: TownState, kind: UnitType): number {
  let picks = 0;
  for (const row of perkRows()) {
    if (row.kind !== 'units' || row.id in breakerRows) continue;
    if (row.id === 'units:' + kind || row.id.endsWith('-' + kind) || (row.requires?.includes('type:' + kind) ?? false))
      picks += perkCount(town, row.id);
  }
  return picks;
}
/** The open fighting kinds with their weights. */
export function fighterWeights(town: TownState): { kind: UnitType; weight: number }[] {
  const open = openTypes(town);
  return fighterTypes.filter((kind) => open.includes(kind))
    .map((kind) => ({ kind, weight: fighterRules.weight + fighterRules.perPick * kindPicks(town, kind) }));
}
/** The kind a fighter with id `id` is born as. The gods joined tilt it toward what they favour (`hero-favour.ts`): a
 * warrior by its weapons' favour over their lot (the weapon is then drawn by it, `armsLot`), an archer or a mage by the
 * favour of the variety this id would have as one (`varietyFor`). With no god joined every favour is 1. */
export function fighterKind(town: TownState, id: number): UnitType {
  const seed = town.world.seed(),
    weights = fighterWeights(town).map(({ kind, weight }) => ({
      kind,
      weight: weight * (kind === 'warrior'
        ? sproutGearRules.arms.warrior.reduce((sum, [arm, share]) => sum + share * favourOf(town, armsVariety(arm)), 0)
        : favourOf(town, varietyFor(seed, id, kind))),
    }));
  if (!weights.length) return 'warrior';
  let at = hash01(town.world.seed(), id, 0xf16e) * weights.reduce((sum, w) => sum + w.weight, 0);
  for (const w of weights) if ((at -= w.weight) < 0) return w.kind;
  return weights[weights.length - 1].kind;
}
/** What `units` fighters cost. */
export function fightersCost(units: number): { wood: number; stone: number } {
  const times = units <= 0 ? 0 : fighterRules.more ** (units - 1);
  return { wood: Math.ceil(fighterRules.cost.wood * times), stone: Math.ceil(fighterRules.cost.stone * times) };
}
/** What the stores lack for `units` children of the toggled choice: 'wood', 'stone', or null when nothing is lacking. */
export function birthShort(town: TownState, units: number, choice: BirthChoice = birthChoice(town)): 'wood' | 'stone' | null {
  if (choice !== 'fighter' || units <= 0) return null;
  const cost = fightersCost(units), stores = town as unknown as Town;
  if (poolAmount(stores, Product.Wood) < cost.wood) return 'wood';
  if (poolAmount(stores, Product.Stone) < cost.stone) return 'stone';
  return null;
}
/** The small line beside Odin when the stores lack a fighter's cost. */
export const shortNote = (short: 'wood' | 'stone'): string => (short === 'wood' ? 'Not enough wood' : 'Not enough stone');
/** Pays for `units` children of the toggled choice; false, and nothing paid, when the stores lack it. */
export function payBirth(town: Town, units: number): boolean {
  if (birthShort(town, units)) return false;
  if (birthChoice(town) !== 'fighter') return true;
  const cost = fightersCost(units);
  fromPool(town, Product.Wood, cost.wood);
  fromPool(town, Product.Stone, cost.stone);
  return true;
}
