// What a game keeps when it comes to the play area: a new game, an older save and a map read from a file alike.
// Everything of Odin's inside the play area stays as it is. What stood in the lands beyond is given up: buildings
// and roads there are gone, and anyone of his out there stands again on the shore. Nothing new is saved.
import { Activity } from './person';
import { add, point, rotated } from './geometry';
import { bounded, inPlay, playArea, rebuildGround } from './play-area';
import { refuge } from './own-home';
import { walkingObstacles } from './town-models';
import type { Town } from './town';

/**
 * The hostile places are gone (`settlePlaces`), and with them what kept to them in an older save: their dens, guards,
 * guardians and roused hordes, and what was left of their sieges. The giants' halls are retired too, so the neutral
 * giants that lived at them go with them. A raider already on its way comes on as one of the stream. The reader reads
 * the save as it was written; this is what the game then keeps of it.
 */
function retirePlaces(town: Town): void {
  const sites = town.world.dungeons();
  if (!sites.some((site) => site.retired)) return;
  const before = town.beasts.length;
  town.beasts = town.beasts.filter((beast) => beast.raider || !sites[beast.lair]?.retired);
  if (town.sieges.some(Boolean) || town.beasts.length !== before) ++town.changes;
  town.sieges = [];
  // Whoever was sent at a place's stones has nothing to strike any more.
  for (const p of town.folk)
    if (p.ordered && p.task === Activity.Fighting && p.attackPerson < 0 && p.taskSite <= -2) {
      p.ordered = p.aggressive = p.approachingOrder = false;
      p.task = Activity.Idle;
      p.taskSite = -1;
    }
}
/** Keeps Odin's side to the play area; cheap when nothing of his lies beyond it. */
export function keepToPlayArea(town: Town): void {
  retirePlaces(town);
  if (!bounded(town)) return;
  const map = town.world,
    area = playArea(map);
  // Buildings and roads in the lands beyond are given up; what they held is in the shared stores already.
  for (const b of [...town.placed]) if (b.faction === town.controlFaction && !inPlay(map, b.center)) town.raze(b.id);
  let roads = false;
  for (const road of [...town.network.list])
    if (road.faction === town.controlFaction && road.line.some((p) => !inPlay(map, p))) roads = town.network.remove(road.id) || roads;
  if (roads) town.roadChanged(false);
  rebuildGround(town, walkingObstacles(town.placed));
  // Whoever of Odin's stands beyond it, or on ground that cannot be walked, comes to the fire, a home or the start.
  const home = town.grid.nearestWalkable(refuge(town, map.camp())?.threshold() ?? map.camp());
  let moved = 0;
  for (const p of town.folk) {
    if (p.faction !== town.controlFaction || p.health <= -0.5) continue;
    if (inPlay(map, p.position) && (p.inside || town.grid.walkable(p.position))) continue;
    p.position = town.grid.nearestWalkable(add(home, rotated(point(0.45 * Math.sqrt(moved), 0), moved * 2.39996)));
    ++moved;
    p.entrance = { ...p.position };
    p.threshold = { ...p.position };
    p.doorway = 0;
    p.inside = false;
    p.path = [];
    p.activity = p.downedAt >= 0 ? Activity.Downed : Activity.Idle;
    p.task = Activity.Idle;
    p.taskSite = p.target = p.foe = p.tree = p.supplyTarget = -1;
    p.ordered = p.approachingOrder = p.hunting = p.holding = false;
    p.until = town.time;
  }
  // The whole play area is known from the start: there is nothing to scout in it.
  const middle = point((area.box.left + area.box.right) / 2, (area.box.top + area.box.bottom) / 2);
  const reach = Math.hypot(area.box.right - area.box.left, area.box.bottom - area.box.top) / 2 + 2;
  if (!map.revealedWithin(middle, reach)) town.reveal(middle.x, middle.y, reach + 1);
  if (moved) ++town.changes;
}

/**
 * A new game on the founding shore begins with its field open: no tree stands on the play area's half toward the way
 * in (`onField`), so the right of the shore is ground to fight on and the wood is on the left, and none grows back
 * there. The map is generated as before; this is what the game makes of it, in the tiles a save already keeps.
 */
export function clearField(town: Pick<Town, 'world'>): void {
  const area = playArea(town.world);
  for (let cell = 0; cell < area.field.length; ++cell)
    if (area.field[cell]) town.world.tiles[cell].trees = 0;
}
