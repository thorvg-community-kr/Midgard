import type { Point } from './vector-paint';
export interface Climate {
  summer: number;
  autumn: number;
  snow: number;
  frost: number;
  night?: number;
  intensity?: number;
  wind?: number;
  temperature?: number;
  weather?: number;
  /**
   * The ending (`epilogue.ts` in the app): how far the sea has turned from the giant's blood to blue, 0 to 1 spreading
   * out from the shore band by band, and how far the browned land has come to life, 0 to 1, in flat steps.
   */
  seaCalm?: number;
  landCalm?: number;
}
export interface TileRegion {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface River {
  path: Point[];
  width: number[];
}
export interface Sight {
  center: Point;
  radius: number;
}
export interface TerrainMap {
  purifiedLand?: readonly import('../../engine/src/purified-land').PurifiedRegion[];
  camp?(): Point;
  width(): number;
  height(): number;
  layer?(layer: number): Float32Array;
  sample(layer: number, i: number, j: number): number;
  value(layer: number, p: Point): number;
  terrainAt(p: Point): number;
  river(): River;
  sights(): Sight[];
}
