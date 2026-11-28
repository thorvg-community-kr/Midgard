import { Town } from './town';
import { WorldMap } from './world-map';
import { odinOf, firstPeopleDeed, odinPast } from './odin-identity';
import { boughLeafNotice } from './world-tree-bough';
import { Person, Role, Calling, Race, Activity } from './person';
import { Headwear, Whiskers } from './person-appearance';
import { appearanceOf } from './person-look';
import { addInventory } from './equipment';
import { distance, normalized, point, type Point } from './geometry';
import { canControl } from './faction';
import { clearStock, giveStartingKit } from './odin-stock';
import { sproutRules } from './sprout-rules';
export { odinOf } from './odin-identity';

/** Start on the ordinary generated settlement map, with the same shore, dungeons and resources. */
export function newOdinTown(seed: number): Town {
  const town = new Town(WorldMap.generate(seed, 176, 176, true), 176, false);
  placeOdin(town, town.world.camp());
  giveStartingKit(town);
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
  town.folk.push(p);
  town.reveal(at.x, at.y, 8);
  return town.folk[town.folk.length - 1];
}
/**
 * A town the player is in always has Odin. A save from before him gets him at its camp, or on the founding
 * shore when it has none; its people are already there, which marks it a game with residents and not a tree-born one.
 */
export function ensureOdin(town: Town): Person | null {
  const here = odinOf(town);
  if (here || town.controlFaction !== 0) return here;
  const odin = placeOdin(town, town.camp()?.threshold() ?? town.world.camp());
  if (town.folk.some((p) => p !== odin && p.race !== Race.TreeBorn) && !town.told.includes(firstPeopleDeed))
    town.told.push(firstPeopleDeed);
  ++town.changes;
  return odin;
}

export { odinPace } from './odin-pace';
/**
 * Turns Odin's game into a game with residents: the two founders stand beside him (or at `at`) and the game is
 * marked. No play does this since the tree-born; the launches with residents and the tests of their rules do.
 */
export function createFirstPeople(town: Town, at?: readonly [Point, Point]): boolean {
  const odin = odinOf(town);
  if (!odin || odin.health <= 0 || town.told.includes(firstPeopleDeed)) return false;
  const besideOdin = (dx: number, dy: number) => {
    const at = point(odin.position.x + dx, odin.position.y + dy);
    return town.grid.clear(odin.position, at, Infinity, true) ? at : { ...odin.position };
  };
  // A game with residents has no stock: its people own their gear.
  clearStock(town);
  town.placeFounders(at ?? [besideOdin(-0.8, 0.45), besideOdin(0.85, 0.35)]);
  town.told.push(firstPeopleDeed);
  town.notify(boughLeafNotice);
  ++town.changes;
  return true;
}
/** A click on open ground: Odin walks there. */
export function walkOdin(town: Town, at: Point): boolean {
  const p = odinOf(town);
  town.odinDirection = undefined;
  town.giving = null;
  return !!p && town.grid.walkable(at) && town.moveOrder([p.id], at, false);
}
/** Held movement keys or a held pointer: Odin walks that way until they are released. */
export function steerOdin(town: Town, direction: Point, held = !!(direction.x || direction.y)): void {
  if (!held) {
    town.odinDirection = undefined;
    return;
  }
  const p = odinOf(town);
  if (!canControl(p, town.controlFaction)) return;
  if (!town.odinDirection) {
    if (p.ordered || p.moving() || p.job >= 0 || p.clearing >= 0 || p.activity !== Activity.Idle) town.orderStop([p.id]);
    if (p.inside && !town.orderLeave([p.id])) return;
  }
  town.odinDirection = direction.x || direction.y ? normalized(direction) : point();
}

/** The god's return, direct steering and standing still. An act he was given runs on the ordinary resident tick. */
export function stepOdin(town: Town, p: Person, dt: number): boolean {
  // Odin never chooses work: only the player moves him.
  p.autoMode = false;
  p.holding = false;
  if (p.downedAt >= 0) {
    p.activity = Activity.Downed;
    if (town.time - p.downedAt >= sproutRules.odinReturns) {
      // At the seat; where he fell while there is no camp yet.
      p.position = town.grid.nearestWalkable(town.camp()?.threshold() ?? p.position);
      p.downedAt = -1;
      p.health = 1;
      p.food = Math.max(p.food, 0.5);
      p.hydration = Math.max(p.hydration, 0.5);
      p.stressRecovery = false;
      p.rest = Math.max(p.rest, 0.5);
      p.inside = false;
      p.doorway = 0;
      town.orderStop([p.id]);
      p.activity = Activity.Idle;
      town.odinDirection = undefined;
      town.combatState.downedBy.delete(p.id);
    }
    return true;
  }
  if (p.stressRecovery || p.inside || p.crossingDoorway()) return false;
  const d = town.odinDirection;
  if (d) {
    // Leaving a workplace first follows its doorway path. The keys take over outside.
    if (p.ordered || p.moving()) town.orderStop([p.id]);
    const at = p.position,
      speed = town.walkingSpeed(p) * dt;
    p.activity = Activity.Idle;
    for (const step of [d, point(d.x, 0), point(0, d.y)]) {
      const next = point(at.x + step.x * speed, at.y + step.y * speed);
      if (distance(at, next) > 0.0001 && town.grid.clear(at, next, Infinity, true)) {
        p.position = next;
        p.activity = Activity.Moving;
        break;
      }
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
    // Standing, he strikes back at what comes into reach and never chases.
    p.activity = Activity.Idle;
    p.holding = true;
    town.fight(p, dt);
    p.holding = false;
  }
  if (!town.world.revealedWithin(p.position, 3.5)) town.reveal(p.position.x, p.position.y, 7.5);
  if (Number(p.activity) !== Activity.Fighting) p.health = Math.min(1, p.health + dt * 0.0018);
  return true;
}
