// Danger marks on the ground that fill before a boss's (or a guardian's) area blow lands, and the strike when it does
// (`boss-strikes.ts`).
import { siegeRules } from '../../engine/src/dungeon-siege';
import { monsterEntrance } from '../../engine/src/town-monsters';
import { distance, project, type Point } from '../../engine/src/geometry';
import { CombatCue, type CombatEvent } from '../../engine/src/combat-events';
import type { Town } from '../../engine/src/town';
import { lit, shade } from '../../content/src/midgard-palette';
import { SceneNode, ShapeNode, type Rgb } from './paint';
import { appendArc, appendSmooth, cuesOf, ease, groundRadii, jitter, onView, tone, unit } from './combat-paint';
import { showFall, showStrike } from './boss-strikes';
import { bossAfield } from '../../engine/src/boss-raids';
import { familyOf, type Family } from '../../engine/src/campaign-steps';
import type { WorldRendererState } from './world-renderer-state';
import type { MarkShape } from '../../engine/src/danger-marks';
import { anchorOf, appendShapeCracks, appendShapeOutline } from './boss-mark-shapes';
import { showPatternStrike } from './boss-pattern-fx';
import { updateSurtrFx } from './surtr-fx';
import { updateStormCallFx } from './storm-call-fx';

export enum MarkKind {
  /** A monster's telegraphed blow: the one reserved danger colour. */
  Danger,
}
export interface Mark {
  kind: MarkKind;
  at: number;
  duration: number;
  center: Point;
  radius: number;
  creature: number;
  /** Set once the monster was seen winding up, so a later stop means the blow was broken. */
  wound?: boolean;
  /** When it was broken off or ran out without its blow, so it shrinks away from then. */
  leaving?: number;
  node: SceneNode;
  fill: ShapeNode;
  cracks: ShapeNode;
  /** A boss pattern's mark that is not a round (`boss-patterns.ts`): its fill and cracks are drawn again as they grow. */
  shape?: MarkShape;
  tag?: number;
  seed?: number;
  /** The drawing it was last built for. */
  built?: number;
}
interface MarkState {
  town: Town;
  next: bigint;
  marks: Mark[];
  summoning: ShapeNode | null;
  /** The boss afield and its family, so its fall can break the ground in its own look once it is gone. */
  boss: { id: number; family: Family } | null;
}
const maxMarks = 24;
const states = new WeakMap<WorldRendererState, MarkState>();
/** The look of a danger mark: no ring and no stroke (the user, 2026-12-01: "Is a stroke outline really needed on an
 * effect?"). A stain on the ground in the danger colour's shade, its edge the true reach of the blow and softened by a
 * thin uneven feather a step paler outside it; the colour's lit tone spreads out from the middle and reaches the edge
 * on the blow; cracks run out through it over its last part. Held on twos. */
export const markRules = {
  /** Alpha of the feather outside the edge, the stain, the spreading fill and the cracks. */
  feather: 64,
  stain: 118,
  fill: 168,
  cracks: 196,
  /** How far the feather reaches past the edge (share of the radius), and how uneven the outlines are. */
  featherReach: 0.075,
  wobble: 0.055,
  /** The fill starts at this share of the radius; cracks start at this share of the time and reach this far. */
  fillFrom: 0.12,
  cracksFrom: 0.5,
  crackReach: 0.74,
  /** Seconds it takes to open (from `opens` of its size), and to shrink away when it is broken or runs out. */
  open: 0.1,
  opens: 0.72,
  leave: 0.2,
} as const;
/** A mark's progress counted in drawings of thirty a second, so it moves on twos like everything held. */
const onTwos = (t: number) => Math.floor(t * 30 + 1e-6) / 30;
/** How far a mark has filled, 0..1. */
export const markProgress = (mark: Mark, now: number) => unit((now - mark.at) / mark.duration);

export function telegraphsOf(s: WorldRendererState): { marks: readonly Mark[] } {
  return { marks: states.get(s)?.marks ?? [] };
}
/** An uneven closed outline about the origin on the ground's slant: a few long swells of its own, never lobes. */
function stainLoop(shape: ShapeNode, rx: number, ry: number, seed: number, salt: number, wobble: number, dx = 0, dy = 0): ShapeNode {
  const pts: number[] = [],
    corners = 11,
    p1 = jitter(seed, salt) * Math.PI * 2,
    p2 = jitter(seed, salt + 1) * Math.PI * 2;
  for (let i = 0; i < corners; i++) {
    const a = (i / corners) * Math.PI * 2,
      r = 1 + wobble * (Math.sin(2 * a + p1) * 0.6 + Math.sin(3 * a + p2) * 0.4);
    pts.push(dx + Math.cos(a) * rx * r, dy + Math.sin(a) * ry * r);
  }
  return appendSmooth(shape, pts, [], 1);
}
/** Cracks as filled wedges from the middle out: each narrows with a bend to a sharp end. */
function appendCracks(shape: ShapeNode, rx: number, ry: number, seed: number, count: number): ShapeNode {
  for (let i = 0; i < count; i++) {
    const a = ((i + jitter(seed, 60 + i) * 0.7) / count) * Math.PI * 2,
      reach = 0.7 + 0.3 * jitter(seed, 80 + i),
      ex = Math.cos(a) * rx * reach,
      ey = Math.sin(a) * ry * reach,
      len = Math.hypot(ex, ey),
      nx = -ey / len,
      ny = ex / len,
      w = Math.max(1.6, len * 0.06),
      bend = (jitter(seed, 100 + i) - 0.5) * len * 0.18,
      mx = ex * 0.5 + nx * bend,
      my = ey * 0.5 + ny * bend;
    appendSmooth(shape, [nx * w, ny * w, mx + nx * w * 0.6, my + ny * w * 0.6, ex, ey, mx - nx * w * 0.6, my - ny * w * 0.6, -nx * w, -ny * w], [2], 0.8);
  }
  return shape;
}
/** A mark that holds no danger (a grave about to open, a tree about to be pulled up) is a stain of the earth. */
const earthy = (event: CombatEvent) => event.text === 'boss:graves' || event.text === 'boss:pull';
/** The danger colour a step paler at night (as the combat look's particles), so the mark still reads in the dark. */
function danger(town: Town, which: 'lit' | 'shade'): Rgb {
  const base = which === 'lit' ? lit('lava') : shade('lava'),
    pale = lit('plaster'),
    k = 0.45 * (town.climate?.().night ?? 0);
  return [base[0] + (pale[0] - base[0]) * k, base[1] + (pale[1] - base[1]) * k, base[2] + (pale[2] - base[2]) * k];
}
function mark(town: Town, kind: MarkKind, event: CombatEvent, duration: number): Mark {
  if (event.mark && event.mark.kind !== 'round') return shapedMark(town, kind, event, event.mark, duration);
  const { rx, ry } = groundRadii(event.radius),
    seed = Number(event.serial % 100000n),
    deep = earthy(event) ? shade('soil') : danger(town, 'shade'),
    bright = earthy(event) ? lit('bone') : danger(town, 'lit'),
    node = new SceneNode(),
    reach = 1 + markRules.featherReach,
    // The feather leans down-right, away from the light on the screen's left, as the shade of every form does.
    feather = stainLoop(new ShapeNode(), rx * reach, ry * reach, seed, 3, markRules.wobble * 1.6, rx * 0.02, ry * 0.03).fill(...deep, markRules.feather),
    stain = stainLoop(new ShapeNode(), rx, ry, seed, 1, markRules.wobble).fill(...deep, markRules.stain),
    fill = stainLoop(new ShapeNode(), rx, ry, seed, 1, markRules.wobble).fill(...bright, markRules.fill),
    cracks = appendCracks(new ShapeNode(), rx * markRules.crackReach, ry * markRules.crackReach, seed, event.radius > 1.2 ? 6 : 3).fill(...tone.ink, markRules.cracks);
  node.add(feather).add(stain).add(fill).add(cracks);
  return {
    kind,
    at: event.at,
    duration,
    center: { ...event.position },
    radius: event.radius,
    creature: event.creature,
    node,
    fill,
    cracks,
    tag: event.mark?.tag,
  };
}
/** A cone, wedge, sweep or line of a boss's pattern: the same stain, anchored where its fill grows out from. */
function shapedMark(town: Town, kind: MarkKind, event: CombatEvent, shape: MarkShape, duration: number): Mark {
  const seed = Number(event.serial % 100000n),
    deep = danger(town, 'shade'),
    node = new SceneNode(),
    feather = appendShapeOutline(new ShapeNode(), shape, 0.16, 1, markRules.wobble * 1.6, seed + 3).fill(...deep, markRules.feather),
    stain = appendShapeOutline(new ShapeNode(), shape, 0, 1, markRules.wobble, seed).fill(...deep, markRules.stain),
    fill = new ShapeNode().fill(...danger(town, 'lit'), markRules.fill),
    cracks = new ShapeNode().fill(...tone.ink, markRules.cracks);
  node.add(feather).add(stain).add(fill).add(cracks);
  return { kind, at: event.at, duration, center: { ...anchorOf(shape) }, radius: event.radius, creature: event.creature, node, fill, cracks, shape, tag: shape.tag, seed };
}
/** Consumes telegraph and slam cues and poses the marks on the ground layer. */
export function updateGroundTelegraphs(s: WorldRendererState, town: Town): void {
  let state = states.get(s);
  const layer = s.combatGround;
  if (!state || state.town !== town) {
    if (state) {
      if (state.summoning) layer.remove(state.summoning);
      for (const item of state.marks) layer.remove(item.node);
    }
    state = { town, next: 0n, marks: [], summoning: null, boss: null };
    states.set(s, state);
  }
  const now = town.clock(),
    boss = bossAfield(town);
  if (boss) state.boss = { id: boss.id, family: familyOf(town, boss) };
  // Read the circle from the simulation so it also appears when loading mid-summon.
  let marked = false;
  town.sieges?.forEach((siege, gate) => {
    if (!siege || siege.health > 0 || siege.guardian >= 0) return;
    const at = monsterEntrance(town.map().dungeons()[gate]);
    if (!onView(s, at, 180) || s.currentVisibility.sample(at) < 119) return;
    const shape = state.summoning ??= new ShapeNode().fill(...tone.ochre, 235);
    if (!marked) {
      shape.reset();
      if (!layer.children.includes(shape)) layer.add(shape);
      marked = true;
    }
    const { x, y } = project(at.x, at.y), { rx, ry } = groundRadii(1.65);
    appendArc(shape, x, y, rx, ry, 2.8, 0, 1);
    const progress = unit(1 - (siege.summonAt - now) / siegeRules.summonSeconds);
    appendArc(shape, x, y, rx * 0.79, ry * 0.79, 2.8, 0, progress);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, u = Math.cos(a), v = Math.sin(a);
      shape.moveTo(x + rx * 0.9 * u, y + ry * 0.9 * v)
        .lineTo(x + rx * (0.72 * u - 0.07 * v), y + ry * (0.72 * v + 0.07 * u))
        .lineTo(x + rx * 0.62 * u, y + ry * 0.62 * v)
        .lineTo(x + rx * (0.72 * u + 0.07 * v), y + ry * (0.72 * v - 0.07 * u)).close();
    }
  });
  if (!marked && state.summoning && layer.children.includes(state.summoning)) layer.remove(state.summoning);
  for (const event of cuesOf(town)) {
    if (event.serial < state.next) continue;
    state.next = event.serial + 1n;
    if (event.cue === CombatCue.Telegraph && event.radius > 0) {
      if (now - event.at > Math.max(0.1, event.duration) || !onView(s, event.position, 256)) continue;
      state.marks.push(mark(town, MarkKind.Danger, event, event.duration > 0 ? event.duration : 1.6));
    } else if (event.cue === CombatCue.Kill && state.boss?.id === event.creature) {
      if (now - event.at < 0.4 && onView(s, event.position, 256)) showFall(s, town, event, state.boss.family, Number(event.serial % 100000n));
      state.boss = null;
    } else if (event.cue === CombatCue.Slam) {
      const tag = event.mark?.tag,
        found = state.marks.find(
          (m) =>
            m.kind === MarkKind.Danger &&
            (tag !== undefined ? m.tag === tag : (event.creature >= 0 && m.creature === event.creature) || distance(m.center, event.position) < 1),
        );
      if (found) {
        layer.remove(found.node);
        state.marks = state.marks.filter((m) => m !== found);
      }
      if (now - event.at < 0.4 && onView(s, event.position, 256)) {
        if (event.text.startsWith('boss:')) showPatternStrike(s, town, event, Number(event.serial % 100000n));
        else showStrike(s, town, event, event.radius || found?.radius || 2, Number(event.serial % 100000n));
      }
    }
    while (state.marks.length > maxMarks) layer.remove(state.marks.shift()!.node);
  }
  state.marks = state.marks.filter((m) => {
    const age = now - m.at,
      winding = m.creature >= 0 && (town.creature(m.creature)?.windupUntil ?? -1) >= 0;
    if (winding) m.wound = true;
    // An interrupted wind-up sends no cue: the monster simply stops winding up. It shrinks away, as one run out does.
    if (m.leaving === undefined && ((m.wound === true && !winding && age < m.duration) || age > m.duration)) m.leaving = now;
    if (age < 0 || (m.leaving !== undefined && now - m.leaving > markRules.leave)) {
      layer.remove(m.node);
      return false;
    }
    if (!layer.children.includes(m.node)) layer.add(m.node);
    const at = project(m.center.x, m.center.y),
      held = onTwos(age),
      opening = markRules.opens + (1 - markRules.opens) * ease.out(unit(held / markRules.open)),
      size = m.leaving === undefined ? opening : 1 - ease.in(unit(onTwos(now - m.leaving) / markRules.leave)),
      p = markRules.fillFrom + (1 - markRules.fillFrom) * ease.smooth(unit(held / m.duration)),
      q = unit((held / m.duration - markRules.cracksFrom) / (1 - markRules.cracksFrom));
    m.node.transform([size, 0, at.x, 0, size, at.y, 0, 0, 1]);
    m.node.opacity(s.currentVisibility.sample(m.center) >= 119 ? 255 : 128);
    if (m.shape) {
      // Drawn again only when a drawing of thirty a second has passed: its fill reaches out from the anchor.
      const drawing = Math.round(held * 30);
      if (m.built !== drawing) {
        m.built = drawing;
        appendShapeOutline(m.fill.reset(), m.shape, 0, p, markRules.wobble, m.seed ?? 0);
        appendShapeCracks(m.cracks.reset(), m.shape, q, m.seed ?? 0);
      }
      m.cracks.opacity(q > 0 ? 255 : 0);
      return true;
    }
    m.fill.transform([p, 0, 0, 0, p, 0, 0, 0, 1]);
    m.cracks.transform([q, 0, 0, 0, q, 0, 0, 0, 1]);
    m.cracks.opacity(q > 0 ? 255 : 0);
    return true;
  });
  updateSurtrFx(s, town, state.marks);
  updateStormCallFx(s, town, state.marks);
}
