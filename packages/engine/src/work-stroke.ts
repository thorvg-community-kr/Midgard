import { buildWork, Structure, structureSpec } from './building-catalog';
import { restoreBuildingHealth } from './building-repair';
import { workEfficiency, workItem, type ItemSpec } from './equipment';
import { distance, type Point } from './geometry';
import { f32 as f } from './numeric';
import { finishedBuilding, finishedRoad } from './level-up';
import { isOdin } from './odin-identity';
import { Activity, type Person } from './person';
import type { Road } from './road-network';
import { isTreeBorn } from './sprout-rules';
import { actionTick } from './swing';
import type { Town } from './town';
import type { Building } from './town-models';
import { emitHammerContact, hammerTiming, harvestSwingPeriod, harvestTiming, roadWorkRate } from './work-timing';

type WorkActivity = Activity.Building | Activity.Roadwork | Activity.Felling | Activity.Mining;
export type RoadStroke = 'laying' | 'paving' | 'mending';
type Construction = { mode: 'building' | 'repairing' | RoadStroke; amount: number; landed: boolean };
export interface WorkStroke {
  activity: WorkActivity;
  target: number;
  start: number;
  contact: number;
  end: number;
  aim: Point;
  tool: ItemSpec | null;
  construction?: Construction;
  harvest?: { started: number; duration: number };
}
const epsilon = 1e-6;
/** Clock shared by the simulation and both character rigs. The final key belongs to the stroke. */
export function activeWorkStroke(person: Person, now: number): WorkStroke | null {
  const stroke = person.workStroke;
  return stroke && now >= stroke.start - epsilon && now <= stroke.end + epsilon ? stroke : null;
}
export function workStrokePhase(stroke: WorkStroke, now: number): { phase: number; contact: number } {
  const length = stroke.end - stroke.start;
  return { phase: Math.max(0, Math.min(1, (now - stroke.start) / length)), contact: (stroke.contact - stroke.start) / length };
}
/** Odin's work strokes cut short by the player's walk, kept a moment for the picture to ease out of. Not saved. */
const cutStrokes = new WeakMap<Person, { stroke: WorkStroke; at: number }>();
/**
 * The player's walk cuts Odin's work stroke at once (the user, 2026-11-30: "Right now an attack is cancelled by the
 * player's input, but gathering resources is not cancelled."): a stroke whose contact has not come gives nothing, work
 * already done stays done. Tree children keep their strokes.
 */
export function cutWorkStroke(person: Person, now: number): void {
  const stroke = person.workStroke;
  if (!stroke || !isOdin(person)) return;
  cutStrokes.set(person, { stroke, at: now });
  person.workStroke = null;
}
/** Odin's last stroke the player's walk cut, and when. */
export const cutWorkStrokeOf = (person: Person): { stroke: WorkStroke; at: number } | undefined => cutStrokes.get(person);
/** Odin and his tree children use the modular work clips. */
export const usesWorkStrokes = (person: Person): boolean => isTreeBorn(person) || isOdin(person);

export function beginConstructionStroke(town: Town, p: Person, target: number, aim: Point, mode: Construction['mode']): void {
  p.workStroke = {
    activity: mode === 'building' || mode === 'repairing' ? Activity.Building : Activity.Roadwork,
    target,
    start: town.time,
    contact: town.time + actionTick(hammerTiming.impact),
    end: town.time + actionTick(hammerTiming.period),
    aim: { ...aim },
    tool: workItem(p, 'construction'),
    construction: { mode, amount: f(hammerTiming.period * workEfficiency(p, 'construction')), landed: false },
  };
}

export function beginHarvestStroke(town: Town, p: Person, aim: Point, started: number, duration: number): WorkStroke {
  const period = harvestSwingPeriod(duration);
  const elapsed = Math.min(duration, town.time - started);
  const start = started + Math.max(0, Math.floor(elapsed / period + epsilon)) * period;
  const stone = p.activity === Activity.Mining;
  return (p.workStroke = {
    activity: stone ? Activity.Mining : Activity.Felling,
    target: p.tree,
    start,
    contact: start + harvestTiming.impact,
    end: start + period,
    aim,
    tool: workItem(p, stone ? 'mining' : 'woodcutting'),
    harvest: { started, duration },
  });
}

/** Credit one safe hit to the target chosen at windup. Ownership or completion can make it a miss. */
export function landConstructionStroke(town: Town, p: Person, stroke: WorkStroke): void {
  const work = stroke.construction;
  if (!work || work.landed || town.time + epsilon < stroke.contact) return;
  work.landed = true;
  if (work.mode === 'building' || work.mode === 'repairing') {
    const site = town.building(stroke.target);
    if (site?.faction === p.faction && workBuilding(town, site, work.mode === 'repairing', work.amount))
      emitHammerContact(town, p, stroke.contact, false, stroke.aim);
    return;
  }
  const road = town.roads().road(stroke.target);
  if (road?.faction === p.faction && town.roadReady(road.id) && workRoad(town, road, work.mode, work.amount, true))
    emitHammerContact(town, p, stroke.contact, true);
}

export function workBuilding(town: Town, site: Building, repairing: boolean, amount: number): boolean {
  if (repairing !== site.built()) return false;
  if (repairing) {
    if (site.health <= 0 || site.health >= 1) return false;
    const before = site.health;
    restoreBuildingHealth(site, f(f(2 * amount) / buildWork(site.kind)));
    // A tile of wall is one of many: it is seen standing again, not told.
    if (site.health >= 1 && site.kind !== Structure.Wall) town.notify(structureSpec(site.kind).name + ' is repaired');
    return site.health > before;
  }
  const before = site.progress;
  site.progress = Math.min(site.materials.limit(), f(site.progress + f(amount / buildWork(site.kind))));
  if (site.built()) {
    if (site.kind !== Structure.Wall) town.notify(structureSpec(site.kind).name + ' is finished');
    finishedBuilding(town, site);
    town.staff();
    ++town.changes;
  }
  return site.progress > before;
}

export function workRoad(town: Town, road: Road, mode: RoadStroke, amount: number, publishCells = false): boolean {
  const share = f(f(amount * f(roadWorkRate[mode])) / Math.max(1, road.length()));
  if (mode === 'mending') {
    if (road.built < 1 || road.paving >= 0 || road.wear <= 0) return false;
    const before = road.wear;
    road.wear = Math.max(0, f(before - share));
    if (before >= 1 && road.wear < 1) town.roadChanged();
    if (road.wear <= 0) town.notify('A road is mended');
    return road.wear < before;
  }
  const paving = mode === 'paving';
  if (paving ? road.built < 1 || road.paving < 0 : road.built >= 1) return false;
  const key = paving ? 'paving' : 'built', before = road[key];
  road[key] = Math.min(road.materials.limit(), f(before + share));
  const turn = f(1 - road.constructionStart);
  if (!paving && before < turn && road.built >= turn && turn < 1) road.built = turn;
  if (road[key] <= before) return false;
  if (road[key] >= 1) {
    if (paving) {
      road.paved = true;
      road.paving = -1;
      town.notify('A road is paved with stone');
    } else {
      town.notify('A road is laid');
      finishedRoad(town, road);
    }
    town.roadChanged();
  } else if (Math.trunc(f(road[key] * 20)) !== Math.trunc(f(before * 20))) {
    town.roadChanged();
  } else if (publishCells && !paving) {
    // Publish the new built ground when a bridge reaches another cell, even during the recovery keys.
    const from = road.constructionPoint(before), after = road.constructionPoint(road.built);
    if (Math.floor(from.x) !== Math.floor(after.x) || Math.floor(from.y) !== Math.floor(after.y)) town.roadChanged();
  }
  return true;
}
