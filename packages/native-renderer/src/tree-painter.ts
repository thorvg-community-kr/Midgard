import { palette } from '../../content/src/midgard-palette';
import { isAsh } from './ash-lies';
import { landRenewal } from '../../engine/src/purified-land';
import { TreeSpecies, livingLand, treeSpecies } from '../../engine/src/sprouts';
import { groveLife } from '../../engine/src/shore-life';
import { project, add, lerp, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import { treePosition, type WorldMap } from '../../engine/src/world-map';
import { ShapeNode, type Rgb } from './paint';
import { shoreFir } from './shore-cutouts';
import { appendPolygon, fill, mix, opaque, verticalShade } from './vector-paint';
import type { Climate } from './render-types';
const f = Math.fround;
export enum TreeKind {
  Fir,
  SnowySpruce,
  Snag,
}
export interface Tree {
  shoreLife?: number;
  species?: TreeSpecies;
  kind: TreeKind;
  foot: Point;
  size: number;
  slender: number;
  lean: number;
  variant: number;
}
export function treeAt(map: WorldMap, x: number, y: number, index: number): Tree {
  const seed = map.seed(),
    tree: Tree = {
      kind: TreeKind.Fir,
      foot: treePosition(map, x, y, index),
      size: f(f(0.5) + f(f(Math.pow(hash01(seed, x, y, 50 + index), f(1.3))) * f(1.05))),
      slender: f(f(0.85) + f(hash01(seed, x, y, 51 + index) * f(0.4))),
      lean: f(f(hash01(seed, x, y, 52 + index) - f(0.5)) * 3),
      variant: hash01(seed, x, y, 55 + index),
    };
  const renewal = landRenewal(map.purifiedLand, tree.foot.x, tree.foot.y),
    settled = groveLife(map.camp(), tree.foot.x, tree.foot.y),
    life = Math.max(settled, renewal),
    // What a tree looks like is what it gives: the engine tells its species.
    species = (tree.species = treeSpecies(map, x, y, index));
  // Freed land grows young trees.
  if (renewal > 0.3 && renewal > settled) tree.size = f(tree.size * 0.72);
  tree.kind =
    species === TreeSpecies.SnowTree ? TreeKind.SnowySpruce : species === TreeSpecies.Snag ? TreeKind.Snag : TreeKind.Fir;
  // A green fir is plainly green and a russet fir plainly russet, with no fir between the two.
  tree.shoreLife =
    species === TreeSpecies.GreenFir
      ? 0.7 + 0.3 * ((life - livingLand) / (1 - livingLand))
      : species === TreeSpecies.RussetFir
        ? 0.3 * (life / livingLand)
        : life;
  if (tree.kind === TreeKind.SnowySpruce) tree.slender = f(tree.slender + f(0.15));
  return tree;
}
const canopyLit: Rgb = palette.pine.lit,
  canopyShade: Rgb = palette.pine.shade,
  stem: Rgb = palette.beam.lit,
  deadwood: Rgb = palette.shingle.shade,
  snowLit: Rgb = palette.snow.lit,
  snowShade: Rgb = palette.snow.shade,
  // A tree the giant's thought still holds is withered to the brown of old leather.
  witheredLit: Rgb = palette.leather.lit,
  witheredShade: Rgb = palette.leather.shade;
/** Height scale against the old painter: a grown fir stands about three residents tall. */
const tall = f(2.42);
/**
 * How tall a tree of this size stands, in units of the old painter's size: young trees stay slight and
 * old ones tower, but less than in proportion so a forest's skyline is ragged without spires.
 */
const stature = (size: number): number => f(f(2.55) * f(Math.pow(size, f(0.75))));
/** Width grows less than height, so trees read tall rather than fat. */
const broad = f(1.5);
export function treeCrown(tree: Tree): { halfWidth: number; height: number } {
  const spruce = tree.kind === TreeKind.SnowySpruce;
  return {
    halfWidth: f(f((spruce ? f(7.2) : 9) * tree.size) * broad),
    height: f(f((spruce ? 36 : 30) * stature(tree.size)) * tree.slender),
  };
}
const Dead = 0,
  Stems = 1,
  Lit = 2,
  Shade = 3,
  SnowShade = 4,
  SnowLit = 5;
export class TreeBatch {
  private parts = Array.from({ length: 6 }, () => new ShapeNode());
  private readonly snowy: boolean;
  /** The wood of the last batch finished (deadwood and stems), apart from its crowns: charred first when it burns. */
  readonly wood = new Set<ShapeNode>();
  constructor(private climate: Climate, private life = 1) {
    this.snowy = climate.snow > f(0.3);
  }
  add(tree: Tree): void {
    const base = project(tree.foot.x, tree.foot.y);
    if (tree.kind === TreeKind.Fir) this.fir(base, tree);
    else if (tree.kind === TreeKind.SnowySpruce) this.spruce(base, tree);
    else this.snag(base, tree);
  }
  finish(base: number): ShapeNode[] {
    const canopy = (c: Rgb) =>
      mix(
        mix(c, palette.soil.shade, f(f(0.22) * this.climate.autumn)),
        palette.stone.shade,
        f(f(0.3) * this.climate.snow),
      );
    // The shading spans grow with the trees, so a tree's tip and foot keep their colours.
    verticalShade(this.parts[Dead], deadwood, f(base - f(80 * tall)), base, f(1.3), f(0.75));
    fill(this.parts[Stems], opaque(stem));
    verticalShade(this.parts[Lit], canopy(mix(witheredLit, canopyLit, this.life)), f(base - f(50 * tall)), base, f(1.35), f(0.8));
    verticalShade(this.parts[Shade], canopy(mix(witheredShade, canopyShade, this.life)), f(base - f(50 * tall)), base, f(1.3), f(0.75));
    // Muspell's lying ash (`ash-lies.ts`) rests where snow would.
    const ash = isAsh(this.climate), coverShade = ash ? palette.ashDrift.shade : snowShade, coverLit = ash ? palette.ashDrift.lit : snowLit;
    fill(this.parts[SnowShade], opaque(mix(mix(coverShade, palette.wild.shade, 0.5), coverShade, this.life)));
    fill(this.parts[SnowLit], opaque(mix(mix(coverLit, palette.wild.lit, 0.45), coverLit, this.life)));
    const drawn = this.parts.filter((part) => part.commands.length > 0);
    this.wood.clear();
    this.wood.add(this.parts[Dead]).add(this.parts[Stems]);
    this.parts = [];
    return drawn;
  }
  private fir(b: Point, tree: Tree): void {
    const { halfWidth, height } = treeCrown(tree), root = 5 * tree.size, lean = tree.lean * tree.size;
    shoreFir(this.parts[Stems], this.parts[Lit], this.parts[Shade], this.snowy ? this.parts[SnowLit] : undefined,
      b.x, b.y, halfWidth, height + root, root, lean, tree.variant < 0.5);
  }
  private spruce(b: Point, tree: Tree): void {
    const s = tree.size,
      { height, halfWidth: width } = treeCrown(tree);
    this.parts[Stems].appendRect(f(b.x - f(f(1.3) * s)), f(b.y - f(4 * s)), f(f(2.6) * s), f(4 * s));
    const tiers = s < f(0.8) ? 4 : 5,
      bottom = f(b.y - f(3 * s)),
      step = f(f(height - f(3 * s)) / f(tiers + f(1.2))),
      droop = f(f(1.6) * s);
    for (let t = 0; t < tiers; t++) {
      const foot = f(bottom - f(t * step)),
        half = f(width * f(1 - f(t / f(tiers + f(0.6))))),
        lean = f(f(f(tree.lean * s) * f(t + f(2.2))) / f(tiers + f(1.2)));
      const apex = { x: f(b.x + lean), y: f(foot - f(step * f(2.2))) },
        left = { x: f(b.x - half), y: f(foot + droop) },
        right = { x: f(b.x + half), y: f(foot + droop) },
        middle = { x: f(b.x + f(lean * f(0.3))), y: foot };
      appendPolygon(this.parts[Lit], [left, apex, middle]);
      appendPolygon(this.parts[Shade], [middle, apex, right]);
      const l = lerp(apex, left, f(0.64)),
        r = lerp(apex, right, f(0.59)),
        m = lerp(apex, middle, f(0.51));
      appendPolygon(this.parts[SnowLit], [apex, l, add(lerp(l, m, f(0.5)), { x: 0, y: f(f(-0.9) * s) }), m]);
      appendPolygon(this.parts[SnowShade], [apex, m, add(lerp(m, r, f(0.5)), { x: 0, y: f(f(0.8) * s) }), r]);
    }
  }
  private snag(b: Point, tree: Tree): void {
    const s = f(tree.size * f(1.15)),
      lean = f(tree.lean * s),
      snapped = tree.variant < f(0.3);
    // Dead trees stand a little lower than living ones.
    let height = f(f(f(f(26 * stature(tree.size)) * f(1.15))) * tree.slender);
    if (snapped) height = f(height * f(0.62));
    appendPolygon(this.parts[Dead], [
      { x: f(b.x - f(f(2.2) * s)), y: b.y },
      { x: f(f(b.x - f(f(0.6) * s)) + lean), y: f(b.y - height) },
      { x: f(f(b.x + f(f(0.6) * s)) + lean), y: f(b.y - height) },
      { x: f(b.x + f(f(2.2) * s)), y: b.y },
    ]);
    const boughs = snapped ? 2 : 4;
    for (let k = 0; k < boughs; k++) {
      const fraction = f(f(0.42) + f(k * f(0.14))),
        side = (k + Math.trunc(tree.variant * 7)) % 2 ? 1 : -1,
        reach = f(f(f(11 - f(5 * fraction)) * s) * broad);
      const from = { x: f(b.x + f(lean * fraction)), y: f(b.y - f(height * fraction)) },
        tip = { x: f(from.x + f(f(side * reach) * f(0.8))), y: f(from.y - f(reach * f(0.75))) };
      // Every piece of dead wood winds the same way as the trunk: a bough turned the other way cancelled it where
      // they overlap and left a hole at the joint.
      const wound = (points: Point[]) => appendPolygon(this.parts[Dead], side > 0 ? points : points.reverse());
      wound([
        { x: from.x, y: f(from.y - f(f(1.5) * s)) },
        tip,
        { x: from.x, y: f(from.y + f(f(0.7) * s)) },
      ]);
      const fork = lerp(from, tip, f(0.55));
      wound([
        { x: fork.x, y: f(fork.y - f(f(0.7) * s)) },
        { x: f(fork.x + f(f(side * f(1.6)) * s)), y: f(fork.y - f(f(4.5) * s)) },
        { x: f(fork.x + f(f(side * f(0.3)) * s)), y: f(fork.y + f(f(0.4) * s)) },
      ]);
    }
  }
}
