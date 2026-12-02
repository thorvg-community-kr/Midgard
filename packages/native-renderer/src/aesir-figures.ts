// The Æsir who join the defence (`aesir.ts`), as figures on the residents' skeleton and clips: Thor is his visiting
// figure (`thor-figure.ts`); Loki, Freyja and Týr are cut here in the same build, in the palette's materials, their
// outlines smooth closed curves through a few points. Loki green-cloaked and dark-haired with a knife; Freyja fair-haired
// in a heather gown with Brísingamen at her throat and a seiðr staff; Týr bearded under a helmet with a sword in his one
// hand and a round shield strapped to the arm whose hand the wolf took.
import type { AesirId } from '../../engine/src/aesir';
import { palette, mixTone, duskInk, type MaterialName } from '../../content/src/midgard-palette';
import { SceneNode, ShapeNode, type PaintNode, type Rgb, type Rgba } from './paint';
import { humanoidClips, humanoidFigure } from './humanoid-rig';
import { capsules, discs, RigSkin } from './rig-skin';
import type { RigFigure } from './rig-figure';
import type { RigClip } from './rig-clip';
import { poseThor, thorParts, ThorPose, type ThorParts } from './thor-figure';

const lit = (m: MaterialName): Rgb => palette[m].lit as Rgb;
const shade = (m: MaterialName): Rgb => palette[m].shade as Rgb;
/** A far limb: the material's shade a step toward dusk. */
const far = (m: MaterialName): Rgb => mixTone(palette[m].shade, duskInk, 0.25) as Rgb;
/** A closed smooth outline through `points` (Catmull-Rom as cubics), filled in `color`. */
function smooth(color: Rgb | Rgba, points: readonly (readonly [number, number])[]): ShapeNode {
  const shape = new ShapeNode().fill(color[0], color[1], color[2], color[3] ?? 255), n = points.length,
    at = (i: number) => points[(i + n) % n];
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 0; i < n; ++i) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    shape.cubicTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
  }
  return shape.close();
}
const build = { hip: 8, chest: 12.4, neck: 17.6, shoulder: 3.7, shoulderDrop: 1, upperArm: 4.1, forearm: 3.9, stance: 1.7, knee: 4.3, ankle: 1 };

export interface AesirParts {
  node: SceneNode;
  figure: RigFigure;
  skin: RigSkin;
  /** What the near hand holds: hidden while Thor's hammer flies. */
  held: PaintNode;
  /** Thor's own parts, posed by his own clips. */
  thor?: ThorParts;
}
interface Look {
  cloak: MaterialName;
  tunic: MaterialName;
  legs: MaterialName;
  hair: MaterialName;
  skin: MaterialName;
  beard: boolean;
  gown?: boolean;
  helmet?: boolean;
  shield?: boolean;
  /** One hand only: the far arm ends at the wrist. */
  oneHand?: boolean;
  necklace?: boolean;
  item: 'knife' | 'staff' | 'sword';
}
const looks: Record<Exclude<AesirId, 'thor'>, Look> = {
  loki: { cloak: 'bannerGreen', tunic: 'ochre', legs: 'folkSlate', hair: 'hairDark', skin: 'skinFair', beard: false, item: 'knife' },
  freyja: { cloak: 'bone', tunic: 'heather', legs: 'heather', hair: 'hairFair', skin: 'skinFair', beard: false, gown: true, necklace: true, item: 'staff' },
  tyr: { cloak: 'bannerRed', tunic: 'woad', legs: 'folkSlate', hair: 'hairBrown', skin: 'skin', beard: true, helmet: true, shield: true, oneHand: true, item: 'sword' },
};
function item(kind: Look['item']): SceneNode {
  const node = new SceneNode(), x = 3.7, y = -8.6;
  if (kind === 'knife') {
    // A long knife held point down, its blade pale against the cloak.
    node.add(capsules(1.1, lit('leather'), [x, y - 0.8, x, y + 1.2]));
    node.add(capsules(0.8, lit('bronze'), [x - 1.4, y + 1.3, x + 1.4, y + 1.3]));
    node.add(smooth(lit('limewash'), [[x - 0.95, y + 1.5], [x + 0.95, y + 1.5], [x + 0.6, y + 6.2], [x, y + 7.4], [x - 0.6, y + 6.2]]));
    node.add(smooth(shade('iron'), [[x + 0.05, y + 1.5], [x + 0.95, y + 1.5], [x + 0.6, y + 6.2], [x, y + 7.4]]));
  } else if (kind === 'staff') {
    // A seiðr staff taller than she is, a gilt crown and a crystal over her head.
    node.add(capsules(1.1, lit('wood'), [x, y - 14, x, y + 8.4]));
    node.add(capsules(0.6, shade('wood'), [x + 0.3, y - 13.6, x + 0.3, y + 8.2]));
    node.add(discs(lit('gilt'), [x, y - 14.8, 1.8]));
    node.add(discs(lit('crystal'), [x - 0.3, y - 15.1, 0.9]));
  } else {
    node.add(capsules(1, lit('leather'), [x, y - 0.6, x, y + 1.4]));
    node.add(capsules(0.9, lit('bronze'), [x - 1.8, y + 1.4, x + 1.8, y + 1.4]));
    node.add(smooth(lit('iron'), [[x - 0.85, y + 1.6], [x + 0.85, y + 1.6], [x + 0.6, y + 9.6], [x, y + 10.6], [x - 0.6, y + 9.6]]));
    node.add(smooth(shade('iron'), [[x + 0.05, y + 1.6], [x + 0.85, y + 1.6], [x + 0.6, y + 9.6], [x, y + 10.6]]));
  }
  return node;
}
function figureOf(look: Look): AesirParts {
  const figure = humanoidFigure(build), skin = new RigSkin(figure.skeleton), node = new SceneNode();
  node.add(discs([0, 0, 0, 90], [0, 0, 8, 3])).add(skin.node);
  // Far side first: the cloak, the far arm and leg, then the body, the head and the near arm.
  skin.piece('chest', smooth(shade(look.cloak), [[-3.6, -17.8], [2.4, -17.6], [0.2, -9.6], [-4.6, -7.4], [-7.4, -8.6]]),
    smooth(lit(look.cloak), [[-4, -17.6], [-1.4, -17.8], [-3, -10.4], [-5.4, -8.2], [-7.8, -9.4], [-6.4, -13.8]]));
  skin.piece('arm.l.1', capsules(2.5, far(look.tunic), [-3.7, -16.6, -3.7, -12.6]));
  skin.piece('arm.l.2', capsules(2.2, far(look.tunic), [-3.7, -12.6, -3.7, -9.6]), ...(look.oneHand ? [] : [discs(far(look.skin), [-3.7, -8.8, 1.2])]));
  if (look.shield) {
    skin.piece('arm.l.2', discs(shade(look.cloak), [-4.6, -11.4, 3.9, 4.3]), discs(lit(look.cloak), [-4.9, -11.6, 3.4, 3.8]), discs(lit('iron'), [-4.9, -11.6, 1.1]));
  }
  const leg = (side: 'l' | 'r', x: number, back: boolean) => {
    const ink = back ? far(look.legs) : lit(look.legs);
    skin.piece(`leg.${side}.1`, capsules(2.6, ink, [x, -8, x, -4.4]));
    skin.piece(`leg.${side}.2`, capsules(2.4, ink, [x, -4.4, x, -2]), capsules(2.6, back ? far('leather') : lit('leather'), [x, -2.6, x, -0.6]));
    skin.piece(`foot.${side}`, capsules(1.6, back ? far('leather') : shade('leather'), [x - 0.3, -0.5, x + 1.5, -0.5]));
  };
  leg('l', -1.7, true);
  leg('r', 1.7, false);
  skin.piece('spine',
    smooth(lit(look.tunic), [[-3.6, -17.8], [3.8, -17.8], [4.4, -8.6], [2.4, -7.2], [-2.6, -7.2], [-4.2, -8.6]]),
    smooth(shade(look.tunic), [[-3.6, -17.8], [-1.4, -17.8], [-1.8, -7.2], [-2.6, -7.2], [-4.2, -8.6]]),
    capsules(1.2, lit('leather'), [-4, -10, 4.2, -10]),
    discs(lit('gilt'), [-3, -17.2, 0.7], [3, -17.2, 0.7]));
  // A gown falls from the belt to the ankles over the legs, and sways with the hips.
  if (look.gown)
    skin.piece('spine', smooth(lit(look.tunic), [[-4.2, -10], [4.4, -10], [5.6, -1.4], [0.4, -0.8], [-5.2, -1.4]]),
      smooth(shade(look.tunic), [[-4.2, -10], [-1.6, -10], [-1.2, -0.9], [-5.2, -1.4]]));
  if (look.necklace) skin.piece('chest', discs(lit('gilt'), [-1.6, -16.6, 0.7], [0, -16.1, 0.8], [1.6, -16.6, 0.7]), discs(lit('madder'), [0, -16, 0.4]));
  // The head: a round face and two dot eyes, no mouth or nose; the hair falls behind and over the brow.
  const hair = lit(look.hair), hairShade = shade(look.hair), ink = lit('ink');
  skin.piece('head',
    smooth(hairShade, look.gown ? [[-5, -26], [-1, -28], [-0.6, -15.6], [-3.4, -12.6], [-5.8, -16.4]] : [[-4.6, -26], [-1, -27.6], [-1.4, -20], [-4.2, -18.8], [-5.4, -21.4]]),
    discs(lit(look.skin), [0.6, -23.4, 5.2, 5.1]),
    smooth(hair, [[-4.6, -24], [-3.4, -27.6], [0.4, -29.2], [4, -28.6], [6, -26.2], [4, -26.4], [1.4, -26.4], [-1.6, -25], [-2.8, -22.6]]),
    ...(look.beard ? [smooth(hair, [[-0.8, -21.4], [1.8, -21], [4.4, -21.4], [5.9, -22.2], [5.6, -19.2], [3.6, -16.6], [1.4, -16.2], [-0.6, -17.8]])] : []),
    ...(look.helmet ? [smooth(lit('iron'), [[-4.6, -25], [-2.8, -28.8], [1, -30], [4.8, -28.8], [6.2, -25.6], [0.6, -26.2]]),
      smooth(shade('iron'), [[-4.6, -25], [-2.8, -28.8], [-0.4, -29.6], [-1.2, -26]]), capsules(0.7, lit('bronze'), [-4.4, -25.4, 6, -25.8])] : []),
    discs(ink, [2.2, -23.7, 0.6, 0.66], [4.6, -23.6, 0.55, 0.62]));
  skin.piece('arm.r.1', capsules(2.7, lit(look.tunic), [3.7, -16.6, 3.7, -12.6]));
  const held = item(look.item);
  skin.piece('hand.r', held);
  skin.piece('arm.r.2', capsules(2.4, lit(look.tunic), [3.7, -12.6, 3.7, -9.6]), discs(lit(look.skin), [3.7, -8.6, 1.35]));
  return { node, figure, skin, held };
}
/** A god's figure, built once. */
export function aesirParts(id: AesirId): AesirParts {
  if (id === 'thor') {
    const t = thorParts();
    // Only what he needs on the field: no seat, no boulder, no horn.
    t.boulder.opacity(0);
    t.horn.opacity(0);
    t.belted.opacity(0);
    return { node: t.node, figure: t.figure, skin: t.skin, held: t.hammer, thor: t };
  }
  return figureOf(looks[id]);
}
export enum AesirPose {
  Idle,
  Walk,
  Run,
  /** His blow; `t` seconds into it. */
  Strike,
  /** His skill called: an arm raised; `t` seconds into it. */
  Call,
}
const clips = humanoidClips;
/** Poses a god; `elapsed` seconds since the last frame ease one motion into the next. */
export function poseAesir(parts: AesirParts, pose: AesirPose, t: number, clock: number, elapsed: number): void {
  if (parts.thor) {
    // Thor's own poses: his throw is his blow, his cheer the lightning's call.
    const as = pose === AesirPose.Strike ? ThorPose.Throw : pose === AesirPose.Call ? ThorPose.Cheer : pose === AesirPose.Run ? ThorPose.Run : pose === AesirPose.Walk ? ThorPose.Walk : ThorPose.Idle;
    poseThor(parts.thor, as, t, clock, elapsed);
    return;
  }
  const { figure } = parts, frame = (clip: RigClip, at: number) => Math.max(0, Math.min(clip.frames - 0.01, at));
  switch (pose) {
    case AesirPose.Walk: figure.play(clips.walk, t, elapsed); break;
    case AesirPose.Run: figure.play(clips.run, t, elapsed); break;
    case AesirPose.Strike: {
      const contact = clips.slash.markers.contact ?? 26;
      figure.play(clips.slash, frame(clips.slash, contact - 9 + t * 30), elapsed, 0.08);
      break;
    }
    case AesirPose.Call: figure.play(clips.raise, frame(clips.raise, t * 30), elapsed, 0.15); break;
    default: figure.play(clips.idle, (clock * 30) % clips.idle.frames, elapsed, 0.3);
  }
  parts.skin.pose(Array.from({ length: figure.skeleton.count }, (_, bone) => figure.frame.matrix(bone)));
}
