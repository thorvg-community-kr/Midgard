// What every kind of monster provides: one shared set of solved poses, and art dressed per creature.
import type { MonsterRank } from '../../engine/src/combat-events';
import type { RigClip } from './rig-clip';
import type { Matrix, PaintNode } from './paint';
import type { RigSkin } from './rig-skin';

/** One creature's own art and the blow that suits what it carries. */
export interface MonsterDress {
  skin: RigSkin;
  attack: RigClip;
  /** A boss's breath, summons and other actions that leave its weapon at rest. */
  cast?: RigClip;
  /** A carried weapon that can give way to a prop picked up during an action. */
  weapon?: PaintNode;
  /** Decorative motion on art carried by the rig, timed independently of its clip. */
  animate?: (frame: number) => void;
}
/** A lair's creature. Every one of them shares the bank; only the art differs from one to the next. */
/** Solved poses shared by every figure of a kind (`PoseBank`, or the tree child's clips for an upright enemy of the
 * campaign, `foe-modular.ts`). */
export interface PoseSource {
  pose(clip: RigClip, frame: number, step?: number): readonly Matrix[];
}
export interface MonsterKind {
  bank: PoseSource;
  /** How far the art rises above the feet at rest, in world pixels. */
  top: number;
  /** Radii of the ground shadow. */
  shadow: readonly [number, number];
  idle: RigClip;
  walk: RigClip;
  /** The gait of a swarm, when it differs from the walk. */
  run?: RigClip;
  /** Struck down: played once from the kill; played backward it is a newcomer climbing out of a den. */
  fall: RigClip;
  /** Walk-cycle frames per tile travelled: short legs take more steps. */
  pace: number;
  /** Ground travel in figure units per gait cycle, as measured from the planted foot's sweep. */
  stepTravel?: Readonly<{ walk: number; run?: number }>;
  /** Frames a standing pose is held (default 3). Slow breathing needs few poses; beating wings need every one. */
  idleHold?: number;
  /** `whole` is the guardian of the last place, the thought itself: the fullest profile. */
  dress(id: number, rank: MonsterRank, whole?: boolean): MonsterDress;
}
/** A stable 0..1 number per creature, so a pack is not a row of twins. */
export function monsterTrait(id: number, salt: number): number {
  let h = Math.imul((id | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}
/**
 * A creature's build as one of a few steps of its trait, not a continuous spread: a horde seen from afar is drawn
 * from pictures of its poses (`monster-cards.ts`), shared by every creature of the same build.
 */
export function monsterBuild(id: number, salt: number, steps = 3): number {
  return (Math.floor(monsterTrait(id, salt) * steps) + 0.5) / steps;
}
