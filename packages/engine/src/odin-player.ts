import { refuge } from './own-home';
import { bounded, inBounds } from './play-area';
import { clearField, keepToPlayArea } from './play-area-settling';
import { bringRaidersToTheWay, designNow, shapeShore } from './shore-shaping';
import { gatherOldStores } from './odin-pouch';
import { Town } from './town';
import { WorldMap } from './world-map';
import { foundingShore, restoreShoreSamples, takeLaidWorld } from './laid-worlds';
import { odinOf, odinPast } from './odin-identity';
import { Person, Role, Calling, Race, Activity } from './person';
import { Headwear, Whiskers } from './person-appearance';
import { appearanceOf } from './person-look';
import { addInventory, giveRoadShovel } from './equipment';
import { distance, normalized, point, type Point } from './geometry';
import { canControl } from './faction';
import { screenPace } from './screen-pace';
import { becomeTreeBorn } from './tree-born-conversion';
import { noteOdinInput, trackOdin } from './odin-on-his-own';
import { recoverAtCampfire } from './campfire';
import { giveFirstFire } from './first-fire';
import { rememberShoreResources, restoredShoreShape } from './saved-shore';
export { odinOf } from './odin-identity';

/** Start on the ordinary generated settlement map, with the same shore, dungeons and resources. */
export function newOdinTown(seed: number, firstMap = false): Town {
  // A map laid on another thread (`laid-worlds.ts`) comes shaped and cleared; both find their work done. The title's
  // scene (`firstMap`) is always Map 1.
  const design = designNow(), plain = firstMap && design === 'side';
  const town = new Town(takeLaidWorld(foundingShore(seed, plain ? false : undefined)) ?? WorldMap.generate(seed, 176, 176, true), 176, false, true);
  shapeShore(town, plain ? 'brow' : design);
  restoreShoreSamples(town.world);
  clearField(town);
  rememberShoreResources(town.world);
  placeOdin(town, town.world.camp());
  // The whole play area is his from the first frame: known, and fenced (`play-area-settling.ts`).
  keepToPlayArea(town);
  giveFirstFire(town, true);
  town.unfounded = true;
  return town;
}
/** Odin as he walks the land, set down at `near`. */
function placeOdin(town: Town, near: Point): Person {
  const at = town.grid.nearestWalkable(near);
  const p = new Person(town.nextPerson++, 'Odin', Role.Resident, Calling.Settler, Race.God, 137, at);
  p.past = odinPast;
  const look = appearanceOf(p);
  Object.assign(look, {
    headwear: Headwear.WideBrim,
    whiskers: Whiskers.LongBeard,
    old: true,
    eyepatch: true,
    cloth: { r: 61, g: 87, b: 121 },
    clothShade: { r: 39, g: 54, b: 81 },
    trim: { r: 212, g: 176, b: 105 },
    hair: { r: 218, g: 212, b: 192 },
    hairShade: { r: 145, g: 145, b: 147 },
    bodyHeight: 1.12,
  });
  p.customLook = look;
  p.autoMode = false;
  addInventory(p, 'wooden-spear');
  p.equipment.weapon = p.inventory.findIndex((stack) => stack?.item === 'wooden-spear') + 1;
  // Roads are given (`givenPerks`), so he holds the road shovel from the start.
  giveRoadShovel(p);
  town.folk.push(p);
  town.reveal(at.x, at.y, 8);
  return town.folk[town.folk.length - 1];
}
/**
 * A town the player is in always has Odin and is a tree-born game. A save from before him gets him at a standing shelter, or on
 * the founding shore when it has none; residents a save or a map still holds become tree children where they stand.
 */
export function ensureOdin(town: Town): Person | null {
  if (town.controlFaction !== 0) return odinOf(town);
  const odin = odinOf(town) ?? placeOdin(town, refuge(town, town.world.camp())?.threshold() ?? town.world.camp());
  giveRoadShovel(odin);
  gatherOldStores(town);
  becomeTreeBorn(town);
  // The shore is shaped on every load as at the start (`shore-shaping.ts`): done already, it changes nothing.
  if (bounded(town) && !restoredShoreShape(town.world)) shapeShore(town);
  keepToPlayArea(town);
  giveFirstFire(town);
  if (bounded(town)) bringRaidersToTheWay(town);
  // A save from before his quicker curve may hold a level's worth or more: it is taken, and its choices wait.
  odin?.settleLevel();
  ++town.changes;
  return odin;
}

export { odinPace } from './odin-pace';
/** A click on open ground: Odin walks there. */
export function walkOdin(town: Town, at: Point): boolean {
  const p = odinOf(town);
  noteOdinInput(town);
  town.odinDirection = undefined;
  town.giving = null;
  // A spot in the land beyond the play area: he does not go, and the player is told why (`rimNote`).
  if (p && !inBounds(town, at)) town.odinAtRim = town.time;
  if (p) freeOdin(town, p);
  return !!p && town.grid.walkable(at) && town.moveOrder([p.id], at, false);
}
/**
 * A building finished where Odin stood holds him inside its walls, where no step is clear: asked to move, he is set on
 * the nearest ground that can be walked. True when he was freed.
 */
function freeOdin(town: Town, p: Person): boolean {
  if (p.inside || !town.placed.some((b) => b.built() && b.footprint().contains(p.position))) return false;
  p.position = town.grid.nearestWalkable(p.position);
  p.path = [];
  return true;
}
/** Why Odin stands when the player sends him past the rim of the play area: a small line beside him. */
export const rimNote = 'Beyond the living shore';
/** True for a moment after the player sent Odin out of the play area and he did not go. */
export const heldAtRim = (town: Town): boolean => town.time - town.odinAtRim < 0.4;
/**
 * Held movement keys, a held pointer or a joystick: Odin walks that way until they are released, at `push` of his
 * pace (a joystick pushed part of the way; keys are a full push).
 */
export function steerOdin(town: Town, direction: Point, held = !!(direction.x || direction.y), push = 1): void {
  if (!held) {
    town.odinDirection = undefined;
    town.odinPush = undefined;
    return;
  }
  const p = odinOf(town);
  if (!canControl(p, town.controlFaction)) return;
  noteOdinInput(town);
  if (!town.odinDirection) {
    if (p.ordered || p.moving() || p.job >= 0 || p.clearing >= 0 || p.activity !== Activity.Idle) town.orderStop([p.id]);
    if (p.inside && !town.orderLeave([p.id])) return;
  }
  town.odinDirection = direction.x || direction.y ? normalized(direction) : point();
  town.odinPush = push < 1 ? Math.max(0, push) : undefined;
}

/**
 * The god's return, direct steering and standing still, where he strikes what comes within his weapon's reach: the one
 * thing he does by himself (`odin-on-his-own.ts`). An act the player gave him runs on the ordinary resident tick.
 */
export function stepOdin(town: Town, p: Person, dt: number): boolean {
  // Odin never works by the settlement's scheduler: the player moves him and gives him his acts.
  p.autoMode = false;
  trackOdin(town, p);
  p.holding = false;
  // Fallen, he lies where he fell: the run is over (`sagaState`), and nothing stands him up again.
  if (p.downedAt >= 0) {
    p.activity = Activity.Downed;
    return true;
  }
  if (p.stressRecovery || p.inside || p.crossingDoorway()) return false;
  const d = town.odinDirection;
  if (d) {
    // Leaving a workplace first follows its doorway path. The keys take over outside.
    if (p.ordered || p.moving()) town.orderStop([p.id]);
    const at = p.position,
      speed = town.walkingSpeed(p) * (town.odinPush ?? 1) * dt;
    p.activity = Activity.Idle;
    for (const step of [d, point(d.x, 0), point(0, d.y)]) {
      const pace = speed * screenPace(step),
        next = point(at.x + step.x * pace, at.y + step.y * pace);
      if (distance(at, next) > 0.0001 && town.grid.clear(at, next, Infinity, true)) {
        p.position = next;
        p.activity = Activity.Moving;
        break;
      }
    }
    if (p.activity !== Activity.Moving) {
      // A building finished where he stood holds him: he steps out of it. Else, pushed against the rim of the play
      // area, he stands and the player is told why.
      const way = normalized(d);
      if (!freeOdin(town, p) && !inBounds(town, point(at.x + way.x * 0.8, at.y + way.y * 0.8))) town.odinAtRim = town.time;
    }
  } else {
    if (
      p.ordered ||
      p.task !== Activity.Idle ||
      p.job >= 0 ||
      p.moving() ||
      p.clearing >= 0 ||
      ![Activity.Idle, Activity.Holding, Activity.Moving, Activity.Fighting].includes(p.activity)
    )
      return false;
    if (!town.giving && recoverAtCampfire(town, p, dt)) return true;
    // Standing, he strikes back at what comes into reach and never chases; Give life comes first, his spear on the trunk.
    p.activity = Activity.Idle;
    if (!town.giving) {
      p.holding = true;
      town.fight(p, dt);
      p.holding = false;
    }
  }
  if (!town.world.revealedWithin(p.position, 3.5)) town.reveal(p.position.x, p.position.y, 7.5);
  if (Number(p.activity) !== Activity.Fighting) p.health = Math.min(1, p.health + dt * 0.0018);
  return true;
}
