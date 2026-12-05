// Upright enemies use the tree child's skeleton and carry interchangeable weapons on its tool bone.
import { Family, FoeArms, FoeBody, type FoeLook } from '../../engine/src/campaign-steps';
import { MonsterRank } from '../../engine/src/combat-events';
import type { Matrix } from './paint';
import type { RigClip } from './rig-clip';
import { RigSkin, fills } from './rig-skin';
import { Skeleton } from './rig-skeleton';
import { giantStepTravel, giantStomp, ModularSproutMotion, sproutBones } from './sprout-modular-motion';
import { sproutModuleMatrix } from './sprout-modular-art';
import type { BowPins } from './sprout-kind-wear';
import { cuePhase, newPose, sampleClip, sampleTravel } from './sprout-skeleton';
import type { MonsterKind } from './monster-look';
import { paints, sheets, type Parts } from './foe-families';
import { palette } from '../../content/src/midgard-palette';
import { giantFist, giantLegBones, giantLegMatrices, giantLegPaths, giantLimbTone, giantSleeve, giantTorso } from './foe-giant';
import { dressGiantWrap } from './foe-giant-wrap';

/** The tree child's bones and three that the bow's string and arrow ride (worked out by `sproutModuleMatrix`). */
const extra = ['bow-upper', 'bow-lower', 'arrow'] as const;
const specs = [
  ...sproutBones.names.map((name, i) => ({
    name,
    parent: sproutBones.parents[i] >= 0 ? sproutBones.names[sproutBones.parents[i]] : undefined,
    x: sproutBones.restX[i],
    y: sproutBones.restY[i],
  })),
  ...extra.map((name) => ({ name, x: 0, y: 0 })),
];
const bones = new Skeleton(specs), giantBones = new Skeleton([...specs, ...giantLegBones]);
const [nearGiantLeg, farGiantLeg] = giantLegPaths(giantBones);
/** A clip of the tree child's as the monsters' figures ask for one: frames, and the blow's contact. */
const clip = (name: string, frames: number, loop: boolean, contact = cuePhase(name)): RigClip => ({
  name,
  frames,
  loop,
  markers: { contact: Math.max(0, contact) * frames },
  planted: false,
  tracks: new Map(),
});
const idle = clip('idle', 60, true),
  walk = clip('walk', 46, true),
  run = clip('run', 32, true),
  fall = clip('struck', 16, false),
  stomp = clip(giantStomp.name, 30, true, giantStomp.contact);
/** The held item's name in the tree child's clips, and the clip of its blow. */
const handled: Record<FoeArms, readonly [item: string | null, blow: string]> = {
  [FoeArms.None]: [null, 'maul'],
  [FoeArms.Sword]: ['sword', 'cut'],
  [FoeArms.Axe]: ['axe', 'axe'],
  [FoeArms.Spear]: ['spear', 'thrust'],
  [FoeArms.Bow]: ['bow', 'bow'],
  [FoeArms.Club]: ['club', 'axe'],
};
const blows = new Map<string, RigClip>();
const blowOf = (name: string): RigClip => {
  let found = blows.get(name);
  // A blow's cycle runs on from its contact through the recovery and the gathering for the next (as the monsters' own
  // clips do), so it loops.
  if (!found) blows.set(name, (found = clip(name, 30, true)));
  return found;
};

/** Solved poses shared by every figure of one kind and item, as the monsters' `PoseBank` shares its own. */
class SproutBank {
  private readonly motion: ModularSproutMotion;
  private readonly solved = new Map<string, readonly Matrix[]>();
  private readonly exposure = newPose();
  constructor(
    private readonly item: string | null,
    private readonly shield: boolean,
    private readonly scale: number,
    private readonly giant: boolean,
    private readonly bowPins?: BowPins,
    /** The nocked arrow's length against the tree child's, for a bow drawn larger. */
    private readonly arrowLength = 1,
  ) {
    this.motion = new ModularSproutMotion('right', 'male', giant);
  }
  pose(rig: RigClip, frame: number, step = 1): readonly Matrix[] {
    const { frames } = rig,
      at = rig.loop ? ((frame % frames) + frames) % frames : Math.max(0, Math.min(frames, frame)),
      slot = Math.round(at / step) * step,
      key = `${rig.name}/${slot}`;
    let matrices = this.solved.get(key);
    if (matrices) return matrices;
    const phase = rig.loop ? (slot % frames) / frames : Math.min(1, slot / frames);
    if (rig.name === 'walk' || rig.name === 'run') sampleTravel(this.exposure, rig.name, phase);
    else sampleClip(this.exposure, rig.name, phase, rig.loop);
    const { motion, scale } = this;
    motion.sample(this.exposure, this.item, this.shield);
    const out: Matrix[] = [];
    for (let bone = 0; bone < sproutBones.count; ++bone) out.push(scaled(motion.frame.matrix(bone), scale));
    if (this.item === 'bow') {
      out.push(scaled(sproutModuleMatrix('bow-upper', motion, this.bowPins), scale),
        scaled(sproutModuleMatrix('bow-lower', motion, this.bowPins), scale));
      // The arrow is seen only while it is drawn.
      out.push(motion.bowDrawn ? scaled(longer(sproutModuleMatrix('arrow', motion), this.arrowLength), scale) : hidden);
    } else out.push(hidden, hidden, hidden);
    if (this.giant) for (const matrix of giantLegMatrices(motion.frame)) out.push(scaled(matrix, scale));
    matrices = out;
    this.solved.set(key, matrices);
    return matrices;
  }
}
const hidden: Matrix = [0, 0, 0, 0, 0, 0, 0, 0, 1];
/** The arrow's axis stretched along its length from the grip. */
const longer = (m: Matrix, k: number): Matrix => k === 1 ? m : [m[0], m[1] * k, m[2], m[3], m[4] * k, m[5], 0, 0, 1];
const scaled = (m: Matrix, k: number): Matrix => [m[0] * k, m[1] * k, m[2] * k, m[3] * k, m[4] * k, m[5] * k, 0, 0, 1];

/** Paper units the far limbs stand from the near ones in the tree child's rest pose. */
const farArm = [55, 1] as const,
  farLeg = [31, 0] as const;
/** Each held item's length from grip to tip in the tree child's paper units, against a figure the tree child's size. */
const lengths: Record<string, number> = { sword: 66, axe: 46, spear: 96, club: 56 };
const frostGearInk: Readonly<Record<string, string>> = {
  'fire.lit': 'rimeCrest.shade', 'ash.lit': 'wood.shade', 'ash.shade': 'wood.shade', 'sea.lit': 'rime.lit',
};
/** A string and an arrow along a one-unit axis between two sockets (the tree child's own shapes). */
const string = [[-0.9, 0], [0.9, 0], [0.9, 1], [-0.9, 1]] as const,
  arrow = [[-1.2, 0], [1.2, 0], [1.2, 0.8], [3.4, 0.8], [0, 1], [-3.4, 0.8], [-1.2, 0.8]] as const;
/** A bow's string and nocked arrow made bolder (`wide` across, `long` along) so the draw reads at the usual zoom. */
const bolder = (loop: readonly (readonly [number, number])[], wide: number, long = 1) =>
  loop.map(([x, y]) => [x * wide, y * long] as const);
/** How much larger a giant draws its bow than the traced one, about the grip: a giant's bow is a giant's. */
export const giantBow = { frost: 1.45, fire: 1.2 };
/** A skeleton archer's bow drawn larger about its grip, so it reads as an archer beside a soldier at the usual zoom. */
export const skeletonBow = 1.45;
/** How tall each body stands, in world pixels, before its size among tree children: as the first family's. */
const heights = { soldier: 17, giant: 41 };

function frostParts(parts: Parts): Parts {
  return Object.fromEntries(Object.entries(parts).map(([part, fills]) => [part, fills.map(({ ink, loops }) => ({
    ink: part === 'head' && ink === 'ash.shade' ? 'rime.lit' : ink === 'ash.lit' ? 'rimeCrest.lit' : 'rimeCrest.shade',
    loops,
  }))]));
}

export function modularKind(look: FoeLook): MonsterKind {
  const { arms } = look, frost = look.family === Family.Frost,
    giant = look.body === FoeBody.Giant || !frost,
    sheet = giant ? sheets.modular.fire.giant : sheets.modular.frost.soldier,
    parts = giant && frost ? frostParts(sheet.parts) : sheet.parts,
    top = giant ? heights.giant : heights.soldier,
    scale = top / sheet.top,
    [item, blow] = handled[arms],
    shield = !giant && arms === FoeArms.Spear,
    held = item === 'bow' && giant ? 'fireBow' : item,
    armedGiant = giant && !!held,
    support = giant && item === 'bow',
    bowScale = held === 'fireBow' ? giantBow[frost ? 'frost' : 'fire'] : held === 'bow' ? skeletonBow : 1,
    // The traced bow's own pins (`sproutModuleMatrix`'s default) scaled with it.
    pins = held === 'fireBow' ? sheets.modular.fireBowPins : { tip: -27, span: 48 },
    bank = new SproutBank(item, shield, scale, giant,
      held ? { tip: pins.tip * bowScale, span: pins.span * bowScale } : undefined, bowScale);
  const originalGear = held ? sheets.modular.arms[held] : [];
  const gear = giant && frost ? originalGear.map(fill => ({ ...fill, ink: frostGearInk[fill.ink] ?? fill.ink })) : originalGear;
  return {
    bank,
    top,
    shadow: giant ? [13, 5] : [4.6, 1.9],
    idle,
    walk,
    run,
    fall,
    pace: giant ? 11 : 21,
    stepTravel: giant ? { walk: giantStepTravel.walk * scale, run: giantStepTravel.run * scale } : undefined,
    dress(_id, rank) {
      const swarm = rank === MonsterRank.Swarmer,
        skin = giant ? new RigSkin(giantBones, `giant:${look.family}:${look.body}:${arms}:${swarm}`) : new RigSkin(bones);
      const nearArm = () => skin.piece('near-sleeve', ...(giant ? [giantSleeve(frost, 'near')] : paints(parts.arm, { merged: true })));
      if (giant) skin.outline(giantLimbTone(frost, 'far'), farGiantLeg);
      else skin.piece('far-leg', ...paints(parts.leg, { far: true, dx: farLeg[0], dy: farLeg[1] }));
      if (!swarm || support) {
        skin.piece('far-sleeve', ...(giant ? [giantSleeve(frost, 'far')] : paints(parts.arm, { far: true, dx: farArm[0], dy: farArm[1] })));
        if (giant && !support) skin.piece('far-hand', giantFist(frost, 'far'));
      }
      if (giant) skin.outline(giantLimbTone(frost, 'near'), nearGiantLeg);
      else skin.piece('near-leg', ...paints(parts.leg, { merged: true }));
      skin.piece('torso', ...(giant ? giantTorso(frost) : paints(parts.torso, { merged: true })));
      if (giant) dressGiantWrap(skin, frost ? 'frost' : 'fire');
      if (shield && !swarm) skin.piece('far-hand', ...paints(sheets.modular.arms.shield, { merged: true, scale: 22, dx: 26, dy: -63 }));
      skin.piece('head', ...paints(parts.head, { merged: true, soften: giant }));

      // The haft sits between the forearms and the fists, whose separate wrist joints keep the grip closed.
      if (armedGiant) nearArm();
      if (held === 'bow' || held === 'fireBow') {
        const tone = palette.wood.shade, wide = 1.9;
        const stave = () => skin.piece('tool', ...paints(gear, { merged: true, scale: bowScale }));
        if (!armedGiant) stave();
        skin.piece('bow-upper', fills(tone, bolder(string, wide)));
        skin.piece('bow-lower', fills(tone, bolder(string, wide)));
        // The frost nocks the pale bone arrow it looses (`bone-arrow`).
        skin.piece('arrow', fills(frost ? palette.bone.lit : palette.wood.lit, bolder(arrow, wide)));
        if (armedGiant) stave();
      } else if (held) skin.piece('tool', ...paints(gear, { merged: true, scale: lengths[held] }));
      if (!armedGiant) nearArm();
      if (giant) {
        if (support) skin.piece('far-hand', giantFist(frost, 'far'));
        skin.piece('near-hand', giantFist(frost, 'near'));
      }
      return { skin, attack: giant && !item ? stomp : blowOf(blow) };
    },
  };
}
