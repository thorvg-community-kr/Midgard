// Act: the one thing Odin does to what stands in front of him. The rule that names the prompt is the rule that acts.
import { Product, structureSpec } from './building-catalog';
import { dungeonAttackProblem } from './dungeon-siege';
import { roadShovel } from './equipment';
import { isPlayerBuilding } from './faction';
import { distance, point, type Point } from './geometry';
import { canHarvest, harvestProduct } from './harvest-material';
import * as mining from './mining';
import { bandAttack } from './odin-band';
import { odinOf } from './odin-identity';
import { noteOdinInput } from './odin-on-his-own';
import { type Person } from './person';
import { notNowNote, preparing } from './battle-state';
import { birthPair, bornType, beginGiveLife, canGiveLife, sproutRoomLeft, treeBornGame } from './sprouts';
import { openTypes, unitTypeName } from './odin-perks';
import { toggledType } from './unit-types';
import { experiment } from './experiments';
import { mashAct, mashes } from './odin-mash';
import type { Town } from './town';
import type { TownState } from './town-state';
import { monsterEntrance } from './town-monsters';
import { inBounds, withinSight } from './play-area';
import type { Building } from './town-models';
import { treePosition } from './world-map';

export type ActKind =
  'attack' | 'siege' | 'build' | 'dig' | 'open' | 'wake' | 'fell' | 'mine' | 'hunt';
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
  attack: 6,
  siege: 6,
  build: 1.8,
  dig: 1.4,
  open: 1.6,
  wake: 2,
  fell: 2,
  mine: 2,
  hunt: 3.5,
};
/** The order of the kinds: the first kind with something in reach is the act. */
export const actOrder: readonly ActKind[] = [
  'attack', 'siege', 'build', 'dig', 'open', 'wake', 'fell', 'mine', 'hunt',
];
const cellOf = (town: Town, x: number, y: number) => y * town.world.width() + x;
/** How far Odin is from the nearest wall or the door of a building. */
export function gapTo(b: Building, from: Point): number {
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
  // A tree in the land beyond is not Odin's to work.
  if (!map.revealed(at) || !inBounds(town, at)) return null;
  // While there is room a tree is given life; with none it is felled for wood, and the prompt says why.
  if (canGiveLife(town, cell)) return { kind: 'wake', id: cell, at, word: giveLifeWord(town) };
  // With the rounds on Odin does no work: a tree he cannot give life is left to the workers.
  if (experiment('rounds')) return null;
  const note = sproutRoomLeft(town) <= 0 ? noRoomNote : !preparing(town) ? notNowNote(town) : noManaNote;
  return canHarvest(odin, harvestProduct(map, x, y, false))
    ? { kind: 'fell', id: cell, at, word: 'Fell', ...(treeBornGame(town) ? { note } : {}) }
    : null;
}
/** Under "Fell" when a tree would be given life if there were room, or mana. */
export const noRoomNote = 'No room: build homes',
  noManaNote = 'Not enough mana';
/** "Give life", and with more than workers open, what the tree's children will be: "Give life: warrior". */
export function giveLifeWord(town: TownState): string {
  // With random births the kind is the chosen of today's two (`birthPair`).
  if (experiment('randomBirth')) return birthPair(town).length > 1 ? `Give life: ${unitTypeName(bornType(town)).toLowerCase()}` : 'Give life';
  return openTypes(town).length > 1 ? `Give life: ${unitTypeName(toggledType(town)).toLowerCase()}` : 'Give life';
}
function rockAct(town: Town, odin: Person, x: number, y: number): OdinAct | null {
  const map = town.world;
  if (!map.inside(x, y) || !mining.deposit(map, x, y)) return null;
  if (!inBounds(town, point(x + 0.5, y + 0.5)) || experiment('rounds')) return null;
  const at = mining.position(x, y),
    product = harvestProduct(map, x, y, true);
  return map.revealed(at) && canHarvest(odin, product, cellOf(town, x, y) === map.basaltCell)
    ? { kind: 'mine', id: cellOf(town, x, y), at, word: product === Product.Bones ? 'Gather' : 'Mine' }
    : null;
}
function candidates(town: Town, odin: Person, kind: ActKind, around = odin.position, within = actReach[kind]): OdinAct[] {
  const from = odin.position;
  switch (kind) {
    case 'attack':
      return [...town.beasts, ...town.animals.filter((m) => m.angry)]
        .filter((m) => m.health > 0 && !m.insideLair && town.world.revealed(m.position) && withinSight(town, m.position))
        .map((m) => ({ kind, id: m.id, at: m.position, word: 'Attack' }));
    case 'siege':
      return town.world
        .dungeons()
        .map((site, gate) => ({ kind, id: gate, at: monsterEntrance(site), word: 'Attack' }))
        .filter((act) => !dungeonAttackProblem(town, act.id));
    case 'build':
    case 'open':
      // With the rounds on Odin hammers no site: the workers build.
      if (kind === 'build' && experiment('rounds')) return [];
      return town.placed
        .filter((b) => isPlayerBuilding(b) && unfinished(b) === (kind === 'build'))
        .map((b) => ({ ...buildingAct(b), at: point(from.x, from.y + gapTo(b, from)) }));
    case 'dig':
      if (!roadShovel(odin) || experiment('rounds')) return [];
      return town.network
        .roads()
        .filter((road) => road.faction === odin.faction && (road.built < 1 || road.paving >= 0 || road.wear > 0))
        .map((road) => ({ kind, id: road.id, at: town.roadWorkPosition(road.id) ?? road.workPoint(), word: 'Dig' }));
    case 'wake':
    case 'fell':
    case 'mine': {
      const found: OdinAct[] = [],
        reach = Math.ceil(within) + 1,
        cx = Math.floor(around.x),
        cy = Math.floor(around.y);
      for (let y = cy - reach; y <= cy + reach; ++y)
        for (let x = cx - reach; x <= cx + reach; ++x) {
          const act: OdinAct | null = kind === 'mine' ? rockAct(town, odin, x, y) : treeAct(town, odin, x, y);
          if (act?.kind === kind) found.push(act);
        }
      return found;
    }
    case 'hunt':
      return town.animals
        .filter((m) => m.health > 0 && !m.angry && m.pen < 0 && town.world.revealed(m.position) && inBounds(town, m.position))
        .map((m) => ({ kind, id: m.id, at: m.position, word: 'Hunt' }));
  }
}
/** What Act would do now: the nearest thing of the first kind that has something in Odin's reach. */
export function actInReach(town: Town): OdinAct | null {
  const odin = odinOf(town);
  if (!odin || odin.downedAt >= 0 || odin.inside) return null;
  for (const kind of actOrder) {
    let best: OdinAct | null = null,
      gap = actReach[kind] + eye(odin);
    for (const act of candidates(town, odin, kind, odin.position, gap)) {
      const d = distance(act.at, odin.position);
      if (d <= gap) [best, gap] = [act, d];
    }
    if (best) return targetOf(town, best);
  }
  return null;
}
/** How much farther Act reaches with "Odin's eye" (`odin:reach`): what the player can turn him to, never his own acts. */
const eye = (odin: Person): number => odin.boost?.reach ?? 0;
/** Everything Act could be turned to from where Odin stands: every thing of every kind within its reach. */
export function actsInReach(town: Town): OdinAct[] {
  const odin = odinOf(town);
  if (!odin || odin.downedAt >= 0 || odin.inside) return [];
  return actOrder.flatMap((kind) =>
    candidates(town, odin, kind, odin.position, actReach[kind] + eye(odin))
      .filter((act) => distance(act.at, odin.position) <= actReach[kind] + eye(odin))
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
    case 'person':
      return null;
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
export const opensWindow = (act: OdinAct): boolean => act.kind === 'open';
/** The kinds `ownActWithin` looks through by default, in the order of `actOrder`: no panel, and no stones (`stonesWithin`). */
export const ownOrder: readonly ActKind[] = actOrder.filter((kind) => kind !== 'siege' && kind !== 'open');
/**
 * What Odin takes up by himself: the first kind of `ownOrder` with something within `reach(kind)` tiles of `middle`
 * (where the player left him) that `allowed` lets through, the one nearest him.
 */
export function ownActWithin(
  town: Town,
  middle: Point,
  reach: (kind: ActKind) => number,
  allowed: (act: OdinAct) => boolean,
  kinds: readonly ActKind[] = ownOrder,
): OdinAct | null {
  const odin = odinOf(town);
  if (!odin || odin.downedAt >= 0 || odin.inside) return null;
  for (const kind of kinds) {
    const most = reach(kind);
    let best: OdinAct | null = null,
      gap = Infinity;
    if (kind === 'build') {
      for (const b of town.placed) {
        if (!isPlayerBuilding(b) || !unfinished(b) || gapTo(b, middle) > most) continue;
        const act = buildingAct(b),
          d = gapTo(b, odin.position);
        if (d < gap && allowed(act)) [best, gap] = [act, d];
      }
    } else
      for (const act of candidates(town, odin, kind, middle, most)) {
        if (distance(act.at, middle) > most) continue;
        const d = distance(act.at, odin.position);
        if (d < gap && allowed(act)) [best, gap] = [act, d];
      }
    if (best) return best;
  }
  return null;
}
/** Does the act. A window act does nothing here and is true: the interface opens it. */
export function performAct(town: Town, act: OdinAct): boolean {
  const odin = odinOf(town);
  if (!odin || odin.downedAt >= 0) return false;
  noteOdinInput(town);
  return doAct(town, act, true);
}
/** Does the act, the player's (`played`) or one Odin took up himself, which is his alone: the band is not sent with him. */
export function doAct(town: Town, act: OdinAct, played: boolean): boolean {
  const odin = odinOf(town);
  if (!odin || odin.downedAt >= 0) return false;
  // Mashing (`odin-mash.ts`): a press lands one stroke of felling, mining or building.
  if (played && mashes(act.kind)) {
    town.giving = null;
    return mashAct(town, act);
  }
  town.odinDirection = undefined;
  town.giving = null;
  switch (act.kind) {
    case 'attack':
      return played ? bandAttack(town, 'monster', act.id) : town.orderAttack([odin.id], act.id);
    case 'siege':
      return played ? bandAttack(town, 'dungeon', act.id) : town.orderAttackDungeon([odin.id], act.id);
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
      return true;
  }
}
/** The same act on the same thing if it still calls for it: a target that is gone cancels the act. */
export function actStill(town: Town, act: OdinAct): OdinAct | null {
  const target: ActTarget =
    act.kind === 'attack' || act.kind === 'hunt'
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
