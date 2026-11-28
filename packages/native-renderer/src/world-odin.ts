// Odin in the world: his paper doll posed from what the engine says he does.
import { Activity, TreeWorkKind, type Hit, type Person } from '../../engine/src/person';
import { project, type Point } from '../../engine/src/geometry';
import type { Town } from '../../engine/src/town';
import { treePosition } from '../../engine/src/world-map';
import * as mining from '../../engine/src/mining';
import { harvestDuration, harvestSwingPeriod, harvestTiming, hammerTiming, workElapsed } from '../../engine/src/work-timing';
import { strikePhase } from './action-motion';
import { odinCasts } from '../../engine/src/odin-skills';
import { odinIdle, odinLevel, odinRest, odinSpear, odinStoop, odinStride, odinThrow, odinThrust, throwSeconds, type OdinDoll, type OdinPose } from './odin-figure';
import type { Figure } from './world-renderer-state';

/** How long the spear takes to come down to the trunk and to come back up after the tree gave way. */
export const reachTiming = { level: 0.28, recover: 0.35 };
/** Core's record of a tree being given life (`town.giving`): `since` is the clock his spear came to rest on it. */
interface Giving {
  cell: number;
  index: number;
  since: number;
}
const givingOf = (town: Town): Giving | null => (town as unknown as { giving?: Giving | null }).giving ?? null;
const treeAt = (town: Town, cell: number, index: number): Point => {
  const width = town.map().width();
  return treePosition(town.map(), cell % width, Math.floor(cell / width), index);
};
/**
 * The tree Odin holds his spear to and how far the spear is down (0 to 1): from the engine's `giving` while he
 * stands at the tree, and easing back up from the `Wake` event once the tree has given way.
 */
export function odinReach(town: Town, odin: Person): { at: Point; amount: number } | null {
  const giving = givingOf(town),
    now = town.clock();
  if (giving && giving.since >= 0)
    return { at: treeAt(town, giving.cell, giving.index), amount: Math.min(1, (now - giving.since) / reachTiming.level) };
  const events = town.treeEvents();
  for (let i = events.length - 1; i >= 0; --i) {
    const event = events[i],
      age = now - event.at;
    if (age > reachTiming.recover) break;
    if (event.kind === TreeWorkKind.Wake && event.person === odin.id && age >= 0)
      return { at: treeAt(town, event.cell, event.index), amount: 1 - age / reachTiming.recover };
  }
  return null;
}
const pose: OdinPose = odinRest();
/** Gungnir's flight while the spear is away from his hand (`spearAway` in the engine), else null. */
function spearFlight(town: Town): { at: number; to: Point } | null {
  const casts = odinCasts(town),
    now = town.clock();
  for (let i = casts.length - 1; i >= 0; --i) if (casts[i].skill === 'gungnir' && now >= casts[i].at && now < casts[i].ends) return casts[i];
  return null;
}
/** Where a world point `height` above the ground lies from the resting spear hand, in the kit's pixels. */
function fromHand(foot: Point, facing: number, at: Point, height: number): { reach: number; drop: number } {
  const a = project(foot.x, foot.y),
    b = project(at.x, at.y);
  return { reach: ((b.x - a.x) * facing) / odinSpear.unit - 125, drop: (b.y - height - a.y) / odinSpear.unit + 256 };
}
export interface OdinMoment {
  seconds: number;
  striding: boolean;
  fighting: boolean;
  /** His last blow while it still follows through, and what he aims at. */
  strike?: Hit;
  aim: Point | null;
  /** 0 standing, 1 flat on the ground. */
  lying: number;
}
/** Poses the doll for this frame; returns the way he must face for it, or 0 to keep his facing. */
export function poseOdin(town: Town, person: Person, figure: Figure, doll: OdinDoll, m: OdinMoment): number {
  const now = town.clock(),
    foot = person.position,
    p = Object.assign(pose, odinRest());
  let facing = 0;
  const flight = spearFlight(town),
    reach = m.lying > 0 || flight ? null : odinReach(town, person),
    still = !m.striding && !person.inside,
    felling = still && person.activity === Activity.Felling && person.tree >= 0,
    quarrying = still && person.activity === Activity.Mining && person.tree >= 0,
    hammering = still && (person.activity === Activity.Building || person.activity === Activity.Roadwork);
  doll.spearAway(!!flight);
  if (m.lying > 0) p.lie = m.lying;
  else if (flight) {
    // The spear is away: his hand is empty. Just after the cast it follows through toward the throw.
    if (now - flight.at < throwSeconds && !m.striding) {
      const across = flight.to.x - foot.x - (flight.to.y - foot.y);
      if (Math.abs(across) > 0.0001) facing = across < 0 ? -1 : 1;
      odinThrow(p, now - flight.at);
    } else if (m.striding) odinStride(p, figure.stride);
    else odinIdle(p, m.seconds + person.id);
  } else if (reach) {
    const across = reach.at.x - foot.x - (reach.at.y - foot.y);
    if (Math.abs(across) > 0.0001) facing = across < 0 ? -1 : 1;
    const to = fromHand(foot, facing || figure.facing, reach.at, 8);
    odinLevel(p, reach.amount, to.reach, to.drop);
  } else if (m.striding) odinStride(p, figure.stride);
  else if ((m.fighting || (m.strike && now - m.strike.at < 0.25)) && m.aim && person.ready > now - 0.3) {
    const pause = person.swingAt >= 0 ? Math.max(0.2, person.ready - person.swingAt) : 1,
      elapsed = person.swingAt >= 0 ? now - person.swingAt + strikePhase * pause : now - person.ready + pause + strikePhase * pause,
      to = fromHand(foot, figure.facing, m.aim, 7);
    odinThrust(p, (((elapsed % pause) + pause) % pause) / pause, strikePhase, Math.min(to.reach, 520), to.drop);
  } else if (felling || quarrying || hammering) {
    // His own work is done with the spear: a jab on the engine's contact.
    const width = town.map().width(),
      x = person.tree % width,
      y = Math.trunc(person.tree / width),
      at = hammering
        ? (town.building(person.target)?.center ?? null)
        : quarrying ? mining.position(x, y) : town.map().at(x, y).trees ? treePosition(town.map(), x, y, town.map().at(x, y).trees - 1) : null,
      duration = hammering ? 0 : harvestDuration(person, quarrying),
      period = hammering ? hammerTiming.period : harvestSwingPeriod(duration),
      impact = hammering ? hammerTiming.impact : harvestTiming.impact,
      elapsed = hammering ? workElapsed(now, person.id) : now - (person.until - duration),
      to = at ? fromHand(foot, figure.facing, at, 6) : { reach: 300, drop: 200 };
    odinThrust(p, (((elapsed % period) + period) % period) / period, impact / period, Math.min(to.reach, 420), to.drop);
  } else if (person.activity === Activity.Tending && still) odinStoop(p, 1);
  else odinIdle(p, m.seconds + person.id);
  doll.pose(p);
  return facing;
}
