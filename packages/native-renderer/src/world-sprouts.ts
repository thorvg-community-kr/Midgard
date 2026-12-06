// The tree children in the world: one pooled figure each, dressed from its own seed and its equipment, posed from
// skeletal keys by what the engine says it does (timed to the engine's contact moments), hidden and unposed
// off screen, and a little puff where one was struck down.
import { pulsePhase } from './unit-pulse';
import { hideSproutShadow, keepSproutShadow, placeSproutShadow } from './sprout-ground-shadow';
import { Product } from '../../engine/src/building-catalog';
import { CombatCue, type CombatEvent } from '../../engine/src/combat-events';
import { Activity, TreeWorkKind, type Hit, type Person, type TreeWorkEvent } from '../../engine/src/person';
import { hitReaction, struckShade } from './hit-response';
import { point, project, tileHalfWidth, tileHalfHeight, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import { combatItem, equippedItem, isShield, workItem, type ItemSpec } from '../../engine/src/equipment';
import type { Town } from '../../engine/src/town';
import { unitTypeOf, type UnitType } from '../../engine/src/unit-types';
import { varietyBySeed } from '../../engine/src/kind-varieties';
import { experiment } from '../../engine/src/experiments';
import { castOf, kindSkillRules, type KindCast, type KindSkillId } from '../../engine/src/kind-skills';
import { skillCues } from './sprout-modular-motion';
import type { CombatTown } from '../../engine/src/town-monsters';
import { callRules, recentMerges, sproutTier, type Merge } from '../../engine/src/sprout-merge';
import { callOf, type MergeCall } from '../../engine/src/merge-calls';
import { burstAt } from './particles/particle-emitters';
import { treePosition } from '../../engine/src/world-map';
import { activeWorkStroke, workStrokePhase } from '../../engine/src/work-stroke';
import { sitsIdle } from '../../engine/src/unit-leisure';
import { runHurry } from '../../engine/src/sprout-run';
import type { Rect } from '../../native-ui/src/types';
import { valhallaRise } from './valhalla-rise';
import { swingPhase, swingShown, swingTarget, targetPoint } from './swing-shown';
import type { SceneNode } from './paint';
import { beginRigPictures } from './sprout-rig-pictures';
import { footfall, smallCloud } from './footfall-dust';
import { registerPick, type PickSource } from './world-pick-registry';
import { registerDepth, cullAround, standingRow, reachesView, type Reach } from './world-depth';
import type { WorldRendererState } from './world-renderer-state';
import { newFacing, walkerFacing, wayAlong, type Facing } from './figure-facing';
import { followerHurry } from '../../engine/src/odin-band-state';
/** When a walk turns into a run and back: its speed against its walking pace on the ground, and the smoothing. */
const paceRules = { run: 1.3, walk: 1.12, smooth: 0.15 };
import {
  sproutChoices,
  crowdSize,
  sproutViewCutHeld,
  sproutHeight,
  sproutItem,
  sproutLookKey,
  sproutMake,
  sproutUse,
  type SproutDetail,
  type SproutLook,
  type SproutMake,
  type SproutUse,
} from './sprout-appearance';
import {
  changeBlend, copyPose, cuePhase, cueTo, hopSeconds, isSproutTravel, mixPose, momentBlend, momentSeconds, newPose,
  sampleClip, sampleTravel, sproutFrameRate, sproutTravelFrames, type SproutPose,
} from './sprout-skeleton';
import { ModularSproutFigure } from './sprout-modular-figure';
import { contactSample, smallUnitFps, unitAnimationFps, unitAnimationFrame } from './unit-animation';

/** How far a tree child's drawing can reach round its foot: a weapon raised overhead, the hop, a spear held out. */
const sproutReach: Reach = { half: 18, above: sproutHeight * 2 + 4, below: 6 };
const sproutPickBox = {
  x: -sproutReach.half, y: -sproutReach.above, w: 2 * sproutReach.half, h: sproutReach.above + sproutReach.below,
};
/** The making, from the instant the tree gives way: the little people come down to the ground, stand up, and hop. */
export const makingTiming = { down: 0.42, stand: 0.2, hop: hopSeconds };
export interface SproutSprite {
  figure: ModularSproutFigure;
  paint: SceneNode;
  row: number;
  seen: boolean;
  look: string;
  wears: SproutLook;
  calling: Person['calling'];
  /** The items in the head, body and offhand slots when the look was read. */
  worn: (string | undefined)[];
  at: Point;
  facing: Facing;
  /** The playhead of the two authored steps, as a share of the full cycle. */
  stride: number;
  /** Footfalls so far: one at the start of each of the cycle's two steps (`footfall-dust.ts`). */
  steps: number;
  /** Its speed of late (projected world pixels a second, smoothed), when it was last measured, and whether it runs. */
  pace: number;
  paceAt: number;
  running: boolean;
  /** Its knock-back from the last blow on it (`hitReaction`), in screen pixels. */
  kickX?: number;
  kickY?: number;
  pose: SproutPose;
  /** The clip it was in, and the pose it left, for an easing into the next. */
  clip: string;
  from: SproutPose;
  changedAt: number;
  depthKey: string;
  pick: PickSource;
  shown: boolean;
  animationFrame?: number;
  animationFps?: number;
  reducedMotion?: boolean;
  presentedAt?: number;
  sampledAt?: number;
  hand?: string;
  /** Time shown in the birth animation, or Infinity once the figure stands on its foot. */
  wakeAge: number;
  easeSpan: number;
  resting: string;
  /** The crowd's drawing of its idle when its standing picture was kept (`idleBeat`). */
  restingBeat?: number;
  wakeAt: number;
  wakeFrom: Point;
  /** The blow whose stroke holds its facing. */
  swing: number;
}
interface SproutState {
  town: Town;
  pool: Map<string, ModularSproutFigure[]>;
}
const states = new WeakMap<WorldRendererState, SproutState>();
/** The cut the view's figures were last drawn at, held across the line between two cuts while a zoom rests near it. */
const viewCuts = new WeakMap<WorldRendererState, SproutDetail>();
function heldCut(s: WorldRendererState): SproutDetail {
  const cut = sproutViewCutHeld(s.view.zoom, s.sprouts.size, viewCuts.get(s) ?? null);
  viewCuts.set(s, cut);
  return cut;
}
function stateOf(s: WorldRendererState, town: Town): SproutState {
  let state = states.get(s);
  if (!state || state.town !== town) {
    state = { town, pool: new Map() };
    states.set(s, state);
  }
  return state;
}
const makeOf = (item: ItemSpec): SproutMake => sproutMake(item.tier || 1);
const worn = (person: Person, slot: 'head' | 'body' | 'offhand' | 'weapon' | 'tool1'): string | undefined =>
  person.inventory[person.equipment[slot] - 1]?.item;
/** A choice of `count` made once for a person from the world's seed: nothing is saved. */
const chosen = (seed: number, person: Person, salt: number, count: number): number =>
  Math.min(count - 1, Math.floor(hash01(seed, person.id, 0x5eed, salt) * count));
/**
 * The id and world seed select a person. Its kind dyes the cloth (`kindColours`), and its own equipment supplies the gear.
 */
export function sproutLook(person: Person, seed: number): SproutLook {
  const head = equippedItem(person, 'head'),
    body = equippedItem(person, 'body'),
    offhand = equippedItem(person, 'offhand');
  return {
    person: chosen(seed, person, 3, sproutChoices.people),
    type: unitTypeOf(person),
    variety: varietyBySeed(seed, person),
    // Iron and better is the domed helmet; anything softer the cap.
    head: head
      ? {
          part: head.material === 'iron' || head.material === 'embersteel' ? 'helmet' : 'cap',
          make: makeOf(head),
        }
      : null,
    // A robe is cloth: only armour shows over the garment.
    mail: body && body.id !== 'robe' ? makeOf(body) : null,
    shield: isShield(offhand) ? makeOf(offhand!) : null,
    tier: sproutTier(person),
  };
}
/** How a merged unit's tier reads (`sprout-merge.ts`): its figure a little larger, in its kind's colours. */
export const tierLook = { scale: [1, 1, 1.25, 1.5] };
/** The merge that raised this unit within the last moment, if any. */
function mergeOf(town: Town, id: number): Merge | undefined {
  for (const m of recentMerges(town)) if (m.keeper === id) return m;
  return undefined;
}
/** The three drawn into a merge run to the one that rises: how long they are seen going. */
const mergeRun = 0.32;
/** The calls whose rise out of the ring has been sent to the particles. */
const risenCalls = new WeakSet<MergeCall>();
/** Whose standing up out of its tree has had its dust and leaves, by the making it belongs to. */
const stood = new WeakMap<object, number>();
/** Whether it walks with gathered goods on its back. */
export const sproutLoaded = (person: Person): boolean =>
  person.carrying > 0 && person.activity !== Activity.Collecting;
/**
 * What is in its hand now, as an item of the engine: the tool of the work it does, the weapon it fights with, else
 * what the engine says is in its hand (`heldInHand`: the weapon, else the tool). Bare hands hold nothing.
 */
export function sproutHand(
  person: Person,
  work: 'woodcutting' | 'mining' | 'construction' | null,
  fighting: boolean,
): ItemSpec | null {
  const held = work
    ? workItem(person, work)
    : fighting
      ? combatItem(person)
      : (equippedItem(person, 'weapon') ?? equippedItem(person, 'tool1'));
  return held?.visual ? held : null;
}
function wakeFor(town: Town, at: Point): TreeWorkEvent | undefined {
  const events = town.treeEvents(),
    now = town.clock(),
    span = makingTiming.down + makingTiming.stand;
  let best: TreeWorkEvent | undefined,
    least = 5;
  for (let i = events.length - 1; i >= 0; --i) {
    const event = events[i];
    if (now - event.at > span) break;
    if (event.kind !== TreeWorkKind.Wake || now < event.at) continue;
    const width = town.map().width(),
      gap = Math.hypot((event.cell % width) + 0.5 - at.x, Math.floor(event.cell / width) + 0.5 - at.y);
    if (gap < least) {
      least = gap;
      best = event;
    }
  }
  return best;
}

/** The clip for a use at work or in a fight. */
const clipOf: Record<SproutUse, string> = {
  axe: 'axe',
  pick: 'pick',
  hammer: 'hammer',
  club: 'maul',
  cut: 'cut',
  thrust: 'thrust',
  shoot: 'bow',
  cast: 'cast',
  dig: 'dig',
  maul: 'maul',
};
/** The clip each skill of a merged unit plays (`kind-skills.ts`, authored in `sprout-modular-motion.ts`). */
const skillClip: Record<KindSkillId, string> = {
  timber: 'axe', builder: 'hammer', charge: 'lance', glide: 'thrust', riposte: 'parry', leap: 'leap', slam: 'slam',
  lift: 'uppercut', pin: 'bow-kneel', storm: 'bow-sky', runner: 'hurl', hammer: 'call-down',
  orb: 'hurl', fan: 'hurl', fireball: 'hurl', missiles: 'hurl', ward: 'hurl', opener: 'leap',
};
/** A skill's clip phase now, its contact key on the cast's contact; a glide holds its thrust through the glide. */
function skillPhase(cast: KindCast, clip: string, now: number): number {
  const cue = skillCues[clip] ?? cuePhase(clip), span = cast.end - cast.start || 1,
    share = Math.max(0, Math.min(1, (now - cast.start) / span)),
    contact = (cast.contact - cast.start) / span;
  if (cast.skill === 'glide') {
    const from = (cast.contact - kindSkillRules.glide.go - cast.start) / span;
    if (share < from) return (share / from) * cue;
    if (share < contact) return cue;
  }
  if (contact <= 0) return cue + share * (1 - cue);
  return share < contact ? (share / contact) * cue : cue + ((share - contact) / (1 - contact || 1)) * (1 - cue);
}
/** The share of the hand-over at which the item is in the child's hand (Codex's `offer-share` key). */
const takeShare = 0.4;
/** Seconds of the easing from one clip into the next. */
const ease = 0.14;
const sitEase = { down: 0.32, up: 0.22 };
const nextPose = newPose(),
  moment = newPose();
/**
 * A breath's share `phase` of a cycle `seconds` long, on the drawings of the review cadence (`sproutFrameRate`): a
 * figure at rest is drawn anew 24 times a second, not on every frame.
 */
function onCadence(phase: number, seconds: number): number {
  const drawings = Math.max(1, Math.round(seconds * sproutFrameRate));
  return Math.floor(phase * drawings) / drawings;
}

/**
 * Standing at ease: each child plays the long idle cycle (`sprout-modular-motion.ts`) at its own length and from its
 * own start, both from its seed, and in some cycles its kind's gesture or a look back over its shoulder, so a crowd is
 * never in step. A crowd draws only the gestures and looks, on `crowdDrawings` a cycle shared by every child of a look
 * (about seven a second), and a coarse cut on twos.
 */
const idleRules = { cycle: 9.5, spread: 3.5, gesture: 0.42, lookBack: 0.22, back: [0.33, 0.46], crowdDrawings: 72, coarseRate: 12 };
const idleGesture: Record<UnitType, string> = {
  worker: 'idle-stretch', warrior: 'idle-shield', archer: 'idle-bow', mage: 'idle-staff',
};
/** Where a standing child is in its idle cycle: kept in one object, since every standing child asks each frame. */
const idleBeat = { length: 0, phase: 0, gesture: false, back: false, crowd: 0 };
function beatOf(seed: number, id: number, seconds: number, reduced: boolean): typeof idleBeat {
  const beat = idleBeat,
    length = idleRules.cycle + idleRules.spread * hash01(seed, id, 0x1d1e),
    cycle = seconds / length + hash01(seed, id, 0x1d1f),
    n = Math.floor(cycle),
    pick = reduced ? 1 : hash01(seed, id, n, 0x9e57);
  beat.length = length;
  beat.phase = cycle - n;
  beat.gesture = pick < idleRules.gesture;
  beat.back = !beat.gesture && pick < idleRules.gesture + idleRules.lookBack &&
    beat.phase >= idleRules.back[0] && beat.phase < idleRules.back[1];
  // A gesture's drawing in a crowd, -1 a look back, 0 the standing picture.
  beat.crowd = beat.back ? -1 : beat.gesture && beat.phase > 0.5 && beat.phase < 0.875
    ? 1 + Math.floor(beat.phase * idleRules.crowdDrawings) : 0;
  return beat;
}

/** Starts the frame: every sprite is unseen until its person is met again. */
export function beginSprouts(s: WorldRendererState): void {
  beginRigPictures();
  for (const sprite of s.sprouts.values()) sprite.seen = false;
}
/** Keep the foot on its interpolated world position between drawings. */
function placeSprout(sprite: SproutSprite, screen: Point, facing: number, s?: WorldRendererState): void {
  let { x, y } = screen, size = 1, arc = 0;
  if (Number.isFinite(sprite.wakeAge)) {
    const down = Math.min(1, sprite.wakeAge / makingTiming.down),
      eased = 1 - (1 - down) * (1 - down);
    x = sprite.wakeFrom.x + (x - sprite.wakeFrom.x) * eased;
    y = sprite.wakeFrom.y + (y - sprite.wakeFrom.y) * eased;
    arc = Math.sin(down * Math.PI) * 5;
    size = 0.45 + 0.55 * eased;
  }
  const ground = y + (sprite.kickY ?? 0);
  y += sprite.figure.rise - arc;
  y += sprite.kickY ?? 0;
  x += sprite.kickX ?? 0;
  size *= tierLook.scale[sprite.wears.tier ?? 1] ?? 1;
  // Its shadow stays where its feet would stand: the lift of the making and of a hop or a leap is the body's alone.
  if (s) placeSproutShadow(s, sprite, x, ground, size, arc + sprite.figure.air * size);
  const m = sprite.paint.matrix;
  if (m[0] !== Math.fround(facing * size) || m[2] !== Math.fround(x) || m[5] !== Math.fround(y))
    sprite.paint.transform([facing * size, 0, x, 0, size, y, 0, 0, 1]);
}
/** Poses and places one tree child. `strike` is its last blow, `view` the world rectangle on screen. */
export function moveSprout(
  s: WorldRendererState,
  town: Town,
  person: Person,
  seconds: number,
  view: Rect,
  rows: number,
  strike: Hit | undefined,
  wound?: Hit,
): void {
  // One at the end of its strength is gone: nothing lies on the field.
  if (person.health <= 0 || person.downedAt >= 0) return;
  const state = stateOf(s, town);
  let sprite = s.sprouts.get(person.id);
  const head = worn(person, 'head'),
    body = worn(person, 'body'),
    offhand = worn(person, 'offhand'),
    // With merged gear (`kindUpgrades`) the second tier wears the cape too.
    cape = !!person.unitStats?.trained || (experiment('kindUpgrades') && sproutTier(person) >= 2),
    same = sprite && sprite.calling === person.calling && (sprite.wears.tier ?? 1) === sproutTier(person) &&
      sprite.worn[0] === head && sprite.worn[1] === body && sprite.worn[2] === offhand,
    look = same ? sprite!.wears : sproutLook(person, town.map().seed()),
    lookKey = same ? sprite!.look : sproutLookKey(look),
    detail: SproutDetail = heldCut(s),
    now = town.clock(),
    foot = person.position;
  if (sprite && sprite.look !== lookKey) {
    release(s, state, person.id, sprite);
    sprite = undefined;
  }
  if (!sprite) {
    const figure = state.pool.get(lookKey)?.pop() ?? new ModularSproutFigure(look, detail, cape),
      wake = wakeFor(town, foot),
      width = town.map().width(),
      from = wake
        ? treePosition(town.map(), wake.cell % width, Math.floor(wake.cell / width), wake.index)
        : foot;
    sprite = {
      figure,
      paint: figure.root,
      row: -1,
      seen: true,
      look: lookKey,
      wears: look,
      calling: person.calling,
      worn: [head, body, offhand],
      at: { x: NaN, y: NaN },
      facing: newFacing(hash01(town.map().seed(), person.id, 0xface) < 0.5 ? -1 : 1),
      stride: hash01(town.map().seed(), person.id, 0x57e9),
      steps: 0,
      pace: 0,
      paceAt: NaN,
      running: false,
      pose: newPose(),
      clip: '',
      from: newPose(),
      changedAt: -Infinity,
      depthKey: `sprout:${person.id}`,
      // One node to ask for its drawn bounds: the whole figure.
      pick: {
        ref: { kind: 'person', id: person.id },
        body: [figure.root],
        bodyBox: sproutPickBox,
        foot: { ...foot },
        ellipse: { rx: 3.4, ry: 1.5 },
        stand: { above: sproutHeight + 2, below: 1.5, half: 4.5 },
      },
      shown: false,
      easeSpan: ease,
      resting: '',
      wakeAge: Infinity,
      wakeAt: wake ? wake.at : -Infinity,
      wakeFrom: project(from.x, from.y),
      swing: -1,
    };
    // A figure from the pool still lies where it last stood: unseen until this one is met on screen.
    sprite.paint.opacity(0);
    registerPick(sprite.paint, sprite.pick);
    s.sprouts.set(person.id, sprite);
  }
  sprite.seen = true;
  keepSproutShadow(s, sprite);
  // Raised by a merge this moment: it stands up and hops where it stands, gold leaves rising about it.
  const merged = mergeOf(town, person.id);
  if (merged && sprite.wakeAt < merged.at - makingTiming.down - makingTiming.stand) {
    sprite.wakeAt = merged.at + mergeRun - makingTiming.down - makingTiming.stand;
    sprite.wakeFrom = project(foot.x, foot.y);
    if (!s.reducedMotion) {
      const seed = (person.id * 2654435761) >>> 0;
      burstAt(s, town, 'level-leaf', { foot, seed, at: merged.at + mergeRun, lift: 4 });
      // A small cloud of the ground's dust as it stands up, a puff more and a little larger at the third tier; no ring.
      const tier = sproutTier(person);
      smallCloud(s, town, foot, seed ^ 0x6e72, merged.at + mergeRun, tier >= 3 ? 4 : 3, tier >= 3 ? 1.25 : 1.1);
    }
  }
  // Called to merge and standing in its ring (`sprout-merge.ts`): gilt and limewash rise out of the ring.
  const called = callOf(town, person.id);
  if (called && called.keeper === person.id && called.ringAt >= 0 && !risenCalls.has(called)) {
    risenCalls.add(called);
    if (!s.reducedMotion)
      burstAt(s, town, 'merge-rise', { foot: called.spot, seed: (person.id * 40503) >>> 0, at: called.ringAt + callRules.rise, lift: 2 });
  }
  if (!same) {
    sprite.calling = person.calling;
    sprite.worn[0] = head;
    sprite.worn[1] = body;
    sprite.worn[2] = offhand;
  }
  // Off the screen or inside a building: it keeps no row, no depth and no pose; all are set again as it enters.
  if (
    !s.sceneView &&
    (!reachesView(s, view, foot, sproutReach) || person.inside || s.currentVisibility.sample(foot) < 119)
  ) {
    if (sprite.shown) {
      sprite.paint.opacity(0);
      sprite.shown = false;
    }
    hideSproutShadow(s, sprite);
    sprite.resting = '';
    sprite.sampledAt = undefined;
    sprite.at.x = sprite.pick.foot.x = foot.x;
    sprite.at.y = sprite.pick.foot.y = foot.y;
    return;
  }
  // Struck, it flashes pale whole and is knocked back, on the frame of the hit whatever its drawing's cadence.
  const recoil = hitReaction(now, wound);
  if (recoil.tint) struckShade.set(sprite.paint, recoil.tint);
  else struckShade.delete(sprite.paint);
  const kicked = recoil.dx !== (sprite.kickX ?? 0) || recoil.dy !== (sprite.kickY ?? 0);
  sprite.kickX = recoil.dx;
  sprite.kickY = recoil.dy;
  // The art is 177 units tall. Keep the original curves when the screen would magnify its texels.
  const scale = tierLook.scale[sprite.wears.tier ?? 1] ?? 1;
  const pixels = s.view.zoom * s.pixelRatio * scale;
  sprite.figure.root.showPictures(!s.sceneView && detail !== 'crowd' && s.sprouts.size > crowdSize &&
    pixels * sproutHeight <= 150, pixels <= 6 ? 6 : pixels <= 12 ? 12 : 0);
  const shareCycle = sprite.figure.root.canShareCycle;
  const entering = !sprite.shown || sprite.row < 0,
    fps = s.editorView ? unitAnimationFps : smallUnitFps(s.view.zoom),
    distant = fps < unitAnimationFps,
    frame = unitAnimationFrame(seconds, person.id, fps),
    viewChanged = entering || sprite.animationFps !== fps || sprite.reducedMotion !== s.reducedMotion,
    due = viewChanged || frame !== sprite.animationFrame,
    frozen = seconds === sprite.presentedAt,
    moved = foot.x !== sprite.at.x || foot.y !== sprite.at.y;
  sprite.presentedAt = seconds;
  if (!due && !frozen && !moved && !kicked) return;
  const loaded = sproutLoaded(person);
  let changed = viewChanged;
  if (due || frozen) {
    const hand = worn(person, 'weapon') ?? worn(person, 'tool1'),
      detailChanged = sprite.figure.detail(detail),
      capeChanged = sprite.figure.showCape(cape),
      loadChanged = sprite.figure.carry(loaded, person.carriedProduct === Product.Wood);
    changed ||= detailChanged || capeChanged || loadChanged || sprite.hand !== hand;
    sprite.hand = hand;
  }
  const draw = due || changed;
  if (!draw && !moved && !kicked) return;
  const step = moved && !entering ? Math.hypot(foot.x - sprite.at.x, foot.y - sprite.at.y) : 0,
    went = step > 0 ? point(foot.x - sprite.at.x, foot.y - sprite.at.y) : null,
    screen = project(foot.x, foot.y);
  if (moved || sprite.row < 0 || !sprite.shown) {
    const row = standingRow(town, foot, rows);
    if (row !== sprite.row) {
      if (sprite.row >= 0) s.rows[sprite.row].remove(sprite.paint);
      s.rows[row].add(sprite.paint);
      sprite.row = row;
    }
    registerDepth(sprite.paint, foot, sprite.depthKey);
    cullAround(sprite.paint, foot, sproutReach);
    sprite.at.x = sprite.pick.foot.x = foot.x;
    sprite.at.y = sprite.pick.foot.y = foot.y;
  }
  const dx = went && !entering && step < 1.2 ? (went.x - went.y) * tileHalfWidth : 0;
  const dy = went && !entering && step < 1.2 ? (went.x + went.y) * tileHalfHeight : 0;
  const travel = Math.hypot(dx, dy);
  if (!sprite.shown) {
    sprite.paint.opacity(255);
    sprite.shown = true;
  }
  // Compare the displayed movement to this child's own ordinary pace.
  const since = seconds - sprite.paceAt;
  const elapsed = since > 0 && since < 0.5 ? since : 0;
  if (entering || step >= 1.2 || (!elapsed && since !== 0)) sprite.pace = 0;
  else if (elapsed > 0) sprite.pace += (travel / elapsed - sprite.pace) * Math.min(1, elapsed / paceRules.smooth);
  sprite.paceAt = seconds;
  const hurried = runHurry(town, person),
    walkPace = travel || sprite.running
      ? town.walkingSpeed(person) / followerHurry(town.band, person) / hurried * tileHalfWidth * Math.SQRT2
      : Infinity;
  // Running at a foe or back from a fight (`sprout-run.ts`) is a run whichever way it goes on the screen.
  if (hurried > 1 && travel) sprite.running = true;
  else if (!sprite.running && sprite.pace > walkPace * paceRules.run) sprite.running = true;
  else if (sprite.running && sprite.pace < walkPace * paceRules.walk) sprite.running = false;
  // A blow or a tool stroke owns this pose through its recovery keys; a blow plays from its start to its end where the
  // child stands (`swing.ts`), and between blows it stands on guard.
  const action = swingShown(person, now),
    // A ring can start a blow on its last navigation tick. The interpolated root
    // still owes that step; finish it facing forward, then turn on the wind-up.
    arriving = action && now - action.start < .035 && (travel > .0001 || (now <= action.start + 1e-6 && person.moving())),
    swing = arriving ? null : action,
    work = activeWorkStroke(person, now),
    resting = !work && !swing && !person.moving() && !person.ordered,
    // It sits round a fire it mends at, or on the ground at its leisure (`unit-leisure.ts`), facing what it looks at.
    fire = resting ? town.building(person.campfireRest)?.center ?? sitsIdle(town, person) : null,
    walking = !work && !fire && !swing && (travel > .0001 || (since === 0 && person.moving() && isSproutTravel(sprite.clip))),
    guarding = !arriving && !work && !swing && person.activity === Activity.Fighting && !walking,
    fighting = !!swing || guarding,
    still = !walking && !person.inside,
    kneeling =
      still &&
      (person.activity === Activity.Collecting ||
        person.activity === Activity.Tending ||
        person.activity === Activity.GatheringEggs ||
        person.activity === Activity.Milking);
  // The ending's cheer: every child standing hops on a beat of its own with what it holds raised, now and then a few
  // gilt leaves from its feet. -1 while it is not hopping.
  const cheerHop = s.cheer >= 0 && town.peace && !s.reducedMotion && !walking && !swing && !work && !person.inside
    ? cheerPhase(s.cheer, town.map().seed(), person.id)
    : !s.reducedMotion && !swing && !work && !person.inside ? pulsePhase(s, person.id, now) : -1;
  const sinceWake = now - sprite.wakeAt,
    risen = makingTiming.down + makingTiming.stand,
    waking = !s.sceneView && sinceWake < risen + makingTiming.hop,
    travelClip = loaded ? 'carry' : sprite.running ? 'run' : 'walk';
  // A newborn standing up where it came out to: a small cloud of the ground's dust at its feet and gilt leaves rising
  // from them (the user, 2026-12-04: "just make it a dust cloud" and the gold leaves at every birth).
  if (waking && !merged && sinceWake >= makingTiming.down && stood.get(sprite) !== sprite.wakeAt) {
    stood.set(sprite, sprite.wakeAt);
    const seed = (person.id * 2654435761) >>> 0,
      at = sprite.wakeAt + makingTiming.down;
    if (smallCloud(s, town, foot, seed ^ 0xb1d7, at, 3, 0.9))
      burstAt(s, town, 'birth-leaf', { foot, lift: 3, seed: seed ^ 0x1eaf, at: at + makingTiming.stand * 0.3 });
  }
  if (walking && !waking) {
    if (Math.abs(dx) > Math.max(.0001, Math.min(.04, since || 0) * .55)) sprite.facing.side = dx < 0 ? -1 : 1;
    const rate = Math.min(1, sprite.pace / Math.max(1, walkPace)),
      half = Math.floor(sprite.stride * 2);
    sprite.stride = (sprite.stride + elapsed * rate * sproutFrameRate / sproutTravelFrames[travelClip]) % 1;
    if (Math.floor(sprite.stride * 2) !== half) sprite.steps++;
  }
  if (!draw) {
    placeSprout(sprite, screen, walking && !waking ? sprite.facing.side : Math.sign(sprite.paint.matrix[0]), s);
    return;
  }
  sprite.animationFrame = frame;
  sprite.animationFps = fps;
  sprite.reducedMotion = s.reducedMotion;
  const previousSample = sprite.sampledAt;
  sprite.sampledAt = now;
  sprite.wakeAge = waking ? sinceWake : Infinity;
  const beat = beatOf(town.map().seed(), person.id, seconds, s.reducedMotion);
  if (!changed && sprite.resting && sprite.restingBeat === beat.crowd && !moved && resting && !fire && !kneeling && !fighting &&
      (!strike || now - strike.at >= .25) && (!wound || now - wound.at >= momentSeconds.struck) &&
      (person.gearedAt < 0 || now - person.gearedAt >= momentSeconds.take) && !waking && cheerHop < 0) return;
  let aim: Point | null = work?.aim ?? fire ?? null;
  if (!work && (fighting || (strike && now - strike.at < 0.25))) {
    const foe = person.foe >= 0 ? town.creatureTarget(person.foe) : null;
    aim = (swing ? targetPoint(swingTarget(town, swing)) : null) ?? (foe ? foe.position : strike ? strike.to : null);
  }
  // A merged unit's skill (`kind-skills.ts`) faces where it goes or what it sends at.
  const cast = swing?.skill ? castOf(town as unknown as CombatTown, person) : undefined;
  if (cast) aim = cast.to;
  const held = work ? work.tool : sproutHand(person, null, fighting || (!!aim && !fire)),
    make = held ? makeOf(held) : 'wood',
    item = sproutItem(held?.visual, make),
    use = sproutUse(item),
    shield = !!look.shield;
  const seed = hash01(town.map().seed(), person.id, 0x71de);
  let clip = 'idle',
    stroke = false,
    empty = false,
    lookingBack = false;
  const pose = nextPose;
  let strokeId = -Infinity,
    untilContact = Infinity;
  const taken =
    person.gearedAt < 0
      ? Infinity
      : now - Math.max(person.gearedAt, sprite.wakeAt + risen + makingTiming.hop);
  // These poses hold one drawing until the unit starts a new action, gesture or transition.
  const aimX = aim ? project(aim.x, aim.y).x - screen.x : 0,
    waitingWay = !work && !walking && !swing && person.moving() ? wayAlong(foot, person.path) : null;
  const quiet = cheerHop < 0 && !waking && !walking && !work && !swing && !kneeling && taken >= momentSeconds.take &&
    (!wound || now - wound.at >= momentSeconds.struck) && (!strike || now - strike.at >= .25),
    crowdIdle = quiet && !fire && !guarding && detail === 'crowd',
    rest = crowdIdle ? `idle/${beat.crowd}`
      : quiet && guarding ? 'guard' : quiet && fire && (detail === 'crowd' || s.reducedMotion) ? 'sit' : '';
  if (!changed && rest && rest === sprite.resting) {
    const side = walkerFacing(sprite.facing, waitingWay, aimX, false);
    placeSprout(sprite, screen, crowdIdle && beat.back && !aim && !waitingWay ? -side : side, s);
    return;
  }
  if (waking) {
    const up = Math.min(1, Math.max(0, (sinceWake - makingTiming.down) / makingTiming.stand));
    sprite.figure.tuck(1 - up);
    clip = 'hop';
    sampleClip(pose, 'hop', Math.max(0, sinceWake - risen) / makingTiming.hop, false);
  } else if (cheerHop >= 0) {
    sprite.figure.tuck(0);
    clip = 'hop';
    sampleClip(pose, 'hop', Math.min(1, cheerHop), false);
    const jump = Math.floor(s.cheer / cheerRules.period + hash01(town.map().seed(), person.id, 0xc4ee));
    if (s.cheer >= 0 && cheerHop < 0.5 && cheered.get(sprite) !== jump && hash01(town.map().seed(), person.id, jump, 0x1eaf) < cheerRules.leaves) {
      cheered.set(sprite, jump);
      burstAt(s, town, 'birth-leaf', { foot, lift: 3, seed: (person.id * 2654435761 + jump) >>> 0, at: now });
    }
  } else {
    sprite.figure.tuck(0);
    if (walking) {
      clip = travelClip;
      // Sample the same authored travel drawing on either side of a cache miss.
      const frames = sproutTravelFrames[travelClip],
        drawn = distant || shareCycle || (s.sprouts.size > 120 && detail !== 'crowd' && detail !== 'coarse')
          ? Math.floor(sprite.stride * frames + 1e-6) / frames
          : sprite.stride;
      sampleTravel(pose, travelClip, drawn);
    } else if (fighting) {
      // The swing's authored keys, its contact key on the engine's contact; on guard, the first key of the blow held.
      const sample = swing ? contactSample(now, previousSample, swing.contact) : now,
        { phase, contact } = swing ? swingPhase(swing, sample, strike) : { phase: 0, contact: 0.5 };
      // A leaping strike (`leap-opener.ts`) leaps with a blade or a haft and slams down with a maul.
      clip = cast ? (cast.skill === 'opener' && held?.visual === 'mace' ? 'slam' : skillClip[cast.skill]) : shield && !item ? 'brace' : use ? clipOf[use] : 'cut';
      sampleClip(pose, clip, cast ? skillPhase(cast, clip, sample) : cueTo(clip, phase, contact));
      untilContact = swing ? Math.max(0, swing.contact - now) : Infinity;
      // A stroke keeps the side it began on: a foe that steps across mid-swing turns it on the next one.
      if (swing) strokeId = swing.start;
    } else if (work) {
      const { phase, contact } = workStrokePhase(work, contactSample(now, previousSample, work.contact));
      const fallback = work.activity === Activity.Mining ? 'pick' : work.activity === Activity.Felling ? 'axe' : 'kneel';
      clip = use ? clipOf[use] : fallback;
      strokeId = work.start;
      untilContact = Math.max(0, work.contact - now);
      sampleClip(pose, clip, cueTo(clip, phase, contact));
    } else if (fire) {
      clip = 'sit';
      const breath = onCadence((seconds / 2.8 + seed) % 1, 2.8);
      sampleClip(pose, 'sit', detail === 'crowd' || s.reducedMotion ? 0 : breath);
    } else if (kneeling) {
      // Low on the ground at work: down on one knee, reaching and tending with both hands.
      clip = 'kneel';
      const t = (seconds * (0.55 + 0.2 * seed) + seed) % 1;
      sampleClip(pose, 'kneel', t < 0.5 ? t * 1.4 : 0.7 - (t - 0.5) * 1.4, false);
    } else {
      // At rest it stands at ease on its own beat (`beatOf`); with reduced motion it only breathes.
      clip = 'idle';
      const { length, phase } = beat,
        // A maul warrior (the old breaker) leans on its club.
        played = beat.gesture ? (held?.visual === 'mace' ? 'idle-club' : idleGesture[look.type ?? 'worker']) : 'idle';
      lookingBack = beat.back;
      if (s.reducedMotion) {
        const breath = (seconds / (2.6 + seed) + seed) % 1;
        sampleClip(pose, 'breathe', detail === 'crowd' ? 0 : onCadence(breath, shareCycle ? 1 : 2.6 + seed));
      } else if (detail === 'crowd')
        // In a crowd a breath is too small to see and would rewrite every standing figure: only a gesture is drawn.
        sampleClip(pose, beat.crowd > 0 ? played : 'idle', beat.crowd > 0 ? (beat.crowd - 1) / idleRules.crowdDrawings : 0);
      else if (shareCycle && played === 'idle')
        sampleClip(pose, played, onCadence(phase, 1));
      else
        sampleClip(pose, played, detail === 'coarse'
          ? Math.floor(phase * length * idleRules.coarseRate) / (length * idleRules.coarseRate)
          : onCadence(phase, length));
    }
    if (!work && item && taken >= 0 && taken < momentSeconds.take && !fighting) {
      // The hand-over: it reaches up with open hands to Odin, takes the item on the share key and settles with it.
      const t = taken / momentSeconds.take;
      sampleClip(moment, 'take', t, false);
      mixPose(pose, pose, moment, momentBlend('take', t));
      empty = t < takeShare;
    }
    if (!work && !swing && shield && wound?.blocked && now - wound.at < momentSeconds.struck) {
      const t = (now - wound.at) / momentSeconds.struck;
      sampleClip(moment, 'brace', Math.min(0.75, t * 1.5), false);
      mixPose(pose, pose, moment, momentBlend('brace', t));
    } else if (!work && !swing && wound && !wound.blocked && wound.damage > 0 && now - wound.at < momentSeconds.struck) {
      const t = (now - wound.at) / momentSeconds.struck;
      sampleClip(moment, 'struck', t * 0.72, false);
      mixPose(pose, pose, moment, momentBlend('struck', t));
    }
  }
  stroke = Number.isFinite(strokeId) && clip === sprite.clip && Math.abs(strokeId - sprite.swing) < 0.0001;
  sprite.swing = strokeId;
  // Into a new clip it eases from the pose it left (`from` holds the last frame's pose).
  if (clip !== sprite.clip) {
    copyPose(sprite.from, sprite.pose);
    sprite.changedAt = sprite.clip ? now : -Infinity;
    const span = clip === 'sit' ? sitEase.down : sprite.clip === 'sit' ? sitEase.up : ease;
    sprite.easeSpan = s.reducedMotion && (clip === 'sit' || sprite.clip === 'sit') ? 0 : Math.min(span, untilContact);
    sprite.clip = clip;
  }
  const easing = sprite.easeSpan > 0 ? (now - sprite.changedAt) / sprite.easeSpan : 1;
  if (easing >= 0 && easing < 1) mixPose(pose, sprite.from, pose, changeBlend(clip, easing));
  copyPose(sprite.pose, pose);
  sprite.resting = easing >= 1 ? rest : '';
  sprite.restingBeat = sprite.resting && crowdIdle ? beat.crowd : undefined;
  sprite.figure.hold(empty ? null : item, item === 'bow' ? 'wood' : make);
  // Walking faces the actual step. A waiting path or the target of a stroke supplies the other facings.
  const facing = walking ? sprite.facing.side
    : walkerFacing(sprite.facing, waitingWay, aimX, stroke) * (lookingBack && !aim && !waitingWay ? -1 : 1);
  sprite.figure.face(facing);
  footfall(s, town, sprite, {
    id: person.id,
    foot,
    steps: sprite.steps,
    walking,
    running: sprite.running && !loaded,
    sprint: sprite.running && !loaded,
    size: tierLook.scale[sprite.wears.tier ?? 1] ?? 1,
    // The planted foot is the leading one, a little ahead of the hips on the side it walks.
    dx: (sprite.steps % 2 ? 1.6 : 0.6) * facing,
    dy: 0.4,
    now,
  }, s.sprouts.size + s.beasts.size);
  // Unblended travel and breathing can share a drawing. The swing still samples its engine contact.
  sprite.figure.pose(pose, s.sprouts.size > crowdSize, distant ? fps : undefined);
  placeSprout(sprite, screen, facing, s);
}
/** The ending's cheer: a hop every `period` seconds on a child's own beat, `hop` of it in the air, and the share of
 * hops that shed gilt leaves. */
export const cheerRules = { period: 1.15, hop: 0.55, leaves: 0.3 };
const cheered = new WeakMap<object, number>();
/** Where a child is in its hop (0 to 1), past 1 between hops (it stands in the landing). */
function cheerPhase(cheer: number, seed: number, id: number): number {
  const beat = cheer / cheerRules.period + hash01(seed, id, 0xc4ee);
  return ((beat % 1) * cheerRules.period) / cheerRules.hop;
}
function release(s: WorldRendererState, state: SproutState, id: number, sprite: SproutSprite): void {
  if (sprite.row >= 0) s.rows[sprite.row]?.remove(sprite.paint);
  sprite.figure.tuck(0);
  const waiting = state.pool.get(sprite.look);
  if (waiting) waiting.push(sprite.figure);
  else state.pool.set(sprite.look, [sprite.figure]);
  s.sprouts.delete(id);
}
function recentLoss(events: readonly CombatEvent[], id: number, now: number): CombatEvent | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    if (now - event.at >= .45) break;
    if (event.cue === CombatCue.SproutLost && event.person === id) return event;
  }
}

/** Ends the frame: whoever was not met is gone, with a puff where it stood if it went in a fight. */
export function endSprouts(s: WorldRendererState, town: Town): void {
  if (!s.sprouts.size) return;
  const state = stateOf(s, town),
    now = town.clock();
  for (const [id, sprite] of s.sprouts) {
    if (sprite.seen) continue;
    if (sprite.shown && !s.reducedMotion && mergeRunning(town, id, sprite, now)) continue;
    // Only a recorded loss makes a puff, including a worker lost to its very first blow.
    const lost =
      sprite.shown &&
      sprite.row >= 0 &&
      !s.reducedMotion &&
      recentLoss(town.combatEvents(), id, now);
    if (lost) valhallaRise(s, town, lost.position, id, lost.at, sprite.wears.tier ?? 1);
    release(s, state, id, sprite);
  }

}
/** One of three drawn into a merge: it runs to the one that rises, smaller as it goes, and is gone on arriving. */
function mergeRunning(town: Town, id: number, sprite: SproutSprite, now: number): boolean {
  for (const m of recentMerges(town)) {
    const from = m.absorbed.find((a) => a.id === id);
    if (!from) continue;
    const t = (now - m.at) / mergeRun,
      keeper = town.person(m.keeper);
    if (t >= 1 || t < 0 || !keeper) return false;
    const a = project(from.from.x, from.from.y),
      b = project(keeper.position.x, keeper.position.y),
      e = t * t,
      size = 1 - 0.55 * e,
      side = sprite.paint.matrix[0] < 0 ? -1 : 1;
    sprite.paint.transform([side * size, 0, a.x + (b.x - a.x) * e, 0, size, a.y + (b.y - a.y) * e - Math.sin(t * Math.PI) * 4, 0, 0, 1]);
    return true;
  }
  return false;
}
/** The rows were rebuilt: every sprite must be set in its row again. */
export function resetSproutRows(s: WorldRendererState): void {
  for (const sprite of s.sprouts.values()) {
    sprite.row = -1;
    sprite.at.x = NaN;
  }
}
