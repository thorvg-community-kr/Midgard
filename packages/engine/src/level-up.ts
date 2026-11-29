import { CombatCue } from './combat-events';
import { isSeat } from './building-catalog';
import type { Building } from './town-models';
import type { Road } from './road-network';
import { belongsToFaction } from './faction';
import { foundingSeat } from './gate-progression';
import { earlierSettlement } from './building-sets';
import { isOdin, odinOf } from './odin-identity';
import { refillMana } from './odin-mana';
import type { Person } from './person';
import type { TownState } from './town-state';

/** The same level, notice, mana and presentation for a building, a kill or a purification. */
export function gainExperience(town: TownState, person: Person, points: number, includeDowned = false): void {
  if (!person.gainExperience(points, includeDowned)) return;
  town.notify(person.name + ' reached level ' + person.level + '!');
  town.emit(CombatCue.LevelUp, person.position, { person: person.id, amount: person.level });
  if (isOdin(person)) refillMana(town);
}

/** This is also the existing first-road entry in the Log. It survives removal or reshaping of the road. */
export const firstRoadDeed = 'road';

function earnLevel(town: TownState, odin: Person): void {
  gainExperience(town, odin, odin.experienceToNextLevel() - odin.experience, true);
}

/** Called on the transition to built. The seat stays for good, even when it falls. */
export function finishedCamp(town: TownState, camp: Building): void {
  const odin = odinOf(town);
  if (!odin || !belongsToFaction(camp, town.controlFaction) || earlierSettlement(town)) return;
  const another = town.placed.some(b => b !== camp && isSeat(b.kind) && b.built() && belongsToFaction(b, town.controlFaction));
  if (!another) earnLevel(town, odin);
}

export function finishedRoad(town: TownState, road: Road): void {
  const odin = odinOf(town);
  if (!odin || !belongsToFaction(road, town.controlFaction) || town.told.includes(firstRoadDeed) ||
      earlierSettlement(town) || !foundingSeat(town)) return;
  town.told.push(firstRoadDeed);
  earnLevel(town, odin);
}

/** Recover a founding lesson from a camp-only old save. Loading an already earned level gives no experience. */
export function settleFoundingLevels(town: TownState): void {
  const odin = odinOf(town);
  if (!odin || earlierSettlement(town) || !foundingSeat(town)) return;
  const road = town.network.list.some(r => r.built >= 1 && belongsToFaction(r, town.controlFaction));
  if (road && !town.told.includes(firstRoadDeed)) town.told.push(firstRoadDeed);
  const levels = (road ? 3 : 2) - odin.level;
  if (levels > 0) gainExperience(town, odin, odin.experienceForLevels(odin.level, levels) - odin.experience, true);
}
