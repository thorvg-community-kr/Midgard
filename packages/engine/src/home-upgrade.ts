// Homes grow by the player's hand (the user, 2026-12-02: "limit each tent to 5, the starting headcount 10, +5 when a
// tent is set up; the tent upgrade not automatic but upgradable by a manual button → upgrade button → resources
// consumed → headcount +3"): a home's window has Upgrade, which pays from the stores and makes it the next home of the
// catalog, a tent a cottage, a cottage a townhouse, a townhouse a manor, each step two more places (it was three). Nothing new is
// saved: the step is the building's kind.
import { Product, Structure, structureSpec } from './building-catalog';
import { f32 } from './numeric';
import { fromPool } from './odin-pouch';
import { rebuildGround } from './play-area';
import { coverDeposits } from './mining';
import { walkingObstacles, type Building } from './town-models';
import { isPlayerBuilding } from './faction';
import type { Town } from './town';

/** The homes in the order they grow, and what each step costs from the stores (wood, stone): dearer every step. */
export const homeUpgradeRules = {
  steps: [Structure.Tent, Structure.Cottage, Structure.Townhouse, Structure.Manor] as readonly Structure[],
  costs: [
    { wood: 15, stone: 5 },
    { wood: 30, stone: 15 },
    { wood: 50, stone: 30 },
  ] as const,
};
/** The home `kind` grows into next, or null at the last step or for anything that is no home. */
export function nextHome(kind: Structure): Structure | null {
  const at = homeUpgradeRules.steps.indexOf(kind);
  return at >= 0 && at + 1 < homeUpgradeRules.steps.length ? homeUpgradeRules.steps[at + 1] : null;
}
/** What the next step of this home costs, or null when it has none. */
export function upgradeCost(kind: Structure): { wood: number; stone: number } | null {
  const at = homeUpgradeRules.steps.indexOf(kind);
  return nextHome(kind) === null ? null : homeUpgradeRules.costs[at];
}
/** Why the home cannot grow now, or null when it can. */
export function upgradeProblem(town: Town, b: Building): string | null {
  const next = nextHome(b.kind), cost = upgradeCost(b.kind);
  if (next === null || !cost) return 'It is as large as it grows';
  if (!b.built()) return 'Finish it first';
  const stock = town.stock();
  if (stock.wood < cost.wood || stock.stone < cost.stone) return 'Not enough in the stores';
  if (!town.roomToGrow(b, next)) return 'No room to grow here';
  return null;
}
/** Pays from the stores and makes the home the next one. False when it cannot grow now. */
export function upgradeHome(town: Town, id: number): boolean {
  const b = town.building(id);
  if (!b || !isPlayerBuilding(b) || upgradeProblem(town, b)) return false;
  const next = nextHome(b.kind)!, cost = upgradeCost(b.kind)!, from = structureSpec(b.kind);
  fromPool(town, Product.Wood, cost.wood);
  fromPool(town, Product.Stone, cost.stone);
  const shift = f32(f32(structureSpec(next).size - from.size) / 2);
  b.replaced = [{ kind: b.kind, variant: b.variant, dx: shift, dy: shift }];
  b.kind = next;
  if (shift > 0) {
    coverDeposits(town.world, b.footprint());
    rebuildGround(town, walkingObstacles(town.placed));
  }
  b.growth = 0;
  b.version = (b.version + 1) >>> 0;
  town.notify(`${from.name} grew into a ${structureSpec(next).name}`);
  ++town.changes;
  return true;
}
