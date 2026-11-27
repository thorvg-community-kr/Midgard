import { sagaPalette as saga } from '../../content/src/saga-palette';
import { boneRelief, fireSeam, iceShelf, landShift } from '../../engine/src/first-land';
import { project, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import type { WorldMap } from '../../engine/src/world-map';
import { Layer, Terrain } from '../../engine/src/world-types';
import contours from './assets/first-land.json';
import { appendInk, type Contours } from './cutout-ink';
import type { Peak } from './mountain-peaks';
import { ShapeNode } from './paint';

export type Outcrop = keyof typeof contours;
type Formation = Outcrop | 'limestone' | 'buried';
/** A formation belongs to the terrain at its foot. Excavating the tile removes the exposed rock. */
export function formationAt(map: WorldMap, x: number, y: number, peak?: Peak): Formation | undefined {
  if (!map.hasRegions()) return;
  const tile = map.at(x, y), kind = tile.terrain;
  if (tile.dungeon >= 0 || (kind !== Terrain.Mountain && kind !== Terrain.Ice && kind !== Terrain.Lava)) return;
  const seed = map.seed(), p = { x: x + .5, y: y + .5 };
  const spacing = kind === Terrain.Mountain ? 4 : 6;
  const bx = Math.floor(x / spacing), by = Math.floor(y / spacing);
  const scattered = x % spacing === Math.floor(hash01(seed, bx, by, 909) * spacing) &&
    y % spacing === Math.floor(hash01(seed, bx, by, 910) * spacing);
  if ((!scattered && !peak) || map.giant()?.covers(p) || map.volcano()?.covers(p)) return;
  const across = p.x / map.width() - p.y / map.height(), along = p.x / map.width() + p.y / map.height() - 1;
  const shift = landShift(seed);
  if (kind === Terrain.Ice && iceShelf(across, along, shift) > .22) return 'ice';
  if (kind === Terrain.Lava && (fireSeam(across, along, shift) > .18 || map.value(Layer.Heat, p) > .86)) return 'vent';
  if (kind !== Terrain.Mountain || peak?.volcanic) return;
  const fold = boneRelief(across, along, shift);
  if (fold <= .28) return;
  const heat = map.value(Layer.Heat, p);
  if (heat < .22 || heat >= .62) return;
  if (peak?.summit && fold > .58 && hash01(seed, x, y, 914) > .32) return 'rib';
  if (scattered && fold > .45) return 'rib';
  if (!peak) return;
  // Between the crests, the continuous limestone painted into the ground shows through.
  return peak.summit || hash01(seed, x, y, 915) < .24 ? 'limestone' : 'buried';
}

/** A long, rounded bedding plane runs up toward the nearest exposed rib. Both faces share the same crest. */
export function limestone(peak: Peak, west: boolean): ShapeNode[] {
  const at = project(peak.foot.x, peak.foot.y), w = peak.half * (west ? -1 : 1);
  const h = peak.height * (.64 + .13 * peak.rise), dip = peak.drop;
  const x = (u: number) => at.x + u * w, y = (v: number) => at.y - v * h;
  const edge = (s: ShapeNode) => s.moveTo(x(-1), at.y)
    .cubicTo(x(-.63), y(.23), x(-.19), y(.87), x(.29), y(.99))
    .cubicTo(x(.46), y(1.03), x(.75), y(.91), x(.79), y(.78));
  const face = edge(new ShapeNode()).cubicTo(x(.73), y(.38), x(.89), y(.15), x(1), at.y)
    .cubicTo(x(.57), at.y + dip, x(-.41), at.y + dip, x(-1), at.y).close().fill(...saga.boneShade);
  const crown = edge(new ShapeNode()).cubicTo(x(.39), y(.82), x(.19), y(.56), x(-.17), y(.34))
    .cubicTo(x(-.44), y(.17), x(-.73), y(.09), x(-1), at.y).close().fill(...saga.bone);
  return [face, crown];
}

/** Each cutout fits over the relief at its foot and joins the ordinary depth, fog and scenery batches. */
export function outcropShapes(form: Outcrop, foot: Point, width: number, flipped: boolean): ShapeNode[] {
  const part = contours[form], at = project(foot.x, foot.y);
  const h = width / part.aspect, w = flipped ? -width : width, bottom = at.y + width * .085;
  return (Object.entries(part.inks) as [keyof typeof saga, Contours][]).map(([ink, loops]) => {
    const shape = new ShapeNode().fill(...saga[ink]).fillRule('evenOdd');
    appendInk(shape, loops, at.x - w / 2, bottom - h, w, h);
    return shape;
  });
}
