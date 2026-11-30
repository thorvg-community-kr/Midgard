import { CombatCue } from './combat-events';
import { Structure, isSeat } from './building-catalog';
import type { Building } from './town-models';
import type { Road } from './road-network';
import { belongsToFaction } from './faction';
import { giveRoadShovel } from './equipment';
import { earlierSettlement, roads, setOpen } from './building-sets';
import { isOdin, odinOf } from './odin-identity';
import { refillMana } from './odin-mana';
import { bank } from './battle-state';
import { experiment } from './experiments';
import type { Person } from './person';
import type { TownState } from './town-state';

/** The same level, notice, mana and presentation for a building, a kill or a purification. */
export function gainExperience(town: TownState, person: Person, points: number, includeDowned = false): void {
  // With the rounds on, what Odin learns in the day's battle is banked and paid when the day is held (`battle-state.ts`).
  if (isOdin(person) && bank(town, points)) return;
  if (!person.gainExperience(points, includeDowned)) return;
  town.notify(person.name + ' reached level ' + person.level + '!');
  town.emit(CombatCue.LevelUp, person.position, { person: person.id, amount: person.level });
  if (isOdin(person) && !experiment('rounds')) refillMana(town);
}

/** This is also the existing first-road entry in the Log. It survives removal or reshaping of the road. */
export const firstRoadDeed = 'road';

const yardDeeds = ['built:Lumberyard', 'built:Quarry'];
const storeDeeds = ['built:Storehouse', 'built:WoodStore', 'built:StoneStore'];
export const foundingDeeds = ['built:Tent', 'built:Campfire', firstRoadDeed, ...yardDeeds, ...storeDeeds];

function completeLesson(town: TownState, deed: string, alternatives: readonly string[]): void {
  const odin = odinOf(town);
  if (!odin || alternatives.some(key => town.told.includes(key)) || earlierSettlement(town)) return;
  town.told.push(deed);
  gainExperience(town, odin, odin.experienceToNextLevel() - odin.experience, true);
}

/** Use the existing first-building Log record so a repair, replacement or reload never pays twice. */
export function finishedBuilding(town: TownState, site: Building): void {
  if (!belongsToFaction(site, town.controlFaction)) return;
  const deed = 'built:' + Structure[site.kind];
  if (site.kind === Structure.Tent || site.kind === Structure.Campfire) completeLesson(town, deed, [deed]);
  else if (yardDeeds.includes(deed)) completeLesson(town, deed, yardDeeds);
  else if (storeDeeds.includes(deed)) completeLesson(town, deed, storeDeeds);
}

export function finishedRoad(town: TownState, road: Road): void {
  if (belongsToFaction(road, town.controlFaction)) completeLesson(town, firstRoadDeed, [firstRoadDeed]);
}

/** Restore existing Log deeds in saves from before the guide, so a completed legacy fort or road can be removed. */
export function settleFoundingLevels(town: TownState): void {
  const odin = odinOf(town);
  if (odin && setOpen(town, roads)) giveRoadShovel(odin);
  if (town.told.some(key => key.startsWith('perk:'))) return;
  const fort = town.placed.find(b => isSeat(b.kind) && b.built() && belongsToFaction(b, town.controlFaction));
  const deed = fort ? 'built:' + Structure[fort.kind] : firstRoadDeed;
  if ((fort || town.network.list.some(r => r.built >= 1 && belongsToFaction(r, town.controlFaction))) && !town.told.includes(deed))
    town.told.push(deed);
}
