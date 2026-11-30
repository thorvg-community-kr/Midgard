// Native settlement_progression.cpp. Guidance/UI rules are intentionally separate from Town::place.
import type { Town } from './town';
import { Product, Structure, structureSpec } from './building-catalog';
import { heldAmount } from './carried-resources';
import { resourceAmount } from './construction-materials';
import { Tool, toolStructure } from './game-tools';
import rows from '../data/settlement-goals.json';
import { belongsToFaction } from './faction';
import { f32 } from './numeric';
import { sealProgress } from './gate-seals';
import { buildingSets, choicesMade, roads, setOpen, setOf, startingStructures, structureOpen } from './building-sets';
import { odinOf } from './odin-identity';
import { Calling, Role } from './person';
import type { Building } from './town-models';
import { point, type Point } from './geometry';
export interface Unlock {
  available: boolean;
  reason: string;
}
/** One condition for placing a building, in words and as what it asks for. */
export interface UnlockRequirement {
  text: string;
  done: boolean;
  /** A building that must stand first. */
  facility?: Structure;
  /** A finished road. */
  road?: boolean;
  /** Residents the settlement must have. */
  residents?: number;
  /** The building set Odin must choose at a level gained (a tree-born game). */
  set?: string;
}
export enum GoalKind {
  Building,
  Road,
  Population,
  /** `count` gates sealed; 0 means every gate. */
  Seal,
  /** `count` of the deed named by `deed` (see `deedCount`). */
  Deed,
  /** A deed of a tree-born game, kept in `town.told` under the goal's `told`. */
  Told,
  /** `count` choices Odin has made at the levels he gained. */
  Choice,
  /** `count` tree children following Odin. */
  Band,
}
/** Core is one ordered chain; the others advance side by side in any order. */
export enum GoalBranch {
  Core,
  Trade,
  Arms,
  Faith,
  Saga,
}
export const goalBranchName = (branch: GoalBranch): string =>
  ['Founding', 'Trade', 'Arms', 'Faith', 'Saga'][branch] ?? '';
const deedKeys = [
  'raidsRepelled',
  'guardiansSlain',
  'partiesLed',
  'largestParty',
  'rescues',
  'weaponsForged',
  'monstersSlain',
  'sworn',
  'floors',
  'seals',
] as const;
/** Deeds a goal or an unlock can ask for. `sworn` counts living residents with a calling from the guild. */
export type DeedKey = (typeof deedKeys)[number];
const deedKey = (value: string): DeedKey => {
  const key = deedKeys.find((k) => k === value);
  if (!key) throw new Error('Unknown deed ' + value);
  return key;
};
export interface SettlementGoal {
  title: string;
  description: string;
  kind: GoalKind;
  building: Structure;
  alternatives?: Structure[];
  /** The number the goal asks for (residents, floors, gates or deeds); same as `count`. */
  residents: number;
  count: number;
  /** The deed a `GoalKind.Deed` goal counts; '' for other kinds. */
  deed: DeedKey | '';
  branch: GoalBranch;
  /** The entry of `town.told` a `GoalKind.Told` goal waits for, and the line shown once it is there. */
  told: string;
  done: string;
}
const goals: SettlementGoal[] = rows.map((row) => ({
  title: row.title,
  description: row.description,
  kind: GoalKind[row.kind as keyof typeof GoalKind],
  building: Structure[row.building as keyof typeof Structure],
  alternatives: row.alternatives?.map(name => Structure[name as keyof typeof Structure]),
  residents: row.residents,
  count: row.residents,
  deed: row.deed ? deedKey(row.deed) : '',
  branch: GoalBranch[row.branch as keyof typeof GoalBranch],
  told: ('told' in row && row.told) || '',
  done: ('done' in row && row.done) || '',
}));
const bandAtCave = 'odin-band-at-cave';
/** How many must stand with Odin at the cave for the quest that leads a band there. */
export const marchBand = (): number => goals.find((goal) => goal.told === bandAtCave)?.count ?? 6;
/** A raw material a site still lacks that nobody can get: none stored, carried, or in sight on the map. */
export function unsourcedMaterial(town: Town, site: Building): Product.Wood | Product.Stone | null {
  const reach = Math.hypot(town.map().width(), town.map().height());
  for (const product of [Product.Stone, Product.Wood] as const) {
    if (site.materials.missing(product) <= 0) continue;
    if (resourceAmount(town.stock(town.settlementOf(site)), product) > 0) continue;
    if (town.folk.some((p) => p.faction === town.controlFaction && p.health > 0 && heldAmount(p, product) > 0)) continue;
    if (!town.resourceNearby(site.center, reach, product)) return product;
  }
  return null;
}
/** The nearest unexplored, reachable ground around `from`, in widening rings. */
export function scoutPoint(town: Town, from: Point): Point | null {
  for (let radius = 8; radius <= 40; radius += 4)
    for (let i = 0; i < 24; ++i) {
      const angle = (i * Math.PI) / 12,
        at = point(from.x + radius * Math.cos(angle), from.y + radius * Math.sin(angle));
      if (!town.map().inside(at) || town.map().revealed(at)) continue;
      const step = town.grid.nearestWalkable(at);
      // Whoever stands there must see new ground: a spot just inside what is seen opens nothing.
      if (town.map().revealedWithin(step, 3.5)) continue;
      if (town.grid.path(from, step).length) return step;
    }
  return null;
}
export function completedFacility(town: Pick<Town, 'buildings' | 'controlFaction'>, kind: Structure): boolean {
  for (const b of town.buildings())
    if (b.built() && belongsToFaction(b, town.controlFaction))
      for (let stage = kind; stage !== Structure.Count; stage = structureSpec(stage).next)
        if (b.kind === stage) return true;
  return false;
}
/** How many times the settlement has done a deed. Never decreases except `sworn`, which counts the living. */
export function deedCount(town: Town, deed: DeedKey): number {
  switch (deed) {
    case 'sworn':
      return town.folk.filter(
        (p) =>
          p.role === Role.Resident &&
          p.faction === town.controlFaction &&
          p.health > 0 &&
          (p.trained || p.calling >= Calling.Warrior),
      ).length;
    case 'floors':
      return town.depth.reduce((sum, floors) => sum + floors, 0);
    case 'seals':
      return sealProgress(town).sealed;
    default:
      return town.chronicle[deed];
  }
}
const roadDone = (town: Town): boolean =>
  town
    .roads()
    .roads()
    .some(
      (r) =>
        r.built >= 1 && belongsToFaction(r, town.controlFaction),
    );
/** What only served individual residents: not offered in a tree-born game, and no quest of it asks for one. */
const residentsOnly = new Set<Structure>([
  // Births, guests and lodging.
  Structure.Shrine, Structure.Hostel, Structure.Inn, Structure.GrandInn, Structure.MarketStalls, Structure.MarketHall,
  Structure.Bazaar, Structure.Portal,
  // Water, drink, faith, healing, training.
  Structure.Well, Structure.Tavern, Structure.Chapel, Structure.Apothecary, Structure.Guild, Structure.GuildHall,
  Structure.TrainingYard, Structure.MageTower, Structure.Runestone,
  // Food: the tree children do not eat.
  Structure.Farm, Structure.Granary, Structure.ChickenCoop, Structure.Cowshed,
  // The old armorer makes nothing.
  Structure.Armorer,
]);
/** True for a building no tree child uses (it only served residents, or made their gear): inert in an older save. */
export const servesResidentsOnly = (kind: Structure): boolean =>
  residentsOnly.has(kind) || (!setOf(kind) && !startingStructures.includes(kind));
/** Every condition for placing `kind`, in the order `buildingUnlock` checks them. */
export function unlockRequirements(town: Town, kind: Structure): UnlockRequirement[] {
  const out: UnlockRequirement[] = [];
  if (kind === Structure.Tent) return out;
  const set = setOf(kind);
  if (residentsOnly.has(kind) || (!set && !structureOpen(town, kind))) return [{ text: 'Not for the tree children', done: false }];
  if (set && !structureOpen(town, kind)) out.push({ text: `Choose ${set.name} at a new level`, done: false, set: set.id });
  const facility = (stage: Structure): void => {
    const text = 'Complete ' + structureSpec(stage).name;
    if (!out.some((r) => r.text === text)) out.push({ text, done: completedFacility(town, stage), facility: stage });
  };
  // What a choice has opened can be built at once: the order is the order the choices come in, never a building that
  // must stand first (the user, 2026-11-30: "there are cases where it was gained but cannot be built... remove this
  // kind of building priority").
  const cost = structureSpec(kind).cost;
  if (cost.planks) facility(Structure.Sawmill);
  if (cost.cutStone) facility(Structure.Stoneworks);
  const population = structureSpec(kind).requiredPopulation;
  if (population)
    out.push({
      text: 'Needs ' + population + ' tree children',
      done: town.population() >= population,
      residents: population,
    });
  return out;
}
export function buildingUnlock(town: Town, kind: Structure): Unlock {
  const missing = unlockRequirements(town, kind).find((r) => !r.done);
  return missing ? { available: false, reason: missing.text } : { available: true, reason: '' };
}
/** What a tool that is not a building still asks for; empty for a building's tool and for the free ones. */
export function toolNeeds(town: Town, tool: Tool): UnlockRequirement[] {
  const facility = (kind: Structure): UnlockRequirement => ({
    text: 'Complete ' + structureSpec(kind).name,
    done: completedFacility(town, kind),
    facility: kind,
  });
  if (tool === Tool.Road) return [{ text: 'Choose Roads at a new level', done: setOpen(town, roads), set: roads.id }];
  // Paving is laid in stone, so it waits for a quarry.
  if (tool === Tool.Pave) return [facility(Structure.Quarry)];
  return [];
}
export function toolAvailable(town: Town, tool: Tool): boolean {
  if (tool < Tool.Select || tool >= Tool.Count) return false;
  const kind = toolStructure(tool);
  if (kind !== undefined) return buildingUnlock(town, kind).available;
  return toolNeeds(town, tool).every((need) => need.done);
}
/** Every goal; `currentGoal` gives an index into this list. */
export const everyGoal = (): readonly SettlementGoal[] => goals;
export function goalComplete(town: Town, goal: SettlementGoal): boolean {
  switch (goal.kind) {
    case GoalKind.Building:
      return [goal.building, ...(goal.alternatives ?? [])].some(kind => completedFacility(town, kind) ||
        (goal.branch === GoalBranch.Core && town.told.includes('built:' + Structure[kind])));
    case GoalKind.Road:
      return roadDone(town) || town.told.includes('road');
    case GoalKind.Population:
      return town.population() >= goal.count || (goal.branch === GoalBranch.Core && lessonPassed(town, goal));
    case GoalKind.Seal: {
      const { sealed, total } = sealProgress(town);
      return goal.count ? sealed >= goal.count : total > 0 && sealed === total;
    }
    case GoalKind.Deed:
      return !!goal.deed && deedCount(town, goal.deed) >= goal.count;
    case GoalKind.Told:
      if (goal.told.startsWith('perk:set:')) {
        const set = buildingSets.find(entry => 'perk:set:' + entry.id === goal.told);
        return !!set && setOpen(town, set);
      }
      return town.told.includes(goal.told);
    case GoalKind.Choice:
      return choicesMade(town) >= goal.count;
    // Once a band has stood at the cave, the lesson of the share is passed whatever it is set to now.
    case GoalKind.Band:
      return town.band.members.length >= goal.count || town.told.includes(bandAtCave);
    default:
      return false;
  }
}
/** A later building records an earlier lesson even after tree children are lost. */
function lessonPassed(town: Town, goal: SettlementGoal): boolean {
  return goals
    .slice(goals.indexOf(goal) + 1)
    .some((later) => later.branch === goal.branch && later.kind === GoalKind.Building && completedFacility(town, later.building));
}
/** A goal's progress for display: `have` of `need`, and a ready line such as "1 / 3 raids beaten off". */
export interface GoalProgress {
  have: number;
  need: number;
  label: string;
}
const deedLabel = (deed: DeedKey, have: number, need: number): string => {
  switch (deed) {
    case 'raidsRepelled':
      return `${have} / ${need} raids beaten off`;
    case 'guardiansSlain':
      return `${have} / ${need} guardians slain`;
    case 'partiesLed':
      return `${have} / ${need} parties led`;
    case 'largestParty':
      return `Largest party ${have} / ${need}`;
    case 'rescues':
      return `${have} / ${need} downed residents revived`;
    case 'weaponsForged':
      return `${have} / ${need} weapons forged`;
    case 'monstersSlain':
      return `${have} / ${need} monsters slain`;
    case 'sworn':
      return `${have} / ${need} residents sworn to a calling`;
    case 'floors':
      return `${have} / ${need} floors cleared`;
    case 'seals':
      return `${have} / ${need} places purified`;
  }
};
export function goalProgress(town: Town, goal: SettlementGoal): GoalProgress {
  switch (goal.kind) {
    case GoalKind.Building: {
      if (goalComplete(town, goal)) return { have: 1, need: 1, label: 'Built' };
      const site = town.buildings().find((b) => (b.kind === goal.building || goal.alternatives?.includes(b.kind)) && belongsToFaction(b, town.controlFaction));
      return { have: site?.progress ?? 0, need: 1, label: site ? 'Under construction' : '' };
    }
    case GoalKind.Road: {
      let built = -1;
      for (const road of town.roads().roads()) {
        if (belongsToFaction(road, town.controlFaction)) built = Math.max(built, road.built);
      }
      const label = built >= 1 ? 'Road complete' : built >= 0 ? `Laying road ${Math.trunc(f32(built * 100))}%` : '';
      return { have: Math.max(0, built), need: 1, label };
    }
    case GoalKind.Population: {
      const current = town.population();
      const have = goal.branch === GoalBranch.Core && lessonPassed(town, goal) ? Math.max(goal.count, current) : current;
      return { have, need: goal.count, label: `${have} / ${goal.count} tree children` };
    }
    case GoalKind.Seal: {
      const { sealed, total } = sealProgress(town),
        need = goal.count || total;
      return { have: sealed, need, label: deedLabel('seals', sealed, need) };
    }
    case GoalKind.Deed:
      if (goal.deed) return progressOfDeed(town, goal.deed, goal.count);
      break;
    case GoalKind.Told: {
      if (goalComplete(town, goal)) return { have: goal.count, need: goal.count, label: goal.done };
      // The band that follows Odin is the one count such a deed shows on the way.
      const band = goal.told === bandAtCave ? Math.min(goal.count, town.band.members.length) : 0;
      return { have: band, need: goal.count, label: goal.count > 1 ? `${band} / ${goal.count} follow you` : '' };
    }
    case GoalKind.Choice: {
      const have = Math.min(goal.count, choicesMade(town)),
        level = odinOf(town)?.level ?? 1;
      if (have >= goal.count) return { have, need: goal.count, label: goal.done };
      // He chooses at every level after the first: until then the quest shows how far he has come.
      return { have, need: goal.count, label: level > have + 1 ? 'Choose what comes' : `Odin is level ${level}` };
    }
    case GoalKind.Band: {
      const have = Math.min(goal.count, goalComplete(town, goal) ? goal.count : town.band.members.length);
      return { have, need: goal.count, label: `${have} / ${goal.count} follow you` };
    }
  }
  return { have: 0, need: 1, label: '' };
}
function progressOfDeed(town: Town, deed: DeedKey, need: number): GoalProgress {
  const have = deedCount(town, deed);
  return { have, need, label: deedLabel(deed, have, need) };
}
/** Index of the first unfinished goal on a branch, or -1 when the branch is done. */
export function currentGoal(town: Town, branch: GoalBranch): number {
  return goals.findIndex((goal) => goal.branch === branch && !goalComplete(town, goal) && !goalWaits(town, goal));
}
/**
 * A tree-born quest for a building of a set Odin has not chosen waits, and the next quest of its branch is the
 * current one, so no quest asks for what cannot be built; it comes back as soon as its set opens.
 */
export function goalWaits(town: Town, goal: SettlementGoal): boolean {
  if (goal.kind === GoalKind.Road) return !setOpen(town, roads);
  return goal.building !== Structure.Count && !structureOpen(town, goal.building);
}
