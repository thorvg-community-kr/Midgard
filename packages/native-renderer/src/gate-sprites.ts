// The places where Ymir's thought lingers: caves, barrows and standing gates of weathered stone, drawn flat in two
// tones with every outline a curve. A hostile mouth carries the family's sign, the cleft brow over a dark opening;
// its state is told by tone and shape alone: dormant (brow dim and low), open (brow pale, opening wide), breached
// (the brow broken on the rubble), purified (a slab, moss and a sapling, no brow).
import { point, project, type Point } from '../../engine/src/geometry';
import { DungeonKind, World, type Dungeon } from '../../engine/src/world-types';
import { PaintNode, SceneNode, ShapeNode, type Rgb } from './paint';
import { glow, mix, opaque } from './vector-paint';
import { appendBlob, blob, duskShade, type Local } from './flat-forms';
import { moved, pen, shapeOf, type Contour, type Form } from './outline-form';
import { paintForm } from './form-paint';
import { worldGlimpse } from './realm-palette';
import { Rect } from '../../native-ui/src/types';
import { lit as material, shade as materialShade } from '../../content/src/midgard-palette';
import { brow, browRime, lump, thought, type Knot } from './thought-parts';
const f = Math.fround;
const stoneLit: Rgb = [81, 76, 75],
  stoneShade: Rgb = [40, 40, 60],
  mouth: Rgb = [8, 8, 28],
  turfLit: Rgb = [44, 66, 40],
  turfShade: Rgb = [16, 34, 40],
  slabLit: Rgb = [92, 86, 82],
  slabShade: Rgb = [52, 50, 70],
  carved: Rgb = [24, 22, 50],
  rime: Rgb = [134, 143, 158];
export interface GateLook {
  onFlame?(at: Point): void;
  site: Dungeon;
  world: World;
  sealed: boolean;
  dormant?: boolean;
  breached?: boolean;
  /** The last place of the campaign, the thought itself: the largest brow. */
  last?: boolean;
}
const gateBodies = new WeakMap<SceneNode, readonly PaintNode[]>(),
  gateBoxes = new WeakMap<SceneNode, Rect>();
export const gateBody = (paint: SceneNode): readonly PaintNode[] => gateBodies.get(paint) ?? [];
/** Everything a gate draws, for culling. */
export const gateBounds = (paint: SceneNode): Rect | undefined => gateBoxes.get(paint);
export const gateCenter = (site: Dungeon): Point => project(f(site.origin.x + 1), f(site.origin.y + 1));

/** Outlines about the gate's centre, in two tones lit from the upper left. */
function tone(objects: SceneNode, c: Point, form: Form, lit: Rgb, shade: Rgb, rim: number): void {
  paintForm(objects, moved(form, c.x, c.y), lit, { ink: 0, rim }, shade);
}
/** Outlines about the gate's centre in one flat colour. */
const plain = (c: Point, form: Form, color: Rgb): ShapeNode => shapeOf(moved(form, c.x, c.y)).fill(...opaque(color));

/** A dome of earth or rock on the ground line `y`. */
const mound = (x: number, y: number, w: number, h: number): Contour =>
  pen(x - w / 2, y)
    .curve([x - w * 0.43, y - h * 0.58], [x - w * 0.22, y - h * 0.93], [x, y - h], [x + w * 0.22, y - h * 0.93], [x + w * 0.43, y - h * 0.58], [x + w / 2, y])
    .curve([x, y + h * 0.16], [x - w / 2, y])
    .close();
/** One of the two stones a doorway stands on: a slab set on end, leaning in by `lean` of its height. */
const jamb = (x: number, y: number, w: number, h: number, lean: number): Contour =>
  pen(x - w / 2, y)
    .curve(
      [x - w * 0.54 + lean * h * 0.5, y - h * 0.5],
      [x - w * 0.42 + lean * h, y - h * 0.96],
      [x + lean * h, y - h],
      [x + w * 0.42 + lean * h, y - h * 0.96],
      [x + w * 0.54 + lean * h * 0.5, y - h * 0.5],
      [x + w / 2, y],
    )
    .curve([x, y + w * 0.14], [x - w / 2, y])
    .close();
/** The stone laid across them: one long boulder, thickest a little left of its middle. */
const lintel = (x: number, y: number, w: number, h: number): Contour =>
  pen(x - w * 0.5, y)
    .curve(
      [x - w * 0.42, y - h * 0.62],
      [x - w * 0.14, y - h],
      [x + w * 0.18, y - h * 0.94],
      [x + w * 0.44, y - h * 0.56],
      [x + w * 0.5, y],
      [x + w * 0.42, y + h * 0.5],
      [x, y + h * 0.62],
      [x - w * 0.42, y + h * 0.5],
      [x - w * 0.5, y],
    )
    .close();
/** The way in: straight-sided below and arched above, standing on the line `y`. */
const way = (x: number, y: number, w: number, h: number): Contour =>
  pen(x - w / 2, y)
    .curve([x - w * 0.5, y - h * 0.62], [x - w * 0.34, y - h * 0.93], [x, y - h], [x + w * 0.34, y - h * 0.93], [x + w * 0.5, y - h * 0.62], [x + w / 2, y])
    .close();
/** A boulder half sunk in the ground: low and uneven, never a ball. */
const boulder = (x: number, y: number, w: number, h: number, lean = 0): Contour =>
  pen(x - w * 0.54, y)
    .curve(
      [x - w * 0.5, y - h * 0.34],
      [x - w * 0.3 + lean * w, y - h * 0.86],
      [x + w * 0.06 + lean * w, y - h],
      [x + w * 0.36 + lean * w, y - h * 0.74],
      [x + w * 0.52, y - h * 0.26],
      [x + w * 0.56, y],
    )
    .curve([x, y + h * 0.14], [x - w * 0.54, y])
    .close();
/** Boulders at the foot of a gate, each `[x, y, width, height, lean]`. */
function boulders(objects: SceneNode, c: Point, at: readonly (readonly [number, number, number, number, number])[]): void {
  tone(objects, c, at.map(([x, y, w, h, lean]) => boulder(x, y, w, h, lean)), stoneLit, stoneShade, 2);
}
/**
 * A rune stone: a broad slab set on end, one shoulder higher than the other, cut with a serpent band that loops
 * inside its edge and turns in on its own tail. `turnTo` (-1 or 1) says which shoulder is the high one.
 */
function runeStone(objects: SceneNode, c: Point, x: number, y: number, w: number, h: number, tilt: number, turnTo: number): void {
  const at = (u: number, v: number): [number, number] => [x + (u * turnTo + tilt * v) * w, y - v * h],
    to = (u: number, v: number): [number, number] => [f(c.x + at(u, v)[0]), f(c.y + at(u, v)[1])];
  tone(
    objects,
    c,
    [
      pen(...at(-0.46, 0))
        .curve(at(-0.56, 0.36), at(-0.5, 0.78), at(-0.3, 0.97), at(0, 1), at(0.32, 0.86), at(0.5, 0.6), at(0.58, 0.32), at(0.48, 0))
        .curve(at(0, -0.05), at(-0.46, 0))
        .close(),
    ],
    stoneLit,
    stoneShade,
    2.5,
  );
  objects.add(
    new ShapeNode()
      .moveTo(...to(-0.2, 0.16))
      .cubicTo(...to(-0.42, 0.34), ...to(-0.4, 0.74), ...to(-0.04, 0.82))
      .cubicTo(...to(0.36, 0.86), ...to(0.4, 0.42), ...to(0.2, 0.2))
      .cubicTo(...to(0.06, 0.06), ...to(-0.1, 0.3), ...to(0.04, 0.42))
      .strokeWidth(f(w * 0.07))
      .strokeCap('round')
      .strokeJoin('round')
      .strokeFill(...mix(stoneLit, [255, 246, 226], f(0.26)), 210),
  );
}
/** A braid cut along a lintel: two bands that cross and cross again between `from` and `to`. */
function braid(objects: SceneNode, c: Point, from: number, to: number, y: number, rise: number): void {
  const turns = 4,
    step = (to - from) / turns;
  for (const first of [-1, 1]) {
    const band = new ShapeNode().moveTo(f(c.x + from), f(c.y + y + rise * first));
    for (let k = 0; k < turns; k++) {
      const x = c.x + from + k * step,
        here = c.y + y + rise * first * (k % 2 ? -1 : 1),
        next = c.y + y - rise * first * (k % 2 ? -1 : 1);
      band.cubicTo(f(x + step * 0.44), f(here), f(x + step * 0.56), f(next), f(x + step), f(next));
    }
    objects.add(band.strokeWidth(1).strokeCap('round').strokeJoin('round').strokeFill(...mix(stoneLit, [255, 246, 226], f(0.24)), 200));
  }
}
/** The door stone and the rune that close a sealed gate for good: Tiwaz over a crossbar, cut into the slab. */
function shutDoor(objects: SceneNode, c: Point, door: Contour, rune: Local, sealed: boolean): void {
  tone(objects, c, [door], slabLit, slabShade, 3);
  if (!sealed) return;
  const x = f(c.x + rune[0]),
    y = f(c.y + rune[1]);
  objects.add(
    new ShapeNode()
      .moveTo(x, f(y + 7))
      .lineTo(x, f(y - 8))
      .moveTo(f(x - 5.5), f(y - 2.5))
      .lineTo(x, f(y - 8))
      .lineTo(f(x + 5.5), f(y - 2.5))
      .moveTo(f(x - 5), f(y + 3))
      .lineTo(f(x + 5), f(y + 3))
      .strokeWidth(1.8)
      .strokeCap('round')
      .strokeJoin('round')
      .strokeFill(...carved, 255),
  );
}
/** Small things at the foot of a gate that tell which world lies behind it, in that world's own light. */
function hint(objects: SceneNode, c: Point, look: GateLook): void {
  const { world } = look;
  const spots: Local[] = [
      [-46, 14],
      [40, 16],
      [52, 6],
      [-56, 4],
    ],
    glimpse = worldGlimpse(world),
    dim = mix(glimpse, duskShade, f(0.55)),
    form: Form = [],
    lit = new ShapeNode().fill(...opaque(glimpse)),
    shade = new ShapeNode().fill(...opaque(dim));
  for (const [i, [x, y]] of spots.entries()) {
    const k = 1 - i * 0.12;
    switch (world) {
      case World.Jotunheim:
        // Humps of old ice.
        form.push(boulder(x, y, 8 * k, 11 * k, i % 2 ? 0.08 : -0.08));
        break;
      case World.Niflheim:
        // Low banks of mist.
        form.push(boulder(x, y, 14 * k, 5 * k, 0));
        break;
      case World.Svartalfheim:
        // Lumps of ore.
        form.push(boulder(x, y, 9 * k, 7 * k, i % 2 ? -0.1 : 0.1));
        break;
      case World.Muspelheim:
        // Small flames, each a soft tongue; a sealed gate has none.
        if (look.sealed || look.dormant) break;
        look.onFlame?.(point(c.x + x, c.y + y));
        form.push(
          pen(x - 3 * k, y)
            .curve([x - 3.6 * k, y - 5 * k], [x - 0.6 * k, y - 8 * k], [x + 0.4 * k, y - 12.5 * k], [x + 3.2 * k, y - 6 * k], [x + 3 * k, y])
            .curve([x, y + 1.6 * k], [x - 3 * k, y])
            .close(),
        );
        break;
      case World.Helheim:
        // Low grave mounds.
        form.push(boulder(x, y, 11 * k, 6.5 * k, 0));
        break;
      case World.Asgard:
        // Small slabs of gold-lit stone.
        form.push(boulder(x, y, 6.5 * k, 10 * k, i % 2 ? 0.05 : -0.05));
        break;
      default:
        // Vanaheim and Alfheim: leafy tufts.
        appendBlob(lit, c, [[f(x - 6 * k), y], [f(x - 4 * k), f(y - 7 * k)], [x, f(y - 9 * k)], [f(x + 1), y]]);
        appendBlob(shade, c, [[f(x + 1), y], [f(x + 2), f(y - 8 * k)], [f(x + 6 * k), f(y - 5 * k)], [f(x + 6 * k), y]]);
    }
  }
  if (form.length) tone(objects, c, form, glimpse, dim, 1.6);
  else objects.add(lit).add(shade);
}
const about = (c: Point, knots: readonly Knot[]): Knot[] => knots.map(([x, y, corner]) => [f(c.x + x), f(c.y + y), corner]);
/** The sign over a mouth: the cleft brow, `w` half its length and `h` its height about (`x`, `y`). */
function sign(objects: SceneNode, c: Point, x: number, y: number, w: number, h: number, dim: boolean): void {
  // The dark of the opening stands in the cleft.
  objects.add(lump(thought.body, about(c, [[x - 0.5 * w, y - 1.02 * h, 1], [x + 0.04 * w, y - 1.06 * h, 1], [x + 0.32 * w, y - 0.02 * h, 1]])));
  objects.add(brow(c.x + x, c.y + y, w, h, dim ? mix(thought.browShade, stoneShade, f(0.3)) : thought.brow));
  if (!dim) objects.add(browRime(c.x + x, c.y + y, w, h));
}
interface Mouth {
  /** The opening as it stands, and as it gapes when the place is awake. */
  door: Contour;
  wide: Contour;
  rune: Local;
  /** Where the brow sits, half its length and its height. */
  brow: readonly [x: number, y: number, w: number, h: number];
  /** Moss over the closed door and where the sapling stands, once the place is purified. */
  moss: readonly Knot[];
  sapling: Local;
}
/** What tells the state of a hostile mouth. Nothing here glows or pulses. */
function mouthState(objects: SceneNode, c: Point, look: GateLook, at: Mouth): null {
  const k = look.last ? 1.35 : 1,
    [x, y, w, h] = at.brow;
  if (look.sealed) {
    shutDoor(objects, c, at.door, at.rune, false);
    objects.add(lump(material('turf'), about(c, at.moss)));
    const [sx, sy] = at.sapling;
    objects.add(
      new ShapeNode()
        .moveTo(f(c.x + sx), f(c.y + sy))
        .cubicTo(f(c.x + sx - 1), f(c.y + sy - 8), f(c.x + sx + 2), f(c.y + sy - 12), f(c.x + sx + 1), f(c.y + sy - 19))
        .strokeWidth(2.4)
        .strokeCap('round')
        .strokeFill(...materialShade('thatch'), 255),
    );
    objects.add(lump(materialShade('turf'), about(c, [[sx - 9, sy - 20], [sx - 5, sy - 31], [sx + 4, sy - 34], [sx + 11, sy - 25], [sx + 8, sy - 16], [sx - 3, sy - 14]])));
    objects.add(lump(material('turf'), about(c, [[sx - 9, sy - 21], [sx - 5, sy - 31], [sx + 3, sy - 34], [sx + 4, sy - 26], [sx - 3, sy - 19]])));
  } else if (look.dormant) sign(objects, c, x, y + h * 0.42, w * 0.82, h * 0.58, true);
  else {
    objects.add(plain(c, [at.wide], mouth));
    sign(objects, c, x, y - (k * 1.15 - 1) * h * 0.5, w * k * 1.15, h * k * 1.15, false);
  }
  return null;
}
/** A cave: a hump of bare rock with moss on its back and a low mouth worn round by the weather. */
function cave(objects: SceneNode, c: Point, look: GateLook): PaintNode | null {
  tone(
    objects,
    c,
    [pen(-58, 14).curve([-55, -14], [-37, -38], [-8, -50], [22, -44], [46, -24], [58, 10]).curve([30, 22], [-30, 22], [-58, 14]).close()],
    stoneLit,
    stoneShade,
    6,
  );
  tone(
    objects,
    c,
    [pen(-38, -33).curve([-23, -45], [-7, -51], [12, -48], [29, -40], [39, -31], [28, -33], [14, -38], [0, -36], [-14, -40], [-28, -33], [-38, -33]).close()],
    turfLit,
    turfShade,
    3,
  );
  const opening = (grow: number): Contour =>
    pen(-22 - grow, 20)
      .curve([-23 - grow, 2], [-16 - grow * 0.6, -12 - grow], [-6, -17 - grow], [5 + grow * 0.6, -12 - grow], [11 + grow, 2], [10 + grow, 20])
      .close();
  objects.add(plain(c, [opening(0)], mouth));
  boulders(objects, c, [
    [32, 21, 15, 9, 0.05],
    [45, 15, 10, 6, -0.05],
    [-45, 19, 12, 7, 0.04],
  ]);
  hint(objects, c, look);
  return mouthState(objects, c, look, {
    door: opening(1),
    wide: opening(5),
    rune: [-6, 3],
    brow: [-5, -18, 30, 14],
    // Moss follows the lip of the cave down one side.
    moss: [[-27, -4], [-16, -19], [0, -21], [13, -10], [8, -3], [-2, -11], [-12, -6], [-17, 9], [-25, 12]],
    sapling: [34, 12],
  });
}
/** A barrow: a turfed mound with a doorway of three great stones, and a rune stone on either hand. */
function crypt(objects: SceneNode, c: Point, look: GateLook): PaintNode | null {
  tone(objects, c, [mound(0, 18, 120, 48)], turfLit, turfShade, 6);
  objects.add(plain(c, [way(0, 21, 20, 34)], mouth));
  tone(objects, c, [jamb(-13, 22, 9, 35, 0.03), jamb(13, 22, 9, 35, -0.03), lintel(0, -15, 46, 9)], stoneLit, stoneShade, 2.5);
  braid(objects, c, -15, 15, -15.5, 2.2);
  runeStone(objects, c, -43, 17, 19, 27, 0.06, 1);
  runeStone(objects, c, 45, 15, 21, 22, -0.05, -1);
  boulders(objects, c, [
    [-27, 23, 9, 5, 0],
    [29, 23, 10, 6, 0.05],
  ]);
  hint(objects, c, look);
  return mouthState(objects, c, look, {
    door: way(0, 21, 21, 35),
    wide: way(0, 21, 27, 38),
    rune: [0, 6],
    brow: [1, -17, 30, 14],
    // Moss settles across the mound's doorway.
    moss: [[-22, -12], [-8, -22], [10, -21], [23, -12], [15, -5], [6, -11], [-3, -4], [-10, -10], [-18, -3]],
    sapling: [-58, 15],
  });
}
/** A gate standing free in a ring of low stones: two tall slabs and the one laid across them. */
function portal(objects: SceneNode, c: Point, look: GateLook, home: boolean): PaintNode | null {
  const ring = (near: boolean): (readonly [number, number, number, number, number])[] => {
    const out: (readonly [number, number, number, number, number])[] = [];
    for (let i = 0; i < 6; ++i) {
      const a = i * 1.047 + 0.3,
        y = Math.sin(a) * 23;
      if (y >= 0 === near) out.push([Math.cos(a) * 46, y + 3, 11 + (i % 3) * 2, 7 + (i % 2) * 2, i % 2 ? 0.06 : -0.06]);
    }
    return out;
  };
  boulders(objects, c, ring(false));
  objects.add(plain(c, [way(0, 6, 26, 42)], mouth));
  tone(
    objects,
    c,
    [jamb(-17, 7, 10, 47, 0.03), jamb(17, 7, 10, 47, -0.03), lintel(0, -43, 56, 11)],
    home ? [96, 90, 84] : stoneLit,
    stoneShade,
    3,
  );
  braid(objects, c, -18, 18, -43.5, 2.6);
  // The way home has turf lying on its lintel, the green of Midgard.
  if (home)
    tone(
      objects,
      c,
      [pen(-27, -48).curve([-14, -55], [0, -57], [14, -55], [27, -48], [16, -50], [0, -52], [-16, -50], [-27, -48]).close()],
      turfLit,
      turfShade,
      2,
    );
  else hint(objects, c, look);
  boulders(objects, c, ring(true));
  if (!home)
    return mouthState(objects, c, look, {
      door: way(0, 6, 27, 43),
      wide: way(0, 6, 31, 45),
      rune: [0, -14],
      brow: [1, -40, 33, 15],
      // Moss climbs one gatepost and hangs from the lintel.
      moss: [[-24, 4], [-25, -30], [-12, -41], [8, -39], [12, -30], [2, -33], [-8, -27], [-12, -8], [-16, 6]],
      sapling: [44, 12],
    });
  const glimpse: Rgb = home ? [150, 108, 54] : worldGlimpse(look.world),
    swirl = new SceneNode()
      .add(blob(point(), [[-9, 0], [-8, -14], [0, -22], [8, -14], [9, 0], [0, 4]], glimpse))
      .add(blob(point(), [[-4, -2], [-3, -12], [2, -16], [4, -8], [2, 0]], mix(glimpse, [255, 240, 210], f(0.35))));
  swirl.translate(c.x, f(c.y - 4));
  objects.add(swirl);
  return swirl;
}
/** A ruin: what is left of a great wall, worn down to a rolling top, with a doorway still in it. */
function ruin(objects: SceneNode, c: Point, look: GateLook): PaintNode | null {
  const b = project(f(look.site.origin.x + 1), f(look.site.origin.y + f(1.2))),
    x = f(b.x - c.x),
    y = f(b.y - c.y),
    glimpse = worldGlimpse(look.world);
  tone(
    objects,
    c,
    [
      pen(x - 23, y + 5)
        .curve(
          [x - 24, y - 26],
          [x - 22, y - 51],
          [x - 15, y - 57],
          [x - 8, y - 51],
          [x - 1, y - 55],
          [x + 7, y - 46],
          [x + 15, y - 40],
          [x + 22, y - 37],
          [x + 24, y - 14],
          [x + 23, y + 5],
        )
        .curve([x, y + 9], [x - 23, y + 5])
        .close(),
    ],
    stoneLit,
    stoneShade,
    5,
  );
  // One course of the wall still takes the light of the world behind the door.
  objects.add(
    plain(
      c,
      [
        pen(x - 20, y - 31)
          .curve([x, y - 32.5], [x + 20, y - 31], [x + 21, y - 29.5], [x + 20, y - 28], [x, y - 29.5], [x - 20, y - 28], [x - 21, y - 29.5], [x - 20, y - 31])
          .close(),
      ],
      mix(glimpse, duskShade, f(0.35)),
    ),
  );
  objects.add(plain(c, [way(x - 9, y + 5, 15, 21)], mouth));
  boulders(objects, c, [
    [x + 27, y + 11, 13, 8, 0.05],
    [x + 36, y + 5, 9, 6, -0.05],
    [x - 31, y + 9, 12, 7, 0.04],
    [x + 18, y + 16, 8, 5, 0],
  ]);
  hint(objects, c, look);
  return mouthState(objects, c, look, {
    door: way(x - 9, y + 5, 16, 22),
    wide: way(x - 9, y + 5, 21, 25),
    rune: [x - 9, y - 5],
    brow: [x - 7, y - 19, 26, 12],
    // Moss runs down the broken wall beside the door.
    moss: [[x - 20, y - 6], [x - 16, y - 20], [x - 4, y - 24], [x + 6, y - 14], [x - 1, y - 9], [x - 8, y - 15], [x - 13, y + 2]],
    sapling: [x + 34, y + 2],
  });
}
/** The giants' hall: a long low wall under a heavy back of turf, and a door tall enough for them. */
function giantHall(objects: SceneNode, c: Point): PaintNode | null {
  tone(
    objects,
    c,
    [pen(-52, 14).curve([-54, -6], [-49, -19], [-30, -25], [-8, -29], [20, -25], [47, -18], [53, -4], [51, 14]).curve([0, 21], [-52, 14]).close()],
    stoneLit,
    stoneShade,
    5,
  );
  tone(
    objects,
    c,
    [pen(-59, -15).curve([-44, -35], [-15, -47], [20, -43], [57, -22], [44, -17], [18, -22], [-10, -25], [-38, -20], [-59, -15]).close()],
    turfLit,
    turfShade,
    4,
  );
  objects.add(plain(c, [way(-1, 16, 34, 37)], mouth));
  tone(objects, c, [jamb(-19, 17, 8, 35, 0.02), jamb(17, 17, 8, 35, -0.02)], stoneLit, stoneShade, 2.5);
  tone(objects, c, [lintel(-1, -19, 46, 8)], mix(stoneLit, [255, 246, 226], f(0.15)), stoneShade, 2.5);
  // Rime lies on the back of the roof.
  objects.add(
    plain(
      c,
      [
        pen(-46, -27).curve([-36, -36], [-24, -41], [-12, -44], [-22, -38], [-34, -31], [-46, -27]).close(),
        pen(14, -43.5).curve([28, -39], [42, -31], [52, -24], [40, -30], [26, -36], [14, -43.5]).close(),
      ],
      rime,
    ),
  );
  boulders(objects, c, [
    [-46, 19, 14, 9, 0.05],
    [45, 19, 16, 10, -0.05],
  ]);
  return null;
}
/** Draws a gate into `objects`; returns the paint whose opacity the renderer pulses, if any. */
export function gateSprite(objects: SceneNode, lights: SceneNode, look: GateLook): PaintNode | null {
  const c = gateCenter(look.site),
    shadow = blob(c, [[-58, 10], [0, -14], [58, 10], [0, 30]], duskShade, 70);
  objects.add(shadow);
  let pulse: PaintNode | null;
  if (look.breached && !look.sealed) {
    // The lintel has fallen into the mouth and the brow lies broken on the stones.
    boulders(objects, c, [[-34, 4, 34, 21, 0.1], [12, 5, 64, 17, -0.14], [-13, 17, 43, 13, 0.1], [38, 16, 22, 11, 0]]);
    objects.add(
      lump(
        thought.brow,
        about(c, [[-40, -6, 1], [-30, -17], [-14, -15, 1], [-20, -6, 1], [-12, 1, 1], [-32, 3]]),
        about(c, [[2, -9, 1], [18, -16], [36, -8], [30, 0, 1], [10, 0, 1]]),
      ),
    );
    pulse = null;
  } else switch (look.site.kind) {
    case DungeonKind.Cave:
      pulse = cave(objects, c, look);
      break;
    case DungeonKind.Crypt:
      pulse = crypt(objects, c, look);
      break;
    case DungeonKind.Ruin:
      pulse = ruin(objects, c, look);
      break;
    case DungeonKind.GiantHall:
      pulse = giantHall(objects, c);
      break;
    default:
      pulse = portal(objects, c, look, look.site.kind === DungeonKind.Return);
  }
  if (pulse && look.site.kind === DungeonKind.Return) lights.add(glow(point(c.x, f(c.y - 8)), 64, 32, [240, 170, 90], 60));
  gateBodies.set(
    objects,
    objects.children.filter((paint) => paint !== pulse && paint !== shadow),
  );
  // No name is drawn here: hovering or selecting a gate shows it, like any other target.
  gateBoxes.set(objects, look.breached && !look.sealed
    ? new Rect(c.x - 65, c.y - 23, 130, 56)
    : new Rect(f(c.x - 72), f(c.y - 90), 144, 132));
  return pulse;
}
