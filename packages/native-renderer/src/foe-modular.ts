// Upright enemies use the tree child's skeleton and carry interchangeable weapons on its tool bone.
import { Family, FoeArms, FoeBody, type FoeLook } from '../../engine/src/campaign-steps';
import { MonsterRank } from '../../engine/src/combat-events';
import type { Matrix } from './paint';
import type { RigClip } from './rig-clip';
import { RigSkin, fills } from './rig-skin';
import { Skeleton } from './rig-skeleton';
import { longGrip, ModularSproutMotion, sproutBones } from './sprout-modular-motion';
import { sproutModuleMatrix } from './sprout-modular-art';
import type { BowPins } from './sprout-kind-wear';
import { cuePhase, newPose, sampleClip, sampleTravel } from './sprout-skeleton';
import type { MonsterKind } from './monster-look';
import { paints, sheets, type Parts } from './foe-families';
import { palette } from '../../content/src/midgard-palette';

/** The tree child's bones and three that the bow's string and arrow ride (worked out by `sproutModuleMatrix`). */
const extra = ['bow-upper', 'bow-lower', 'arrow'] as const;
const bones = new Skeleton([
  ...sproutBones.names.map((name, i) => ({
    name,
    parent: sproutBones.parents[i] >= 0 ? sproutBones.names[sproutBones.parents[i]] : undefined,
    x: sproutBones.restX[i],
    y: sproutBones.restY[i],
  })),
  ...extra.map((name) => ({ name, x: 0, y: 0 })),
]);
/** A clip of the tree child's as the monsters' figures ask for one: frames, and the blow's contact. */
const clip = (name: string, frames: number, loop: boolean): RigClip => ({
  name,
  frames,
  loop,
  markers: { contact: Math.max(0, cuePhase(name)) * frames },
  planted: false,
  tracks: new Map(),
});
const idle = clip('idle', 60, true),
  walk = clip('walk', 46, true),
  run = clip('run', 32, true),
  fall = clip('struck', 16, false);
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
  private readonly motion = new ModularSproutMotion('right');
  private readonly solved = new Map<string, readonly Matrix[]>();
  private readonly exposure = newPose();
  constructor(
    private readonly item: string | null,
    private readonly shield: boolean,
    private readonly scale: number,
    private readonly bowPins?: BowPins,
  ) {}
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
      out.push(motion.bowDrawn ? scaled(sproutModuleMatrix('arrow', motion), scale) : hidden);
    } else out.push(hidden, hidden, hidden);
    matrices = out;
    this.solved.set(key, matrices);
    return matrices;
  }
}
const hidden: Matrix = [0, 0, 0, 0, 0, 0, 0, 0, 1];
const scaled = (m: Matrix, k: number): Matrix => [m[0] * k, m[1] * k, m[2] * k, m[3] * k, m[4] * k, m[5] * k, 0, 0, 1];

/** Paper units the far limbs stand from the near ones in the tree child's rest pose. */
const farArm = [55, 1] as const,
  farLeg = [31, 0] as const;
/** Each held item's length from grip to tip in the tree child's paper units, against a figure the tree child's size. */
const lengths: Record<string, number> = { sword: 66, axe: 46, spear: 96, club: 56, fireSpear: 96 };
/** A string and an arrow along a one-unit axis between two sockets (the tree child's own shapes). */
const string = [[-0.9, 0], [0.9, 0], [0.9, 1], [-0.9, 1]] as const,
  arrow = [[-1.2, 0], [1.2, 0], [1.2, 0.8], [3.4, 0.8], [0, 1], [-3.4, 0.8], [-1.2, 0.8]] as const;
/** How tall each body stands, in world pixels, before its size among tree children: as the first family's. */
const heights = { soldier: 17, giant: 41 };

function frostParts(parts: Parts): Parts {
  return Object.fromEntries(Object.entries(parts).map(([part, fills]) => [part, fills.map(({ ink, loops }) => ({
    ink: part === 'head' && ink === 'ash.shade' ? 'rime.lit' : ink === 'ash.lit' ? 'rimeCrest.lit' : 'rimeCrest.shade',
    loops,
  }))]));
}

export function modularKind(look: FoeLook): MonsterKind {
  const brute = look.body === FoeBody.Giant,
    frost = look.family === Family.Frost,
    giant = brute || !frost,
    sheet = giant ? sheets.modular.fire.giant : sheets.modular.frost.soldier,
    parts = giant && frost ? frostParts(sheet.parts) : sheet.parts,
    top = giant ? heights.giant : heights.soldier,
    scale = top / sheet.top,
    arms = brute ? FoeArms.None : look.arms,
    [item, blow] = handled[arms],
    shield = frost && arms === FoeArms.Spear,
    held = item === 'bow' && !frost ? 'fireBow' : item === 'spear' && !frost ? 'fireSpear' : item,
    armedGiant = giant && !!held,
    support = armedGiant && (item === 'bow' || longGrip(item)),
    bank = new SproutBank(item, shield, scale, held === 'fireBow' ? sheets.modular.fireBowPins : undefined);
  return {
    bank,
    top,
    shadow: giant ? [13, 5] : [4.6, 1.9],
    idle,
    walk,
    run: brute ? undefined : run,
    fall,
    pace: giant ? 11 : 21,
    dress(_id, rank) {
      const skin = new RigSkin(bones),
        swarm = rank === MonsterRank.Swarmer,
        nearArm = () => skin.piece('near-sleeve', ...paints(parts.arm, { merged: true }));
      skin.piece('far-leg', ...paints(parts.leg, { far: true, dx: farLeg[0], dy: farLeg[1] }));
      if (!swarm || support) skin.piece('far-sleeve', ...paints(parts.arm, { far: true, dx: farArm[0], dy: farArm[1] }));
      skin.piece('near-leg', ...paints(parts.leg, { merged: true }));
      skin.piece('torso', ...paints(parts.torso, { merged: true }));
      if (shield && !swarm) skin.piece('far-hand', ...paints(sheets.modular.arms.shield, { merged: true, scale: 22, dx: 26, dy: -63 }));
      skin.piece('head', ...paints(parts.head, { merged: true }));

      // The weapon passes in front of an armed giant's forearms. Only the original fist cuts
      // return above it, moving with the same sleeve matrices so the hands close over their grips.
      if (armedGiant) nearArm();
      if (held === 'bow' || held === 'fireBow') {
        const tone = palette.wood.shade;
        const stave = () => skin.piece('tool', ...paints(sheets.modular.arms[held], { merged: true }));
        if (!armedGiant) stave();
        skin.piece('bow-upper', fills(tone, string));
        skin.piece('bow-lower', fills(tone, string));
        skin.piece('arrow', fills(palette.wood.lit, arrow));
        if (armedGiant) stave();
      } else if (held) skin.piece('tool', ...paints(sheets.modular.arms[held], { merged: true, scale: lengths[held] }));
      if (armedGiant) {
        if (support) skin.piece('far-sleeve', ...paints(parts.grip, { far: true, dx: farArm[0], dy: farArm[1] }));
        skin.piece('near-sleeve', ...paints(parts.grip, { merged: true }));
      } else nearArm();
      return { skin, attack: blowOf(blow) };
    },
  };
}
