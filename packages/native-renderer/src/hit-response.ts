import { project, type Point } from '../../engine/src/geometry';
import type { Hit } from '../../engine/src/person';
import { StrikeKind } from '../../engine/src/strike-kind';
import type { Shade } from './paint';
import { lit } from '../../content/src/midgard-palette';

/** Where in a blow's cycle it lands: every blow is timed so the simulation's contact falls here. */
export const strikePhase = 0.52 / 0.7;
const heavy = (hit: Hit) => hit.crit || hit.heavy || hit.strike === StrikeKind.Crush;
/** The impact frame: for one drawing the struck body is its pale tone whole (rime for the thought, limewash for people). */
const paleBody: Shade = { tone: lit('limewash'), strength: 255 };
const paleThought: Shade = { tone: lit('rime'), strength: 255 };
const linen: Shade = { tone: lit('linen'), strength: 64 };
/** One of Odin's struck stays pale long enough to be seen (the user, 2026-12-05), then half as pale a moment. */
const paleFading: Shade = { tone: lit('limewash'), strength: 128 }, personFlash = 0.07, personFade = 0.13, personGap = 0.55;
/** In a crowd view only one blow in `crowdShare` gets its impact frame (set by the renderer each frame). */
export const impactRules = { crowd: false, crowdShare: 3, frame: 2 / 60 };
/** A figure catches the light at most once in this many seconds: in a crowd it is struck several times a second. */
export const tintGap = 0.33;
/** A struck figure's flash, laid by the depth pass in place of the land beyond's dim while it lasts. */
export const struckShade = new WeakMap<object, Shade>();
/** The time of the last blow that tinted each target. */
const tinted = new Map<number, number>();
/** Whether `hit` may tint its target: the first blow after a pause does, the blows soon after it do not. */
function mayTint(hit: Hit): boolean {
  const key = hit.onPerson ? -hit.person - 1 : (hit.creature ?? hit.person),
    last = tinted.get(key);
  if (last === hit.at) return true;
  // One of Odin's bitten by several at once would stand pale half the time: its flashes come farther apart.
  if (last !== undefined && hit.at > last && hit.at - last < (hit.onPerson ? personGap : tintGap)) return false;
  if (impactRules.crowd && !hit.onPerson && Number(hit.serial % BigInt(impactRules.crowdShare))) return false;
  tinted.set(key, hit.at);
  if (tinted.size > 1024) for (const [k, at] of tinted) if (hit.at - at > tintGap) tinted.delete(k);
  return true;
}

/** The hand stays on contact for a few frames and catches up before the next wind-up. */
export function afterContact(age: number, period: number, hit?: Hit): number {
  if (!hit || hit.ranged || age < 0) return age;
  const hold = Math.min(heavy(hit) ? 0.09 : 0.055, period * 0.12);
  const release = Math.min(0.27, period * 0.32);
  if (age <= hold) return 0;
  if (age >= release) return age;
  return age - hold * ((release - age) / (release - hold)) ** 2;
}

export const recoilSeconds = 0.22;
/** Stand-in hits for a cry's throw: they recoil and play the struck pose but never flash. */
const flinched = new WeakSet<Hit>();
export function flinchHit(id: number, at: number, from: Point, to: Point): Hit {
  const hit: Hit = { serial: 0n, from, to, damage: 1, onPerson: true, ranged: false, at, person: id, heavy: true };
  flinched.add(hit);
  return hit;
}
interface HitReaction {
  dx: number;
  dy: number;
  squash: number;
  tint?: Shade;
}
const resting: HitReaction = { dx: 0, dy: 0, squash: 0, tint: undefined };
/** Only the actor that took damage catches the light and springs back along the line of the hit. */
export function hitReaction(now: number, hit?: Hit): HitReaction {
  if (!hit || hit.blocked || hit.damage <= 0) return resting;
  // Thrown by a giant's cry (`giant-cry.ts`): the kick and the recoil, never the pale flash, since nothing was hurt.
  const flinch = flinched.has(hit);
  const age = now - hit.at;
  if (age < 0 || age >= recoilSeconds) return resting;
  const push = Math.sin(Math.PI * 0.5 * Math.min(1, age / 0.036)) *
    (1 - Math.max(0, (age - 0.052) / (recoilSeconds - 0.052))) ** 2;
  const away = project(hit.to.x - hit.from.x, hit.to.y - hit.from.y);
  // A raider's blow throws its mark back a little farther, so being struck reads.
  const reach = (flinch ? 9 : heavy(hit) ? 6.4 : hit.onPerson ? 4.6 : 3.4) * push / (Math.hypot(away.x, away.y) || 1);
  return {
    dx: away.x * reach,
    dy: away.y * reach * 0.65,
    squash: push,
    tint: flinch || !mayTint(hit) ? undefined : hit.onPerson ? (age < personFlash ? paleBody : age < personFade ? paleFading : undefined) : age < impactRules.frame ? (hit.onPerson ? paleBody : paleThought) : age < (heavy(hit) ? 0.11 : 0.083) ? linen : undefined,
  };
}
