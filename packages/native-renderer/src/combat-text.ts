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
import { ShapeNode, TextNode, type Rgb } from './paint';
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
import { varietyOf } from '../../engine/src/kind-varieties';
import type { Person } from '../../engine/src/person';
import { hash01 } from '../../engine/src/numeric';
import type { HitLand } from '../../engine/src/sweet-spot';
import { damageNumbersOn } from './damage-number-preference';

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
  [TextKind.Dealt]: { color: tone.peach, size: 6.4, life: 0.5, pop: false },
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
const maxFloaters = 64;
/**
 * How a number of a blow on an enemy is sized, coloured and rationed (the user, 2026-12-05: "give some difference in text
 * size too (according to the unit's size)"). Size is the kind's times the striker's (a tree child's tier, Odin a step
 * over the first) times how the blow landed (`sweet-spot.ts`) times a crit, never under `least` world units (11 screen
 * pixels at the usual zoom) nor over `most`. In the game at most `cap` numbers live at once, Odin's and those nearest him
 * first; a solid hit shows one time in `solidShare`'s, a glancing one not in a crowd view (more than `crowd` numbers alive).
 */
export const damageNumberRules = {
  base: 4.3,
  tier: [1, 1.12, 1.25],
  odin: 1.3,
  land: { glancing: 0.8, solid: 1, clean: 1.2 } as Record<HitLand, number>,
  crit: 1.45,
  kill: 1.15,
  least: 3.3,
  most: 9.5,
  life: { glancing: 0.45, solid: 0.6, clean: 0.8 } as Record<HitLand, number>,
  critLife: 1,
  cap: 50,
  solidShare: 0.5,
  crowd: 20,
  /** World units a number drifts along its blow and how far neighbours are scattered from one another. */
  drift: 3,
  rise: 6,
  scatter: { x: 2, y: 2 },
  /** A number stands at this share of its target's height, this share of it out to the side, and keeps this far apart (world units). */
  chest: 0.8,
  beside: 0.35,
  gap: 1,
};
/**
 * The numbers' inks, three schemes for the user to choose among (study switch `?numbers=a|b|c`): A "quiet", all white
 * and only a crit gilt; B "by weight", muted to pale gilt with a crit in fire; C "by source", the striker's own colour.
 */
export type NumberScheme = 'a' | 'b' | 'c';
const chosenScheme = (): NumberScheme => {
  try {
    const asked = new URLSearchParams(globalThis.location?.search ?? '').get('numbers');
    return asked === 'a' || asked === 'c' ? asked : 'b';
  } catch {
    return 'b';
  }
};
const edgeAsked = (): boolean => {
  try {
    return new URLSearchParams(globalThis.location?.search ?? '').get('numberEdge') !== 'off';
  } catch {
    return true;
  }
};
/** `edge` off drops the dark edge of blows' numbers, for the user to compare (`?numberEdge=off`). */
export const numberScheme: { scheme: NumberScheme; edge: boolean } = { scheme: chosenScheme(), edge: edgeAsked() };
const white = lit('limewash'), paleGilt = mix(lit('gilt'), white, 0.45);
const schemeInk = {
  a: { glancing: mix(white, lit('plaster'), 0.5), solid: white, clean: white, crit: lit('gilt'), kill: lit('bannerRed') },
  b: { glancing: mix(lit('bone'), lit('stone'), 0.35), solid: white, clean: paleGilt, crit: lit('gilt'), kill: lit('bannerRed') },
} as const;
/** The striker's own colour, lightened, for scheme C. */
function sourceInk(town: Town, p: Person | undefined): Rgb {
  if (!p) return white;
  if (odinOf(town)?.id === p.id) return mix(lit('woad'), white, 0.55);
  const element = varietyOf(town, p),
    base = element === 'fire' ? lit('fire') : element === 'ice' ? lit('rime') : element === 'lightning' ? lit('gilt') : element === 'healer' ? lit('moss')
      : kindColour(unitTypeOf(p)).lit;
  return mix(base, white, 0.45);
}
function numberInk(town: Town, striker: Person | undefined, land: HitLand, crit: boolean, killed: boolean): Rgb {
  const scheme = numberScheme.scheme;
  if (scheme === 'c') return sourceInk(town, striker);
  const inks = schemeInk[scheme];
  // A kill is red whatever felled it; a crit is gilt with a flick under it (the user, 2026-12-05).
  return killed ? inks.kill : crit ? inks.crit : inks[land];
}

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
  /** A blow's number: its own size and life, how it landed, whose it is, and where it was scattered to. */
  size?: number;
  life?: number;
  land?: HitLand;
  odin?: boolean;
  lean?: number;
  /** A crit's gilt flick under its number. */
  mark?: ShapeNode;
  /** Where the pose wants it this frame and its shown size, for the separation pass (world units). */
  pose?: { x: number; y: number; k: number; cx: number; cy: number; w: number; h: number; alpha: number };
  /** Its box as last drawn (world units). */
  box?: { l: number; r: number; t: number; b: number };
}
interface TextState {
  town: Town;
  nextHit: bigint;
  nextCue: bigint;
  nextTree: bigint;
  floaters: Floater[];
  /** Clock time of the last pose, for easing the push. */
  posed: number;
  bounds: Map<string, { cx: number; cy: number; w: number; h: number }>;
  locale: number;
}
const states = new WeakMap<WorldRendererState, TextState>();

export function combatTextOf(s: WorldRendererState): readonly Floater[] {
  return states.get(s)?.floaters ?? [];
}
/** Tenths of health as read: one decimal under ten, whole above. */
const tenths = (value: number) => (value < 100 ? `${Math.round(value) / 10}` : `${Math.round(value / 10)}`);
const labelOf = (kind: TextKind, value: number, words: string) =>
  kind === TextKind.Taken
    ? `-${value}`
    : kind === TextKind.Dealt || kind === TextKind.Crit
      ? tenths(value) // Creature hits are recorded in tenths of a health point, including in old saves.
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
      ? { cx: b.x + b.w / 2, cy: b.y + b.h / 2, w: b.w, h: b.h }
      : { cx: text.length * size * 0.3, cy: size * 0.5, w: text.length * size * 0.6, h: size };
    if (state.bounds.size > 256) state.bounds.clear();
    state.bounds.set(id, found);
  }
  return found;
}
const sizeOf = (item: Floater) => (item.size ?? textStyles[item.kind].size) * (hasHangul(item.text) ? hangulScale : 1);
const lifeOf = (item: Floater) => item.life ?? textStyles[item.kind].life;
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
  // A blow's number has a thin edge growing with its size (a glancing one's thinnest); in scheme C a crit's is gilt.
  const edge = item.size === undefined ? tone.ink : item.kind === TextKind.Crit && numberScheme.scheme === 'c' ? lit('gilt') : tone.ink;
  item.back.color = [...edge, item.size !== undefined && !numberScheme.edge ? 0 : 255];
  item.back.outline(item.size === undefined ? Math.max(1.6, style.size * 0.2)
    : !numberScheme.edge ? 0 : Math.max(0.8, size * (item.land === 'glancing' ? 0.1 : item.land === 'clean' || item.kind === TextKind.Crit ? 0.16 : 0.13)), ...edge);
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
  extra?: Partial<Floater>,
): Floater {
  // Older words on the same target make room above the new one instead of stacking under it.
  const now = state.town.clock(),
    room = textStyles[kind].size * 1.05;
  let stacked = 0;
  for (const f of extra?.size === undefined ? state.floaters : [])
    if (f.key === key && now - f.at < lifeOf(f)) {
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
    ...extra,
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
  if (item.mark) layer.remove(item.mark);
}
const popNumber = (age: number) => (age < 0.06 ? 0.6 + 0.55 * ease.out(age / 0.06) : age < 0.12 ? 1.15 - 0.15 * ease.smooth((age - 0.06) / 0.06) : 1);
/** Numbers on these ranks only when they say something: a crit. */
const crowd = (m: Monster | undefined) => m?.rank === MonsterRank.Swarmer || m?.rank === MonsterRank.Spitter;
interface Ration {
  /** Odin's id and where he stands, or -1 and null outside the tree-born game. */
  odin: number;
  at: Point | null;
  /** Whether numbers are thinned and capped (the game, not the Combat Simulator). */
  thin: boolean;
}
function addHit(s: WorldRendererState, state: TextState, hit: Hit, monsters: readonly Monster[], own = false, ration?: Ration): void {
  if (hit.onPerson && hit.person < 0) return; // Buildings have their own bars.
  if (!hit.blocked && hit.damage <= 0) return;
  const foe = hit.onPerson ? undefined : struckCreature(hit, monsters);
  // A crit on a swarmer is told once, on the swing's target, not on every swarmer it swept.
  if (!own && !hit.onPerson && !hit.blocked && !(hit.crit && isPrimary(hit)) && crowd(foe)) return;
  const dealt = !hit.onPerson && !hit.blocked,
    land: HitLand = hit.land ?? 'solid',
    striker = state.town.person(hit.attacker ?? hit.person),
    byOdin = !!striker && striker.id === ration?.odin,
    killed = !!foe && foe.health <= 0,
    loud = hit.crit || hit.heavy || land === 'clean' || killed || byOdin;
  const joins = state.floaters.some((f) => f.key === `m${foe?.id}` && hit.at - f.last <= mergeWindow && hit.at >= f.at);
  if (dealt && ration?.thin && !loud && !joins) {
    const alive = state.floaters.filter((f) => f.kind === TextKind.Dealt || f.kind === TextKind.Crit).length;
    if (land === 'glancing' && alive > damageNumberRules.crowd) return;
    if (land === 'solid' && hash01(state.town.map().seed(), Number(hit.serial % 1000003n), 7, 41) >= damageNumberRules.solidShare) return;
  }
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
      // A merged number keeps the better landing's look.
      const order: HitLand[] = ['glancing', 'solid', 'clean'];
      if (hit.land && merge.land && order.indexOf(hit.land) > order.indexOf(merge.land)) {
        merge.size = Math.min(damageNumberRules.most, (merge.size ?? damageNumberRules.base) * damageNumberRules.land[hit.land] / damageNumberRules.land[merge.land]);
        merge.land = hit.land;
        if (merge.kind !== TextKind.Crit && numberScheme.scheme !== 'c') merge.color = numberInk(state.town, undefined, hit.land, false, false);
        merge.life = damageNumberRules.life[hit.land];
      }
      if (kind === TextKind.Crit && merge.kind !== TextKind.Crit) {
        merge.kind = TextKind.Crit;
        merge.at = hit.at;
        if (numberScheme.scheme !== 'c') merge.color = numberInk(state.town, undefined, 'solid', true, false);
        merge.size = Math.min(damageNumberRules.most, (merge.size ?? damageNumberRules.base) * damageNumberRules.crit);
        merge.life = damageNumberRules.critLife;
      }
      merge.text = labelOf(merge.kind, merge.value, '');
      restyle(s, merge);
      return;
    }
  }
  const tall = foe ? monsterHeight(state.town, foe, s) : 0,
    lift = foe ? (dealt ? tall * damageNumberRules.chest : tall + 15) : hit.onPerson ? 38 : 20;
  if (!dealt) {
    spawn(s, state, key, kind, hit.damage, kind === TextKind.Block ? 'Block' : '', hit.at, hit.to, lift);
    return;
  }
  const r = damageNumberRules,
    grade = byOdin ? r.odin : striker ? r.tier[Math.min(3, sproutTier(striker)) - 1] ?? 1 : 1,
    size = Math.min(r.most, Math.max(r.least, r.base * grade * r.land[land] * (hit.crit ? r.crit : 1) * (killed ? r.kill : 1)));
  // The cap: the number farthest from Odin goes first, never his own; a new one farther than all is not shown.
  if (ration?.thin) {
    const numbers = state.floaters.filter((f) => f.kind === TextKind.Dealt || f.kind === TextKind.Crit);
    if (numbers.length >= r.cap) {
      const away = (at: Point) => (ration.at ? distance(at, ration.at) : 0);
      let worst: Floater | null = null;
      for (const f of numbers) if (!f.odin && (!worst || away(f.anchor) > away(worst.anchor))) worst = f;
      if (!worst || (!byOdin && away(worst.anchor) <= away(hit.to))) return;
      retire(s, worst);
      state.floaters.splice(state.floaters.indexOf(worst), 1);
    }
  }
  const item = spawn(s, state, key, kind, hit.damage, '', hit.at, hit.to, lift, numberInk(state.town, striker ?? undefined, land, !!hit.crit, killed), {
    size, life: hit.crit ? r.critLife : r.life[land], land, odin: byOdin,
  });
  // It drifts away from its striker along the blow, scattered so neighbours' numbers never share a line.
  const from = s.view.toScreen(anchorOf(hit.from), 1, 1), to = s.view.toScreen(anchorOf(hit.to), 1, 1),
    seed = state.town.map().seed(), serial = Number(hit.serial % 1000003n);
  item.side = to.x >= from.x ? 1 : -1;
  // Beside its own body, past it from the striker, a little scattered.
  item.lean = item.side * (tall * r.beside + hash01(seed, serial, 3, 17) * r.scatter.x);
  item.lift += hash01(seed, serial, 5, 19) * r.scatter.y;
  if (hit.crit) {
    // A crit's flick: a short tapered gilt stroke under the number, in the number's own frame.
    const c = centre(s, state, item.text, item.front.size, item.front.font), x0 = c.cx - c.w * 0.5, x1 = c.cx + c.w * 0.55,
      y0 = c.cy + c.h * 0.7, lip = Math.max(1.4, size * 0.16), mark = new ShapeNode();
    mark.moveTo(x0, y0 + lip * 0.5).lineTo(x1, y0 - lip * 0.9).lineTo(x1 - lip * 0.6, y0 + lip * 0.6).close().fill(...lit('gilt'));
    item.mark = mark;
    combatLayers(s).text.add(mark);
  }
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
    if (!hit.onPerson && !hit.blocked && !damageNumbersOn()) continue;
    fresh.push(hit);
  }
  const ration: Ration = { odin, at: odin >= 0 ? (town.person(odin)?.position ?? null) : null, thin: odin >= 0 && !town.combatField };
  for (const swing of swingsOf(fresh))
    for (const hit of swing.sort((a, b) => Number(isPrimary(b)) - Number(isPrimary(a)))) addHit(s, state, hit, monsters, odin >= 0, ration);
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
      t = age / lifeOf(item),
      number = item.size !== undefined;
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
      calm = number && s.reducedMotion,
      // A blow's number pops (0.6 to 1.15 and back in about 0.12 s) and drifts along its blow.
      k = birth * (still || calm ? 1 : number ? popNumber(age) : style.pop ? popScale(unit(age / 0.38)) : 0.85 + 0.15 * ease.out(unit(age / 0.07))),
      x = foot.x + (item.lean ?? 0) + (item.kind === TextKind.Birth || calm ? 0 : number ? item.side * damageNumberRules.drift * ease.out(t) : item.side * (2 + 7 * ease.in(t))),
      // A birth's stack (its `push`) is in lines of its own shown size.
      y =
        foot.y -
        item.lift -
        (item.pushed += (item.push * birth - item.pushed) * step) -
        (still || calm ? 0 : (number ? damageNumberRules.rise : 16) * birth * ease.out(t)),
      c = centre(s, state, item.text, item.front.size, item.front.font),
      fade = t < 0.6 ? 1 : 1 - ease.in((t - 0.6) / 0.4),
      // A blow's number fades in flat steps.
      alpha = Math.round(255 * (number ? Math.ceil(fade * 4) / 4 : fade));
    if (number) item.pose = { x, y, k, cx: c.cx, cy: c.cy, w: c.w * k, h: c.h * k, alpha };
    else
      for (const node of [item.back, item.front]) {
        node.transform([k, 0, x - k * c.cx, 0, k, y - k * c.cy, 0, 0, 1]);
        node.opacity(alpha);
      }
    return true;
  });
  separate(state.floaters);
}
/** The live numbers' boxes as last drawn (world units), for the studies. */
export const shownBoxes: NonNullable<Floater['box']>[] = [];
/**
 * Live numbers never lie on each other: the bigger, then the newer, keeps its place and any other that would overlap it
 * rises just clear of it (a few dozen boxes, so a plain pass over those placed).
 */
function separate(floaters: readonly Floater[]): void {
  const numbers = floaters.filter((f) => f.pose).sort((a, b) => (b.size ?? 0) - (a.size ?? 0) || b.at - a.at),
    placed: NonNullable<Floater['box']>[] = (shownBoxes.length = 0, shownBoxes),
    gap = damageNumberRules.gap;
  for (const item of numbers) {
    const p = item.pose!;
    let y = p.y;
    for (let moved = true, n = 0; moved && n <= placed.length; ++n) {
      moved = false;
      for (const o of placed)
        if (p.x - p.w / 2 < o.r + gap && p.x + p.w / 2 > o.l - gap && y - p.h / 2 < o.b + gap && y + p.h / 2 > o.t - gap) {
          y = o.t - gap - p.h / 2;
          moved = true;
        }
    }
    item.box = { l: p.x - p.w / 2, r: p.x + p.w / 2, t: y - p.h / 2, b: y + p.h / 2 };
    placed.push(item.box);
    const matrix: [number, number, number, number, number, number, number, number, number] = [p.k, 0, p.x - p.k * p.cx, 0, p.k, y - p.k * p.cy, 0, 0, 1];
    for (const node of item.mark ? [item.back, item.front, item.mark] : [item.back, item.front]) {
      node.transform(matrix);
      node.opacity(p.alpha);
    }
    item.pose = undefined;
  }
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
