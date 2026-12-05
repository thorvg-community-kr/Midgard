// The campaign's two new families (`campaign-steps.ts`, the experiment `steps`): the frost of the mountains (frost
// wolves, skeleton soldiers, frost giants, the frost giant lord and the skeleton king) and the fire of Muspell (fire
// wolves, armed and unarmed fire giants, the fire giant captain and Surtr). Their parts are Codex's traced sheets, cut and laid
// on rigs by `studies/foe-families/bake-parts.py` (`assets/foe-families.json`): wolves and the
// bosses on the monster rigs here, the upright ones on the tree child's modular rig (`foe-modular.ts`). Flat fills of
// palette tones.
import { MonsterRank } from '../../engine/src/combat-events';
import { Family, FoeBody, type FoeLook } from '../../engine/src/campaign-steps';
import { modularKind } from './foe-modular';
import { duskInk, mixTone, palette, type MaterialName } from '../../content/src/midgard-palette';
import { ShapeNode, type Rgb } from './paint';
import { humanoidClips, humanoidFigure } from './humanoid-rig';
import { quadrupedClips, quadrupedFigure } from './quadruped-rig';
import { PoseBank } from './rig-pose-bank';
import { capsules, RigSkin } from './rig-skin';
import type { BoneSpec } from './rig-skeleton';
import { clipTurn, type RigClip } from './rig-clip';
import type { MonsterKind } from './monster-look';
import type { BowPins } from './sprout-kind-wear';
import { dressSurtrForearm, surtrBladeAngle, surtrFlameMotion, surtrSwordHilt, surtrUpperArm } from './surtr-arm';
import { bossKneeJoints, dressSurtrLegs, giantBossWalk, poseBossKnees } from './surtr-legs';
import {
  armedBossFootGround, armedBossTravel, armedBossWalk, dressBossLegs, dressKingLegs,
  kingThighTrim, kingTravel, kingWalk, lordArm, lordArms, lordSlam, lordTorso, lowerKingStance,
} from './foe-boss-limbs';
import { bossFist, bossHand, bossWeapon, bossWeaponJoints, bossWeaponPaint, captainChest, dressCaptainArm, dressKingArm, poseArmedBoss, type ArmedBoss } from './foe-boss-weapons';
import { dressGiantWrap, dressLordWrap } from './foe-giant-wrap';
import { boughClubAngle } from './thought-parts';
import baked from './assets/foe-families.json';

export interface Fill {
  ink: string;
  loops: number[][][];
}
export type Parts = Record<string, Fill[]>;
/** An upright enemy on the tree child's bones, in its paper units: one near arm and one near leg, the far ones the
 * same art at the far joints. */
export interface Modular {
  top: number;
  scale: number;
  parts: Parts;
}
type SwordBend = [elbow: [number, number], wrist: [number, number]];
type ArmJoints = [shoulder: [number, number], ...SwordBend];
interface BossWield {
  at: [number, number];
  cap: number;
  bend?: SwordBend;
  nearArm?: ArmJoints;
  layers: { bone: string; fills: Fill[] }[];
}
interface Boss {
  build: { hip: number; stance: number; neck: number };
  top: number;
  parts: Parts;
  wield?: BossWield;
}
export interface Baked {
  frost: { wolf: { parts: Parts }; lord: Boss; king: Boss };
  fire: { wolf: { parts: Parts }; captain: Boss; surtr: Boss };
  modular: { frost: { soldier: Modular }; fire: { giant: Modular }; fireBowPins: BowPins; arms: Record<string, Fill[]> };
}
export const sheets = baked as unknown as Baked;

const toneOf = (ink: string): Rgb => {
  const [name, side] = ink.split('.') as [MaterialName, 'lit' | 'shade'];
  return palette[name][side];
};
/** A far limb is drawn a step darker: a lit tone takes its shade, a shade falls toward dusk. */
const farTone = (ink: string): Rgb => {
  const [name, side] = ink.split('.') as [MaterialName, 'lit' | 'shade'];
  return side === 'lit' ? palette[name].shade : (mixTone(palette[name].shade, duskInk, 0.3) as Rgb);
};
/** The fills of a part as paints: neighbouring loops of one ink are one shape. With `merged`, every loop of an ink is
 * one shape whatever lies between them (the order of first appearance): fewer shapes for a crowd. With `far`, all of it
 * is one shape in the part's darkest tone. */
export function paints(fills: readonly Fill[], { merged = false, far = false, scale = 1, dx = 0, dy = 0, soften = false } = {}): ShapeNode[] {
  const groups: { color: Rgb; loops: number[][][] }[] = [];
  for (const fill of fills) {
    const color = far ? farTone(fill.ink) : toneOf(fill.ink);
    const into = far ? groups[0] : merged ? groups.find((g) => g.color === color) : groups.at(-1)?.color === color ? groups.at(-1) : undefined;
    if (into) into.loops.push(...fill.loops);
    else groups.push({ color, loops: [...fill.loops] });
  }
  return groups.map(({ color, loops }) => {
    const shape = new ShapeNode().fill(color[0], color[1], color[2], 255);
    for (const loop of loops) {
      if (soften && loop.length > 5) {
        const points = scale === 1 && dx === 0 && dy === 0 ? loop : loop.map(([x, y]) => [dx + x * scale, dy + y * scale]);
        softenBossLoop(shape, points);
      }
      else loop.forEach(([x, y], i) => (i ? shape.lineTo(dx + x * scale, dy + y * scale) : shape.moveTo(dx + x * scale, dy + y * scale)));
      shape.close();
    }
    return shape;
  });
}

/** Round shallow nicks within the original trace. Sharp features and long planes stay at their original knots. */
function softenBossLoop(shape: ShapeNode, loop: number[][]): void {
  for (let i = 0; i < loop.length; i++) {
    const [x, y] = loop[i], [px, py] = loop[(i + loop.length - 1) % loop.length], [nx, ny] = loop[(i + 1) % loop.length];
    const inX = x - px, inY = y - py, outX = nx - x, outY = ny - y;
    const a = Math.hypot(inX, inY), b = Math.hypot(outX, outY);
    const small = Math.min(a, b), turn = (inX * outX + inY * outY) / (a * b);
    if (small < 0.06 || small > 2.2 || turn < .6 || turn > .99) {
      if (i) shape.lineTo(x, y);
      else shape.moveTo(x, y);
      continue;
    }
    const trim = Math.min(.18, small * .28), ux = inX / a * trim, uy = inY / a * trim, vx = outX / b * trim, vy = outY / b * trim;
    if (i) shape.lineTo(x - ux, y - uy);
    else shape.moveTo(x - ux, y - uy);
    shape.cubicTo(x - ux / 3, y - uy / 3, x + vx / 3, y + vy / 3, x + vx, y + vy);
  }
}
function wolfKind(family: Family): MonsterKind {
  const figure = quadrupedFigure(),
    parts = (family === Family.Frost ? sheets.frost : sheets.fire).wolf.parts;
  return {
    bank: new PoseBank(figure),
    top: 12,
    shadow: [9.5, 3.2],
    idle: quadrupedClips.idle,
    walk: quadrupedClips.run,
    fall: quadrupedClips.fall,
    pace: 13,
    dress(_id, rank) {
      const skin = new RigSkin(figure.skeleton),
        // A swarm of them reads by its backs: the far legs are left out and every part is a few flat shapes.
        swarm = rank === MonsterRank.Swarmer;
      if (!swarm) {
        skin.piece('leg.hl.1', ...paints(parts['leg.hl.1'], { far: true }));
        skin.piece('leg.fl.1', ...paints(parts['leg.fl.1'], { far: true }));
      }
      skin.piece('hips', ...paints(parts.hips, { merged: swarm }));
      skin.piece('leg.hr.1', ...paints(parts['leg.hr.1'], { merged: true, far: swarm }));
      skin.piece('chest', ...paints(parts.chest, { merged: swarm }));
      skin.piece('leg.fr.1', ...paints(parts['leg.fr.1'], { merged: true, far: swarm }));
      skin.piece('head', ...paints(parts.head, { merged: true }));
      return { skin, attack: quadrupedClips.bite };
    },
  };
}
type BossBody = 'lord' | 'king' | 'captain' | 'surtr';
const weaponArm = 'weapon-arm', weaponForearm = 'weapon-forearm', weaponGrip = 'weapon-grip', radians = Math.PI / 180;
const restArm = 'rest-arm';
const surtrWield = sheets.fire.surtr.wield!, [surtrElbow, surtrWrist] = surtrWield.bend!,
  [nearShoulder, , nearWrist] = surtrWield.nearArm!;
const heading = (from: readonly [number, number], to: readonly [number, number]) =>
  Math.atan2(to[1] - from[1], to[0] - from[0]) / radians;
const surtrRestArm = heading(surtrWield.at, surtrElbow),
  surtrRestForearm = heading(surtrElbow, surtrWrist), surtrStraightElbow = surtrRestArm - surtrRestForearm;
const carryArm = 82 - surtrRestArm,
  carryForearm = surtrStraightElbow - 3,
  carryWrist = 16 - surtrBladeAngle / radians - carryArm - carryForearm,
  restArmHang = 94 - heading(nearShoulder, nearWrist);
/** Let the legs take the blow with a shallow bend and both soles planted. */
const bossSlam = (() => {
  const base = humanoidClips.slam, tracks = new Map(base.tracks), hips = tracks.get('hips')!;
  tracks.set('hips', { shiftX: hips.shiftX?.map(x => x * 0.55), shiftY: hips.shiftY?.map(y => y * 0.38) });
  return { ...base, name: 'giant slam', tracks };
})();
const shortBossWalk = (() => {
  const tracks = new Map(giantBossWalk.tracks);
  for (const name of ['hips', 'step.l', 'step.r']) {
    const { shiftX, shiftY } = tracks.get(name)!;
    tracks.set(name, { shiftX: shiftX?.map(x => x * 0.78), shiftY: shiftY?.map(y => y * 0.68) });
  }
  return { ...giantBossWalk, name: 'grounded boss walk', tracks };
})();
const armedBossIdle = { ...humanoidClips.idle, planted: true };

/** Retarget the rime giant's overhead blow to Surtr's left shoulder, elbow, and sword grip. */
function surtrAttack(): RigClip {
  const source = humanoidClips.chop, tracks = new Map(source.tracks);
  const turn = (bone: string, carry: number, sample: (frame: number) => number) => {
    tracks.set(bone, { turn: Float32Array.from({ length: source.frames + 1 }, (_, frame) => {
      const t = Math.min(1, frame / 5, (source.frames - frame) / 5);
      return carry * radians + (sample(frame) - carry * radians) * t * t * (3 - 2 * t);
    }) });
  };
  turn(weaponArm, carryArm, frame => (90 - surtrRestArm - 2) * radians +
    clipTurn(source, 'chest', frame) + clipTurn(source, 'arm.r.1', frame));
  turn(weaponForearm, carryForearm, frame => surtrStraightElbow * radians + clipTurn(source, 'arm.r.2', frame));
  turn(weaponGrip, carryWrist, frame => boughClubAngle - surtrBladeAngle +
    (surtrRestForearm - 90) * radians + clipTurn(source, 'hand.r', frame));
  turn(restArm, restArmHang, frame => clipTurn(source, 'arm.l.1', frame) * 0.55);
  return { ...source, name: 'surtr overhead stroke', loop: false,
    markers: { ...source.markers, raised: source.markers.contact - 5 }, tracks };
}

function weaponAttack(body: ArmedBoss): RigClip {
  const base = bossSlam, tracks = new Map(base.tracks), spine = tracks.get('spine')!;
  tracks.set('spine', { turn: spine.turn?.map(turn => turn * 0.53) });
  return {
    ...base,
    name: body + ' weapon stroke',
    loop: false,
    markers: { ...base.markers, raised: base.markers.contact - 5 },
    tracks,
  };
}

export function surtrSwordPaint() {
  let animate: ((frame: number) => void) | undefined;
  const bladeFills = surtrWield.layers.filter(layer => layer.bone === weaponGrip).flatMap(layer => layer.fills);
  const blade = bladeFills.map(fill => {
    const [plane] = paints([fill]);
    if (fill.ink === 'sea.lit') animate = surtrFlameMotion(plane);
    return plane;
  });
  return { blade, hilt: surtrSwordHilt(), animate };
}

/** One skin plane continues under the moving shoulder. The original dark silhouette still carries the hair and wrap. */
function surtrChest(): ShapeNode {
  return new ShapeNode().fill(...palette.ash.lit, 255)
    .moveTo(-6.45, -25.98)
    .cubicTo(-7.16, -28.36, -8.1, -32.2, -7.08, -34.9)
    .cubicTo(-5.35, -36.55, -5.02, -39.55, -2.38, -41.08)
    .cubicTo(-0.38, -42.15, 2.14, -40.61, 3.26, -38.35)
    .cubicTo(3.9, -34.72, 1.26, -29.25, 2.21, -26.06)
    .cubicTo(-0.52, -25.76, -3.77, -25.71, -6.45, -25.98)
    .close();
}

/** The sword is in Surtr's far left hand. The torso and near right arm cover its shoulder as it swings. */
function dressSurtrBody(skin: RigSkin, wield: BossWield, bend: SwordBend, near: ArmJoints) {
  dressSurtrLegs(skin);
  skin.piece(weaponArm, ...surtrUpperArm(wield.at, bend[0], true));
  const sword = surtrSwordPaint();
  for (const plane of sword.blade) skin.piece(weaponGrip, plane);
  skin.piece(weaponGrip, ...sword.hilt);
  dressSurtrForearm(skin, bend[0], bend[1], weaponForearm, weaponGrip);
  for (const layer of wield.layers) if (layer.bone === 'spine')
    skin.piece('spine', ...paints(layer.fills, { soften: true }));
  skin.piece('spine', surtrChest());
  skin.piece(restArm, ...surtrUpperArm(near[0], near[1]));
  dressSurtrForearm(skin, near[1], near[2], restArm);
  return sword.animate;
}

function dressArmedBoss(skin: RigSkin, body: ArmedBoss, parts: Parts): void {
  if (body === 'king') {
    skin.piece('spine', capsules(3.5, palette.bone.shade, [0.8, -30.9, -0.2, -24.8]), ...paints(parts.mass, { soften: true }));
    skin.piece('hips', ...paints(parts.wrap, { soften: true }));
    dressKingArm(skin, 'l');
    dressKingArm(skin, 'r');
  } else {
    dressCaptainArm(skin, 'r');
    skin.piece(bossHand('r'), bossFist(skin.skeleton, body, 'r'));
    skin.piece('spine', ...captainChest());
    dressGiantWrap(skin, 'captain');
    // The head and beard lie under the near arm that holds the weapon.
    skin.piece('spine', ...paints(parts.head, { soften: true }));
    dressCaptainArm(skin, 'l');
  }
  if (body === 'king') skin.piece('spine', ...paints(parts.head, { soften: true }));
  skin.piece(bossWeapon, ...bossWeaponPaint(body, parts.weapon ? paints(parts.weapon, { soften: true }) : []));
  skin.piece(bossHand('l'), bossFist(skin.skeleton, body, 'l'));
  if (body === 'king') skin.piece(bossHand('r'), bossFist(skin.skeleton, body, 'r'));
}

function bossKind(family: Family, body: BossBody): MonsterKind {
  const sheet = (family === Family.Frost ? (sheets.frost as unknown as Record<string, Boss>) : (sheets.fire as unknown as Record<string, Boss>))[body],
    { wield } = sheet, bend = wield?.bend,
    { hip, stance, neck } = sheet.build,
    extra: BoneSpec[] = wield ? [{ name: weaponArm, parent: 'spine', x: wield.at[0], y: wield.at[1] }] : [];
  if (bend) {
    const [elbow, wrist] = bend;
    extra.push({ name: weaponForearm, parent: weaponArm, x: elbow[0], y: elbow[1] });
    extra.push({ name: weaponGrip, parent: weaponForearm, x: wrist[0], y: wrist[1] });
  }
  if (wield?.nearArm) {
    const [[x, y]] = wield.nearArm;
    extra.push({ name: restArm, parent: 'spine', x, y });
  }
  if (body === 'lord') extra.push(...lordArms);
  if (body === 'king' || body === 'captain') extra.push(...bossWeaponJoints(body));
  if (body !== 'king') extra.push(...bossKneeJoints(stance, hip * 0.5));
  const king = body === 'king', armed = king || body === 'captain', trim = king ? kingThighTrim : 0;
  const footGround = armed ? { l: armedBossFootGround.l + trim, r: armedBossFootGround.r + trim } : undefined;
  const figure = humanoidFigure({
      hip, chest: hip + (neck - hip) * 0.5, neck, shoulder: stance, shoulderDrop: 1,
      upperArm: (neck - hip) * 0.3, forearm: (neck - hip) * 0.3, stance, knee: hip * 0.5 + trim, ankle: hip * 0.08 + trim,
      extra, footGround,
    }),
    fit = (clip: RigClip) => king ? lowerKingStance(clip, figure.unit) : clip,
    attack = fit(body === 'surtr' ? surtrAttack() : body === 'lord' ? lordSlam(bossSlam, figure) : weaponAttack(body)),
    walk = fit(king ? kingWalk : body === 'captain' ? armedBossWalk : body === 'surtr' ? giantBossWalk : shortBossWalk),
    cast = body === 'lord' ? undefined : fit(bossSlam);
  return {
    bank: new PoseBank(figure, (pose, clip, frame) => {
      const { skeleton } = figure;
      if (body !== 'king') poseBossKnees(skeleton, pose);
      const step = clip === walk ? Math.cos(2 * Math.PI * frame / clip.frames) : 0;
      if (body === 'lord') {
        if (clip === walk) for (const side of ['l', 'r'] as const)
          pose.angle[skeleton.bone(`lord-arm.${side}`)] = (side === 'l' ? 1 : -1) * 6 * step * radians;
        // The leg solver sets the ankle position. The rear boot and knee keep the clip's roll on top of it.
        if (clip === attack) for (const bone of ['foot.l', 'knee-outline.l'])
          pose.angle[skeleton.bone(bone)] += clipTurn(clip, bone, frame);
        return;
      }
      if (body !== 'surtr') {
        poseArmedBoss(skeleton, pose, body, clip, frame, clip === attack, step);
        return;
      }
      if (clip === attack) return;
      pose.angle[skeleton.bone(weaponForearm)] = carryForearm * radians;
      const sway = 6 * step;
      // Both arms hang from the shoulders. A small counter-swing leaves the sword clear of the ground.
      pose.angle[skeleton.bone(restArm)] = (restArmHang - 7 * step) * radians;
      pose.angle[skeleton.bone(weaponArm)] = (carryArm + sway) * radians;
      pose.angle[skeleton.bone(weaponGrip)] = (carryWrist - sway * 0.55) * radians;
    }),
    top: sheet.top - trim,
    shadow: body === 'surtr' ? [16, 6] : [13, 5],
    idle: fit(armed ? armedBossIdle : humanoidClips.idle),
    walk,
    fall: fit(humanoidClips.fall),
    pace: body === 'surtr' ? 14 : 11,
    stepTravel: armed ? { walk: (king ? kingTravel : armedBossTravel) * figure.unit } : undefined,
    dress() {
      const skin = new RigSkin(figure.skeleton);
      if (body === 'surtr') return { skin, attack, animate: dressSurtrBody(skin, wield!, bend!, wield!.nearArm!) };
      if (body === 'lord') skin.piece('lord-arm.r', ...lordArm('r'));
      if (body === 'king') dressKingLegs(skin);
      else dressBossLegs(skin, body);
      if (body === 'lord') {
        skin.piece('spine', ...lordTorso());
        dressLordWrap(skin);
        skin.piece('spine', ...paints(sheet.parts.mass, { soften: true }), ...paints(sheet.parts.head, { soften: true }));
        skin.piece('lord-arm.l', ...lordArm('l'));
      } else dressArmedBoss(skin, body, sheet.parts);
      return { skin, attack, cast };
    },
  };
}
const kinds = new Map<string, MonsterKind>();
/** The figure of a raider of a new family. */
export function familyKind(look: FoeLook): MonsterKind {
  // An upright one's held item changes how the tree child's clips move it: a kind for each.
  const key = `${look.family}:${look.body}:${look.arms}`;
  let kind = kinds.get(key);
  if (!kind) {
    const { family, body } = look;
    kind =
      body === FoeBody.Wolf ? wolfKind(family)
        : body === FoeBody.Soldier || body === FoeBody.Giant ? modularKind(look)
          : bossKind(family, body === FoeBody.Lord ? 'lord' : body === FoeBody.King ? 'king' : body === FoeBody.Captain ? 'captain' : 'surtr');
    kinds.set(key, kind);
  }
  return kind;
}
/** True for a look drawn by this file rather than as Ymir's thought. */
export const ownFigure = (look: FoeLook | undefined): look is FoeLook => !!look && look.body !== FoeBody.Thought;
