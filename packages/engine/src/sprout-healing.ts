import { CombatCue } from './combat-events';
import { combatItem } from './equipment';
import { sameFaction } from './faction';
import { within, woundedNear } from './nearby-units';
import { f32 } from './numeric';
import { isOdin } from './odin-identity';
import { Activity, type Person } from './person';
import { isTreeBorn, sproutCombatRules } from './sprout-rules';
import { beginSwing } from './swing';
import type { TownState } from './town-state';

const heal = sproutCombatRules.heal;
const canMend = (town: TownState, caster: Person, ally: Person): boolean =>
  ally.health > 0 && ally.health < 1 && ally.downedAt < 0 && !ally.inside && !ally.crossingDoorway() &&
  ally.activity !== Activity.Leaving && sameFaction(caster, ally) && (isTreeBorn(ally) || isOdin(ally)) &&
  within(caster.position, ally.position, heal.reach) && town.grid.clear(caster.position, ally.position, Infinity, true);

export function tryHealing(town: TownState, mage: Person): boolean {
  if (!mage.unitStats?.heal || mage.health <= 0 || mage.inside || mage.activity === Activity.Leaving ||
    town.time < mage.ready || town.band.called.includes(mage.id) || combatItem(mage)?.visual !== 'staff') return false;
  let target: Person | null = null, health = heal.below;
  for (const ally of woundedNear(town, mage.position, heal.reach)) {
    if (ally.health >= health || !canMend(town, mage, ally)) continue;
    target = ally;
    health = ally.health;
  }
  if (!target) return false;
  beginSwing(town, mage, { ally: target }, false);
  return true;
}

export function landHeal(town: TownState, mage: Person, ally: Person | null): boolean {
  if (!ally || !canMend(town, mage, ally)) return false;
  const before = ally.health;
  ally.health = f32(Math.min(1, before + heal.share));
  town.emit(CombatCue.SproutHeal, ally.position, { person: ally.id, amount: Math.round((ally.health - before) * 100) });
  return true;
}
