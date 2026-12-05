// Odin in the world: his paper doll posed from what the engine says he does.
import { Activity, TreeWorkKind, type Hit, type Person } from '../../engine/src/person';
import { project, type Point } from '../../engine/src/geometry';
import type { Town } from '../../engine/src/town';
import { treePosition } from '../../engine/src/world-map';
import { cutWorkStrokeOf, workStrokePhase, type WorkStroke } from '../../engine/src/work-stroke';
import { cutEase, cutPhase, cutShown, swingPhase, swingShown } from './swing-shown';
import { odinIdle, odinLevel, odinRaise, odinRest, odinSeat, odinSpear, odinStoop, odinStride, odinThrust, type OdinDoll, type OdinPose } from './odin-figure';
import type { Figure } from './world-renderer-state';
import { contactSample } from './unit-animation';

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
export function poseLyingOdin(figure: Figure, amount: number): void {
  if (figure.heldPose === 'fallen' && amount === 1) return;
  figure.heldPose = amount === 1 ? 'fallen' : undefined;
  figure.doll.pose({ ...odinRest(), lie: amount });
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
  sitting: number;
  work: WorkStroke | null;
  /** Gungnir raised in the ending's cheer, 0 to 1. */
  raise?: number;
}
/** Poses the doll for this frame; returns the way he must face for it, or 0 to keep his facing. */
export function poseOdin(town: Town, person: Person, figure: Figure, doll: OdinDoll, m: OdinMoment): number {
  const now = town.clock(), previous = figure.sampledAt;
  figure.sampledAt = now;
  if (m.lying > 0) {
    poseLyingOdin(figure, m.lying);
    return 0;
  }
  const foot = person.position,
    p = Object.assign(pose, odinRest());
  let facing = 0, held: string | undefined;
  // Walking, he faces his walk only: a giving kept after a press, or its spear easing back, never turns him to the tree.
  const reach = m.work || m.striding ? null : odinReach(town, person),
    still = !m.striding && !person.inside;
  const swing = swingShown(person, now);
  if (m.work) {
    const { phase, contact } = workStrokePhase(m.work, contactSample(now, previous, m.work.contact));
    const to = fromHand(foot, figure.facing, m.work.aim, m.work.activity === Activity.Roadwork ? 1 : 6);
    odinThrust(p, phase, contact, Math.min(to.reach, 420), to.drop);
  } else if (reach) {
    const across = reach.at.x - foot.x - (reach.at.y - foot.y);
    if (Math.abs(across) > 0.0001) facing = across < 0 ? -1 : 1;
    const to = fromHand(foot, facing || figure.facing, reach.at, 8);
    if (reach.amount === 1) held = `reach:${to.reach}/${to.drop}`;
    odinLevel(p, reach.amount, to.reach, to.drop);
  } else if (m.striding) odinStride(p, figure.stride);
  else if (swing && m.aim) {
    // The thrust follows his swing: levelled from its start, the point home on the engine's contact, back by its end.
    const { phase, contact } = swingPhase(swing, contactSample(now, previous, swing.contact), m.strike),
      to = fromHand(foot, figure.facing, m.aim, 7);
    odinThrust(p, phase, contact, Math.min(to.reach, 520), to.drop);
  } else if (person.activity === Activity.Tending && still) {
    odinStoop(p, 1);
    if (!m.sitting) held = 'tending';
  } else {
    odinIdle(p, m.seconds + person.id);
    if (m.raise) odinRaise(p, m.raise);
    else if (m.sitting === 0 || m.sitting === 1) held = `idle/${p.bob}/${m.sitting > 0 && !m.fighting}`;
  }
  if (m.sitting > 0 && !reach && !m.fighting && !m.work)
    odinSeat(p, m.sitting);
  // A thrust or a work stroke the player's walk cut short: the spear eases from where it was cut into what he does now.
  // He may already face the way he walks: the cut pose keeps its own side, so the figure's turn mirrors it whole.
  const cut = swing || m.work ? null : cutShown(person, now),
    stroke = swing || m.work || cut ? undefined : cutWorkStrokeOf(person);
  let from: OdinPose | null = null,
    at = 0;
  if (cut?.cut && m.aim) {
    const { phase, contact } = cutPhase(cut, m.strike),
      to = fromHand(foot, figure.facing, m.aim, 7);
    from = odinThrust(odinRest(), phase, contact, Math.min(Math.abs(to.reach), 520), to.drop);
    at = cut.cut.at;
  } else if (stroke && now - stroke.at < cutEase && now > stroke.stroke.start) {
    // Drawn a moment behind the tick, the stroke is shown where it is until the cut, then eases out.
    const { phase, contact } = workStrokePhase(stroke.stroke, Math.min(now, stroke.at)),
      to = fromHand(foot, figure.facing, stroke.stroke.aim, stroke.stroke.activity === Activity.Roadwork ? 1 : 6);
    from = odinThrust(odinRest(), phase, contact, Math.min(Math.abs(to.reach), 420), to.drop);
    at = stroke.at;
  }
  if (from) {
    held = undefined;
    const k = Math.max(0, Math.min(1, (now - at) / cutEase)),
      ease = k * k * (3 - 2 * k);
    for (const key of Object.keys(p) as (keyof OdinPose)[]) p[key] = from[key] + (p[key] - from[key]) * ease;
  }
  if (!held || held !== figure.heldPose) doll.pose(p);
  figure.heldPose = held;
  return facing;
}
