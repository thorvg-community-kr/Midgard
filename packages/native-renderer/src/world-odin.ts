// Odin in the world: his paper doll posed from what the engine says he does.
import { Activity, TreeWorkKind, type Hit, type Person } from '../../engine/src/person';
import { project, type Point } from '../../engine/src/geometry';
import type { Town } from '../../engine/src/town';
import { treePosition } from '../../engine/src/world-map';
import { workStrokePhase, type WorkStroke } from '../../engine/src/work-stroke';
import { swingPhase, swingShown } from './swing-shown';
import { odinIdle, odinLevel, odinRest, odinSeat, odinSpear, odinStoop, odinStride, odinThrust, type OdinDoll, type OdinPose } from './odin-figure';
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
  sitting: number;
  work: WorkStroke | null;
}
/** Poses the doll for this frame; returns the way he must face for it, or 0 to keep his facing. */
export function poseOdin(town: Town, person: Person, figure: Figure, doll: OdinDoll, m: OdinMoment): number {
  const now = town.clock(),
    foot = person.position,
    p = Object.assign(pose, odinRest());
  let facing = 0;
  const reach = m.lying > 0 || m.work ? null : odinReach(town, person),
    still = !m.striding && !person.inside;
  const swing = m.lying > 0 ? null : swingShown(person, now);
  if (m.lying > 0) p.lie = m.lying;
  else if (m.work) {
    const { phase, contact } = workStrokePhase(m.work, now);
    const to = fromHand(foot, figure.facing, m.work.aim, m.work.activity === Activity.Roadwork ? 1 : 6);
    odinThrust(p, phase, contact, Math.min(to.reach, 420), to.drop);
  } else if (reach) {
    const across = reach.at.x - foot.x - (reach.at.y - foot.y);
    if (Math.abs(across) > 0.0001) facing = across < 0 ? -1 : 1;
    const to = fromHand(foot, facing || figure.facing, reach.at, 8);
    odinLevel(p, reach.amount, to.reach, to.drop);
  } else if (m.striding) odinStride(p, figure.stride);
  else if (swing && m.aim) {
    // The thrust follows his swing: levelled from its start, the point home on the engine's contact, back by its end.
    const { phase, contact } = swingPhase(swing, now, m.strike),
      to = fromHand(foot, figure.facing, m.aim, 7);
    odinThrust(p, phase, contact, Math.min(to.reach, 520), to.drop);
  } else if (person.activity === Activity.Tending && still) odinStoop(p, 1);
  else odinIdle(p, m.seconds + person.id);
  if (m.sitting > 0 && !m.lying && !reach && !m.fighting && !m.work)
    odinSeat(p, m.sitting);
  doll.pose(p);
  return facing;
}
