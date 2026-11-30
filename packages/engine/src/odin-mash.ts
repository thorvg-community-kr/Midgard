// An experiment behind the `mashing` switch (`experiments.ts`). The user, 2026-12-01: "tree creation -> the player
// mashes -> the tree turns white and the unit is created" and "Odin's resource gathering and building should be done by
// mashing". With it on, Odin's own work goes by presses of Act: each press within reach lands one stroke of his spear at
// once on what he faces (a tree, a rock, a site, a road's front), and Give life is four presses, the tree paling with
// each. Unpressed he fells, mines, builds and gives life to nothing (`odin-on-his-own.ts`); he still strikes foes.
import { Product, structureSpec } from './building-catalog';
import { constructionProducts, resourceBundle } from './construction-materials';
import { workEfficiency } from './equipment';
import { experiment } from './experiments';
import { distance, point, type Point } from './geometry';
import { layLoad } from './ground-loads';
import { canHarvest, harvestAmount, harvestProduct } from './harvest-material';
import { sourceGone, takenFrom } from './harvest-trips';
import * as mining from './mining';
import type { ActKind, OdinAct } from './odin-act';
import { odinOf } from './odin-identity';
import { drawReach, fromPool } from './odin-pouch';
import { sendGleaner } from './behaviour-jobs';
import { Activity, TreeWorkKind, type Person } from './person';
import type { ConstructionMaterials } from './construction-materials';
import { beginGiveLife, canGiveLife } from './sprouts';
import { sproutRules } from './sprout-rules';
import type { Town } from './town';
import type { TownState } from './town-state';
import { emitHammerContact } from './work-timing';
import { workBuilding, workRoad } from './work-stroke';
import { treePosition } from './world-map';

export const mashRules = {
  /** Seconds between two presses that both count: faster mashing is no faster than this. */
  gap: 0.12,
  /** Presses that fell a tree, break a rock, and give a tree life. */
  tree: 6,
  rock: 8,
  give: 4,
  /** Seconds of his own building a press lands. */
  build: 0.5,
  /** His stroke: the spear's point lands this long after the press, and the jab is over at `end`. */
  contact: 0.06,
  end: 0.3,
};
/** The acts done by mashing while the switch is on; every other act is as before. */
export const mashedKinds: readonly ActKind[] = ['wake', 'fell', 'mine', 'build', 'dig'];
export const mashes = (kind: ActKind): boolean => experiment('mashing') && mashedKinds.includes(kind);
/** How near Odin stands for a press to land, by act. */
const mashReach: Partial<Record<ActKind, number>> = { fell: 2, mine: 2, wake: sproutRules.giveReach, build: 1.8, dig: 1.4 };

interface MashState {
  /** When the last press counted. */
  last: number;
  /** Strokes landed on each tree or rock, by cell; a cell he has not struck for a while is forgotten. */
  hits: Map<number, { count: number; at: number }>;
  /** Presses that counted, for the studies. */
  presses: number;
}
const states = new WeakMap<TownState, MashState>();
const stateOf = (town: TownState): MashState => {
  let state = states.get(town);
  if (!state) states.set(town, (state = { last: -Infinity, hits: new Map(), presses: 0 }));
  return state;
};
/** Presses that have counted so far. */
export const mashPresses = (town: TownState): number => states.get(town)?.presses ?? 0;
/** Strokes landed on a tree or rock, and how many it takes. */
export function mashProgress(town: TownState, cell: number): number {
  return states.get(town)?.hits.get(cell)?.count ?? 0;
}
/** How many presses a tree, a rock or Give life asks of Odin now: fewer as his own work is strengthened. */
export function pressesFor(odin: Person, kind: 'tree' | 'rock' | 'give'): number {
  const base = mashRules[kind];
  return kind === 'give' ? base : Math.max(2, Math.round(base / (odin.boost?.work ?? 1)));
}

/** A press of Act on a mashed act: one stroke now if it is in reach, else Odin walks up to it. */
export function mashAct(town: Town, act: OdinAct): boolean {
  const odin = odinOf(town);
  if (!odin || odin.downedAt >= 0) return false;
  const reach = mashReach[act.kind] ?? 2,
    gap = act.kind === 'build' ? distanceToSite(town, act.id, odin.position) : distance(odin.position, act.at);
  if (act.kind === 'wake' && town.giving?.cell !== act.id && gap <= reach) {
    // The first press finds him at the tree: his spear comes to it now and that press counts.
    if (!beginGiveLife(town, act.id) || !town.giving) return false;
    town.giving.since = town.time;
  } else if (gap > reach) return approach(town, odin, act, reach);
  const state = stateOf(town);
  if (town.time - state.last < mashRules.gap) return true;
  state.last = town.time;
  ++state.presses;
  if (odin.ordered || odin.moving()) town.orderStop([odin.id]);
  switch (act.kind) {
    case 'wake':
      return pressGiveLife(town, odin, act);
    case 'fell':
    case 'mine':
      return pressSource(town, odin, act, state);
    case 'build':
      return pressSite(town, odin, act);
    case 'dig':
      return pressRoad(town, odin, act);
    default:
      return false;
  }
}
function distanceToSite(town: Town, id: number, from: Point): number {
  const site = town.building(id);
  return site ? Math.min(distance(site.door(), from), Math.max(0, distance(site.center, from) - structureSpec(site.kind).size / 2)) : Infinity;
}
/** Out of reach: he walks to a spot on his side of the thing, a little inside the reach. Give life walks as before. */
function approach(town: Town, odin: Person, act: OdinAct, reach: number): boolean {
  if (act.kind === 'wake') return beginGiveLife(town, act.id);
  const at = act.at,
    gap = Math.max(0.01, distance(odin.position, at)),
    near = Math.min(reach * 0.6, gap),
    spot = town.grid.nearestWalkable(point(at.x + ((odin.position.x - at.x) / gap) * near, at.y + ((odin.position.y - at.y) / gap) * near));
  town.odinDirection = undefined;
  return town.moveOrder([odin.id], spot, false);
}
/** His spear's jab, played at once: the last stroke's tail is cut. */
function jab(town: Town, odin: Person, activity: Activity, target: number, aim: Point): void {
  odin.workStroke = {
    activity: activity as Activity.Felling,
    target,
    start: town.time,
    contact: town.time + mashRules.contact,
    end: town.time + mashRules.end,
    aim: { ...aim },
    tool: null,
  };
}
function pressGiveLife(town: Town, odin: Person, act: OdinAct): boolean {
  const giving = town.giving;
  if (!giving || giving.cell !== act.id || !canGiveLife(town, act.id)) return false;
  jab(town, odin, Activity.Felling, act.id, act.at);
  giving.presses = (giving.presses ?? 0) + 1;
  // `advanceGiveLife` gives it life once the last press's jab has landed.
  return true;
}
function pressSource(town: Town, odin: Person, act: OdinAct, state: MashState): boolean {
  const map = town.world,
    cell = act.id,
    x = cell % map.width(),
    y = Math.trunc(cell / map.width()),
    stone = act.kind === 'mine';
  if (!map.inside(x, y) || (stone ? !mining.deposit(map, x, y) : !map.at(x, y).trees)) return false;
  const product = harvestProduct(map, x, y, stone);
  if (!canHarvest(odin, product, stone && cell === map.basaltCell)) return false;
  // Another's tree or rock is not his to strike.
  if (town.folk.some((p) => p !== odin && p.tree === cell && (p.activity === Activity.Felling || p.activity === Activity.Mining))) return false;
  const index = stone ? 0 : map.at(x, y).trees - 1,
    aim = stone ? mining.position(x, y) : treePosition(map, x, y, index);
  jab(town, odin, stone ? Activity.Mining : Activity.Felling, cell, aim);
  for (const [key, hit] of state.hits) if (town.time - hit.at > 30) state.hits.delete(key);
  const hit = state.hits.get(cell) ?? { count: 0, at: town.time },
    need = pressesFor(odin, stone ? 'rock' : 'tree');
  hit.count += 1;
  hit.at = town.time;
  state.hits.set(cell, hit);
  let stoneStage: number | undefined;
  if (stone && product === Product.Stone && hit.count < need) {
    const stage = Math.min(3, Math.floor((4 * hit.count) / need));
    if (stage > (map.tiles[cell].miningStage ?? 0)) {
      map.setMiningStage(cell, stage);
      stoneStage = stage;
    }
  }
  const at = town.time + mashRules.contact;
  town.timberEvents.push({
    serial: town.nextTreeEvent++, kind: stone ? TreeWorkKind.Mine : TreeWorkKind.Chop, person: odin.id, cell, index,
    worker: { ...odin.position }, at, stoneStage,
  });
  if (hit.count < need) return true;
  state.hits.delete(cell);
  const left = harvestAmount(product) - takenFrom(town, cell, product);
  sourceGone(town, cell);
  if (stone) {
    map.at(x, y).quarried = true;
    map.setMiningStage(cell, 0);
  } else --map.at(x, y).trees;
  town.timberEvents.push({
    serial: town.nextTreeEvent++, kind: stone ? TreeWorkKind.Shatter : TreeWorkKind.Fall, person: odin.id, cell,
    index: map.at(x, y).trees, worker: { ...odin.position }, at,
  });
  // What he fells lies at its foot and flies into the stores while it lies within his reach, as when he works it himself.
  const load = layLoad(town, aim, product, left);
  if (load && distance(load.at, odin.position) > drawReach(town)) sendGleaner(town, load);
  town.sceneryChanged(cell);
  return true;
}
/** What a site or a road lacks comes straight out of the stores, his pouch, as when he builds with his own hands. */
function supply(town: Town, materials: ConstructionMaterials): void {
  for (const product of constructionProducts) {
    const missing = materials.missing(product);
    if (missing <= 0) continue;
    const taken = fromPool(town, product, missing);
    if (taken > 0) materials.delivered.add(resourceBundle(product, taken));
  }
}
function pressSite(town: Town, odin: Person, act: OdinAct): boolean {
  const site = town.building(act.id);
  if (!site || site.faction !== odin.faction) return false;
  jab(town, odin, Activity.Building, site.id, site.center);
  const repairing = site.built();
  if (!repairing) supply(town, site.materials);
  if (workBuilding(town, site, repairing, mashRules.build * workEfficiency(odin, 'construction')))
    emitHammerContact(town, odin, town.time + mashRules.contact, false, site.center);
  return true;
}
function pressRoad(town: Town, odin: Person, act: OdinAct): boolean {
  const road = town.roads().road(act.id);
  if (!road || road.faction !== odin.faction || !town.roadReady(road.id)) return false;
  jab(town, odin, Activity.Roadwork, road.id, act.at);
  const mode = road.built < 1 ? 'laying' : road.paving >= 0 ? 'paving' : 'mending';
  if (mode !== 'mending') supply(town, road.materials);
  // A road is dug with the same hands as a site: a press lays what half a second of his digging lays.
  if (workRoad(town, road, mode, mashRules.build * workEfficiency(odin, 'construction'), true)) emitHammerContact(town, odin, town.time + mashRules.contact, true);
  return true;
}
