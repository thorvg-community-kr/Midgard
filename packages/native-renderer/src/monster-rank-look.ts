// How a monster's rank shows in the world: its size, a guardian's crown, recoil from blows and a rearing wind-up.
import { foeFallen, foeLift, foeSkillRules } from '../../engine/src/foe-skills';
import type { TownState } from '../../engine/src/town-state';
import { CombatCue, MonsterRank } from '../../engine/src/combat-events';
import { rankRules } from '../../engine/src/monster-ranks';
import { monsterSize } from '../../engine/src/monster-size';
import type { Hit, Monster } from '../../engine/src/person';
import type { Town } from '../../engine/src/town';
import { DungeonKind } from '../../engine/src/world-types';
import { lairKind } from '../../engine/src/town-monsters';
import { foeLook, type FoeLook } from '../../engine/src/campaign-steps';
import { SceneNode, type Matrix } from './paint';
import { cuesOf, unit } from './combat-paint';
import { monsterKind, monsterTop } from './monster-figures';
import { monsterParts } from './world-sprites';
import { hitReaction, recoilSeconds } from './hit-response';
import type { WorldRendererState } from './world-renderer-state';

/** Width and height scale of each rank. The rig draws a den as its own nest at full size, so only
 * this scales a swarmer. */
export function rankScale(rank: MonsterRank): readonly [number, number] {
  switch (rank) {
    case MonsterRank.Brute:
      return [1.24, 1.18];
    case MonsterRank.Stalker:
      return [0.84, 0.86];
    case MonsterRank.Guardian:
      return [1.55, 1.55];
    case MonsterRank.Swarmer:
      return [0.7, 0.7];
    default:
      return [1, 1];
  }
}
/** Unscaled height of the lair's art above its feet, from the rig that draws it. */
export function artHeight(lair: DungeonKind, body?: SceneNode, rank?: MonsterRank, look?: FoeLook): number {
  return body ? monsterTop(body) : monsterKind(lair, rank, look).top;
}
/** Drawn height above the feet, for bars and floating text. Pass the renderer to read the posed figure. */
export function monsterHeight(town: Town, beast: Monster, s?: WorldRendererState, scaleY = monsterScale(town, beast)[1]): number {
  const lair = lairKind(town.map(), beast),
    sprite = s?.beasts.get(beast.id),
    body = sprite ? monsterParts(sprite.paint)?.body : undefined;
  return artHeight(lair, body, beast.rank, body ? undefined : foeLook(town, beast)) * scaleY;
}
/** Width and height scale of this monster's drawing: its rank's, and among tree children its kind's size. */
export function monsterScale(town: Town, beast: Monster, size = monsterSize(town, beast)): readonly [number, number] {
  const scale = rankScale(beast.rank ?? MonsterRank.Grunt);
  return size === 1 ? scale : [scale[0] * size, scale[1] * size];
}

/**
 * How far a blow carries the whole figure along its facing, as a share of its reach: it draws back before the
 * contact, darts forward on it and settles. `blow` is the share of the pause since the last contact, or negative.
 */
export function lunge(blow: number): number {
  if (blow < 0) return 0;
  if (blow > 0.72) return -0.4 * Math.sin(((blow - 0.72) / 0.28) * (Math.PI / 2));
  if (blow < 0.07) return 1;
  return blow < 0.34 ? 1 - (blow - 0.07) / 0.27 : 0;
}

interface RankRig {
  rank: MonsterRank;
}
const rigs = new WeakMap<SceneNode, RankRig>();
const multiply = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[1] * b[3],
  a[0] * b[1] + a[1] * b[4],
  a[0] * b[2] + a[1] * b[5] + a[2],
  a[3] * b[0] + a[4] * b[3],
  a[3] * b[1] + a[4] * b[4],
  a[3] * b[2] + a[4] * b[5] + a[5],
  0,
  0,
  1,
];
export interface RankPose {
  sx: number;
  sy: number;
  /** Screen offset of the whole sprite (recoil). */
  dx: number;
  dy: number;
  /** Screen height of a leap above the ground, already in `dy`; the ground shadow stays below it. */
  air?: number;
}
const still: RankPose = { sx: 1, sy: 1, dx: 0, dy: 0 };

interface RecentHits {
  at: number;
  serial?: bigint;
  byCreature: Map<number, Hit>;
  legacy: Hit[];
}
const fresh = new WeakMap<Town, RecentHits>();
/** Index recent hits once for the whole horde. Old saves carry only the exact point of contact. */
function freshBlows(town: Town): RecentHits {
  const now = town.clock(), hits = town.hits(), serial = hits.at(-1)?.serial, last = fresh.get(town);
  if (last && last.at === now && last.serial === serial) return last;
  const current: RecentHits = { at: now, serial, byCreature: new Map(), legacy: [] };
  for (const h of hits) {
    if (h.onPerson || h.blocked || now < h.at || now - h.at >= recoilSeconds) continue;
    if (h.creature === undefined) current.legacy.push(h);
    else if (h.creature >= 0) current.byCreature.set(h.creature, h);
  }
  fresh.set(town, current);
  return current;
}
/** Recoil from the latest blow on this monster: a quick shove away from the attacker, then back. */
export function recoilOf(town: Town, beast: Monster) {
  const now = town.clock(), hits = freshBlows(town);
  const best = hits.byCreature.get(beast.id) ?? hits.legacy.find(hit =>
    Math.hypot(hit.to.x - beast.position.x, hit.to.y - beast.position.y) < 0.01);
  return hitReaction(now, best);
}
/** Seconds of the current wind-up and how far it has gone (0..1), or null. */
export function windupOf(town: Town, beast: Monster): number | null {
  const now = town.clock();
  if (!(beast.windupUntil > now)) return null;
  let total = rankRules.slamWindup, roaring = false;
  for (const event of cuesOf(town))
    if (event.cue === CombatCue.Telegraph && event.creature === beast.id) {
      // A giant holds its roar at full height after its cry (`giant-cry.ts`).
      if (event.text === 'cry:boss' || event.text === 'cry') roaring = true;
      else if (event.duration > 0) (total = event.duration), (roaring = false);
    }
  return roaring ? 1 : unit(1 - (beast.windupUntil - now) / total);
}

/** Poses rank, recoil and wind-up over whatever the body already holds; returns the sprite's own scale (rank and size) and shift. */
export function poseRank(town: Town, beast: Monster, root: SceneNode, body: SceneNode | undefined, reducedMotion = false,
  scale?: readonly [number, number], acting = false): RankPose {
  // A den is a still nest: no size, crown, recoil or rearing of ours.
  if ((beast.animal !== null && beast.animal !== undefined) || beast.rank === MonsterRank.Den) return still;
  const rank = beast.rank ?? MonsterRank.Grunt,
    [sx, sy] = scale ?? monsterScale(town, beast);
  let rig = rigs.get(root);
  if (!rig || rig.rank !== rank) {
    rig = { rank };
    rigs.set(root, rig);
  }
  const recoil = reducedMotion ? hitReaction(town.clock()) : recoilOf(town, beast),
    rear = acting ? null : windupOf(town, beast);
  if (body) {
    body.shaded(root.shade ? undefined : recoil.tint);
    let pose: Matrix = [1 + recoil.squash * 0.1, 0, 0, 0, 1 - recoil.squash * 0.1, 0, 0, 0, 1];
    if (rear !== null) {
      // Rises to its full height and holds there, trembling, until the blow falls.
      const p = Math.sin((Math.PI / 2) * Math.min(1, rear * 1.8)),
        tremble = rear > 0.7 ? Math.sin(town.clock() * 70) * 0.025 * (rear - 0.7) * 3 : 0;
      pose = multiply(pose, [1 - 0.05 * p, 0.22 * p + tremble, 0, 0, 1 + 0.24 * p, 0, 0, 0, 1]);
    }
    if (rear !== null || recoil.squash > 0) body.transform(multiply(body.matrix, pose));
  }
  // A skeleton lies in its bones until it stands again; a leaping raider is drawn up in the air (`foe-skills.ts`).
  const fallen = foeFallen(town as unknown as TownState, beast), lift = reducedMotion ? 0 : foeLift(town as unknown as TownState, beast);
  const air = lift * foeSkillRules.leap * monsterHeight(town, beast);
  return { sx: sx * (1 + 0.35 * fallen), sy: sy * (1 - 0.8 * fallen), dx: recoil.dx, dy: recoil.dy - air, air };
}
