// Floating combat numbers and words: outlined, rising on a slight arc, merged per target. Numbers come only
// where they tell something in a crowd: crits and blows on the few big monsters, never every swarmer's scratch.
// Where the people are tree children every blow of Odin's side on an enemy has its number, and of the blows taken
// only Odin's.
import { distance, type Point } from '../../engine/src/geometry';
import { CombatCue, MonsterRank } from '../../engine/src/combat-events';
import type { Hit, Monster } from '../../engine/src/person';
import type { Town } from '../../engine/src/town';
import { hasHangul, koreanFont, localeRevision, translate } from '../../localization/src/index';
import { combatFace } from '../../native-ui/src/fonts';
import { TextNode, type Rgb } from './paint';
import {
  anchorOf,
  combatLayers,
  cuesOf,
  ease,
  isPrimary,
  onView,
  popScale,
  swingsOf,
  struckCreature,
  tone,
  unit,
} from './combat-paint';
import { mix } from './vector-paint';
import { monsterHeight } from './monster-rank-look';
import type { WorldRendererState } from './world-renderer-state';
import { odinOf } from '../../engine/src/odin-identity';
import { treeBornGame } from '../../engine/src/sprouts';
import { TreeWorkKind } from '../../engine/src/person';
import { rankWord, sproutTier } from '../../engine/src/sprout-merge';
import { unitTypeOf } from '../../engine/src/unit-types';
import { kindColour } from '../../engine/src/kind-colours';
import { lit } from '../../content/src/midgard-palette';
import { birthName } from './birth-name';

export enum TextKind {
  Dealt,
  Crit,
  Taken,
  Block,
  Level,
  /** The name a tree child is born as, over it as it stands up from its tree ("Sword Warrior"). */
  Birth,
}
interface Style {
  color: Rgb;
  size: number;
  life: number;
  pop: boolean;
}
// Sage is lifted toward peach so the words read on sunlit grass.
const sageText = mix(tone.sage, tone.peach, 0.35);
export const textStyles: Record<TextKind, Style> = {
  // Ordinary blows are small and brief, so that a swarm's numbers never bury Odin and his band.
  [TextKind.Dealt]: { color: tone.peach, size: 7, life: 0.5, pop: false },
  [TextKind.Crit]: { color: tone.ochre, size: 13, life: 0.95, pop: true },
  [TextKind.Taken]: { color: tone.rust, size: 7, life: 0.5, pop: false },
  [TextKind.Block]: { color: tone.sand, size: 6, life: 0.5, pop: false },
  [TextKind.Level]: { color: sageText, size: 10, life: 1.3, pop: true },
  [TextKind.Birth]: { color: tone.pale, size: 9, life: 1.5, pop: true },
};
/** Births' names: when they stand after the tree's wake (the fold and the stand-up of `makingTiming`), the stagger
 * between children of one tree, the step each stands above the last, and how many are shown at once. */
export const birthNameRules = { after: 0.62, stagger: 0.14, stack: 1.45, lift: 13, gap: 8, most: 5, gilt: lit('gilt'), screen: 14 };
/** A birth's name keeps about `screen` pixels tall however close the view, never larger than at its own size. */
const birthScale = (s: WorldRendererState) => Math.min(1, birthNameRules.screen / (textStyles[TextKind.Birth].size * s.view.zoom));
/** The Korean face for words in Hangul; Cinzel's capitals stand taller, so Hangul is set a little smaller. */
export const hangulFace = `${koreanFont}-Bold`;
const hangulScale = 0.9;
/** Blows on one target this close together read as one number. */
export const mergeWindow = 0.15;
const maxFloaters = 28;

export interface Floater {
  key: string;
  kind: TextKind;
  value: number;
  /** English source of a word, translated when drawn; '' for numbers. */
  words: string;
  text: string;
  at: number;
  /** Clock time of the last blow merged in. */
  last: number;
  anchor: Point;
  lift: number;
  /** How far newer words on the same target have pushed this one up, and how far it has moved so far. */
  push: number;
  pushed: number;
  side: number;
  front: TextNode;
  back: TextNode;
  /** Its own colour, over its kind's. */
  color?: Rgb;
}
interface TextState {
  town: Town;
  nextHit: bigint;
  nextCue: bigint;
  nextTree: bigint;
  floaters: Floater[];
  /** Clock time of the last pose, for easing the push. */
  posed: number;
  bounds: Map<string, { cx: number; cy: number }>;
  locale: number;
}
const states = new WeakMap<WorldRendererState, TextState>();

export function combatTextOf(s: WorldRendererState): readonly Floater[] {
  return states.get(s)?.floaters ?? [];
}
const labelOf = (kind: TextKind, value: number, words: string) =>
  kind === TextKind.Taken
    ? `-${value}`
    : kind === TextKind.Dealt || kind === TextKind.Crit
      ? `${value / 10}` // Creature hits are recorded in tenths of a health point, including in old saves.
      : kind === TextKind.Birth && value > 1
        ? `${translate(words)} · ${translate(`Rank ${rankWord(value)}`)}`
        : translate(words);

function centre(s: WorldRendererState, state: TextState, text: string, size: number, font: string) {
  const id = `${font}|${size}|${text}`;
  let found = state.bounds.get(id);
  if (!found) {
    const b = s.measureText(text, size, font),
      fine = b && Number.isFinite(b.x + b.y + b.w + b.h) && b.w > 0;
    found = fine
      ? { cx: b.x + b.w / 2, cy: b.y + b.h / 2 }
      : { cx: text.length * size * 0.3, cy: size * 0.5 };
    if (state.bounds.size > 256) state.bounds.clear();
    state.bounds.set(id, found);
  }
  return found;
}
const sizeOf = (item: Floater) => textStyles[item.kind].size * (hasHangul(item.text) ? hangulScale : 1);
function restyle(s: WorldRendererState, item: Floater): void {
  const style = textStyles[item.kind],
    font = hasHangul(item.text) ? hangulFace : combatFace(s.tvg),
    size = sizeOf(item);
  for (const node of [item.back, item.front]) {
    node.font = font;
    node.size = size;
    node.text = item.text;
    node.version++;
  }
  item.front.color = [...(item.color ?? style.color), 255];
  item.back.color = [...tone.ink, 255];
  item.back.outline(Math.max(1.6, style.size * 0.2), ...tone.ink);
}
function spawn(
  s: WorldRendererState,
  state: TextState,
  key: string,
  kind: TextKind,
  value: number,
  words: string,
  at: number,
  anchor: Point,
  lift: number,
  color?: Rgb,
): Floater {
  // Older words on the same target make room above the new one instead of stacking under it.
  const now = state.town.clock(),
    room = textStyles[kind].size * 1.05;
  let stacked = 0;
  for (const f of state.floaters)
    if (f.key === key && now - f.at < textStyles[f.kind].life) {
      f.push += room;
      stacked++;
    }
  const item: Floater = {
    key,
    kind,
    value,
    words,
    text: labelOf(kind, value, words),
    at,
    last: at,
    anchor: { ...anchor },
    lift,
    push: 0,
    pushed: 0,
    side: (Number(state.nextHit + state.nextCue) + stacked) % 2 ? 1 : -1,
    front: new TextNode(),
    back: new TextNode(),
    color,
  };
  restyle(s, item);
  const layer = combatLayers(s).text;
  layer.add(item.back).add(item.front);
  state.floaters.push(item);
  if (state.floaters.length > maxFloaters) retire(s, state.floaters.shift()!);
  return item;
}
function retire(s: WorldRendererState, item: Floater): void {
  const layer = combatLayers(s).text;
  layer.remove(item.back);
  layer.remove(item.front);
}
/** Numbers on these ranks only when they say something: a crit. */
const crowd = (m: Monster | undefined) => m?.rank === MonsterRank.Swarmer || m?.rank === MonsterRank.Spitter;
function addHit(s: WorldRendererState, state: TextState, hit: Hit, monsters: readonly Monster[], own = false): void {
  if (hit.onPerson && hit.person < 0) return; // Buildings have their own bars.
  if (!hit.blocked && hit.damage <= 0) return;
  const foe = hit.onPerson ? undefined : struckCreature(hit, monsters);
  // A crit on a swarmer is told once, on the swing's target, not on every swarmer it swept.
  if (!own && !hit.onPerson && !hit.blocked && !(hit.crit && isPrimary(hit)) && crowd(foe)) return;
  const key = hit.onPerson
      ? `p${hit.person}`
      : foe
        ? `m${foe.id}`
        : `x${Math.round(hit.to.x * 2)},${Math.round(hit.to.y * 2)}`,
    kind = hit.blocked
      ? TextKind.Block
      : hit.onPerson
        ? TextKind.Taken
        : hit.crit
          ? TextKind.Crit
          : TextKind.Dealt;
  if (kind !== TextKind.Block) {
    const family = (k: TextKind) => (k === TextKind.Crit ? TextKind.Dealt : k);
    const merge = state.floaters.find(
      (f) =>
        f.key === key && family(f.kind) === family(kind) && hit.at - f.last <= mergeWindow && hit.at >= f.at,
    );
    if (merge) {
      merge.value += hit.damage;
      merge.last = hit.at;
      if (kind === TextKind.Crit && merge.kind !== TextKind.Crit) {
        merge.kind = TextKind.Crit;
        merge.at = hit.at;
      }
      merge.text = labelOf(merge.kind, merge.value, '');
      restyle(s, merge);
      return;
    }
  }
  const lift = foe ? monsterHeight(state.town, foe, s) + 15 : hit.onPerson ? 38 : 20;
  spawn(s, state, key, kind, hit.damage, kind === TextKind.Block ? 'Block' : '', hit.at, hit.to, lift);
}
/** Consumes new blows and combat cues and poses every live number. */
export function updateCombatText(s: WorldRendererState, town: Town): void {
  let state = states.get(s);
  if (!state || state.town !== town) {
    if (state) for (const item of state.floaters) retire(s, item);
    state = {
      town,
      nextHit: 0n,
      nextCue: 0n,
      nextTree: 0n,
      floaters: [],
      posed: town.clock(),
      bounds: new Map(),
      locale: localeRevision(),
    };
    states.set(s, state);
  }
  if (state.locale !== localeRevision()) {
    state.locale = localeRevision();
    for (const item of state.floaters)
      if (item.words) {
        item.text = labelOf(item.kind, item.value, item.words);
        restyle(s, item);
      }
  }
  const now = town.clock(),
    monsters = town.monsters(),
    fresh: Hit[] = [],
    // Odin's id in a fight between crowds, else -1.
    odin = treeBornGame(town) ? (odinOf(town)?.id ?? -1) : -1;
  for (const hit of town.hits()) {
    if (hit.serial < state.nextHit) continue;
    state.nextHit = hit.serial + 1n;
    if (now - hit.at > 0.5 || !onView(s, hit.to)) continue;
    if (odin >= 0) {
      // Every blow of Odin's side on an enemy shows its number, as Odin's do (the user, 2026-12-02: "I'd like text to
      // appear for all of the allies' attacks, the attack damage, like Odin's"); of the blows taken, only Odin's.
      if (hit.onPerson && hit.person !== odin) continue;
    }
    fresh.push(hit);
  }
  for (const swing of swingsOf(fresh))
    for (const hit of swing.sort((a, b) => Number(isPrimary(b)) - Number(isPrimary(a)))) addHit(s, state, hit, monsters, odin >= 0);
  for (const event of cuesOf(town)) {
    if (event.serial < state.nextCue) continue;
    state.nextCue = event.serial + 1n;
    if (now - event.at > 1 || !onView(s, event.position)) continue;
    if (odin >= 0 && event.person !== odin) continue;
    const key = event.person >= 0 ? `p${event.person}` : `x${event.position.x},${event.position.y}`;
    switch (event.cue) {
      case CombatCue.LevelUp: {
        // Several levels at once (a boss's fall) count up on one word instead of stacking.
        const shown = state.floaters.find((f) => f.key === key && f.kind === TextKind.Level && now - f.at < textStyles[f.kind].life);
        if (shown) {
          shown.value = event.amount;
          shown.text = labelOf(shown.kind, shown.value, (shown.words = `Level ${event.amount}`));
          restyle(s, shown);
          break;
        }
        spawn(
          s,
          state,
          key,
          TextKind.Level,
          event.amount,
          `Level ${event.amount}`,
          event.at,
          event.position,
          38,
        );
        break;
      }
      case CombatCue.Crit:
      case CombatCue.Block: {
        // The blow itself normally carries the flag; this only covers a cue without one.
        const crit = event.cue === CombatCue.Crit,
          flagged = town
            .hits()
            .some(
              (h) =>
                (crit ? h.crit : h.blocked) &&
                Math.abs(h.at - event.at) < 0.05 &&
                Math.min(distance(h.to, event.position), distance(h.from, event.position)) < 0.8,
            );
        if (flagged) break;
        const near = state.floaters.find(
          (f) =>
            Math.abs(f.at - event.at) <= mergeWindow &&
            distance(f.anchor, event.position) < 0.8 &&
            (f.kind === TextKind.Dealt || f.kind === TextKind.Crit),
        );
        if (crit && near) {
          near.kind = TextKind.Crit;
          restyle(s, near);
        } else if (crit)
          spawn(s, state, key, TextKind.Crit, Math.round(event.amount), '', event.at, event.position, 30);
        else spawn(s, state, key, TextKind.Block, 0, 'Block', event.at, event.position, 38);
        break;
      }
    }
  }
  births(s, state, town, now);
  const byId = new Map(monsters.map((m) => [m.id, m])),
    step = unit((now - state.posed) * 16);
  state.posed = now;
  state.floaters = state.floaters.filter((item) => {
    const style = textStyles[item.kind],
      age = now - item.at,
      t = age / style.life;
    // A birth's name waits hidden for its child to stand up.
    if (age < 0 && item.kind === TextKind.Birth) {
      for (const node of [item.back, item.front]) node.opacity(0);
      return true;
    }
    if (age < 0 || t >= 1) {
      retire(s, item);
      return false;
    }
    // Follow the target while it lives.
    const id = Number(item.key.slice(1)),
      follow =
        item.key[0] === 'p'
          ? town.person(id)?.position
          : item.key[0] === 'm'
            ? byId.get(id)?.position
            : undefined;
    if (follow) item.anchor = { ...follow };
    const foot = anchorOf(item.anchor),
      // A birth's name with reduced motion simply appears and fades where it stands.
      still = item.kind === TextKind.Birth && s.reducedMotion,
      birth = item.kind === TextKind.Birth ? birthScale(s) : 1,
      k = birth * (still ? 1 : style.pop ? popScale(unit(age / 0.38)) : 0.85 + 0.15 * ease.out(unit(age / 0.07))),
      x = foot.x + (item.kind === TextKind.Birth ? 0 : item.side * (2 + 7 * ease.in(t))),
      // A birth's stack (its `push`) is in lines of its own shown size.
      y =
        foot.y -
        item.lift -
        (item.pushed += (item.push * birth - item.pushed) * step) -
        (still ? 0 : 16 * birth * ease.out(t)),
      c = centre(s, state, item.text, item.front.size, item.front.font),
      alpha = Math.round(255 * (t < 0.6 ? 1 : 1 - ease.in((t - 0.6) / 0.4)));
    for (const node of [item.back, item.front]) {
      node.transform([k, 0, x - k * c.cx, 0, k, y - k * c.cy, 0, 0, 1]);
      node.opacity(alpha);
    }
    return true;
  });
}

/**
 * A tree given life: over each child that stands up from it, the name it was born as rises and fades (the user,
 * 2026-12-03: "when tree children are born, a text effect: Sword Warrior, Fire Mage"), with its rank in gilt when it was
 * born above the first. Children of one tree come a beat apart in one column over them, the first on top, so their names never lie
 * on each other; no more than a few are shown at once.
 */
function births(s: WorldRendererState, state: TextState, town: Town, now: number): void {
  const seed = town.map().seed();
  let shown = state.floaters.filter((f) => f.kind === TextKind.Birth).length;
  for (const event of town.treeEvents()) {
    if (event.serial < state.nextTree) continue;
    state.nextTree = event.serial + 1n;
    if (event.kind !== TreeWorkKind.Wake || !event.born || now - event.at > 1) continue;
    // The names of one tree stand in one column over its children, not each over its own, so they never cross.
    const kids = event.born.map((id) => town.person(id)).filter((p) => !!p),
      over = kids.length
        ? { x: kids.reduce((sum, p) => sum + p!.position.x, 0) / kids.length, y: kids.reduce((sum, p) => sum + p!.position.y, 0) / kids.length }
        : null;
    if (!over || !onView(s, over)) continue;
    const tallest = Math.max(...kids.map((p) => sproutTier(p!)));
    kids.forEach((p, i) => {
      if (!p || shown >= birthNameRules.most) return;
      const tier = sproutTier(p),
        color = tier > 1 ? birthNameRules.gilt : mix(tone.pale, kindColour(unitTypeOf(p)).lit, 0.22),
        item = spawn(s, state, `b${p.id}`, TextKind.Birth, tier, birthName(seed, p),
          event.at + birthNameRules.after + i * birthNameRules.stagger, over,
          birthNameRules.lift * (1 + (tallest - 1) * 0.25) + birthNameRules.gap / s.view.zoom, color);
      item.side = 0;
      item.push = (kids.length - 1 - i) * birthNameRules.stack * textStyles[TextKind.Birth].size;
      item.pushed = item.push * birthScale(s);
      shown++;
    });
  }
}
