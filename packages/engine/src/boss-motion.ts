import type { Point } from './geometry';
import type { Monster } from './person';

/** The start, contact and aim of a boss action. Only the current run's presentation reads it. */
export interface BossMotion {
  readonly swing: boolean;
  readonly start: number;
  readonly contact: number;
  readonly heading: Point;
}

const motions = new WeakMap<Monster, BossMotion>();

export function beginBossMotion(beast: Monster, swing: boolean, start: number, contact: number, target: Point): void {
  const heading = { x: target.x - beast.position.x, y: target.y - beast.position.y };
  motions.set(beast, { swing, start, contact, heading });
}

export function bossMotion(beast: Monster): BossMotion | undefined {
  return motions.get(beast);
}
