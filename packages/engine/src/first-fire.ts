// Odin's fire is given, not built (the user, 2026-12-02: "At the start, have a campfire next to Odin by default.
// Remove the campfire construction feature."): a game begins with one campfire standing a couple of tiles from Odin,
// and a save without one gets it by its first standing home, or by Odin, as it loads. Nothing new is saved: the fire
// is a building like any other (version 33 knows it).
import { Structure, structureSpec } from './building-catalog';
import { fireGiven } from './building-sets';
import { constructionProducts, resourceBundle } from './construction-materials';
import { point, type Point } from './geometry';
import { odinOf } from './odin-identity';
import { bounded, inPlay, playArea, rebuildGround } from './play-area';
import { placementVariant } from './town-construction';
import { Building, walkingObstacles } from './town-models';
import type { Town } from './town';

const homes: readonly Structure[] = [Structure.Tent, Structure.Cottage, Structure.Townhouse, Structure.Manor];
/** How far from where it is laid by the fire stands, the nearest ring first, in tiles: just past Act's reach, so a press at the start acts on a tree and not on the fire's window. */
export const firstFireRules = { rings: [3.5, 4, 4.5, 5, 6], around: 16 };

/** Lays the fire by `near` and finishes it, on open ground of the play area, turned away from the way in. */
function kindle(town: Town, near: Point): boolean {
  const area = playArea(town.world), gate = area.entries[area.way]?.gate,
    away = gate ? Math.atan2(near.y - gate.y, near.x - gate.x) : 0;
  for (const ring of firstFireRules.rings) {
    // The directions of the ring, the one straight away from the way in first, then alternately to either side.
    for (let k = 0; k < firstFireRules.around; ++k) {
      const turn = Math.ceil(k / 2) * (k % 2 ? 1 : -1) * ((2 * Math.PI) / firstFireRules.around),
        spot = point(near.x + Math.cos(away + turn) * ring, near.y + Math.sin(away + turn) * ring),
        tile = town.world.cell(spot);
      if (!tile || tile.trees > 0 || !inPlay(town.world, spot)) continue;
      if (!town.canPlace(Structure.Campfire, spot, 0).ok) continue;
      const fire = new Building(town.nextId++, Structure.Campfire, spot, 0, placementVariant(town.world, Structure.Campfire, spot));
      fire.faction = town.controlFaction;
      fire.village = town.settlementAt(spot);
      fire.materials.required = structureSpec(Structure.Campfire).cost.clone();
      for (const product of constructionProducts) fire.materials.delivered.add(resourceBundle(product, fire.materials.missing(product)));
      fire.progress = 1;
      town.placed.push(fire);
      rebuildGround(town, walkingObstacles(town.placed));
      ++town.changes;
      return true;
    }
  }
  return false;
}
/** A town the player is in has Odin's fire: a new game's by Odin, an older save's by its first standing home or Odin.
 * A campfire site an older save holds is finished instead. */
export function giveFirstFire(town: Town, fresh = false): void {
  const odin = odinOf(town);
  if (!odin || !bounded(town) || town.controlFaction !== 0) return;
  // A new game takes Roads as its first choice (`earlierSettlement`).
  if (fresh && !town.told.includes(fireGiven)) town.told.push(fireGiven);
  const fires = town.placed.filter((b) => b.kind === Structure.Campfire && b.faction === town.controlFaction);
  if (fires.some((b) => b.built())) return;
  const site = fires[0];
  if (site) {
    for (const product of constructionProducts) site.materials.delivered.add(resourceBundle(product, site.materials.missing(product)));
    site.progress = 1;
    rebuildGround(town, walkingObstacles(town.placed));
    ++town.changes;
    return;
  }
  const home = town.placed.filter((b) => homes.includes(b.kind) && b.built() && b.faction === town.controlFaction)
    .sort((a, b) => a.id - b.id)[0];
  const near = home ? home.door() : odin.position;
  if (!kindle(town, near) && home) kindle(town, odin.position);
}
