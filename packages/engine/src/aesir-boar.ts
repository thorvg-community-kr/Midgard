import { FoeBody, foeLook } from './campaign-steps';
import { MonsterRank } from './combat-events';
import { pushAway } from './combat-shove';
import { insideShape, type MarkShape } from './danger-marks';
import { add, closestOnSegment, distance, lerp, normalized, point, scale, sub, type Point } from './geometry';
import { creaturesNear } from './nearby-units';
import type { Monster } from './person';
import { bounded, inPlay } from './play-area';
import type { TownState } from './town-state';

interface ChargeRules {
  reach: number;
  half: number;
  speed: number;
  most: number;
  shove: number;
}

export interface BoarCharge extends Pick<ChargeRules, 'half' | 'most' | 'shove'> {
  from: Point;
  to: Point;
  at: number;
  span: number;
  covered: number;
  taken: Set<Monster>;
}

export function planBoarCharge(town: TownState, from: Point, toward: Point, rules: ChargeRules): BoarCharge | null {
  const direction = normalized(sub(toward, from)), fenced = bounded(town);
  let to = from;
  for (let step = 0.25; step <= rules.reach; step += 0.25) {
    const next = add(from, scale(direction, step));
    if ((fenced && !inPlay(town.world, next)) || !town.grid.walkable(next) || !town.grid.clear(from, next, Infinity)) break;
    to = next;
  }
  const length = distance(from, to), lane: MarkShape = { kind: 'band', from, to, half: rules.half };
  if (length < 0.75 || !creaturesNear(town, lerp(from, to, 0.5), length / 2 + rules.half)
    .some((m) => m.health > 0 && m.raider && m.animal === null && insideShape(lane, m.position, 0.08))) return null;
  const { half, most, shove } = rules;
  return { half, most, shove, from: { ...from }, to, at: town.time, span: length / rules.speed, covered: 0, taken: new Set() };
}

/** Only the segment the boar traversed this tick can hit. Each foe is hit once and thrown toward its own edge of the lane. */
export function stepBoarCharge(
  town: TownState, charge: BoarCharge, strike: (m: Monster) => void,
): boolean {
  const u = Math.min(1, (town.time - charge.at) / charge.span);
  if (u <= charge.covered) return u >= 1;
  const from = lerp(charge.from, charge.to, charge.covered), to = lerp(charge.from, charge.to, u),
    middle = lerp(from, to, 0.5), forward = normalized(sub(charge.to, charge.from)),
    normal = point(-forward.y, forward.x), lane: MarkShape = { kind: 'band', from, to, half: charge.half };
  charge.covered = u;
  if (charge.taken.size >= charge.most) return u >= 1;
  for (const m of creaturesNear(town, middle, distance(from, to) / 2 + charge.half + 0.08, true)) {
    if (m.health <= 0 || !m.raider || m.animal !== null || charge.taken.has(m) || !insideShape(lane, m.position, 0.08)) continue;
    charge.taken.add(m);
    strike(m);
    const giant = m.rank === MonsterRank.Brute || (m.rank === MonsterRank.Spitter && foeLook(town, m).body === FoeBody.Giant);
    if (m.health > 0 && m.rank !== MonsterRank.Den && m.rank !== MonsterRank.Guardian && !giant) {
      const centre = closestOnSegment(m.position, charge.from, charge.to),
        offset = (m.position.x - centre.x) * normal.x + (m.position.y - centre.y) * normal.y,
        side = Math.abs(offset) < 1e-4 ? (m.id % 2 ? 1 : -1) : Math.sign(offset);
      pushAway(town, m, sub(m.position, scale(normal, side)), charge.shove);
    }
    if (charge.taken.size >= charge.most) break;
  }
  return u >= 1;
}
