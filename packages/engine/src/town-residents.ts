import { foeSlowPace } from './foe-skills';
import { odinPace, steadyOdinSpeed } from './odin-pace';
import { chilledPace } from './campaign-steps';
import { frozenPace } from './boss-patterns';
import { walkSpeed } from './walk-paths';
import { followerHurry } from './odin-band-state';
import { steerFollower, stopSteering } from './follower-steering';
import { walkChild } from './child-walking';
import { screenPace } from './screen-pace';
import { isOdin } from './odin-identity';
// Native town_people.cpp: making a person, and how everyone walks.
import { equippedItem, isCraftStation } from './equipment';
import { Terrain } from './world-types';
import { burdenPace } from './carried-resources';
import { runHurry } from './sprout-run';
import { isTreeBorn, sproutStats } from './sprout-rules';
import { TownState } from './town-state';
import { Building } from './town-models';
import { Person, Role, Race, Calling, Activity } from './person';
import { Point, add, sub, scale, distance } from './geometry';
import { f32 as f } from './numeric';
import { arrivalApproach, arrivalSpot } from './person-navigation';
import { playerFaction } from './faction';
export interface ResidentTown extends TownState {
  camp(id?: number): Building | null;
  settlementOf(p: Person | Building): number;
  makePerson(role: Role, calling: Calling, at: Point): Person;
  walkingSpeed(p: Person): number;
  walkTo(p: Person, to: Point): boolean;
  staff(): void;
  raiding(): boolean;
}
export function makePerson(
  this: ResidentTown, role: Role, calling: Calling, at: Point, race = Race.Human,
): Person {
  // The draw that once picked a name: a seeded game keeps its dice.
  this.roll();
  const person = new Person(
      this.nextPerson++,
      '',
      role,
      calling,
      race,
      Math.trunc(f(this.roll() * f(1e6))) >>> 0,
      { ...at },
    );
  person.faction = this.controlFaction;
  return person;
}
export function nearest(this: ResidentTown, from: Point, match: (b: Building) => boolean): Building | null {
  let best: Building | null = null;
  for (const item of this.placed)
    if (match(item) && (!best || distance(item.center, from) < distance(best.center, from))) best = item;
  return best;
}
export function site(this: ResidentTown, id: number): Building | null {
  return this.building(id);
}
/** Tiles from the ends of a walker's last planned route within which it is walked again, either way. */
const sameEnds = 0.35;
/**
 * The walker's last planned route, kept so that the way back is the way it came: a tree child that carries one walks
 * between its tree and the store again and again, and plans the way only once. Kept in memory, never saved.
 */
function keptRoute(town: ResidentTown, p: Person, from: Point, to: Point): Point[] | null {
  const leg = town.routes.get(p.id);
  if (!leg || leg.shape !== town.grid.shape) return null;
  const ends = leg.path.length - 1,
    near = (a: Point, b: Point) => distance(a, b) <= sameEnds;
  let inner: Point[];
  if (near(from, leg.path[ends]) && near(to, leg.path[0])) inner = leg.path.slice(1, ends).reverse();
  else if (near(from, leg.path[0]) && near(to, leg.path[ends])) inner = leg.path.slice(1, ends);
  else return null;
  // The ends need not be the same points: the first and last steps must still be clear.
  if (!inner.length || !town.grid.clear(from, inner[0], Infinity, true) || !town.grid.clear(inner[inner.length - 1], to, Infinity, true))
    return null;
  return [from, ...inner, to];
}
function keepRoute(town: ResidentTown, p: Person, path: Point[]): void {
  if (town.routes.size > town.folk.length * 2 + 16)
    for (const id of town.routes.keys()) if (!town.person(id)) town.routes.delete(id);
  town.routes.set(p.id, { path, shape: town.grid.shape });
}
/** Tiles within which a clear straight line beats a planned route. */
const shortHop = 1.5;
export function walkTo(this: ResidentTown, p: Person, to: Point): boolean {
  const from = p.inside || p.doorway > 0 ? p.entrance : p.position,
    // A short hop over open ground goes straight. The planner would route it by the
    // nearest lane, which makes someone shuffling to a nearby spot double back first.
    direct =
      !p.inside &&
      p.doorway <= 0 &&
      // Nobody of the band keeps to the lanes: they go straight wherever the way is open.
      (distance(from, to) <= shortHop || this.band.has(p.id)) &&
      this.grid.walkable(from) &&
      this.grid.walkable(to) &&
      this.grid.clear(from, to, Infinity, true);
  const boots = equippedItem(p, 'feet');
  // A tree child's way back is the way it came (`keptRoute`).
  const kept = !direct && isTreeBorn(p);
  let path = direct ? [from, to] : ((kept ? keptRoute(this, p, from, to) : null) ?? this.grid.path(from, to, true, boots));
  if (kept && path.length > 2) keepRoute(this, p, path);
  // A work surface can be reached on foot even when its tile centre lies under the station.
  // Walk back across the same clear apron to rejoin the ordinary navigation grid.
  if (!path.length && this.grid.cost(Math.floor(from.x), Math.floor(from.y)) <= 0) {
    for (const station of this.placed) {
      if (!station.built() || !isCraftStation(station.kind) || !station.footprint().contains(from, 0.17)) continue;
      const door = station.door();
      if (!this.grid.clear(from, door, Infinity, true)) continue;
      const onward = this.grid.path(door, to, true, boots);
      if (onward.length) { path = [from, ...onward]; break; }
    }
  }
  if (!path.length) return false;
  p.path = path.slice(1);
  p.inside = false;
  return true;
}
export function walkingSpeed(this: ResidentTown, p: Person): number {
  const boots = equippedItem(p, 'feet'),
    snowDrag = f(f(0.35) * this.climate().snow);
  let speed = this.grid.speedAt(p.position, boots);
  let footing = 1 - snowDrag;
  if (boots?.snowGrip) {
    // A broad sole also finds purchase on permanently frozen ground between snowfalls.
    const snow = this.world.cell(p.position)?.terrain === Terrain.Frost ? Math.max(0.175, snowDrag) : snowDrag;
    footing += snow * boots.snowGrip;
  }
  speed = f(speed * f(footing));
  if (boots?.walkBonus) speed = f(speed * (1 + boots.walkBonus));
  if (p.health < f(0.4)) speed = f(speed * f(0.7));
  if (isOdin(p)) speed = f(speed * odinPace * (p.boost?.pace ?? 1));
  else if (this.band.members.length) speed = f(speed * followerHurry(this.band, p));
  const sprout = sproutStats(p);
  // Going at a foe or back from a fight it runs (`sprout-run.ts`).
  if (sprout) speed = f(speed * sprout.pace * runHurry(this, p));
  speed = f(speed * burdenPace(p));
  // Odin feels the ground only a little, and his pace changes gradually.
  if (isOdin(p)) speed = f(steadyOdinSpeed(this.odinGait, this.time, f(walkSpeed.open * odinPace * (p.boost?.pace ?? 1)), speed));
  // A frost blow of the campaign chills for a moment (`campaign-steps.ts`).
  // The frost breath all but freezes the struck for a moment (`boss-patterns.ts`).
  return f(speed * chilledPace(this, p) * frozenPace(this, p) * foeSlowPace(this, p));
}
export function walk(this: ResidentTown, p: Person, dt: number): void {
  const speed = this.walkingSpeed(p),
    following = p.ordered && p.task === Activity.Moving && p.activity === Activity.Moving && this.band.follows(p.id),
    // Odin and those who follow him go as fast up and down the screen as across it.
    onScreen = following || isOdin(p);
  // A follower of Odin's crowd is steered to a place that moves with him.
  if (following) {
    if (steerFollower(this, p, dt, speed / followerHurry(this.band, p))) return;
  } else stopSteering(p);
  if (isTreeBorn(p) && p.path.length) {
    if (this.controlFaction === playerFaction && p.path.length === 1 && p.ordered &&
        p.task === Activity.Moving && p.activity === Activity.Moving && !following &&
        distance(p.position, p.path[0]) <= arrivalApproach + speed * dt)
      p.path[0] = arrivalSpot(this, p, p.path[0]);
    walkChild(this.grid, p, speed * (onScreen ? screenPace(sub(p.path[0], p.position)) : 1), dt, this.time);
    return;
  }
  let step = f(speed * f(dt));
  while (step > 0 && p.path.length) {
    let next = p.path[0];
    if (this.controlFaction === playerFaction && p.path.length === 1 &&
      p.task === Activity.Moving && p.activity === Activity.Moving && p.ordered &&
      // A follower has a place of their own in the crowd: nobody else is sent to it.
      !this.band.follows(p.id) &&
      distance(p.position, next) <= arrivalApproach + step) {
      next = arrivalSpot(this, p, next);
      p.path[0] = next;
    }
    const gap = distance(p.position, next),
      pace = onScreen ? screenPace(sub(next, p.position)) : 1,
      reach = step * pace;
    if (gap <= reach) {
      p.position = { ...next };
      p.path.shift();
      step = f(step - gap / pace);
    } else {
      p.position = add(p.position, scale(sub(next, p.position), f(reach / gap)));
      step = 0;
    }
  }
}
export function enter(person: Person, threshold: Point): void {
  person.entrance = { ...person.position };
  person.threshold = { ...threshold };
  person.doorway = 0;
  person.inside = true;
}
