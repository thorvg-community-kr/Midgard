// Act: the one thing Odin does to what stands in front of him. The rule that names the prompt is the rule that acts.
import { Product, structureSpec } from './building-catalog';
import { dungeonAttackProblem } from './dungeon-siege';
import { roadShovel } from './equipment';
import { isPlayerBuilding } from './faction';
import { distance, point, type Point } from './geometry';
import { canHarvest, harvestProduct } from './harvest-material';
import * as mining from './mining';
import { bandAttack, raiser } from './odin-band';
import { isOdin, odinOf } from './odin-identity';
import { Activity, type Person } from './person';
import { beginGiveLife, canGiveLife, isSprout, treeBornGame } from './sprouts';
import type { Town } from './town';
import { monsterEntrance } from './town-monsters';
import type { Building } from './town-models';
import { treePosition } from './world-map';

export type ActKind =
  'raise' | 'attack' | 'siege' | 'build' | 'dig' | 'open' | 'meet' | 'wake' | 'fell' | 'mine' | 'hunt';
export interface OdinAct {
  kind: ActKind;
  /** A person, creature, gate, building or road id, or a map cell for a tree or a rock. */
  id: number;
  at: Point;
  /** The word on the prompt. */
  word: string;
  /** A second, smaller line under the word: why the act is this one. */
  note?: string;
}
/** How near Odin must stand, in tiles, for each kind of act. */
export const actReach: Record<ActKind, number> = {
  // Farther than the band's leash: whoever fell within the band's ground can be raised from where Odin stands.
  raise: 10,
  attack: 6,
  siege: 6,
  build: 1.8,
  dig: 1.4,
  open: 1.6,
  meet: 1,
  wake: 2,
  fell: 2,
  mine: 2,
  hunt: 3.5,
};
/** The order of the kinds: the first kind with something in reach is the act. */
export const actOrder: readonly ActKind[] = [
  'raise', 'attack', 'siege', 'build', 'dig', 'open', 'meet', 'wake', 'fell', 'mine', 'hunt',
];
const cellOf = (town: Town, x: number, y: number) => y * town.world.width() + x;
/** How far Odin is from the nearest wall or the door of a building. */
function gapTo(b: Building, from: Point): number {
  return Math.min(distance(b.door(), from), Math.max(0, distance(b.center, from) - structureSpec(b.kind).size / 2));
}
function unfinished(b: Building): boolean {
  return !b.built() || b.health < 1;
}
function buildingAct(b: Building): OdinAct {
  return unfinished(b)
    ? { kind: 'build', id: b.id, at: b.door(), word: b.built() ? 'Repair' : 'Build' }
    : { kind: 'open', id: b.id, at: b.door(), word: 'Open' };
}
function treeAct(town: Town, odin: Person, x: number, y: number): OdinAct | null {
  const map = town.world,
    tile = map.inside(x, y) ? map.at(x, y) : null;
  if (!tile?.trees) return null;
  const at = treePosition(map, x, y, tile.trees - 1),
    cell = cellOf(town, x, y);
  if (!map.revealed(at)) return null;
  // While there is room a tree is given life; with none it is felled for wood, and the prompt says why.
  if (canGiveLife(town, cell)) return { kind: 'wake', id: cell, at, word: 'Give life' };
  return canHarvest(odin, harvestProduct(map, x, y, false))
    ? { kind: 'fell', id: cell, at, word: 'Fell', ...(treeBornGame(town) ? { note: noRoomNote } : {}) }
    : null;
}
/** Under "Fell" when a tree would be given life if there were room. */
export const noRoomNote = 'No room: build homes';
function rockAct(town: Town, odin: Person, x: number, y: number): OdinAct | null {
  const map = town.world;
  if (!map.inside(x, y) || !mining.deposit(map, x, y)) return null;
  const at = mining.position(x, y),
    product = harvestProduct(map, x, y, true);
  return map.revealed(at) && canHarvest(odin, product, cellOf(town, x, y) === map.basaltCell)
    ? { kind: 'mine', id: cellOf(town, x, y), at, word: product === Product.Bones ? 'Gather' : 'Mine' }
    : null;
}
function candidates(town: Town, odin: Person, kind: ActKind): OdinAct[] {
  const from = odin.position;
  switch (kind) {
    case 'raise':
      return town
        .downedResidents()
        .filter((p) => !isOdin(p))
        .map((p) => ({ kind, id: p.id, at: p.position, word: 'Raise' }));
    case 'attack':
      return [...town.beasts, ...town.animals.filter((m) => m.angry)]
        .filter((m) => m.health > 0 && !m.insideLair && town.world.revealed(m.position))
        .map((m) => ({ kind, id: m.id, at: m.position, word: 'Attack' }));
    case 'siege':
      return town.world
        .dungeons()
        .map((site, gate) => ({ kind, id: gate, at: monsterEntrance(site), word: 'Attack' }))
        .filter((act) => !dungeonAttackProblem(town, act.id));
    case 'build':
    case 'open':
      return town.placed
        .filter((b) => isPlayerBuilding(b) && unfinished(b) === (kind === 'build'))
        .map((b) => ({ ...buildingAct(b), at: point(from.x, from.y + gapTo(b, from)) }));
    case 'dig':
      if (!roadShovel(odin)) return [];
      return town.network
        .roads()
        .filter((road) => road.faction === odin.faction && (road.built < 1 || road.paving >= 0 || road.wear > 0))
        .map((road) => ({ kind, id: road.id, at: town.roadWorkPosition(road.id) ?? road.workPoint(), word: 'Dig' }));
    case 'meet':
      // The band crowds round Odin: its fighters are met only by pointing at them, never by standing near.
      // A tree child is never met: it has no window.
      return town.folk
        .filter((p) => !isSprout(p) && p.faction === town.controlFaction && !isOdin(p) && p.health > 0 && p.downedAt < 0 && !p.inside && !town.band.has(p.id))
        .map((p) => ({ kind, id: p.id, at: p.position, word: 'Meet' }));
    case 'wake':
    case 'fell':
    case 'mine': {
      const found: OdinAct[] = [],
        reach = Math.ceil(actReach[kind]) + 1,
        cx = Math.floor(from.x),
        cy = Math.floor(from.y);
      for (let y = cy - reach; y <= cy + reach; ++y)
        for (let x = cx - reach; x <= cx + reach; ++x) {
          const act: OdinAct | null = kind === 'mine' ? rockAct(town, odin, x, y) : treeAct(town, odin, x, y);
          if (act?.kind === kind) found.push(act);
        }
      return found;
    }
    case 'hunt':
      return town.animals
        .filter((m) => m.health > 0 && !m.angry && m.pen < 0 && town.world.revealed(m.position))
        .map((m) => ({ kind, id: m.id, at: m.position, word: 'Hunt' }));
  }
}
/** What Act would do now: the nearest thing of the first kind that has something in Odin's reach. */
export function actInReach(town: Town): OdinAct | null {
  const odin = odinOf(town);
  if (!odin || odin.downedAt >= 0 || odin.inside) return null;
  for (const kind of actOrder) {
    let best: OdinAct | null = null,
      gap = actReach[kind];
    for (const act of candidates(town, odin, kind)) {
      const d = distance(act.at, odin.position);
      if (d <= gap) [best, gap] = [act, d];
    }
    if (best) return targetOf(town, best);
  }
  return null;
}
/** Everything Act could be turned to from where Odin stands: every thing of every kind within its reach. */
export function actsInReach(town: Town): OdinAct[] {
  const odin = odinOf(town);
  if (!odin || odin.downedAt >= 0 || odin.inside) return [];
  return actOrder.flatMap((kind) =>
    candidates(town, odin, kind)
      .filter((act) => distance(act.at, odin.position) <= actReach[kind])
      .map((act) => targetOf(town, act)),
  );
}
/** Buildings are measured by their nearest wall; the act itself points at the door. */
function targetOf(town: Town, act: OdinAct): OdinAct {
  const b = act.kind === 'build' || act.kind === 'open' ? town.building(act.id) : null;
  return b ? buildingAct(b) : act;
}
export type ActTarget = 'person' | 'building' | 'animal' | 'monster' | 'tree' | 'rock' | 'dungeon' | 'road';
/** What Act does to one thing the player pointed at, however far it is; null when it calls for nothing. */
export function actOn(town: Town, target: ActTarget, id: number): OdinAct | null {
  const odin = odinOf(town);
  if (!odin || odin.downedAt >= 0) return null;
  const width = town.world.width(),
    x = id % width,
    y = Math.floor(id / width);
  switch (target) {
    case 'person': {
      const p = town.person(id);
      if (!p || isOdin(p) || isSprout(p) || p.faction !== town.controlFaction) return null;
      return p.downedAt >= 0
        ? { kind: 'raise', id, at: p.position, word: 'Raise' }
        : { kind: 'meet', id, at: p.position, word: 'Meet' };
    }
    case 'building': {
      const b = town.building(id);
      return b && isPlayerBuilding(b) ? buildingAct(b) : null;
    }
    case 'monster':
    case 'animal': {
      const m = town.creature(id);
      if (!m || m.health <= 0 || m.insideLair || m.pen >= 0) return null;
      return m.animal === null || m.angry
        ? { kind: 'attack', id, at: m.position, word: 'Attack' }
        : { kind: 'hunt', id, at: m.position, word: 'Hunt' };
    }
    case 'dungeon': {
      const site = town.world.dungeons()[id];
      return site && !dungeonAttackProblem(town, id)
        ? { kind: 'siege', id, at: monsterEntrance(site), word: 'Attack' }
        : null;
    }
    case 'road':
      return candidates(town, odin, 'dig').find((act) => act.id === id) ?? null;
    case 'tree':
      return treeAct(town, odin, x, y);
    case 'rock':
      return rockAct(town, odin, x, y);
  }
}
/** True for the acts that open something for the player to read: the game's windows do those. */
export const opensWindow = (act: OdinAct): boolean => act.kind === 'open' || act.kind === 'meet';
/** Does the act. A window act does nothing here and is true: the interface opens it. */
export function performAct(town: Town, act: OdinAct): boolean {
  const odin = odinOf(town);
  if (!odin || odin.downedAt >= 0) return false;
  town.odinDirection = undefined;
  town.giving = null;
  switch (act.kind) {
    case 'raise': {
      const fallen = town.person(act.id);
      // Someone is already on the way to them: the order stands, and a second press sends nobody else.
      if (fallen && town.folk.some((p) => p.task === Activity.Tending && p.taskSite === fallen.id && p.downedAt < 0)) return true;
      const by = fallen ? raiser(town, fallen, 2.2) : null;
      return !!by && town.orderTend([by.id], act.id);
    }
    case 'attack':
      return bandAttack(town, 'monster', act.id);
    case 'siege':
      return bandAttack(town, 'dungeon', act.id);
    case 'build':
      return town.orderBuild([odin.id], act.id);
    case 'dig':
      return town.orderRoadwork([odin.id], act.id);
    case 'wake':
      return beginGiveLife(town, act.id);
    case 'fell':
      return town.orderChop([odin.id], act.id);
    case 'mine':
      return town.orderMine([odin.id], act.id);
    case 'hunt':
      return town.orderAttack([odin.id], act.id);
    case 'open':
    case 'meet':
      return true;
  }
}
/** The same act on the same thing if it still calls for it: a target that is gone cancels the act. */
export function actStill(town: Town, act: OdinAct): OdinAct | null {
  const target: ActTarget =
    act.kind === 'raise' || act.kind === 'meet'
      ? 'person'
      : act.kind === 'attack' || act.kind === 'hunt'
        ? 'monster'
        : act.kind === 'siege'
          ? 'dungeon'
          : act.kind === 'build' || act.kind === 'open'
            ? 'building'
            : act.kind === 'dig'
              ? 'road'
              : act.kind === 'fell' || act.kind === 'wake'
                ? 'tree'
                : 'rock';
  const now = actOn(town, target, act.id);
  return now?.kind === act.kind ? now : null;
}
