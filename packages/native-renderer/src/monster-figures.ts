// Monsters as rigged figures: each lair's creature is art over a shared skeleton, moved by the shared clips.
import { MonsterRank } from '../../engine/src/combat-events';
import type { BossMotion } from '../../engine/src/boss-motion';
import type { Point } from '../../engine/src/geometry';
import { DungeonKind } from '../../engine/src/world-types';
import type { Matrix, PaintNode, SceneNode } from './paint';
import { oval } from './sprite-primitives';
import type { RigClip } from './rig-clip';
import { drawingFrame } from './rig-pose-bank';
import { unitAnimationFps, unitAnimationFrame } from './unit-animation';
import { denArt } from './monster-dens';
import { draugrKind } from './monster-draugr';
import { goblinKind } from './monster-goblin';
import { guardianKind } from './monster-guardian';
import { impKind } from './monster-imp';
import { jotunnKind } from './monster-jotunn';
import { wargKind } from './monster-warg';
import type { MonsterKind } from './monster-look';
import type { RigSkin } from './rig-skin';
import { showMonsterCard } from './monster-cards';
import { familyKind, ownFigure } from './foe-families';
import { bossDrawing } from './boss-poses';
import { giantStomp } from './sprout-modular-motion';
import type { FoeLook } from '../../engine/src/campaign-steps';

/** A guardian is a fragment of the giant whatever its lair; the giants' hall keeps its own. */
export function monsterKind(lair: DungeonKind, rank?: MonsterRank, look?: FoeLook): MonsterKind {
  // The campaign's new families have figures of their own (`foe-families.ts`).
  if (ownFigure(look)) return familyKind(look);
  if (rank === MonsterRank.Guardian && lair !== DungeonKind.GiantHall) return guardianKind();
  switch (lair) {
    case DungeonKind.Cave:
      return wargKind();
    case DungeonKind.Crypt:
      return draugrKind();
    case DungeonKind.Portal:
    // The way home shares the portal's creatures.
    case DungeonKind.Return:
      return impKind();
    case DungeonKind.GiantHall:
      return jotunnKind();
    default:
      return goblinKind();
  }
}

interface Posed {
  kind: MonsterKind;
  skin: RigSkin;
  /** The skin's art apart from its pose (`RigSkin.signature`), worked out the first time a card is asked for. */
  signature?: string | null;
  attack: RigClip;
  cast?: RigClip;
  weapon?: PaintNode;
  animate?: (frame: number) => void;
  /** Swarms run where the rest walk. */
  gait: RigClip;
  rank: MonsterRank;
  id: number;
  stride: number;
  animationFrame?: number;
  boss?: BossMotion;
  bossContact?: boolean;
  stompProgress?: number;
  clip?: RigClip;
  drawing?: number;
  shown: readonly Matrix[] | null;
  picture: boolean;
  prepareSkin(): void;
}
const posed = new WeakMap<SceneNode, Posed>(),
  tops = new WeakMap<SceneNode, number>();
/** Seconds a slain monster takes to crumple, and a newcomer to climb out of its den. */
export const fallSeconds = 0.55,
  emergeSeconds = 0.5;
/** Builds a monster (or, for a den, its nest) under `body` and returns its ground shadow. */
export function monsterBody(body: SceneNode, lair: DungeonKind, id: number, rank: MonsterRank, whole = false, look?: FoeLook): PaintNode {
  if (rank === MonsterRank.Den) {
    const den = denArt(lair);
    body.add(den.art);
    tops.set(body, den.top);
    return oval([0, 0], den.shadow[0], den.shadow[1], [0, 0, 0, 70]);
  }
  const kind = monsterKind(lair, rank, look),
    dress = kind.dress(id, rank, whole);
  let applied: readonly Matrix[] | null = null;
  const state: Posed = {
    kind,
    skin: dress.skin,
    attack: dress.attack,
    cast: dress.cast,
    weapon: dress.weapon,
    animate: dress.animate,
    gait: rank === MonsterRank.Swarmer ? (kind.run ?? kind.walk) : kind.walk,
    rank,
    id,
    stride: 0,
    shown: null,
    picture: false,
    prepareSkin() {
      if (!state.shown || applied === state.shown) return;
      dress.skin.pose(state.shown);
      applied = state.shown;
    },
  };
  body.add(dress.skin.node);
  posed.set(body, state);
  tops.set(body, kind.top);
  showPose(state, kind.idle, 0, 1);
  return oval([0, 0], kind.shadow[0], kind.shadow[1], [0, 0, 0, 110]);
}
function showPose(state: Posed, clip: RigClip, frame: number, step: number): void {
  const drawing = drawingFrame(clip, frame, step);
  if (clip === state.clip && drawing === state.drawing) return;
  state.clip = clip;
  state.drawing = drawing;
  state.shown = state.kind.bank.pose(clip, drawing);
  if (!state.picture) state.prepareSkin();
}
export interface MonsterMoment {
  walking: boolean;
  /** A raider running in (`rushing` in the engine): its run clip, if it has one. */
  running?: boolean;
  /** Tiles moved since the last frame. */
  moved: number;
  /** Projected ground travel in the figure's drawing units, for a distance-driven gait. */
  groundAdvance?: number;
  /** Share of the pause since this monster's last blow landed (0 at contact), or negative when it has not struck. */
  blow: number;
  /** How far a telegraphed blow has been wound up (0..1), or null when none is coming. */
  windup?: number | null;
  boss?: BossMotion;
  carryingTree?: boolean;
  /** Seconds since it climbed out of a den, or negative when it did not. */
  emerged?: number;
  clock: number;
  /** Frames a moving pose is held: 1 is full motion, more thins the work for a crowd. */
  hold?: number;
  /** Off the screen: its stride goes on, nothing is posed. */
  unseen?: boolean;
  reducedMotion?: boolean;
}
/** Picks the clip for what the monster is doing and poses its art. */
export function poseMonster(body: SceneNode, moment: MonsterMoment, seconds = moment.clock, fps = unitAnimationFps): void {
  const state = posed.get(body);
  if (!state) return;
  state.weapon?.opacity(moment.carryingTree ? 0 : 255);
  const { kind } = state,
    hold = moment.hold ?? 1,
    emerged = moment.emerged ?? -1,
    emerging = emerged >= 0 && emerged < emergeSeconds;
  if (moment.walking) state.gait = moment.running && kind.run ? kind.run : state.rank === MonsterRank.Swarmer ? (kind.run ?? kind.walk) : kind.walk;
  if (!emerging && !moment.boss && moment.windup == null && moment.blow < 0 && moment.walking) {
    const walking = state.gait === kind.walk, travel = walking ? kind.stepTravel?.walk : kind.stepTravel?.run;
    state.stride += travel && moment.groundAdvance !== undefined
      ? moment.groundAdvance * state.gait.frames / travel : moment.moved * kind.pace * (walking ? 1 : .6);
  }
  if (moment.unseen) {
    state.animationFrame = undefined;
    state.stompProgress = undefined;
    return;
  }
  const frame = unitAnimationFrame(seconds, state.id, fps), { boss } = moment,
    sameAction = boss === state.boss,
    contact = !!boss && moment.clock >= boss.contact - 1e-6,
    impact = contact && sameAction && !state.bossContact;
  let stompLanded = false;
  if (state.attack.name === giantStomp.name) {
    const progress = !emerging && !boss && moment.windup == null ? moment.blow : -1;
    const previous = state.stompProgress;
    stompLanded = progress >= 0 && previous !== undefined && (previous < 0 || progress < previous);
    state.stompProgress = progress;
  }
  // Show the contact on the hit even between held drawings.
  if (frame === state.animationFrame && sameAction && !impact && !stompLanded) return;
  state.animationFrame = frame;
  state.animate?.(moment.reducedMotion ? 0 : frame);
  state.boss = boss;
  state.bossContact = contact;
  if (emerging)
    // Climbing out: the fall run backward, from folded on the ground up to its feet.
    showPose(state, kind.fall, (1 - emerged / emergeSeconds) * kind.fall.frames * 0.7, 1);
  else if (boss) {
    const clip = boss.swing ? state.attack : state.cast ?? state.attack;
    showPose(state, clip, bossDrawing(clip, boss, impact ? boss.contact : moment.clock), 1);
  } else if (moment.windup !== null && moment.windup !== undefined) {
    // Hold the raised pose until the telegraphed blow falls.
    const clip = state.attack,
      peak = (clip.markers.contact ?? clip.frames) - 5;
    showPose(state, clip, Math.min(1, moment.windup * 1.25) * peak, 1);
  } else if (moment.blow >= 0) {
    // The blow's cycle starts on contact: follow through, recover, then gather for the next.
    const clip = state.attack;
    const elapsed = stompLanded ? 0 : moment.blow * clip.frames;
    showPose(state, clip, (clip.markers.contact ?? 0) + elapsed, elapsed < hold ? 1 : hold);
  } else if (moment.walking) {
    showPose(state, state.gait, state.stride, hold);
  }
  // Standing breath is slow: a few poses a second are plenty.
  else showPose(state, kind.idle, moment.clock * 30 + state.id * 37, (kind.idleHold ?? 3) * hold);
}

/** A hand on the current rig, before the body's scale and facing are applied. */
export function monsterHand(body: SceneNode): Point | undefined {
  const state = posed.get(body), skeleton = state?.skin.skeleton, hand = skeleton?.find('hand.r') ?? -1;
  if (!state?.shown || !skeleton || hand < 0) return undefined;
  const [a, b, x, c, d, y] = state.shown[hand], px = skeleton.restX[hand], py = skeleton.restY[hand];
  return { x: a * px + b * py + x, y: c * px + d * py + y };
}

/** The held sword's solved matrix and stroke clip, shared with blade-attached effects. */
export interface MonsterWeaponGrip {
  matrix: Matrix;
  clip: RigClip;
  drawing?: number;
  atDrawing(frame: number): Matrix;
}
export function monsterWeaponGrip(body: SceneNode): MonsterWeaponGrip | undefined {
  const state = posed.get(body);
  if (!state?.shown) return undefined;
  const grip = state.skin.skeleton.find('weapon-grip');
  return grip < 0 ? undefined : {
    matrix: state.shown[grip],
    clip: state.attack,
    drawing: state.clip === state.attack ? state.drawing : undefined,
    atDrawing: frame => state.kind.bank.pose(state.attack, frame)[grip],
  };
}
/** Shows the posed monster as its picture (`monster-cards.ts`) made at `density` texels a unit, or as its outlines
 * when that is 0. */
export function monsterCard(body: SceneNode, density: number): boolean {
  const state = posed.get(body);
  if (!state) return false;
  if (density && state.signature === undefined) state.signature = state.skin.signature();
  state.picture = showMonsterCard(body, state.skin.node, state.signature ?? null, state.shown, density, state.prepareSkin);
  return state.picture;
}
/** Footfalls of a monster's gait so far: two a cycle of its walk or run (`footfall-dust.ts`). */
export function monsterSteps(body: SceneNode): number {
  const state = posed.get(body);
  return state ? Math.floor(state.stride / Math.max(1, state.gait.frames / 2)) : 0;
}
/**
 * Poses a slain monster `age` seconds after the kill. False when this body does not fall (a den, or
 * a guardian, which breaks apart instead) or has finished falling.
 */
export function poseFallenMonster(body: SceneNode, age: number, seconds = age, fps = unitAnimationFps): boolean {
  const state = posed.get(body);
  if (!state || state.rank === MonsterRank.Guardian || age >= fallSeconds) return false;
  const frame = unitAnimationFrame(seconds, state.id, fps);
  if (frame !== state.animationFrame) {
    state.animationFrame = frame;
    showPose(state, state.kind.fall, (age / fallSeconds) * state.kind.fall.frames, 1);
  }
  return true;
}
/** How far this monster's art rises above its feet, for bars and marks drawn over it. */
export function monsterTop(body: SceneNode): number {
  return tops.get(body) ?? 20;
}
