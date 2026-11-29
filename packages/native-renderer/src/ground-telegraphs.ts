// Ground circles that fill before an area blow lands, and the eruption when it does.
import { siegeRules } from '../../engine/src/dungeon-siege';
import { monsterEntrance } from '../../engine/src/town-monsters';
import { distance, project, unproject, type Point } from '../../engine/src/geometry';
import { CombatCue, type CombatEvent } from '../../engine/src/combat-events';
import type { Town } from '../../engine/src/town';
import { SceneNode, ShapeNode, type Rgb } from './paint';
import { appendArc, cuesOf, ease, groundRadii, jitter, onView, tone, unit } from './combat-paint';
import { burstAt } from './particles/particle-emitters';
import { toneOf } from './particles/particle-tones';
import type { WorldRendererState } from './world-renderer-state';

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
  node: SceneNode;
  fill: ShapeNode;
}
interface MarkState {
  town: Town;
  next: bigint;
  marks: Mark[];
  summoning: ShapeNode | null;
}
const maxMarks = 12;
/** A mark that ran out without its blow lingers this long, fading. */
const linger = 0.35;
const states = new WeakMap<WorldRendererState, MarkState>();

export function telegraphsOf(s: WorldRendererState): { marks: readonly Mark[] } {
  return { marks: states.get(s)?.marks ?? [] };
}
/** How far a mark has filled, 0..1. */
export const markProgress = (mark: Mark, now: number) => unit((now - mark.at) / mark.duration);

function mark(kind: MarkKind, event: CombatEvent, duration: number): Mark {
  const { rx, ry } = groundRadii(event.radius),
    color = tone.rust,
    node = new SceneNode(),
    area = new ShapeNode().appendCircle(0, 0, rx, ry).fill(...color, 60),
    fill = new ShapeNode().appendCircle(0, 0, rx, ry).fill(...color, 105),
    rim = appendArc(new ShapeNode(), 0, 0, rx, ry, Math.min(3, rx * 0.08), 0, 1).fill(...color, 225);
  // Inward notches on the rim, like teeth of the coming blow.
  const teeth = new ShapeNode();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2,
      c = Math.cos(a),
      s = Math.sin(a),
      side = 0.07;
    teeth
      .moveTo(Math.cos(a - side) * rx, Math.sin(a - side) * ry)
      .lineTo(c * rx * 0.86, s * ry * 0.86)
      .lineTo(Math.cos(a + side) * rx, Math.sin(a + side) * ry)
      .close();
  }
  teeth.fill(...color, 225);
  node.add(area).add(fill).add(rim).add(teeth);
  return {
    kind,
    at: event.at,
    duration,
    center: { ...event.position },
    radius: event.radius,
    creature: event.creature,
    node,
    fill,
  };
}
/**
 * The ground breaking where an area blow lands: rocks standing up across the circle,
 * each sorted with the world where it stands, shards thrown out from the middle and dust round the rim. All of it
 * particles (`particles/particle-recipes.ts`: `erupt`, `shard`, `dust`).
 */
function eruption(s: WorldRendererState, town: Town, center: Point, radius: number, at: number, seed: number): void {
  const { rx, ry } = groundRadii(radius),
    main: Rgb = tone.brown,
    light: Rgb = tone.sand,
    count = Math.round(6 + radius * 3),
    c = project(center.x, center.y),
    shape = 'rock',
    lean = [-0.25, 0.25] as const,
    small = 1;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + jitter(seed, i) * 0.5,
      r = 0.35 + 0.65 * Math.sqrt(jitter(seed, i + 100)),
      foot = unproject(c.x + Math.cos(a) * rx * r, c.y + Math.sin(a) * ry * r),
      delay = r * 0.06 + jitter(seed, i + 400) * 0.04,
      change = { shape, angle: lean } as const;
    burstAt(s, town, 'erupt-under', { foot, seed: seed + i, at: at + delay, change: { ...change, size: [4.95 * small, 9.35 * small] } });
    burstAt(s, town, 'erupt', {
      foot, dx: -0.5, dy: -0.6, seed: seed + i, at: at + delay, tones: [toneOf(i % 4 ? main : light)],
      change: { ...change, size: [3.8 * small, 7.2 * small] },
    });
  }
  burstAt(s, town, 'shard', {
    foot: center, dy: -4, seed: seed + 700, at, tones: [toneOf(light), toneOf(tone.ochre)],
    change: { count: 6, even: true, ring: rx * 0.3, speed: rx * 0.8, squash: 0.5, rise: -10, gravity: 14, size: 2.4, spin: 4, life: 0.55, end: 0.4, delay: 0.04, stagger: 0, offset: 0 },
  });
  // Small dust puffs round the rim: a dark one with a lighter one riding on it.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.5,
      foot = unproject(c.x + Math.cos(a) * rx * 0.8, c.y + Math.sin(a) * ry * 0.8);
    burstAt(s, town, 'dust', { foot, seed: seed + i, at: at + 0.06, tones: [toneOf(main, 190)], change: { speed: 5, life: 0.75, end: 1.4, size: 6.3 } });
    burstAt(s, town, 'dust-light', { foot, dx: 1, dy: -1.5, seed: seed + i + 9, at: at + 0.08, tones: [toneOf(light, 200)], change: { speed: 5, life: 0.75, end: 1.4, size: 4.55, delay: 0 } });
  }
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
    state = { town, next: 0n, marks: [], summoning: null };
    states.set(s, state);
  }
  const now = town.clock();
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
      state.marks.push(mark(MarkKind.Danger, event, event.duration > 0 ? event.duration : 1.6));
    } else if (event.cue === CombatCue.Slam) {
      const found = state.marks.find(
        (m) =>
          m.kind === MarkKind.Danger &&
          ((event.creature >= 0 && m.creature === event.creature) || distance(m.center, event.position) < 1),
      );
      if (found) {
        layer.remove(found.node);
        state.marks = state.marks.filter((m) => m !== found);
      }
      if (now - event.at < 0.4 && onView(s, event.position, 256))
        eruption(s, town, event.position, event.radius || found?.radius || 2, event.at, Number(event.serial % 100000n));
    }
    while (state.marks.length > maxMarks) layer.remove(state.marks.shift()!.node);
  }
  state.marks = state.marks.filter((m) => {
    const age = now - m.at,
      winding = m.creature >= 0 && (town.creature(m.creature)?.windupUntil ?? -1) >= 0;
    if (winding) m.wound = true;
    // An interrupted wind-up sends no cue: the monster simply stops winding up.
    const broken = m.wound === true && !winding && age < m.duration;
    if (broken) {
      layer.remove(m.node);
      return false;
    }
    if (age < 0 || age > m.duration + linger) {
      layer.remove(m.node);
      return false;
    }
    if (!layer.children.includes(m.node)) layer.add(m.node);
    const at = project(m.center.x, m.center.y),
      p = ease.smooth(markProgress(m, now)),
      fade = age > m.duration ? 1 - (age - m.duration) / linger : 1;
    m.node.translate(at.x, at.y);
    m.node.opacity(Math.round(255 * fade * (s.currentVisibility.sample(m.center) >= 119 ? 1 : 0.5)));
    m.fill.transform([p, 0, 0, 0, p, 0, 0, 0, 1]);
    return true;
  });
}
