import { project } from '../../engine/src/geometry';
import type { Hit } from '../../engine/src/person';
import { StrikeKind } from '../../engine/src/skill-catalog';
import type { Shade } from './paint';

const heavy = (hit: Hit) => hit.crit || hit.strike === StrikeKind.Crush;
const ivory: Shade = { tone: [249, 223, 178], strength: 141 };
const linen: Shade = { tone: [243, 203, 155], strength: 64 };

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
  const age = now - hit.at;
  if (age < 0 || age >= recoilSeconds) return resting;
  const push = Math.sin(Math.PI * 0.5 * Math.min(1, age / 0.036)) *
    (1 - Math.max(0, (age - 0.052) / (recoilSeconds - 0.052))) ** 2;
  const away = project(hit.to.x - hit.from.x, hit.to.y - hit.from.y);
  const reach = (heavy(hit) ? 4.6 : 2.9) * push / (Math.hypot(away.x, away.y) || 1);
  return {
    dx: away.x * reach,
    dy: away.y * reach * 0.65,
    squash: push,
    tint: age < 0.043 ? ivory : age < (heavy(hit) ? 0.11 : 0.083) ? linen : undefined,
  };
}
