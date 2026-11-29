// The tree children in the world: one pooled figure each, dressed from its own seed and its equipment, posed from
// skeletal keys by what the engine says it does (timed to the engine's contact moments), hidden and unposed
// off screen, and a little puff where one was struck down.
import { Product } from '../../engine/src/building-catalog';
import { CombatCue, type CombatEvent } from '../../engine/src/combat-events';
import { Activity, TreeWorkKind, type Hit, type Person, type TreeWorkEvent } from '../../engine/src/person';
import { point, project, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import { combatItem, equippedItem, isShield, workItem, type ItemSpec } from '../../engine/src/equipment';
import type { Town } from '../../engine/src/town';
import { sproutStyle } from '../../engine/src/sprouts';
import { unitTypeOf } from '../../engine/src/unit-types';
import { treePosition } from '../../engine/src/world-map';
import * as mining from '../../engine/src/mining';
import {
  harvestDuration,
  harvestSwingPeriod,
  harvestTiming,
  hammerTiming,
  workElapsed,
} from '../../engine/src/work-timing';
import type { Rect } from '../../native-ui/src/types';
import { sproutGone } from './crowd-blows';
import { swingPhase, swingShown, swingTarget, targetPoint } from './swing-shown';
import type { SceneNode } from './paint';
import { registerPick, type PickSource } from './world-pick-registry';
import { registerDepth, cullAround, standingRow, reachesView, type Reach } from './world-depth';
import type { WorldRendererState } from './world-renderer-state';
import { facingRules, newFacing, walkerFacing, wayAlong, type Facing } from './figure-facing';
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
import { changeBlend, copyPose, cueTo, hopSeconds, mixPose, momentBlend, momentSeconds, newPose, sampleClip, type SproutPose } from './sprout-skeleton';
import { ModularSproutFigure } from './sprout-modular-figure';

/** How far a tree child's drawing can reach round its foot: a weapon raised overhead, the hop, a spear held out. */
const sproutReach: Reach = { half: 18, above: sproutHeight * 2 + 4, below: 6 };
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
  /** Steps walked, two to a cycle of the walk. */
  stride: number;
  /** Its speed of late (tiles a second, smoothed), when it was last measured, and whether it runs. */
  pace: number;
  paceAt: number;
  running: boolean;
  pose: SproutPose;
  /** The clip it was in, and the pose it left, for an easing into the next. */
  clip: string;
  from: SproutPose;
  changedAt: number;
  depthKey: string;
  pick: PickSource;
  shown: boolean;
  easeSpan: number;
  resting: string;
  wakeAt: number;
  wakeFrom: Point;
  /** The blow whose stroke holds its facing. */
  swing: number;
}
interface SproutState {
  town: Town;
  frame: number;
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
    state = { town, frame: 0, pool: new Map() };
    states.set(s, state);
  }
  return state;
}
const makeOf = (item: ItemSpec): SproutMake => sproutMake(item.tier || 1);
const worn = (person: Person, slot: 'head' | 'body' | 'offhand'): string | undefined =>
  person.inventory[person.equipment[slot] - 1]?.item;
/** A choice of `count` made once for a person from the world's seed: nothing is saved. */
const chosen = (seed: number, person: Person, salt: number, count: number): number =>
  Math.min(count - 1, Math.floor(hash01(seed, person.id, 0x5eed, salt) * count));
/**
 * The id and world seed select a person. The tree dyes the cloth, and its own equipment supplies the gear.
 */
export function sproutLook(person: Person, seed: number): SproutLook {
  const head = equippedItem(person, 'head'),
    body = equippedItem(person, 'body'),
    offhand = equippedItem(person, 'offhand');
  return {
    tree: sproutStyle(person) % sproutChoices.tree,
    person: chosen(seed, person, 3, sproutChoices.people),
    type: unitTypeOf(person),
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
  };
}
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
/** The share of the hand-over at which the item is in the child's hand (Codex's `offer-share` key). */
const takeShare = 0.4;
/** Seconds of the easing from one clip into the next. */
const ease = 0.14;
const nextPose = newPose(),
  moment = newPose();

/** Starts the frame: every sprite is unseen until its person is met again. */
export function beginSprouts(s: WorldRendererState): void {
  for (const sprite of s.sprouts.values()) sprite.seen = false;
  const state = states.get(s);
  if (state) state.frame++;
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
    same = sprite && sprite.calling === person.calling &&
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
    const figure = state.pool.get(lookKey)?.pop() ?? new ModularSproutFigure(look, detail),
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
      stride: hash01(town.map().seed(), person.id, 0x57e9) * 2,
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
        foot: { ...foot },
        ellipse: { rx: 3.4, ry: 1.5 },
        stand: { above: sproutHeight + 2, below: 1.5, half: 4.5 },
      },
      shown: false,
      easeSpan: ease,
      resting: '',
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
  if (!same) {
    sprite.calling = person.calling;
    sprite.worn[0] = head;
    sprite.worn[1] = body;
    sprite.worn[2] = offhand;
  }
  const moved = foot.x !== sprite.at.x || foot.y !== sprite.at.y,
    step = moved && sprite.at.x === sprite.at.x ? Math.hypot(foot.x - sprite.at.x, foot.y - sprite.at.y) : 0,
    // The way it really went this frame: a follower steered along with Odin can be heading away from its place.
    went = step > 0 ? point(foot.x - sprite.at.x, foot.y - sprite.at.y) : null;
  const screen = project(foot.x, foot.y);
  // Off the screen or inside a building: it keeps no row, no depth and no pose; all are set again as it enters.
  if (
    !s.sceneView &&
    (!reachesView(s, view, foot, sproutReach) || person.inside || s.currentVisibility.sample(foot) < 119)
  ) {
    if (sprite.shown) {
      sprite.paint.opacity(0);
      sprite.shown = false;
    }
    sprite.resting = '';
    sprite.at.x = sprite.pick.foot.x = foot.x;
    sprite.at.y = sprite.pick.foot.y = foot.y;
    return;
  }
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
  const entering = !sprite.shown;
  if (!sprite.shown) {
    sprite.paint.opacity(255);
    sprite.shown = true;
  }
  // It runs only when it goes clearly faster than it walks on this ground (keeping up with Odin, hurrying to its
  // place), so a follower drifting along beside him walks.
  const since = seconds - sprite.paceAt;
  if (since > 0 && since < 0.5)
    sprite.pace += (step / since - sprite.pace) * Math.min(1, since / paceRules.smooth);
  else if (!(since === 0)) sprite.pace = 0;
  sprite.paceAt = seconds;
  const walkPace = town.walkingSpeed(person) / followerHurry(town.band, person);
  if (!sprite.running && sprite.pace > walkPace * paceRules.run) sprite.running = true;
  else if (sprite.running && sprite.pace < walkPace * paceRules.walk) sprite.running = false;
  // A blow plays from its start to its end where the child stands (`swing.ts`); between blows it stands on guard.
  const swing = swingShown(person, now),
    walking = !swing && (person.moving() || step > 0.004),
    guarding = !swing && person.activity === Activity.Fighting && !walking,
    fighting = !!swing || guarding,
    still = !walking && !person.inside,
    felling = still && person.activity === Activity.Felling && person.tree >= 0,
    quarrying = still && person.activity === Activity.Mining && person.tree >= 0,
    hammering = still && (person.activity === Activity.Building || person.activity === Activity.Roadwork),
    kneeling =
      still &&
      (person.activity === Activity.Collecting ||
        person.activity === Activity.Tending ||
        person.activity === Activity.GatheringEggs ||
        person.activity === Activity.Milking);
  let aim: Point | null = null;
  if (fighting || (strike && now - strike.at < 0.25)) {
    const foe = person.foe >= 0 ? town.creatureTarget(person.foe) : null;
    aim = (swing ? targetPoint(swingTarget(town, swing)) : null) ?? (foe ? foe.position : strike ? strike.to : null);
  } else if (felling || quarrying) {
    const width = town.map().width(),
      x = person.tree % width,
      y = Math.trunc(person.tree / width);
    aim = quarrying
      ? mining.position(x, y)
      : town.map().at(x, y).trees
        ? treePosition(town.map(), x, y, town.map().at(x, y).trees - 1)
        : null;
  } else if (hammering && person.activity === Activity.Building)
    aim = town.building(person.target)?.center ?? null;
  sprite.figure.detail(detail);
  const held = sproutHand(
      person,
      felling ? 'woodcutting' : quarrying ? 'mining' : hammering ? 'construction' : null,
      fighting || !!aim,
    ),
    make = held ? makeOf(held) : 'wood',
    item = sproutItem(held?.visual, make),
    use = sproutUse(item),
    loaded = sproutLoaded(person),
    shield = !!look.shield;
  sprite.figure.carry(loaded, person.carriedProduct === Product.Wood);
  const sinceWake = now - sprite.wakeAt,
    risen = makingTiming.down + makingTiming.stand,
    seed = hash01(town.map().seed(), person.id, 0x71de);
  let x = screen.x,
    y = screen.y,
    size = 1,
    momentary = false,
    clip = 'idle',
    stroke = false,
    empty = false;
  const pose = nextPose;
  let strokeId = -Infinity,
    untilContact = Infinity;
  const taken =
    person.gearedAt < 0
      ? Infinity
      : now - Math.max(person.gearedAt, sprite.wakeAt + risen + makingTiming.hop);
  // Standing crowd puppets retain their paint. Invalidate that pose as soon as their gear,
  // work, visibility of a gesture, or level of detail asks for something else.
  const settled =
    detail === 'crowd' &&
    !walking &&
    !fighting &&
    !hammering &&
    !felling &&
    !quarrying &&
    !kneeling &&
    sinceWake >= risen + makingTiming.hop &&
    taken >= momentSeconds.take &&
    (!wound || now - wound.at >= momentSeconds.struck) &&
    (!strike || now - strike.at >= 0.25) &&
    !moved;
  const rest = settled ? `${item}|${make}|${loaded ? person.carriedProduct : '-'}` : '';
  if (rest && rest === sprite.resting) return;
  sprite.resting = rest && now - sprite.changedAt >= ease && sprite.clip === 'idle' ? rest : '';
  if (sinceWake < risen + makingTiming.hop && !s.sceneView) {
    // Made this moment: it comes from the tree to where it will stand, rises out of the ground, and hops.
    const down = Math.min(1, sinceWake / makingTiming.down),
      eased = 1 - (1 - down) * (1 - down),
      up = Math.min(1, Math.max(0, (sinceWake - makingTiming.down) / makingTiming.stand));
    x = sprite.wakeFrom.x + (x - sprite.wakeFrom.x) * eased;
    y = sprite.wakeFrom.y + (y - sprite.wakeFrom.y) * eased - Math.sin(down * Math.PI) * 5;
    size = 0.45 + 0.55 * eased;
    sprite.figure.tuck(1 - up);
    clip = 'hop';
    sampleClip(pose, 'hop', Math.max(0, sinceWake - risen) / makingTiming.hop, false);
  } else {
    sprite.figure.tuck(0);
    if (walking) {
      const run = sprite.running;
      clip = loaded ? 'carry' : run ? 'run' : 'walk';
      // Two steps to a cycle; a step is about a quarter of a tile walking and a third running.
      sprite.stride = (sprite.stride + Math.min(1, step) * (run ? 3 : 4)) % 2;
      sampleClip(pose, clip, sprite.stride % 1, true, sprite.stride >= 1);
    } else if (fighting) {
      // The swing's authored keys, its contact key on the engine's contact; on guard, the first key of the blow held.
      const { phase, contact } = swing ? swingPhase(swing, now, strike) : { phase: 0, contact: 0.5 };
      clip = shield && !item ? 'brace' : use ? clipOf[use] : 'cut';
      sampleClip(pose, clip, cueTo(clip, phase, contact));
      untilContact = swing ? Math.max(0, swing.contact - now) : Infinity;
      // A stroke keeps the side it began on: a foe that steps across mid-swing turns it on the next one.
      if (swing) strokeId = swing.start;
    } else if (felling || quarrying) {
      const duration = harvestDuration(person, quarrying),
        period = harvestSwingPeriod(duration),
        elapsed = now - (person.until - duration);
      strokeId = person.until - duration + Math.floor(elapsed / period) * period;
      untilContact = Math.max(0, harvestTiming.impact - (now - strokeId));
      clip = use && use !== 'shoot' && use !== 'thrust' && use !== 'cast' && use !== 'dig'
        ? clipOf[use] : quarrying ? 'pick' : 'axe';
      sampleClip(
        pose,
        clip,
        cueTo(clip, (((elapsed % period) + period) % period) / period, harvestTiming.impact / period),
      );
    } else if (hammering && item) {
      const elapsed = workElapsed(now, person.id);
      strokeId = Math.floor(elapsed / hammerTiming.period) * hammerTiming.period - workElapsed(0, person.id);
      untilContact = Math.max(0, hammerTiming.impact - (now - strokeId));
      clip = use === 'dig' || use === 'axe' || use === 'pick' || use === 'maul' ? clipOf[use] : 'hammer';
      sampleClip(
        pose,
        clip,
        cueTo(
          clip,
          (elapsed % hammerTiming.period) / hammerTiming.period,
          hammerTiming.impact / hammerTiming.period,
        ),
      );
    } else if (hammering || kneeling) {
      // Low on the ground at work: down on one knee, reaching and tending with both hands.
      clip = 'kneel';
      const t = (seconds * (0.55 + 0.2 * seed) + seed) % 1;
      sampleClip(pose, 'kneel', t < 0.5 ? t * 1.4 : 0.7 - (t - 0.5) * 1.4, false);
    } else {
      // At rest it breathes, each at its own pace.
      clip = 'idle';
      // In a crowd the breath is too small to see and would rewrite every standing figure: it stands still there.
      const breath = (seconds / (2.6 + seed) + seed) % 1;
      sampleClip(
        pose,
        'idle',
        detail === 'crowd' ? 0 : detail === 'coarse' ? Math.floor(breath * 4) / 4 : breath,
      );
    }
    if (item && taken >= 0 && taken < momentSeconds.take && !fighting) {
      // The hand-over: it reaches up with open hands to Odin, takes the item on the share key and settles with it.
      const t = taken / momentSeconds.take;
      sampleClip(moment, 'take', t, false);
      mixPose(pose, pose, moment, momentBlend('take', t));
      empty = t < takeShare;
      momentary = true;
    }
    if (shield && wound?.blocked && now - wound.at < momentSeconds.struck) {
      const t = (now - wound.at) / momentSeconds.struck;
      sampleClip(moment, 'brace', Math.min(0.75, t * 1.5), false);
      mixPose(pose, pose, moment, momentBlend('brace', t));
      momentary = true;
    } else if (wound && !wound.blocked && wound.damage > 0 && now - wound.at < momentSeconds.struck) {
      const t = (now - wound.at) / momentSeconds.struck;
      sampleClip(moment, 'struck', t * 0.72, false);
      mixPose(pose, pose, moment, momentBlend('struck', t));
      momentary = true;
    }
  }
  stroke = Number.isFinite(strokeId) && clip === sprite.clip && Math.abs(strokeId - sprite.swing) < 0.0001;
  sprite.swing = strokeId;
  // Into a new clip it eases from the pose it left (`from` holds the last frame's pose).
  if (clip !== sprite.clip) {
    copyPose(sprite.from, sprite.pose);
    sprite.changedAt = sprite.clip ? now : -Infinity;
    sprite.easeSpan = Math.min(ease, untilContact);
    sprite.clip = clip;
  }
  const easing = sprite.easeSpan > 0 ? (now - sprite.changedAt) / sprite.easeSpan : 1;
  if (easing >= 0 && easing < 1) mixPose(pose, sprite.from, pose, changeBlend(clip, easing));
  copyPose(sprite.pose, pose);
  sprite.figure.hold(empty ? null : item, item === 'bow' ? 'wood' : make);
  // A crowd is posed on fewer frames a second, each on its own beat, so its size never sets the frame rate;
  // a blow, a swing of work and the making are always posed.
  const crowd = s.sprouts.size,
    hold =
      detail === 'fine' || detail === 'middle'
        ? 1
        : crowd > 120
          ? 4
          : crowd > 90
            ? 3
            : crowd > crowdSize
              ? 2
              : 1;
  // Facing: toward what it works on or strikes, else its measured displacement, with the path as a fallback; never for a shove, never mid-stroke.
  const aimX = aim ? project(aim.x, aim.y).x - screen.x : 0,
    // It faces the way it really goes; its path only tells when it hardly moves; a shove while standing turns nothing.
    way = person.moving() ? (went && step > facingRules.went ? went : wayAlong(foot, person.path)) : null,
    facing = walkerFacing(sprite.facing, way, aimX, stroke);
  const turned = sprite.figure.face(facing);
  if (turned || hold === 1 || !walking || momentary || entering || (state.frame + person.id) % hold === 0)
    sprite.figure.pose(pose);
  y += sprite.figure.rise;
  const m = sprite.paint.matrix;
  if (m[0] !== facing * size || m[2] !== Math.fround(x) || m[5] !== Math.fround(y))
    sprite.paint.transform([facing * size, 0, x, 0, size, y, 0, 0, 1]);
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
    // Only a recorded loss makes a puff, including a worker lost to its very first blow.
    const lost =
      sprite.shown &&
      sprite.row >= 0 &&
      !s.reducedMotion &&
      recentLoss(town.combatEvents(), id, now);
    if (lost) sproutGone(s, town, lost.position, id, lost.at);
    release(s, state, id, sprite);
  }

}
/** The rows were rebuilt: every sprite must be set in its row again. */
export function resetSproutRows(s: WorldRendererState): void {
  for (const sprite of s.sprouts.values()) {
    sprite.row = -1;
    sprite.at.x = NaN;
  }
}
