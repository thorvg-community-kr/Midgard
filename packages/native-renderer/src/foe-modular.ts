// The upright enemies of the campaign's new families (the skeleton soldier and frost giant, the fire man and fire
// giant) built as the tree child is built: one rigged body on the tree child's own skeleton and clips
// (`sprout-modular-motion.ts`), its parts the traced kit cut onto those bones, and the weapon a separate module held on
// the tool bone at its marked grip, so the same body carries a sword, an axe, a spear and shield, a club or a bow, and
// the tree child's clip for that weapon plays the blow (cut, axe, thrust, maul, and the bow's draw and loose with its
// string and a separate arrow). The user, 2026-12-01: "It would be good to work so that the units are rigged and can
// use the weapons, following the working method of [the tree child's modules]."
import { Family, FoeArms, FoeBody, type FoeLook } from '../../engine/src/campaign-steps';
import { MonsterRank } from '../../engine/src/combat-events';
import type { Matrix } from './paint';
import type { RigClip } from './rig-clip';
import { RigSkin, fills } from './rig-skin';
import { Skeleton } from './rig-skeleton';
import { ModularSproutMotion, sproutBones } from './sprout-modular-motion';
import { sproutModuleMatrix } from './sprout-modular-art';
import { cuePhase, newPose, sampleClip, sampleTravel } from './sprout-skeleton';
import type { MonsterKind } from './monster-look';
import { paints, sheets } from './foe-families';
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
  constructor(private readonly item: string | null, private readonly shield: boolean, private readonly scale: number) {}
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
      out.push(scaled(sproutModuleMatrix('bow-upper', motion), scale), scaled(sproutModuleMatrix('bow-lower', motion), scale));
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

export function modularKind(look: FoeLook): MonsterKind {
  const body = look.body === FoeBody.Giant ? 'giant' : 'soldier',
    family = look.family === Family.Frost ? 'frost' : 'fire',
    sheet = sheets.modular[family][body],
    scale = heights[body] / sheet.top,
    arms = body === 'giant' ? FoeArms.None : look.arms,
    [item, blow] = handled[arms],
    shield = family === 'frost' && arms === FoeArms.Spear,
    held = item === 'bow' ? (family === 'frost' ? 'bow' : 'fireBow') : item === 'spear' && family === 'fire' ? 'fireSpear' : item,
    bank = new SproutBank(item, shield, scale);
  return {
    bank,
    top: heights[body],
    shadow: body === 'giant' ? [13, 5] : [4.6, 1.9],
    idle,
    walk,
    run: body === 'giant' ? undefined : run,
    fall,
    pace: body === 'giant' ? 11 : 21,
    dress(_id, rank) {
      const skin = new RigSkin(bones),
        p = sheet.parts,
        // A swarm of them leaves out the far arm: a crowd reads by its heads and weapons.
        swarm = rank === MonsterRank.Swarmer;
      skin.piece('far-leg', ...paints(p.leg, { far: true, dx: farLeg[0], dy: farLeg[1] }));
      if (!swarm) skin.piece('far-sleeve', ...paints(p.arm, { far: true, dx: farArm[0], dy: farArm[1] }));
      skin.piece('near-leg', ...paints(p.leg, { merged: true }));
      skin.piece('torso', ...paints(p.torso, { merged: true }));
      if (shield && !swarm) skin.piece('far-hand', ...paints(sheets.modular.arms.shield, { merged: true, scale: 22, dx: 26, dy: -63 }));
      skin.piece('head', ...paints(p.head, { merged: true }));
      if (held === 'bow' || held === 'fireBow') {
        const tone = palette.wood.shade;
        skin.piece('tool', ...paints(sheets.modular.arms[held], { merged: true }));
        skin.piece('bow-upper', fills(tone, string));
        skin.piece('bow-lower', fills(tone, string));
        skin.piece('arrow', fills(palette.wood.lit, arrow));
      } else if (held) skin.piece('tool', ...paints(sheets.modular.arms[held], { merged: true, scale: lengths[held] }));
      skin.piece('near-sleeve', ...paints(p.arm, { merged: true }));
      return { skin, attack: blowOf(blow) };
    },
  };
}
