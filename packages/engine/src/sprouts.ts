import { Structure } from './building-catalog';
import { distance, point, type Point } from './geometry';
import { sealable, sealProgress } from './gate-seals';
import { hash01 } from './numeric';
import { firstSproutDeed, isOdin, odinOf } from './odin-identity';
import { Activity, Person, Race, Role, TreeWorkKind } from './person';
import { landRenewal } from './purified-land';
import { groveLife } from './shore-life';
import { enoughMana, spendGiveLife } from './odin-mana';
import { roundReached } from './battle-state';
import { inBattle, preparing } from './battle-state';
import { keepOldWarriors, openTypes, perkCount, perkRules, refreshPerks, settleUnitStats, treeGives } from './odin-perks';
import { experiment } from './experiments';
import { giveBirthGear } from './sprout-gear';

import { toggledType, typeCalling, unitType, unitTypeOf, type UnitType } from './unit-types';
import { isTreeBorn, sproutRules, tierRules } from './sprout-rules';
import type { Town } from './town';
import type { TownState } from './town-state';
import { treePosition, type WorldMap } from './world-map';
import { Layer, Terrain } from './world-types';
import { sourceGone } from './harvest-trips';
import { swinging } from './swing';
import { activeWorkStroke } from './work-stroke';

// The tree-born: the many small units Odin makes from trees. Everyone but Odin is one of them in a new game.
export { sproutRules, sproutStats, type SproutStats } from './sprout-rules';

/** The kinds of tree the land grows, as the engine tells them. */
export enum TreeSpecies {
  GreenFir,
  RussetFir,
  SnowTree,
  Snag,
}

/** Every game is Odin's and his tree children's; a town without him is a stand-in of a test or a tool. */
export const treeBornGame = (town: TownState | undefined): boolean => !!town && !!odinOf(town);
export { firstSproutDeed };

export const isSprout = (p: Person | null | undefined): boolean => !!p && p.race === Race.TreeBorn;
/**
 * The tree a unit came from decides only its look. It is kept in `loot`, a guest adventurer's takings, which saves
 * have always carried and which means nothing for a tree child.
 */
export const sproutStyle = (p: Person): TreeSpecies =>
  Math.max(0, Math.min(TreeSpecies.Snag, Math.trunc(p.loot) || 0)) as TreeSpecies;
/** What the player reads for one of them, and for a tree. */
export const sproutName = (_kind?: number): string => 'Tree child';
/** How many units one tree gives: one, and one more for each "One more from each tree" Odin has chosen. */
export const sproutsPerTree = (town: TownState): number => treeGives(town);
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
  let room = sproutRules.campRoom;
  for (const b of town.placed) if (b.faction === town.controlFaction && b.built() && b.health > 0) room += homeRoom(b.kind);
  return Math.min(sproutRules.mostRoom, room);
}
/** How many more tree-born there is room for. */
export const sproutRoomLeft = (town: TownState): number => Math.max(0, sproutRoom(town) - sproutCount(town));
/** What a tree child is, apart from its place: no needs, no level, its type's calling. Also mends a loaded one. */
export function settleSprout(town: TownState, p: Person): void {
  if (!isTreeBorn(p)) return;
  p.calling = typeCalling(p.calling);
  p.autoMode = true;
  p.food = p.hydration = 1;
  // A merged unit's tier (`sprout-merge.ts`) is its level; any other tree child stands at the first.
  p.level = Math.max(1, Math.min(tierRules.most, Math.trunc(p.level) || 1));
  p.experience = p.purse = p.woundDays = 0;
  p.home = p.bed = -1;
  p.loot = sproutStyle(p);
  settleUnitStats(town, p);
}
/** One tree child of `type` in the style of `species`, standing at `at`, holding the gear it is born with (`giveBirthGear`). */
export function makeSprout(town: Town, species: TreeSpecies, at: Point, type: UnitType = toggledType(town)): Person {
  const p = town.makePerson(Role.Resident, unitType(type).calling, at, Race.TreeBorn);
  p.name = sproutName();
  p.loot = species;
  p.level = bornTier(town, p);
  settleSprout(town, p);
  town.folk.push(p);
  giveBirthGear(town, p);
  return p;
}

/**
 * The tier a tree child is born at. The user, 2026-12-02: "add to the choices: +10% chance a unit is born at size step
 * 2 (the existing merge assets), +5% chance a unit is born at size step 3, a draw like that." By `hash01` of the seed
 * and the child's id: the third tier first, else the second, else the first. Kept as its level, as a merge keeps it.
 */
export function bornTier(town: TownState, p: Person): number {
  const roll = hash01(town.world.seed(), p.id, 0x7b1e);
  const mighty = perkCount(town, 'units:born-3') * perkRules.bornMighty,
    stout = perkCount(town, 'units:born-2') * perkRules.bornStout;
  return roll < mighty ? 3 : roll < mighty + stout ? 2 : 1;
}

/**
 * An experiment behind the `randomBirth` switch. The user, 2026-12-01: "giving life to a tree becomes random", then
 * "Let's have 2 candidates come out at random." So two candidate kinds are drawn from the kinds Odin has opened, by
 * `hash01` of the world's seed and the day (with the rounds the day a dawn prepares; without them each game minute),
 * never the same twice (one alone while only one is open), and the player chooses which of the two every tree gives
 * that day (`toggleType`; keys 1 and 2). While workers are fewer than a third of the living tree children one of the
 * two is always the worker, so the settlement keeps its builders.
 */
export const birthRules = { workers: 1 / 3 };
export function birthPair(town: TownState): UnitType[] {
  const open = openTypes(town);
  if (open.length <= 1) return open.length ? [...open] : ['worker'];
  const seed = town.world.seed(),
    key = roundReached(town) + (inBattle(town) ? 0 : 1),
    first = Math.floor(hash01(seed, key, 0xb1e7) * open.length),
    other = Math.floor(hash01(seed, key, 0xb1e8) * (open.length - 1)),
    pair = [open[first], open[other >= first ? other + 1 : other]];
  let all = 0, workers = 0;
  for (const p of town.folk)
    if (isTreeBorn(p) && p.health > 0) {
      ++all;
      if (unitTypeOf(p) === 'worker') ++workers;
    }
  if (workers < Math.ceil(all * birthRules.workers) && !pair.includes('worker')) pair[1] = 'worker';
  return pair;
}
/** The kind the next tree gives with random births: the chosen of today's two, the first while none is chosen. */
export function bornType(town: TownState): UnitType {
  const pair = birthPair(town), chosen = toggledType(town);
  return pair.includes(chosen) ? chosen : pair[0];
}
const ease = (from: number, to: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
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
    life = Math.max(groveLife(map.camp(), foot.x, foot.y), renewal),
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
    progress: giving.since < 0 ? -1 : Math.min(1, giving.done),
  };
}
/** Whether Act on this cell's tree would give it life now: a tree stands there, there is room and Odin has the mana. */
export function canGiveLife(town: TownState, cell: number): boolean {
  return treeBornGame(town) && treeKind(town.world, cell) !== null && sproutRoomLeft(town) > 0 && enoughMana(town) && preparing(town);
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
  town.giving = { cell, index, since: -1, done: 0, held: true, touched: town.time, pending: 0, at: town.time };
  return true;
}
/**
 * Mashing Give life (the user, 2026-12-01: "In the experiments, the one where mashing builds buildings or gives life →
 * make it the default."): a press on the tree he is giving life adds one of the four paling steps at once, the fourth
 * bringing the children; while he still walks up it is counted when he gets there. Presses closer than `mashGap` count
 * once. True when the press was on the giving.
 */
export function pressGiveLife(town: TownState, cell: number): boolean {
  const giving = town.giving;
  if (!giving || giving.cell !== cell) return false;
  giving.touched = town.time;
  if (town.time - (giving.pressedAt ?? -Infinity) < sproutRules.mashGap) return true;
  giving.pressedAt = town.time;
  if (giving.since < 0) giving.pending = Math.min(sproutRules.giveSteps, giving.pending + 1);
  else giving.done = Math.min(1, giving.done + 1 / sproutRules.giveSteps);
  return true;
}
/** The press is held, or let go: let go, the giving keeps what it has for `keepSeconds`, then the tree eases back. */
export function holdGiveLife(town: TownState, held: boolean): void {
  const giving = town.giving;
  if (!giving) return;
  giving.held = held;
  giving.touched = town.time;
}
/** Each tick: his spear is on the tree for a moment, then the tree is gone and its children stand at its foot. */
export function advanceGiveLife(town: Town): void {
  const giving = town.giving,
    odin = odinOf(town);
  if (!giving) return;
  const { x, y } = cellAt(town.world, giving.cell),
    tile = town.world.at(x, y);
  // Walking away, another order, a fall, or the tree or the room gone: nothing is given.
  if (!odin || odin.health <= 0 || odin.downedAt >= 0 || town.odinDirection || tile.trees - 1 !== giving.index || !canGiveLife(town, giving.cell)) {
    town.giving = null;
    return;
  }
  const step = town.time - giving.at;
  giving.at = town.time;
  // Let go and not pressed again for a moment: nothing is given and the tree goes back to its colour.
  if (!giving.held && town.time - giving.touched > sproutRules.keepSeconds) {
    town.giving = null;
    return;
  }
  if (swinging(odin, town.time) || activeWorkStroke(odin, town.time)) return;
  const foot = treePosition(town.world, x, y, giving.index);
  if (giving.since < 0) {
    if (distance(odin.position, foot) > sproutRules.giveReach) {
      if (!odin.moving()) town.giving = null;
      return;
    }
    if (odin.ordered || odin.moving()) town.orderStop([odin.id]);
    odin.activity = Activity.Idle;
    giving.since = town.time;
    giving.done = Math.min(1, giving.pending / sproutRules.giveSteps);
    return;
  }
  if (odin.moving() || odin.ordered || distance(odin.position, foot) > sproutRules.giveReach + 0.3) {
    town.giving = null;
    return;
  }
  // Held, it runs on by itself over `giveSeconds`; every press has already added its step.
  if (giving.held) giving.done = Math.min(1, giving.done + step / sproutRules.giveSeconds);
  if (giving.done < 1) return;
  town.giving = null;
  if (!spendGiveLife(town)) return;
  const species = treeSpecies(town.world, x, y, giving.index),
    units = Math.min(sproutsPerTree(town), sproutRoomLeft(town)),
    born: number[] = [];
  --tile.trees;
  sourceGone(town, y * town.world.width() + x);
  for (let i = 0; i < units; ++i) {
    // Round the foot of the tree, the first where it stood.
    const turn = (i / Math.max(1, units)) * Math.PI * 2 + 0.6,
      spread = i ? 0.42 : 0;
    born.push(makeSprout(town, species, town.grid.nearestWalkable(point(foot.x + Math.cos(turn) * spread, foot.y + Math.sin(turn) * spread)),
      experiment('randomBirth') ? bornType(town) : toggledType(town)).id);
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
    born,
  });
  if (!town.told.includes(firstSproutDeed)) town.told.push(firstSproutDeed);
  town.sceneryChanged(giving.cell);
}

/** The line that tells a tree has begun to give one more. */
export function treeGivesNotice(units: number): string {
  return `A tree now gives ${['one', 'two', 'three', 'four', 'five'][units - 1] ?? units}.`;
}
/** True for a kill Odin learns from: his own, or a tree-born's near him. */
export function odinLearnsFrom(odin: Person | null, by: Person, at: Point): boolean {
  return !!odin && odin.health > 0 && (isOdin(by) || distance(odin.position, at) <= sproutRules.odinLearns);
}

/**
 * After a load: what is not saved of the tree-born is told again. A tree given life in the last moments knows its species from the land and its units from Odin's level.
 */
export function restoreSprouts(town: TownState): void {
  for (const p of town.folk) settleSprout(town, p);
  keepOldWarriors(town);
  refreshPerks(town);
  for (const event of town.timberEvents) {
    if (event.kind !== TreeWorkKind.Wake || event.species !== undefined) continue;
    const { x, y } = cellAt(town.world, event.cell);
    if (!town.world.inside(x, y)) continue;
    event.species = treeSpecies(town.world, x, y, event.index);
    event.units = sproutsPerTree(town);
  }
}
