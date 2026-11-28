import { Town } from './town';
import { WorldMap } from './world-map';
import { odinOf, firstPeopleDeed, odinPast, noteOdinInput, odinInputActive } from './odin-identity';
import { Person, Role, Calling, Race, Activity } from './person';
import { Headwear, Whiskers } from './person-appearance';
import { appearanceOf } from './person-look';
import { addInventory } from './equipment';
import { distance, normalized, point, type Point } from './geometry';
import { canControl } from './faction';
export { odinOf } from './odin-identity';

/** Start on the ordinary generated settlement map, with the same shore, dungeons and resources. */
export function newOdinTown(seed: number): Town {
  const town = new Town(WorldMap.generate(seed, 176, 176, true), 176, false);
  const at = town.grid.nearestWalkable(town.world.camp());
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
  town.odinPiloted = true;
  noteOdinInput(town);
  addInventory(p, 'wooden-spear');
  p.equipment.weapon = p.inventory.findIndex((stack) => stack?.item === 'wooden-spear') + 1;
  town.folk.push(p);
  town.awaiting = true;
  town.reveal(at.x, at.y, 8);
  return town;
}

export function createFirstPeople(town: Town): boolean {
  const odin = odinOf(town);
  if (!odin || odin.health <= 0 || town.told.includes(firstPeopleDeed)) return false;
  noteOdinInput(town);
  const besideOdin = (dx: number, dy: number) => {
    const at = point(odin.position.x + dx, odin.position.y + dy);
    return town.grid.clear(odin.position, at, Infinity, true) ? at : { ...odin.position };
  };
  town.placeFounders([besideOdin(-0.8, 0.45), besideOdin(0.85, 0.35)]);
  town.told.push(firstPeopleDeed);
  if (!town.placed.length) town.awaiting = true;
  town.notify('Askr and Embla have joined you.');
  ++town.changes;
  return true;
}
export function walkOdin(town: Town, at: Point): boolean {
  const p = odinOf(town);
  if (p) noteOdinInput(town);
  return !!p && town.grid.walkable(at) && town.moveOrder([p.id], at, false);
}
export function orderOdinAttack(town: Town, kind: 'monster' | 'dungeon', id: number): boolean {
  const p = odinOf(town);
  if (!p) return false;
  noteOdinInput(town);
  return kind === 'dungeon' ? town.orderAttackDungeon([p.id], id) : town.orderAttack([p.id], id);
}
export function steerOdin(town: Town, direction: Point, held = !!(direction.x || direction.y)): void {
  noteOdinInput(town);
  if (!held) {
    town.odinDirection = undefined;
    return;
  }
  const p = odinOf(town);
  if (!canControl(p, town.controlFaction)) return;
  if (!town.odinDirection) {
    if (
      p.holding ||
      p.ordered ||
      p.moving() ||
      p.autoMode ||
      p.job >= 0 ||
      p.clearing >= 0 ||
      p.activity !== Activity.Idle
    ) {
      town.orderStop([p.id]);
    }
    if (p.inside && !town.orderLeave([p.id])) return;
  }
  town.odinDirection = direction.x || direction.y ? normalized(direction) : point();
}

/** Handle the god's return and direct steering. Orders and their follow-through use the ordinary resident tick. */
export function stepOdin(town: Town, p: Person, dt: number): boolean {
  if (p.downedAt >= 0) {
    if (town.time - p.downedAt >= 6) {
      p.position = town.grid.nearestWalkable(town.camp()?.threshold() ?? town.world.camp());
      p.downedAt = -1;
      p.health = 0.75;
      p.food = Math.max(p.food, 0.5);
      p.hydration = Math.max(p.hydration, 0.5);
      p.stressRecovery = false;
      p.rest = Math.max(p.rest, 0.5);
      p.inside = false;
      p.doorway = 0;
      town.orderStop([p.id]);
      p.activity = Activity.Idle;
      town.odinDirection = undefined;
      noteOdinInput(town);
      town.combatState.downedBy.delete(p.id);
    }
    return true;
  }
  if (p.holding || p.stressRecovery) return false;
  if (!odinInputActive(town)) {
    if (!p.autoMode && !p.ordered && p.task === Activity.Idle) {
      p.autoMode = true;
      p.scheduleAt = town.time;
      if (
        p.activity === Activity.Idle ||
        p.activity === Activity.Holding ||
        (p.activity === Activity.Moving && !p.moving())
      ) {
        p.activity = Activity.Idle;
        p.until = town.time;
      }
    }
    return false;
  }
  if (p.inside || p.crossingDoorway()) return false;
  const d = town.odinDirection;
  if (d) {
    // Leaving a workplace first follows its doorway path. The keys take over outside.
    if (p.ordered || p.moving()) town.orderStop([p.id]);
    const at = p.position,
      speed = town.grid.speedAt(at) * dt * 1.6;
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
    p.autoMode = false;
    p.activity = Activity.Idle;
    p.holding = true;
    town.fight(p, dt);
    p.holding = false;
  }
  if (!town.world.revealedWithin(p.position, 3.5)) town.reveal(p.position.x, p.position.y, 7.5);
  if (Number(p.activity) !== Activity.Fighting) p.health = Math.min(1, p.health + dt * 0.0018);
  return true;
}
