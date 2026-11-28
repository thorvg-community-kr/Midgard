// The swarm moments the HUD is still showing.
import type { Point } from '../../../../packages/engine/src/geometry';

export interface SwarmBanner {
  title: string;
  detail: string;
  /** UI seconds it shows until. */
  until: number;
}
export interface WaveWarning {
  size: number;
  from: Point;
  gate: number;
  /** Town clock the wave was announced. */
  at: number;
}
export class ArmyState {
  town: object | null = null;
  /** Most dens seen alive on the current floor, so the counter can say "1 of 3". */
  densSeen = 0;
  realmRevision = -1;
  banners: SwarmBanner[] = [];
  waves: WaveWarning[] = [];
}
