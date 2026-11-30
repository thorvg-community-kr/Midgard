// The picture of a blow follows the engine's swing (`packages/engine/src/swing.ts`): its authored keys play from the
// swing's start, pass their contact key exactly at the engine's contact and end at its end. Nothing is read ahead.
import { gateCenter } from '../../engine/src/gate-progression';
import type { Point } from '../../engine/src/geometry';
import type { Hit, Monster, Person } from '../../engine/src/person';
import type { Swing } from '../../engine/src/swing';
import type { Town } from '../../engine/src/town';
import { afterContact } from './hit-response';

/** The swing `p` is drawn in at `now`, from its start through its end, or null. */
export function swingShown(p: Person, now: number): Swing | null {
  const s = p.swing;
  return s && now >= s.start - 1e-6 && now <= s.end + 1e-6 ? s : null;
}
/** The creature, structure, or ally at which the swing is aimed. */
export function swingTarget(town: Town, s: Swing): Monster | Person | Point | null {
  if (s.ally !== undefined) return town.person(s.ally);
  if (s.foe >= 0) return town.creatureTarget(s.foe);
  const site = s.gate >= 0 ? town.world.dungeons()[s.gate] : undefined;
  return site ? gateCenter(site) : null;
}
export const targetPoint = (target: { position: Point } | Point | null): Point | null => (!target ? null : 'x' in target ? target : target.position);
/**
 * How far through its swing the figure is drawn (0 at the start, 1 at the end) and the share at which it lands. After
 * a blow that landed the hand stays on the contact a few frames and catches up before the end (`afterContact`).
 */
export function swingPhase(s: Swing, now: number, hit?: Hit): { phase: number; contact: number } {
  // A cut swing keeps the length it was begun with: it stops where it was, it is not played faster.
  const length = Math.max(1e-3, (s.cut?.end ?? s.end) - s.start),
    windup = s.contact - s.start,
    landed = hit && Math.abs(hit.at - s.contact) < 1e-4 ? hit : undefined,
    age = now < s.contact ? now - s.start : windup + Math.min(length - windup, afterContact(now - s.contact, length, landed));
  return { phase: Math.max(0, Math.min(1, age / length)), contact: windup / length };
}
/** Seconds a swing cut short by the player's walk takes to ease out of the pose it was cut in. */
export const cutEase = 0.15;
/** A swing of `p` cut short within the last `cutEase` seconds, or null. */
export function cutShown(p: Person, now: number): Swing | null {
  const s = p.swing;
  return s?.cut && now >= s.cut.at - 1e-6 && now - s.cut.at < cutEase ? s : null;
}
/** Where in its swing a cut swing was when it was cut, as `swingPhase` tells it for the swing it would have been. */
export function cutPhase(s: Swing, hit?: Hit): { phase: number; contact: number } {
  return swingPhase(s, s.cut?.at ?? s.end, hit);
}
