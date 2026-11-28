// The tree children in the world: one pooled figure each, dressed from its equipment and posed from what the
// engine says it does, hidden and unposed off screen, and a little puff where one was struck down.
import { Activity, TreeWorkKind, type Hit, type Person, type TreeWorkEvent } from '../../engine/src/person';
import { project, tileHalfWidth, type Point } from '../../engine/src/geometry';
import { combatItem, equippedItem, isShield, workItem, type ItemSpec } from '../../engine/src/equipment';
import type { Town } from '../../engine/src/town';
import { sproutStyle } from '../../engine/src/sprouts';
import { callReached } from '../../engine/src/odin-skills';
import { treePosition } from '../../engine/src/world-map';
import * as mining from '../../engine/src/mining';
import { harvestDuration, harvestSwingPeriod, harvestTiming, hammerTiming, workElapsed } from '../../engine/src/work-timing';
import type { Rect } from '../../native-ui/src/types';
import { strikePhase } from './action-motion';
import type { SceneNode } from './paint';
import { registerPick, type PickSource } from './world-pick-registry';
import { registerDepth, cullAround, standingRow } from './world-depth';
import type { WorldRendererState } from './world-renderer-state';
import {
  SproutFigure, SproutPuff, bracePose, carryPose, cheerPose, hopPose, hopSeconds, idlePose, momentSeconds, restingPose, sproutAim,
  sproutHeight, sproutItem, sproutLookKey, sproutMake, sproutStyles, sproutUse, stridePose, struckPose, swingPose, takePose,
  type SproutLook, type SproutMake, type SproutPose,
} from './sprout-figure';

/** The making, from the instant the tree gives way: the little people come down to the ground, stand up, and hop. */
export const makingTiming = { down: 0.42, stand: 0.2, hop: hopSeconds };
export interface SproutSprite {
  figure: SproutFigure;
  paint: SceneNode;
  row: number;
  seen: boolean;
  /** What it wears: the style of its tree, headgear, armour and the shield on its arm. */
  look: string;
  wears: SproutLook;
  /** The items in the head, body and offhand slots when the look was read. */
  worn: (string | undefined)[];
  style: string;
  at: Point;
  facing: number;
  stride: number;
  pose: SproutPose;
  depthKey: string;
  pick: PickSource;
  /** Whether it was drawn last frame, and the last clock it was seen hurt or fighting. */
  shown: boolean;
  health: number;
  troubleAt: number;
  /** The making it came from: when the tree gave way and where the tree stood, in world pixels. */
  wakeAt: number;
  wakeFrom: Point;
}
interface Puff {
  puff: SproutPuff;
  row: number;
  at: number;
}
interface SproutState {
  town: Town;
  frame: number;
  /** Figures waiting to be worn again, by look. */
  pool: Map<string, SproutFigure[]>;
  puffs: Puff[];
}
const states = new WeakMap<WorldRendererState, SproutState>();
function stateOf(s: WorldRendererState, town: Town): SproutState {
  let state = states.get(s);
  if (!state || state.town !== town) {
    state = { town, frame: 0, pool: new Map(), puffs: [] };
    states.set(s, state);
  }
  return state;
}
/** How many tree children are drawn now, and how many figures wait in the pool. */
export function sproutWork(s: Pick<WorldRendererState, 'sprouts'>): { drawn: number; pooled: number } {
  let drawn = 0;
  for (const sprite of s.sprouts?.values() ?? []) if (sprite.shown) drawn++;
  return { drawn, pooled: [...(states.get(s as WorldRendererState)?.pool.values() ?? [])].reduce((sum, list) => sum + list.length, 0) };
}
/** The style of the tree a tree child came from, in the engine's order: green fir, russet fir, snow tree, dead snag. */
const styleOf = (person: Person): string => sproutStyles[sproutStyle(person)] ?? sproutStyles[0];
const makeOf = (item: ItemSpec): SproutMake => sproutMake(item.tier || 1);
const worn = (person: Person, slot: 'head' | 'body' | 'offhand'): string | undefined => person.inventory[person.equipment[slot] - 1]?.item;
/** Above this many tree children the cheapest cut is drawn and walkers are posed on fewer frames. */
const crowdSize = 40;
/**
 * What a tree child wears, read from its equipment as the engine hands it out (`odin-stock.ts`): what is on its
 * head, the armour on its body, the shield on its arm. A tree child has no level, so nothing it holds is hidden.
 */
export function sproutLook(person: Person): SproutLook {
  const head = equippedItem(person, 'head'),
    body = equippedItem(person, 'body'),
    offhand = equippedItem(person, 'offhand');
  return {
    style: styleOf(person),
    // Iron and better is the domed helmet; anything softer the cap.
    head: head ? { part: head.material === 'iron' || head.material === 'embersteel' ? 'helmet' : 'cap', make: makeOf(head) } : null,
    // A robe is cloth: only armour shows over the tunic.
    mail: body && body.id !== 'robe' ? makeOf(body) : null,
    shield: isShield(offhand) ? makeOf(offhand!) : null,
  };
}
/** Whether it walks with gathered goods on its back. */
export const sproutLoaded = (person: Person): boolean => person.carrying > 0 && person.activity !== Activity.Collecting;
/**
 * What is in its hand now, as an item of the engine: the tool of the work it does, the weapon it fights with, else
 * what the engine says is in its hand (`heldInHand`: the weapon, else the tool, which the hand-out puts in the
 * weapon and first tool slots). Bare hands hold nothing.
 */
export function sproutHand(person: Person, work: 'woodcutting' | 'mining' | 'construction' | null, fighting: boolean): ItemSpec | null {
  const held = work ? workItem(person, work) : fighting ? combatItem(person) : (equippedItem(person, 'weapon') ?? equippedItem(person, 'tool1'));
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
  // What it wears is read again only when one of the three slots holds something else.
  const head = worn(person, 'head'),
    body = worn(person, 'body'),
    offhand = worn(person, 'offhand'),
    same = sprite && sprite.worn[0] === head && sprite.worn[1] === body && sprite.worn[2] === offhand,
    look = same ? sprite!.wears : sproutLook(person),
    lookKey = same ? sprite!.look : sproutLookKey(look),
    // Up close every traced ink; from a little above the usual zoom outward the cheaper cut, and the cheapest
    // when many are about or the view is wide.
    detail = s.view.zoom > 2 ? 'fine' : s.view.zoom < 1 || s.sprouts.size > crowdSize ? 'crowd' : 'coarse',
    now = town.clock(),
    foot = person.position;
  if (sprite && sprite.look !== lookKey) {
    release(s, state, person.id, sprite);
    sprite = undefined;
  }
  if (!sprite) {
    const figure = state.pool.get(lookKey)?.pop() ?? new SproutFigure(look, detail),
      wake = wakeFor(town, foot),
      width = town.map().width(),
      from = wake ? treePosition(town.map(), wake.cell % width, Math.floor(wake.cell / width), wake.index) : foot;
    sprite = {
      figure, paint: figure.root, row: -1, seen: true, look: lookKey, wears: look, worn: [head, body, offhand], style: look.style, at: { x: NaN, y: NaN }, facing: 1, stride: person.id * 1.3,
      pose: restingPose(), depthKey: `sprout:${person.id}`,
      // One node to ask for its drawn bounds: the whole figure.
      pick: { ref: { kind: 'person', id: person.id }, body: [figure.root], foot: { ...foot }, ellipse: { rx: 3.4, ry: 1.5 },
        stand: { above: sproutHeight + 2, below: 1.5, half: 4.5 } },
      shown: false, health: person.health, troubleAt: -Infinity,
      wakeAt: wake ? wake.at : -Infinity, wakeFrom: project(from.x, from.y),
    };
    // A figure from the pool still lies where it last stood: unseen until this one is met on screen.
    sprite.paint.opacity(0);
    registerPick(sprite.paint, sprite.pick);
    s.sprouts.set(person.id, sprite);
  }
  sprite.seen = true;
  if (!same) {
    sprite.worn[0] = head;
    sprite.worn[1] = body;
    sprite.worn[2] = offhand;
  }
  if (person.health < sprite.health || person.activity === Activity.Fighting) sprite.troubleAt = now;
  sprite.health = person.health;
  const moved = foot.x !== sprite.at.x || foot.y !== sprite.at.y,
    step = moved && sprite.at.x === sprite.at.x ? Math.hypot(foot.x - sprite.at.x, foot.y - sprite.at.y) : 0;
  let aheadX = moved && step > 0 ? foot.x - sprite.at.x : 0,
    aheadY = moved && step > 0 ? foot.y - sprite.at.y : 0;
  if (moved || sprite.row < 0) {
    const row = standingRow(town, foot, rows);
    if (row !== sprite.row) {
      if (sprite.row >= 0) s.rows[sprite.row].remove(sprite.paint);
      s.rows[row].add(sprite.paint);
      sprite.row = row;
    }
    registerDepth(sprite.paint, foot, sprite.depthKey);
    cullAround(sprite.paint, foot);
    sprite.at.x = sprite.pick.foot.x = foot.x;
    sprite.at.y = sprite.pick.foot.y = foot.y;
  }
  const screen = project(foot.x, foot.y);
  // Off the screen or inside a building: it keeps its row and costs no pose.
  if (
    !s.sceneView &&
    (screen.x < view.x || screen.x > view.x + view.w || screen.y < view.y || screen.y > view.y + view.h + sproutHeight * 2 ||
      person.inside || s.currentVisibility.sample(foot) < 119)
  ) {
    if (sprite.shown) {
      sprite.paint.opacity(0);
      sprite.shown = false;
    }
    return;
  }
  if (!sprite.shown) {
    sprite.paint.opacity(255);
    sprite.shown = true;
  }
  const walking = person.moving() || step > 0.004,
    fighting = person.activity === Activity.Fighting && !person.moving() && person.ready > now,
    still = !walking && !person.inside,
    felling = still && person.activity === Activity.Felling && person.tree >= 0,
    quarrying = still && person.activity === Activity.Mining && person.tree >= 0,
    hammering = still && (person.activity === Activity.Building || person.activity === Activity.Roadwork),
    pose = sprite.pose;
  pose.lift = pose.bob = pose.lean = pose.farLeg = pose.nearLeg = pose.arm = pose.off = pose.prop = pose.guardX = pose.guardY = 0;
  if (walking && person.path.length) {
    aheadX = person.path[0].x - foot.x;
    aheadY = person.path[0].y - foot.y;
  }
  let aim: Point | null = null;
  if (fighting || (strike && now - strike.at < 0.25)) {
    const foe = person.foe >= 0 ? town.creatureTarget(person.foe) : null;
    aim = foe ? foe.position : strike ? strike.to : null;
  } else if (felling || quarrying) {
    const width = town.map().width(),
      x = person.tree % width,
      y = Math.trunc(person.tree / width);
    aim = quarrying ? mining.position(x, y) : town.map().at(x, y).trees ? treePosition(town.map(), x, y, town.map().at(x, y).trees - 1) : null;
  } else if (hammering && person.activity === Activity.Building) aim = town.building(person.target)?.center ?? null;
  if (aim) {
    aheadX = aim.x - foot.x;
    aheadY = aim.y - foot.y;
  }
  const across = aheadX - aheadY;
  if (Math.abs(across) > (fighting ? 2 / tileHalfWidth : 0.0001)) sprite.facing = across < 0 ? -1 : 1;
  sprite.figure.detail(detail);
  const held = sproutHand(person, felling ? 'woodcutting' : quarrying ? 'mining' : hammering ? 'construction' : null, fighting || !!aim),
    make = held ? makeOf(held) : 'wood',
    item = sproutItem(held?.visual, make),
    use = sproutUse(item),
    loaded = sproutLoaded(person),
    shield = !!look.shield;
  sprite.figure.hold(item, make);
  sprite.figure.carry(loaded);
  const sinceWake = now - sprite.wakeAt,
    risen = makingTiming.down + makingTiming.stand;
  let x = screen.x,
    y = screen.y,
    size = 1,
    moment = false;
  if (sinceWake < risen + makingTiming.hop && !s.sceneView) {
    // Made this moment: it comes from the tree to where it will stand, rises out of the ground, and hops.
    const down = Math.min(1, sinceWake / makingTiming.down),
      ease = 1 - (1 - down) * (1 - down),
      up = Math.min(1, Math.max(0, (sinceWake - makingTiming.down) / makingTiming.stand));
    x = sprite.wakeFrom.x + (x - sprite.wakeFrom.x) * ease;
    y = sprite.wakeFrom.y + (y - sprite.wakeFrom.y) * ease - Math.sin(down * Math.PI) * 5;
    size = 0.45 + 0.55 * ease;
    sprite.figure.tuck(1 - up);
    hopPose(pose, sinceWake - risen);
  } else {
    sprite.figure.tuck(0);
    if (walking) {
      sprite.stride += Math.min(1, step) * 13;
      stridePose(pose, sprite.stride, town.band.follows(person.id) ? 1 : 0, !!item);
      // In a crowd only the legs walk: a swinging arm would rewrite the skin and what it holds on every pose.
      if (detail === 'crowd') pose.arm = pose.off = 0;
      if (loaded) carryPose(pose);
    } else if (fighting || (strike && now - strike.at < 0.2 && person.swingAt >= 0)) {
      const pause = person.swingAt >= 0 ? Math.max(0.2, person.ready - person.swingAt) : 1,
        elapsed = person.swingAt >= 0 ? now - person.swingAt + strikePhase * pause : now - person.ready + pause + strikePhase * pause,
        phase = (((elapsed % pause) + pause) % pause) / pause;
      // A shield with nothing in the other hand only braces.
      if (shield && !item) bracePose(pose, 1);
      else swingPose(pose, use, sproutAim(item), phase, strikePhase, shield);
    } else if (felling || quarrying) {
      const duration = harvestDuration(person, quarrying),
        period = harvestSwingPeriod(duration),
        elapsed = now - (person.until - duration);
      swingPose(pose, use ?? 'swing', sproutAim(item), (((elapsed % period) + period) % period) / period, harvestTiming.impact / period);
    } else if (hammering) {
      const elapsed = workElapsed(now, person.id);
      swingPose(pose, use ?? 'tap', sproutAim(item), (elapsed % hammerTiming.period) / hammerTiming.period, hammerTiming.impact / hammerTiming.period);
    } else {
      idlePose(pose, seconds, person.id);
      if (loaded) carryPose(pose);
    }
    // The moments of sheet 06 over what it does: heartened by the call it hops once, a new item is lifted, a blow
    // throws it back.
    const reached = callReached(town, person),
      cheered = reached < 0 ? Infinity : now - reached,
      // Handed its first item while it was being made, it lifts it once it has hopped.
      taken = person.gearedAt < 0 ? Infinity : now - Math.max(person.gearedAt, sprite.wakeAt + risen + makingTiming.hop);
    if (cheered >= 0 && cheered < momentSeconds.cheer && !fighting) {
      cheerPose(pose, cheered, sproutAim(item));
      moment = true;
    } else if (item && taken >= 0 && taken < momentSeconds.take && !fighting) {
      takePose(pose, taken, sproutAim(item));
      moment = true;
    }
    if (wound && !wound.blocked && wound.damage > 0 && now - wound.at < momentSeconds.struck) {
      struckPose(pose, now - wound.at);
      moment = true;
    }
  }
  // A crowd is posed on fewer frames a second, each on its own beat, so its size never sets the frame rate;
  // a blow, a swing of work and the making are always posed.
  const crowd = s.sprouts.size,
    hold = detail === 'fine' ? 1 : crowd > 90 ? 3 : crowd > crowdSize ? 2 : 1;
  if (hold === 1 || !walking || moment || (state.frame + person.id) % hold === 0) sprite.figure.pose(pose);
  y += sprite.figure.rise;
  const m = sprite.paint.matrix;
  if (m[0] !== sprite.facing * size || m[2] !== Math.fround(x) || m[5] !== Math.fround(y))
    sprite.paint.transform([sprite.facing * size, 0, x, 0, size, y, 0, 0, 1]);
}
function release(s: WorldRendererState, state: SproutState, id: number, sprite: SproutSprite): void {
  if (sprite.row >= 0) s.rows[sprite.row]?.remove(sprite.paint);
  sprite.figure.tuck(0);
  const waiting = state.pool.get(sprite.look);
  if (waiting) waiting.push(sprite.figure);
  else state.pool.set(sprite.look, [sprite.figure]);
  s.sprouts.delete(id);
}
/** Ends the frame: whoever was not met is gone, with a puff where it stood if it went in a fight. */
export function endSprouts(s: WorldRendererState, town: Town): void {
  if (!s.sprouts.size && !states.get(s)?.puffs.length) return;
  const state = stateOf(s, town),
    now = town.clock();
  for (const [id, sprite] of s.sprouts) {
    if (sprite.seen) continue;
    if (sprite.shown && sprite.row >= 0 && now - sprite.troubleAt < 3 && state.puffs.length < 48 && !s.reducedMotion) {
      const puff = new SproutPuff(id),
        at = project(sprite.at.x, sprite.at.y);
      puff.root.transform([1, 0, at.x, 0, 1, at.y, 0, 0, 1]);
      registerDepth(puff.root, sprite.at, `puff:${id}`);
      s.rows[sprite.row].add(puff.root);
      state.puffs.push({ puff, row: sprite.row, at: now });
    }
    release(s, state, id, sprite);
  }
  if (state.puffs.length)
    state.puffs = state.puffs.filter((item) => {
      if (item.puff.at(now - item.at) && s.rows[item.row]) return true;
      s.rows[item.row]?.remove(item.puff.root);
      return false;
    });
}
/** The rows were rebuilt: every sprite must be set in its row again. */
export function resetSproutRows(s: WorldRendererState): void {
  for (const sprite of s.sprouts.values()) {
    sprite.row = -1;
    sprite.at.x = NaN;
  }
  const state = states.get(s);
  if (state) state.puffs = [];
}
