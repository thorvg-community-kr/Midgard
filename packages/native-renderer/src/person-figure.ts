// A person in the world: kit parts (figure-kit.ts) on the shared two-legged skeleton. The trunk and legs are
// solved bones; the arms are posed by joint angles in the chest's frame and carry what the hands hold.
import { sagaPalette as saga } from '../../content/src/saga-palette';
import type { MaterialName } from '../../content/src/midgard-palette';
import { palette } from '../../content/src/midgard-palette';
import { point, type Point } from '../../engine/src/geometry';
import { clamp, f32 } from '../../engine/src/numeric';
import type { Person } from '../../engine/src/person';
import type { Likeness } from '../../engine/src/likeness';
import { figureLook, type FigureLook, type PropPart } from '../../engine/src/figure-look';
import { SceneNode, ShapeNode, type PaintNode, type Matrix } from './paint';
import { ArmRig, connectArm, handOf, poseArm, reachArm } from './person-arm';
import { humanoidClips, humanoidFigure } from './humanoid-rig';
import { clipStretch, clipTurn, sampleClip } from './rig-clip';
import { reachTurns, solveRig } from './rig-skeleton';
import { kitPart, partScene, personBuild, pieceShapes, type Dyes } from './figure-kit';
import type { WorkPiece } from './work-pieces';
import { OdinDoll } from './odin-figure';
import { isOdin } from '../../engine/src/odin-identity';

export type LoadPart = 'sack' | 'logs' | 'stone' | 'bones' | 'planks' | 'cutStone';
export type MarkKind = 'alert' | 'stressRecovery' | 'affiliation';
/** How the trunk stands over the feet; every motion writes it and `settle` solves the bones from it. */
export interface Stance {
  /** Walking: the legs swing by the walk clip at this frame. Otherwise the feet are planted. */
  striding: boolean;
  frame: number;
  /** Positive bends the trunk toward the way the figure faces, in radians. */
  lean: number;
  forward: number;
  /** How far the hips drop, the knees folding over planted feet. */
  sink: number;
  lift: number;
  /** Where each foot is planted along x, from its rest: far foot, near foot. */
  feet: [number, number];
  /** 1 sets the far knee on the ground and the near foot ahead. */
  kneel: number;
}
export class PersonParts {
  /** Odin is not assembled from the residents' kit: his own doll (odin-figure.ts) stands in this figure's place. */
  odin: OdinDoll | null = null;
  /** The upper body in the chest's frame: garment, arms, head. */
  body: SceneNode | null = null;
  /** What hangs behind the legs from the chest: cloaks, packs, loads. */
  back: SceneNode | null = null;
  /** Legs, back and body together, turned as one when the figure lies down. */
  figure: SceneNode | null = null;
  shadow: PaintNode | null = null;
  look: FigureLook | null = null;
  readonly swordTrail = new ShapeNode().fill(...saga.rime).opacity(0);
  /** Thigh and boot of the far leg, then of the near leg. */
  legs: [PaintNode, PaintNode][] = [];
  /** The boots, far then near. */
  feet: (PaintNode | null)[] = [null, null];
  /** The head with its hair, beard and headgear, one rigid piece on the neck. */
  head: PaintNode[] = [];
  neck = point(0, -personBuild.neck);
  /** How far the head bows toward the way the figure faces, in radians; set by each motion. */
  nod = 0;
  stance: Stance = { striding: false, frame: 0, lean: 0, forward: 0, sink: 0, lift: 0, feet: [0, 0], kneel: 0 };
  /** A blow's recoil: negative rocks the trunk back. */
  flinch = 0;
  /** Whether the far forearm is drawn before the garment now. */
  farAhead = true;
  arms: [ArmRig, ArmRig] = [new ArmRig(), new ArmRig()];
  /** What the tool hand holds now, and the kit part it was built from. */
  prop: SceneNode | null = null;
  propName: string | null = null;
  propKey: string | null = null;
  shield: SceneNode | null = null;
  load: SceneNode | null = null;
  loadName: LoadPart | null = null;
  marks: Partial<Record<MarkKind, SceneNode>> = {};
  bowString: ShapeNode | null = null;
  arrow: PaintNode | null = null;
  // The tool in hand under its own name, for motions that turn it in the palm.
  sword: PaintNode | null = null;
  bow: PaintNode | null = null;
  staff: PaintNode | null = null;
  mace: PaintNode | null = null;
  hammer: PaintNode | null = null;
  axe: PaintNode | null = null;
  pickaxe: PaintNode | null = null;
  shovel: PaintNode | null = null;
  sickle: PaintNode | null = null;
  knife: PaintNode | null = null;
  spear: PaintNode | null = null;
  hoe: PaintNode | null = null;
  wateringCan: PaintNode | null = null;
  saw: PaintNode | null = null;
  chisel: PaintNode | null = null;
  // Work props, built the first time a job needs them (work-motion.ts).
  waterDrops: SceneNode | null = null;
  soilDust: SceneNode | null = null;
  sawLog: SceneNode | null = null;
  billet: SceneNode | null = null;
  workStone: SceneNode | null = null;
  bread: SceneNode | null = null;
  cup: SceneNode | null = null;
  /** A tool turned in the palm for work, returned to its normal grip when the task changes. */
  workGrip: PaintNode | null = null;
  workSurface = new SceneNode();
  workPieces: Partial<Record<WorkPiece, SceneNode>> = {};
  activePiece: SceneNode | null = null;
  clearSwordTrail(): void {
    if (this.swordTrail.alpha) this.swordTrail.opacity(0);
  }
}

const rig = humanoidFigure(personBuild),
  skeleton = rig.skeleton,
  bone = (name: string) => skeleton.bone(name),
  hips = bone('hips'),
  spine = bone('spine'),
  chest = bone('chest'),
  legBones = (['l', 'r'] as const).map((side) => ({
    hip: bone(`leg.${side}.1`),
    knee: bone(`leg.${side}.2`),
    foot: bone(`foot.${side}`),
  })),
  restOf = (index: number) => point(skeleton.restX[index], skeleton.restY[index]),
  thigh = personBuild.hip - personBuild.knee;
/** The kit's heads are drawn a little large for the body; this sets them at about two fifths of the height. */
const headScale = 0.9,
  headLift = 0.5,
  strideReach = 1.45;
const identity: Matrix = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const about = (angle: number, x: number, y: number, scale = 1): Matrix => {
  const c = Math.cos(angle) * scale,
    s = Math.sin(angle) * scale;
  return [f32(c), f32(-s), f32(x - c * x + s * y), f32(s), f32(c), f32(y - s * x - c * y), 0, 0, 1];
};

/** Solves the bones from the stance and sets every part in its place. Call after a motion has posed the figure. */
export function settle(parts: PersonParts): void {
  if (!parts.body) return;
  const stance = parts.stance,
    pose = rig.pose;
  if (stance.striding) {
    sampleClip(humanoidClips.walk, stance.frame, skeleton, pose, rig.unit);
    pose.angle[spine] += stance.lean;
    // Short legs under a hem: the clip's stride is opened so the step still reads at a few pixels.
    for (const leg of legBones) {
      pose.angle[leg.hip] *= strideReach;
      pose.angle[leg.knee] *= strideReach;
    }
    rig.settle();
  } else {
    const kneel = clamp(stance.kneel, 0, 1);
    pose.rest();
    pose.shiftX[hips] = stance.forward;
    pose.shiftY[hips] = Math.min(personBuild.hip - 1.5, stance.sink + kneel * thigh) - stance.lift;
    pose.angle[spine] = stance.lean + parts.flinch;
    solveRig(skeleton, pose, rig.frame);
    legBones.forEach((leg, i) => {
      const rest = restOf(leg.foot),
        turns = reachTurns(
          [restOf(leg.hip), restOf(leg.knee), rest],
          rig.frame.joint(leg.hip),
          point(rest.x + stance.feet[i] + (i ? 1.5 * kneel : 0), rest.y),
          -1,
          rig.frame.turn[hips],
        );
      // Kneeling, the far thigh comes down to set its knee on the ground and the shin lies back along it.
      pose.angle[leg.hip] = i || !kneel ? turns.first : turns.first + (0.22 - turns.first) * kneel;
      pose.angle[leg.knee] = i || !kneel ? turns.second : turns.second + (1.35 - turns.second) * kneel;
    });
    solveRig(skeleton, pose, rig.frame);
  }
  const frame = rig.frame;
  parts.legs.forEach(([upper, boot], i) => {
    upper.transform(frame.matrix(legBones[i].hip));
    boot.transform(frame.matrix(legBones[i].knee));
  });
  const trunk = frame.matrix(chest);
  parts.body.transform(trunk);
  // A cloak trails the walk a little.
  const sway = stance.striding ? 0.05 + 0.06 * Math.sin((stance.frame / humanoidClips.walk.frames) * 4 * Math.PI) : 0,
    cs = Math.cos(sway),
    sn = Math.sin(sway),
    px = parts.neck.x,
    py = parts.neck.y;
  parts.back?.transform(
    sway
      ? [
          f32(trunk[0] * cs + trunk[1] * sn),
          f32(-trunk[0] * sn + trunk[1] * cs),
          f32(trunk[0] * (px - cs * px + sn * py) + trunk[1] * (py - sn * px - cs * py) + trunk[2]),
          f32(trunk[3] * cs + trunk[4] * sn),
          f32(-trunk[3] * sn + trunk[4] * cs),
          f32(trunk[3] * (px - cs * px + sn * py) + trunk[4] * (py - sn * px - cs * py) + trunk[5]),
          0,
          0,
          1,
        ]
      : trunk,
  );
  // The far forearm hangs behind the garment and comes before it only when it has something to do.
  const far = parts.arms[0],
    busy = !far.free || far.turn.upper < -0.5 || far.turn.elbow < -0.6;
  if (busy !== parts.farAhead && far.forearm) {
    parts.farAhead = busy;
    const rest = parts.body.children.filter((child) => child !== far.forearm),
      at = busy ? rest.indexOf(parts.arms[1].upper!) : rest.indexOf(far.upper!) + 1;
    rest.splice(at, 0, far.forearm);
    parts.body.children = rest;
    parts.body.version++;
  }
  // The head keeps most of its own level while the trunk bends, and adds its nod.
  const turn = parts.nod - 0.55 * frame.turn[chest];
  // The head rides a little above the collar, so it never sinks into the garment.
  const seat = about(turn, parts.neck.x, parts.neck.y - 0.6, headScale);
  for (const head of parts.head)
    head.transform([seat[0], seat[1], seat[2], seat[3], seat[4], f32(seat[5] - headLift), 0, 0, 1]);
}
/** A point of the figure's own space (feet at the origin) in the frame the arms are posed in; `free` turns a direction only. */
export function intoBody(parts: PersonParts, at: Point, free = false): Point {
  const m = parts.body!.matrix,
    det = m[0] * m[4] - m[1] * m[3] || 1,
    x = free ? at.x : at.x - m[2],
    y = free ? at.y : at.y - m[5];
  return point((m[4] * x - m[1] * y) / det, (m[0] * y - m[3] * x) / det);
}
/** Sets the trunk over planted feet at once, so what follows can read where the hands are. */
export function plant(parts: PersonParts, stance: Partial<Stance>): void {
  Object.assign(parts.stance, { striding: false, kneel: 0 }, stance);
  settle(parts);
}
/** Lays the figure on its back (1) or leaves it standing (0), turning about the feet. */
export function layDown(parts: PersonParts, amount: number): void {
  plant(parts, { lean: 0, forward: 0, sink: 0, lift: 0, feet: [0, 0] });
  const turn = -1.5 * amount,
    c = f32(Math.cos(turn)),
    s = f32(Math.sin(turn));
  parts.figure?.transform([c, -s, 0, s, c, f32(-2.4 * amount), 0, 0, 1]);
  // Arms fall open beside the body.
  poseArm(parts.arms[0], f32(-0.5 * amount), 0, 0);
  poseArm(parts.arms[1], f32(0.6 * amount), 0, 0);
  parts.shadow?.transform([f32(1 + 1.1 * amount), 0, f32(-7.5 * amount), 0, 1, 0, 0, 0, 1]);
  parts.nod = 0;
}

/** How a role's own prop is carried when the hands have nothing else to do. */
type Carry = 'upright' | 'level' | 'hang';
const carries: Partial<Record<PropPart, Carry>> = {
  gungnir: 'upright', walkingStaff: 'upright', crescentStaff: 'upright', bowl: 'level', lyre: 'level', bow: 'hang',
};
/** A tool lies along this line in a resting hand: up and ahead. */
const restLine = Math.atan2(0.6, 0.8);
function carry(parts: PersonParts): boolean {
  const how = parts.propName ? carries[parts.propName as PropPart] : undefined;
  const [far, near] = parts.arms;
  // A shield is held before the body.
  if (parts.shield) poseArm(far, -0.6, -0.8, 0);
  if (!how) return false;
  if (how === 'upright') poseArm(near, -0.5, -0.85, -restLine + 1.35);
  else if (how === 'hang') poseArm(near, -0.45, -0.75, 1.2);
  else {
    poseArm(near, -0.3, -1.15, 1.45);
    // Both hands come to a bowl or a lyre.
    if (far.free) {
      const held = handOf(near);
      reachArm(far, point(held.x - 1.3, held.y + 0.9), 1, 0, 0);
    }
  }
  return true;
}
/** Whether the tool hand carries a role's prop upright or level, which an idle gesture must not wave about. */
export const carriesProp = (parts: PersonParts): boolean => !!parts.propName && !!carries[parts.propName as PropPart];
/** The standing or walking base of every frame; motions pose over it. `stride` runs a full cycle every two pi. */
export function stridePose(parts: PersonParts, stride: number, walking: boolean): void {
  parts.clearSwordTrail();
  parts.nod = 0;
  parts.figure?.transform(identity);
  const clip = humanoidClips.walk,
    // A stride of zero finds the far foot in mid-air, a quarter of the clip in.
    frame = (stride / (2 * Math.PI) + 0.25) * clip.frames;
  Object.assign(parts.stance, { striding: walking, frame, lean: 0, forward: 0, sink: 0, lift: 0, feet: [0, 0], kneel: 0 });
  if (!walking) {
    for (const arm of parts.arms) poseArm(arm);
    carry(parts);
    settle(parts);
    return;
  }
  const turn = (name: string) => clipTurn(clip, name, frame);
  (['l', 'r'] as const).forEach((side, i) =>
    poseArm(
      parts.arms[i],
      turn(`arm.${side}.1`),
      turn(`arm.${side}.2`),
      turn(`hand.${side}`),
      0,
      clipStretch(clip, `arm.${side}.1`, frame),
    ),
  );
  // What is carried upright or level stays so through the walk.
  carry(parts);
  settle(parts);
}
/** Walking rise, kept for callers that place things above a walker: the skeleton itself rides its steps. */
export const strideBob = (stride: number): number =>
  f32(-f32(0.22) * f32(1 - f32(Math.cos(f32(2 * stride)))));

const toolParts: Record<string, PropPart> = { pickaxe: 'pick' };
const toolTones: Record<string, MaterialName> = {
  wood: 'wood', bone: 'bone', stone: 'stone', iron: 'iron', embersteel: 'fire', frostwood: 'rime',
};
const toolFields = [
  'axe', 'pickaxe', 'hammer', 'sword', 'bow', 'staff', 'mace', 'hoe', 'wateringCan', 'saw', 'shovel', 'sickle', 'knife', 'spear',
] as const;
/** Puts `tool` (a held tool's name or a kit prop) in the tool hand, built now; null empties the hand. */
export function holdProp(parts: PersonParts, tool: string | null, material = 'iron'): void {
  const role = parts.look?.prop ?? null,
    // A role keeps its own make of a tool: Odin's spear is Gungnir, a seer's staff the crescent.
    name =
      tool === 'spear' && role === 'gungnir'
        ? role
        : tool === 'staff'
          ? role === 'crescentStaff' || role === 'walkingStaff' ? role : 'walkingStaff'
          : tool ? (toolParts[tool] ?? tool) : null,
    key = name ? `${name}:${material}` : null;
  if (key === parts.propKey) return;
  parts.propKey = key;
  if (parts.prop) parts.arms[1].hand!.remove(parts.prop);
  for (const field of toolFields) parts[field] = null;
  parts.workGrip = null;
  parts.prop = null;
  parts.propName = name;
  parts.bowString = null;
  parts.arrow = null;
  if (!name) return;
  const head = toolTones[material] ?? 'iron',
    // The head or blade takes the make's material; hafts stay wood.
    scene = partScene(name, name === 'gungnir' ? {} : { iron: head, stone: tool === 'mace' ? head : 'stone' });
  if (name === 'bow') {
    const wrist = parts.arms[1].wrist,
      arrow = new SceneNode();
    parts.bowString = new ShapeNode();
    arrow.add(new ShapeNode().appendRect(wrist.x - 2.6, wrist.y - 0.2, 8.6, 0.4).fill(...palette.linen.lit));
    arrow.add(
      new ShapeNode().moveTo(wrist.x + 6, wrist.y - 0.9).lineTo(wrist.x + 8, wrist.y).lineTo(wrist.x + 6, wrist.y + 0.9)
        .close().fill(...palette.iron.lit),
    );
    parts.arrow = arrow.opacity(0);
    scene.add(parts.bowString).add(arrow);
  }
  parts.arms[1].hand!.add(scene);
  parts.prop = scene;
  if (tool && (toolFields as readonly string[]).includes(tool)) parts[tool as (typeof toolFields)[number]] = scene;
}
/** Shows the round shield on the far arm, built when first raised. */
export function raiseShield(parts: PersonParts, shown: boolean): void {
  const hand = parts.arms[0].hand!;
  if (shown && !parts.shield) {
    parts.shield = partScene('shield', { trim: parts.look?.dyes.trim });
    hand.add(parts.shield);
  } else if (!shown && parts.shield) {
    hand.remove(parts.shield);
    parts.shield = null;
  }
}
/** Sets a load on the back, built now; null takes it off. */
export function showLoad(parts: PersonParts, load: LoadPart | null): void {
  if (load === parts.loadName) return;
  if (parts.load) parts.back!.remove(parts.load);
  parts.loadName = load;
  parts.load = load ? partScene(load, {}) : null;
  if (parts.load) parts.back!.add(parts.load);
}
/** A small sign over the head, built when first shown. */
export function mark(parts: PersonParts, kind: MarkKind, shown: boolean): void {
  let sign = parts.marks[kind];
  if (!sign) {
    if (!shown) return;
    sign = new SceneNode();
    const top = -personBuild.neck - 18;
    if (kind === 'alert') sign.add(new ShapeNode().appendCircle(0, top, 2.2, 2.2).fill(...palette.fire.lit));
    else if (kind === 'stressRecovery')
      sign.add(
        new ShapeNode().moveTo(0, top - 4).lineTo(4, top).lineTo(0, top + 4).lineTo(-4, top).close().fill(...palette.bronze.lit),
      );
    else
      sign.add(
        new ShapeNode().moveTo(-7, top + 4).lineTo(-7, top - 4).lineTo(-2, top - 3).lineTo(-3, top).lineTo(-6.2, top - 0.4)
          .lineTo(-6.2, top + 4).close().fill(...palette.rime.lit),
      );
    parts.marks[kind] = sign;
    parts.figure!.add(sign);
  }
  const alpha = shown ? 255 : 0;
  if (sign.alpha !== alpha) sign.opacity(alpha);
}
/** Builds a person's figure from the kit and returns its root; `parts` receives the handles motions pose. */
export function personSprite(person: Person, parts: PersonParts, likeness?: Likeness): SceneNode {
  Object.assign(parts, new PersonParts());
  if (isOdin(person)) {
    // The Odin of the reviewed sheet, cut from its own kit; none of the residents' parts or bones.
    const doll = new OdinDoll();
    parts.odin = doll;
    parts.look = figureLook(person, likeness);
    parts.figure = doll.figure;
    parts.shadow = doll.shadow;
    return doll.root;
  }
  const look = figureLook(person, likeness),
    dyes: Dyes = { skin: look.dyes.skin, hair: look.dyes.hair, boots: look.dyes.boots, trim: look.dyes.trim },
    root = new SceneNode(),
    frame = new SceneNode(),
    figure = new SceneNode(),
    back = new SceneNode(),
    body = new SceneNode(),
    k = look.stature;
  parts.look = look;
  parts.figure = figure;
  parts.back = back;
  parts.body = body;
  parts.shadow = new ShapeNode().appendCircle(0, 0, 5.6, 2.3).fill(0, 0, 0, 96);
  frame.transform([k, 0, 0, 0, k, 0, 0, 0, 1]);
  root.add(frame);
  frame.add(parts.shadow).add(parts.workSurface).add(parts.swordTrail).add(figure);
  for (const name of look.back)
    for (const shape of pieceShapes(kitPart(name).pieces[0], { ...dyes, main: look.dyes.back })) back.add(shape);
  figure.add(back);
  // Legs: the far one first. A thigh is one shape, a boot a lit shape and its sole.
  for (const slot of ['legFar', 'legNear'] as const) {
    const [upper, lower] = kitPart(slot).pieces,
      thighShape = pieceShapes(upper, dyes)[0],
      boot = new SceneNode();
    for (const shape of pieceShapes(lower, dyes)) boot.add(shape);
    figure.add(thighShape).add(boot);
    parts.legs.push([thighShape, boot]);
  }
  parts.feet = parts.legs.map(([, boot]) => boot);
  figure.add(body);
  const garment: Dyes = { ...dyes, main: look.dyes.main },
    arms = (['armFar', 'armNear'] as const).map((slot, i) => {
      const [upper, lower] = kitPart(slot).pieces,
        arm = parts.arms[i],
        side = i ? 1 : -1,
        [sleeve] = pieceShapes(upper, garment),
        shapes = pieceShapes(lower, garment);
      arm.shoulder = point(side * personBuild.shoulder, -personBuild.neck + personBuild.shoulderDrop);
      arm.elbow = point(arm.shoulder.x, arm.shoulder.y + personBuild.upperArm);
      arm.wrist = point(arm.shoulder.x, arm.elbow.y + personBuild.forearm);
      arm.upper = sleeve;
      arm.forearm = new SceneNode().add(shapes[0]);
      // The mitten goes over whatever the hand holds.
      arm.hand = new SceneNode();
      arm.forearm.add(arm.hand);
      for (const shape of shapes.slice(1)) arm.forearm.add(shape);
      connectArm(arm);
      return arm;
    });
  body.add(arms[0].upper!);
  for (const shape of pieceShapes(kitPart(look.torso).pieces[0], garment)) body.add(shape);
  body.add(arms[0].forearm!).add(arms[1].upper!).add(arms[1].forearm!);
  const head = new SceneNode(),
    wear = (name: string, main?: MaterialName) => {
      for (const shape of pieceShapes(kitPart(name).pieces[0], { ...dyes, main })) head.add(shape);
    };
  // A hood lies behind the face it frames; other headgear sits on the hair's place.
  if (look.headgear === 'hood') wear('hood', look.dyes.headgear);
  wear('head');
  if (look.beard) wear(look.beard);
  // A circlet sits on the hair; every other headgear covers it.
  if (look.hair && (!look.headgear || look.headgear === 'circlet')) wear(look.hair);
  if (look.headgear && look.headgear !== 'hood') wear(look.headgear, look.dyes.headgear);
  body.add(head);
  parts.head = [head];
  holdProp(parts, look.prop);
  raiseShield(parts, look.shield);
  stridePose(parts, 0, false);
  return root;
}
/** Where a speech bubble points: just above the head or its headgear. */
export function personSpeechAnchor(person: Person): Point {
  const look = figureLook(person),
    rise = look.headgear === 'hat' ? 27.5 : look.headgear === 'seerCap' ? 26.5 : 22;
  return point(0, f32(-rise * look.stature - 1.5));
}
