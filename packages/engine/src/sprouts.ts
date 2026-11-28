import { Structure } from './building-catalog';
import { distance, point, type Point } from './geometry';
import { sealable, sealProgress } from './gate-seals';
import { hash01 } from './numeric';
import { firstPeopleDeed, firstSproutDeed, isOdin, odinOf } from './odin-identity';
import { boughLeafNotice } from './world-tree-bough';
import { Activity, Calling, Person, Race, Role, TreeWorkKind } from './person';
import { landRenewal } from './purified-land';
import { shoreLife } from './shore-life';
import { giveStartingKit, handOut } from './odin-stock';
import { SproutKind, isTreeBorn, sproutRules } from './sprout-rules';
import type { Town } from './town';
import type { TownState } from './town-state';
import { treePosition, type WorldMap } from './world-map';
import { Layer, Terrain } from './world-types';

// The tree-born: the many small units Odin makes from trees. Everyone but Odin is one of them in a new game.
export { SproutKind, sproutRules, sproutStats, type SproutStats } from './sprout-rules';

/** The kinds of tree the land grows, as the engine tells them. */
export enum TreeSpecies {
  GreenFir,
  RussetFir,
  SnowTree,
  Snag,
}

/**
 * A game with residents is known by the deed that made its first people (every save from before the tree-born has
 * it, and a town that is given Odin beside its people gets it). A town with Odin and without it is a tree-born
 * game: nothing more is saved.
 */
export const residentsDeed = firstPeopleDeed;
export const treeBornGame = (town: TownState | undefined): boolean =>
  !!town && !!odinOf(town) && !town.told.includes(residentsDeed);
export { firstSproutDeed };

export const isSprout = (p: Person | null | undefined): boolean => !!p && p.race === Race.TreeBorn;
/**
 * The tree a unit came from decides only its look. It is kept in `loot`, a guest adventurer's takings, which saves
 * have always carried and which means nothing for a tree child.
 */
export const sproutStyle = (p: Person): TreeSpecies =>
  Math.max(0, Math.min(TreeSpecies.Snag, Math.trunc(p.loot) || 0)) as TreeSpecies;
// Leftovers of the jobs by tree, kept for one merge: the other owners' copies still name them. They mean nothing
// and go once those have merged.
export const callingOfSprout = (_kind?: SproutKind): Calling => Calling.Settler;
export const sproutKind = (p: Person): SproutKind | null => (isSprout(p) ? SproutKind.Worker : null);
export const sproutOfTree = (_species?: TreeSpecies): SproutKind => SproutKind.Worker;
/** What the player reads for one of them, and for a tree. */
export const sproutName = (_kind?: number): string => 'Tree child';
export const treeName = (species: TreeSpecies): string =>
  ['Green fir', 'Russet fir', 'Snow tree', 'Dead snag'][species];
/** How many units one tree gives at Odin's level. */
export const sproutsPerTree = (level: number): number =>
  Math.min(sproutRules.mostPerTree, 1 + Math.floor((Math.max(1, level) - 1) / sproutRules.levelsPerUnit));
export const sprouts = (town: TownState): Person[] => town.folk.filter((p) => isSprout(p) && p.health > 0);
export function sproutCount(town: TownState): number {
  let count = 0;
  for (const p of town.folk) if (p.race === Race.TreeBorn && p.health > 0 && p.faction === town.controlFaction) ++count;
  return count;
}
/** How many of the living tree children follow Odin, and how many work. */
export function sproutsByDuty(town: TownState): { follow: number; work: number } {
  let follow = 0,
    all = 0;
  for (const p of town.folk) if (isTreeBorn(p) && p.health > 0) ++all;
  for (const id of town.band.members) {
    const p = town.person(id);
    if (p && isTreeBorn(p) && p.health > 0) ++follow;
  }
  return { follow, work: all - follow };
}
const homeRoom = (kind: Structure): number =>
  kind === Structure.Tent
    ? sproutRules.homeRoom.tent
    : kind === Structure.Cottage
      ? sproutRules.homeRoom.cottage
      : kind === Structure.Townhouse
        ? sproutRules.homeRoom.townhouse
        : kind === Structure.Manor
          ? sproutRules.homeRoom.manor
          : 0;
/** Room a finished home of this kind adds; 0 for anything else. */
export const roomOfHome = homeRoom;
/** How many tree-born the settlement can hold. */
export function sproutRoom(town: TownState): number {
  let room = sproutRules.campRoom + sproutRules.purifiedRoom * sealProgress(town).sealed;
  for (const b of town.placed) if (b.faction === town.controlFaction && b.built()) room += homeRoom(b.kind);
  return Math.min(sproutRules.mostRoom, room);
}
/** How many more tree-born there is room for. */
export const sproutRoomLeft = (town: TownState): number => Math.max(0, sproutRoom(town) - sproutCount(town));
/** What a tree child is, apart from its place: no needs, no level, the one plain calling. Also mends a loaded one. */
export function settleSprout(town: TownState, p: Person): void {
  if (!isTreeBorn(p)) return;
  p.calling = Calling.Settler;
  p.autoMode = true;
  p.food = p.hydration = 1;
  p.level = 1;
  p.experience = p.purse = p.woundDays = 0;
  p.home = p.bed = -1;
  p.loot = sproutStyle(p);
  p.stockOf = odinOf(town);
}
/** One tree child in the style of `species`, standing at `at`. It holds nothing until its work or the band calls for it. */
export function makeSprout(town: Town, species: TreeSpecies | SproutKind, at: Point): Person {
  const p = town.makePerson(Role.Resident, Calling.Settler, at, Race.TreeBorn);
  p.name = sproutName();
  p.loot = species;
  settleSprout(town, p);
  town.folk.push(p);
  handOut(town, p);
  return p;
}
/** A new game: Odin alone, with his small wooden kit. */
export function beginTreeBornGame(town: TownState): void {
  giveStartingKit(town);
}

const ease = (from: number, to: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
/** How much the land lives at a tree's foot: the founding shore's folds and the land a purified place has freed. */
export function treeLife(map: WorldMap, foot: Point): number {
  return Math.max(shoreLife(map.camp(), foot.x, foot.y), landRenewal(map.purifiedLand, foot.x, foot.y));
}
/** Above this the land lives and its firs are green; below it they are russet. */
export const livingLand = 0.5;
/**
 * The species of one tree of a tile: snow trees on frost and in the cold, dead snags on ash and in the heat, and
 * firs elsewhere, green where the land lives and russet where it is wild and browned.
 */
export function treeSpecies(map: WorldMap, x: number, y: number, index: number): TreeSpecies {
  const terrain = map.at(x, y).terrain;
  if (terrain === Terrain.Frost) return TreeSpecies.SnowTree;
  if (terrain === Terrain.Ash) return TreeSpecies.Snag;
  const foot = treePosition(map, x, y, index),
    renewal = landRenewal(map.purifiedLand, foot.x, foot.y),
    life = Math.max(shoreLife(map.camp(), foot.x, foot.y), renewal),
    wild = map.value(Layer.Heat, foot),
    heat = wild + (0.44 - wild) * renewal,
    pick = hash01(map.seed(), x, y, 53 + index);
  // Wild land stands scattered with dead wood.
  if (pick < 0.19 * (1 - life) || pick < ease(0.55, 0.66, heat)) return TreeSpecies.Snag;
  if (pick < ease(0.33, 0.25, heat)) return TreeSpecies.SnowTree;
  return life >= livingLand ? TreeSpecies.GreenFir : TreeSpecies.RussetFir;
}
const cellAt = (map: WorldMap, cell: number): { x: number; y: number } => ({
  x: cell % map.width(),
  y: Math.floor(cell / map.width()),
});
/** The species of the tree of a cell that is worked next: the top one. */
export function treeKind(map: WorldMap, cell: number): TreeSpecies | null {
  const { x, y } = cellAt(map, cell),
    trees = map.inside(x, y) ? map.at(x, y).trees : 0;
  return trees > 0 ? treeSpecies(map, x, y, trees - 1) : null;
}

/** Odin giving a tree life: the cell and tree, where it stands, and 0..1 once his spear is on it (-1 while he walks up). */
export interface GivingLife {
  cell: number;
  index: number;
  at: Point;
  species: TreeSpecies;
  progress: number;
}
export function givingLife(town: TownState): GivingLife | null {
  const giving = town.giving;
  if (!giving) return null;
  const { x, y } = cellAt(town.world, giving.cell);
  return {
    cell: giving.cell,
    index: giving.index,
    at: treePosition(town.world, x, y, giving.index),
    species: treeSpecies(town.world, x, y, giving.index),
    progress: giving.since < 0 ? -1 : Math.min(1, (town.time - giving.since) / sproutRules.giveSeconds),
  };
}
/** Whether Act on this cell's tree would give it life now: a tree stands there and there is room. */
export function canGiveLife(town: TownState, cell: number): boolean {
  return treeBornGame(town) && treeKind(town.world, cell) !== null && sproutRoomLeft(town) > 0;
}
/** Odin walks up to the tree and holds his spear to it. False when there is no tree, no room or no way. */
export function beginGiveLife(town: Town, cell: number): boolean {
  const odin = odinOf(town);
  if (!odin || odin.health <= 0 || odin.downedAt >= 0 || !canGiveLife(town, cell)) return false;
  const { x, y } = cellAt(town.world, cell),
    index = town.world.at(x, y).trees - 1,
    foot = treePosition(town.world, x, y, index);
  town.odinDirection = undefined;
  if (distance(odin.position, foot) > sproutRules.giveReach) {
    // A spot on his side of the tree, a little inside the reach.
    const gap = distance(odin.position, foot),
      near = sproutRules.giveReach * 0.6,
      spot = town.grid.nearestWalkable(
        point(foot.x + ((odin.position.x - foot.x) / gap) * near, foot.y + ((odin.position.y - foot.y) / gap) * near),
      );
    if (distance(spot, foot) > sproutRules.giveReach || !town.moveOrder([odin.id], spot, false)) return false;
  } else if (odin.ordered || odin.moving()) town.orderStop([odin.id]);
  town.giving = { cell, index, since: -1 };
  return true;
}
/** Each tick: his spear is on the tree for a moment, then the tree is gone and its children stand at its foot. */
export function advanceGiveLife(town: Town): void {
  const giving = town.giving,
    odin = odinOf(town);
  if (!giving) return;
  const { x, y } = cellAt(town.world, giving.cell),
    tile = town.world.at(x, y);
  // Walking away, another order, a fall, or the tree or the room gone: nothing is given.
  if (!odin || odin.health <= 0 || odin.downedAt >= 0 || town.odinDirection || tile.trees - 1 !== giving.index || sproutRoomLeft(town) <= 0) {
    town.giving = null;
    return;
  }
  const foot = treePosition(town.world, x, y, giving.index);
  if (giving.since < 0) {
    if (distance(odin.position, foot) > sproutRules.giveReach) {
      if (!odin.moving()) town.giving = null;
      return;
    }
    if (odin.ordered || odin.moving()) town.orderStop([odin.id]);
    odin.activity = Activity.Idle;
    giving.since = town.time;
    return;
  }
  if (odin.moving() || odin.ordered || distance(odin.position, foot) > sproutRules.giveReach + 0.3) {
    town.giving = null;
    return;
  }
  if (town.time - giving.since < sproutRules.giveSeconds) return;
  town.giving = null;
  const species = treeSpecies(town.world, x, y, giving.index),
    units = Math.min(sproutsPerTree(odin.level), sproutRoomLeft(town));
  --tile.trees;
  for (let i = 0; i < units; ++i) {
    // Round the foot of the tree, the first where it stood.
    const turn = (i / Math.max(1, units)) * Math.PI * 2 + 0.6,
      spread = i ? 0.42 : 0;
    makeSprout(town, species, town.grid.nearestWalkable(point(foot.x + Math.cos(turn) * spread, foot.y + Math.sin(turn) * spread)));
  }
  town.timberEvents.push({
    serial: town.nextTreeEvent++,
    kind: TreeWorkKind.Wake,
    person: odin.id,
    cell: giving.cell,
    index: giving.index,
    worker: { ...odin.position },
    at: town.time,
    units,
    species,
  });
  if (!town.told.includes(firstSproutDeed)) {
    town.told.push(firstSproutDeed);
    town.notify(boughLeafNotice);
  }
  ++town.changes;
}

/** The line that tells a tree has begun to give one more. */
export function treeGivesNotice(units: number): string {
  return `A tree now gives ${['one', 'two', 'three', 'four', 'five'][units - 1] ?? units}.`;
}
/** True for a kill Odin learns from: his own, or a tree-born's near him. */
export function odinLearnsFrom(odin: Person | null, by: Person, at: Point): boolean {
  return !!odin && odin.health > 0 && (isOdin(by) || distance(odin.position, at) <= sproutRules.odinLearns);
}

/** Told once Odin has stood at a place of the thought with a band of `need` behind him. */
export const marchDeed = 'odin-band-at-cave';
const marchRules = { nearCave: 10, nearOdin: 8 };
/** Each step of the clock, while the march is still to be made: cheap while no band of that size follows. */
export function noteMarch(town: TownState, need: number): void {
  if (town.band.members.length < need || town.told.includes(marchDeed)) return;
  const odin = odinOf(town);
  if (!odin || !treeBornGame(town)) return;
  const atCave = town.world.dungeons().some(
    (site) => sealable(site) && distance(point(site.origin.x + 1, site.origin.y + 2.3), odin.position) <= marchRules.nearCave,
  );
  if (!atCave) return;
  let near = 0;
  for (const p of town.folk)
    if (town.band.has(p.id) && p.health > 0 && distance(p.position, odin.position) <= marchRules.nearOdin) ++near;
  if (near >= need) town.told.push(marchDeed);
}

/**
 * After a load: what is not saved of the tree-born is told again. Each knows Odin's stock again, and a tree given life in the last moments knows its species from the land and its units from Odin's level.
 */
export function restoreSprouts(town: TownState): void {
  for (const p of town.folk) settleSprout(town, p);
  const odin = odinOf(town);
  for (const event of town.timberEvents) {
    if (event.kind !== TreeWorkKind.Wake || event.species !== undefined) continue;
    const { x, y } = cellAt(town.world, event.cell);
    if (!town.world.inside(x, y)) continue;
    event.species = treeSpecies(town.world, x, y, event.index);
    event.units = sproutsPerTree(odin?.level ?? 1);
  }
}
