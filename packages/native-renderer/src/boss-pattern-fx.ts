// What each of a boss's own patterns (`boss-patterns.ts`) leaves where it strikes, all of it particles (the `slam-` and
// `boss-` rows of `particles/particle-recipes.ts`) in the flat two tones of the family that struck: the hammer's wedge
// of broken ground, the shockwave's breaks rolling out, a tree's leaves and splinters, a rock's stone chunks, the frost
// breath's swells and rime, the shards breaking at their ends, graves breaking open, the charge's dust along its way,
// the sweep's broken arc, falling fire and the eruption. No ring, no stroke, no glow: stains, cracks as filled wedges,
// chunks that hop and lie, tongues of flame and round embers (the user, 2026-12-01: "Is a stroke outline really needed
// on an effect?"). Every time is the engine's; this only reads its cues.
import { bossAfield } from '../../engine/src/boss-raids';
import { Family, familyOf } from '../../engine/src/campaign-steps';
import type { CombatEvent } from '../../engine/src/combat-events';
import { round, shapeMiddle, type MarkShape } from '../../engine/src/danger-marks';
import { distance, project, type Point } from '../../engine/src/geometry';
import type { Town } from '../../engine/src/town';
import { monsterHeight } from './monster-rank-look';
import { crowded } from './boss-held';
import { breakGround, fireOver, lineFire, thrownBack } from './boss-strikes';
import { burstAt } from './particles/particle-emitters';
import { surtrStrike } from './surtr-fx';
import { namedTone } from './particles/particle-tones';
import type { WorldRendererState } from './world-renderer-state';

const toward = (from: Point, a: number, r: number): Point => ({ x: from.x + Math.cos(a) * r, y: from.y + Math.sin(a) * r });
/** Points spread over a shape: along a sector's arc at `share` of its reach, along a band's middle. */
function along(shape: MarkShape, count: number, share = 0.7): Point[] {
  if (shape.kind === 'round') return [shape.at];
  if (shape.kind === 'sector')
    return Array.from({ length: count }, (_, i) =>
      toward(shape.at, shape.facing + shape.half * 0.85 * (count > 1 ? (i / (count - 1)) * 2 - 1 : 0), shape.inner + (shape.radius - shape.inner) * share));
  return Array.from({ length: count }, (_, i) => {
    const u = (i + 0.5) / count;
    return { x: shape.from.x + (shape.to.x - shape.from.x) * u, y: shape.from.y + (shape.to.y - shape.from.y) * u };
  });
}
/** The screen way from `from` to `to`: its angle and length in pixels. */
export function screenWay(from: Point, to: Point): { angle: number; length: number } {
  const a = project(from.x, from.y), b = project(to.x, to.y);
  return { angle: Math.atan2(b.y - a.y, b.x - a.x), length: Math.hypot(b.x - a.x, b.y - a.y) };
}
const familyOfEvent = (town: Town): Family => {
  const boss = bossAfield(town);
  return boss ? familyOf(town, boss) : Family.Thought;
};
const wood = ['wood', 'wood.shade'].map(namedTone),
  stone = ['stone', 'stone.shade'].map(namedTone),
  molten = ['lava', 'ash'].map(namedTone);

/** A pattern's strike seen landing: its own debris by what it is (`event.text`, `boss:<pattern>`) and its shape. */
export function showPatternStrike(s: WorldRendererState, town: Town, event: CombatEvent, seed: number): void {
  if (surtrStrike(s, town, event, seed)) return;
  const shape = event.mark ?? round(event.position, event.radius), at = event.at, family = familyOfEvent(town),
    middle = shapeMiddle(shape), name = event.text.slice(5);
  switch (name) {
    case 'hammer': {
      // One heavy wedge of broken ground at its head, and the thrown landing.
      const head = shape.kind === 'sector' ? toward(shape.at, shape.facing, shape.radius * 0.62) : middle;
      breakGround(s, town, head, 1.25, at, seed, family, { cracks: 7, chunks: 6 });
      for (const [i, p] of along(shape, 2, 0.35).entries()) breakGround(s, town, p, 0.5, at + 0.03, seed + 400 + i * 17, family, { cracks: 3, chunks: 1, wave: false, flash: false });
      thrownBack(s, town, { ...event, position: head }, 1.2, seed);
      break;
    }
    case 'shockwave':
      breakGround(s, town, middle, shape.kind === 'band' ? shape.half * 1.1 : 0.7, at, seed, family, { cracks: 4, chunks: 2, flash: false });
      break;
    case 'sweep':
      // The blade's own trail carries the swing. The ground catches along the rim after the first contact.
      for (const [i, p] of along(shape, 5, 0.78).entries()) {
        const contact = at + Math.abs(i - 2) * 0.034;
        breakGround(s, town, p, 0.59, contact, seed + i * 31, Family.Fire, { cracks: 2, chunks: 1, wave: i === 2, flash: i === 2 });
        burstAt(s, town, 'slam-tongue', { foot: p, seed: seed + 500 + i, at: contact, scale: 0.85, change: { count: 1 } });
      }
      thrownBack(s, town, { ...event, position: shape.kind === 'sector' ? shape.at : middle }, 2.2, seed);
      break;
    case 'axe':
    case 'treeswing': {
      // Broken ground along the arc the blow swept, the struck thrown off it.
      const points = along(shape, 4);
      for (const [i, p] of points.entries())
        breakGround(s, town, p, 0.6, at + i * 0.025, seed + i * 31, family, { cracks: 3, chunks: 1, wave: i % 2 === 0, flash: i === 0 });
      if (family === Family.Fire) for (const [i, p] of points.entries()) burstAt(s, town, 'slam-tongue', { foot: p, seed: seed + 500 + i, at: at + 0.03 * i });
      if (name === 'treeswing') for (const [i, p] of points.entries()) if (i % 2) burstAt(s, town, 'boss-leaf', { foot: p, lift: 18, seed: seed + 600 + i, at });
      thrownBack(s, town, { ...event, position: shape.kind === 'sector' ? shape.at : middle }, 2.2, seed);
      break;
    }
    case 'treebreak':
    case 'treethrow': {
      // The tree breaks over the ground: splinters and leaves where it struck, a long break of the ground under it.
      const points = along(shape, name === 'treethrow' ? 4 : 3, 0.8), end = points.at(-1)!;
      for (const [i, p] of points.entries()) {
        breakGround(s, town, p, 0.55, at + i * 0.03, seed + i * 31, family, { cracks: 3, chunks: 1, wave: false, flash: false });
        burstAt(s, town, 'boss-leaf', { foot: p, lift: 14, seed: seed + 600 + i, at });
      }
      burstAt(s, town, 'finish-chip', { foot: end, seed: seed + 700, at, tones: wood, change: { count: 6 } });
      thrownBack(s, town, { ...event, position: middle }, 1.6, seed);
      break;
    }
    case 'pull':
      // The tree tears out of the earth: clods thrown up round a pit.
      breakGround(s, town, shape.kind === 'round' ? shape.at : middle, 0.6, at, seed, Family.Thought, { cracks: 4, chunks: 3, flash: false });
      burstAt(s, town, 'boss-leaf', { foot: middle, lift: 30, seed: seed + 600, at });
      break;
    case 'throw':
    case 'boulder': {
      // The rock lands and breaks: chunks of stone (or of molten rock that burns where they fall).
      const radius = shape.kind === 'round' ? shape.radius : 1.2;
      breakGround(s, town, middle, radius, at, seed, name === 'boulder' ? Family.Fire : family, { cracks: 6, chunks: 3 });
      burstAt(s, town, 'slam-chunk', { foot: middle, seed: seed + 800, at, tones: name === 'boulder' ? molten : stone, toneB: name === 'boulder' ? namedTone('ash.shade') : namedTone('stone.shade'), change: { count: 7, speed: [70, 120] } });
      if (name === 'boulder') fireOver(s, town, middle, radius, at, seed, 3);
      thrownBack(s, town, { ...event, position: middle }, radius, seed);
      break;
    }
    case 'breath':
    case 'firebreath': {
      // The breath rolls out from the boss's mouth over its cone: low swells, and what it leaves lies on the ground.
      if (shape.kind !== 'sector') break;
      const way = screenWay(shape.at, toward(shape.at, shape.facing, shape.radius)),
        fire = name === 'firebreath',
        cloud = fire ? ['fire@225', 'lava@235'] : ['rimeCrest@230', 'bannerBlue@240'];
      const boss = bossAfield(town), mouth = boss ? monsterHeight(town, boss, s) * 0.45 : 20;
      burstAt(s, town, 'boss-breath', {
        foot: shape.at, lift: mouth, angle: way.angle, seed, at: at - 0.12, tones: [namedTone(cloud[0])], toneB: namedTone(cloud[1]),
        change: { speed: [way.length * 0.6, way.length * 1.05], spread: shape.half * 0.9 },
      });
      burstAt(s, town, 'boss-breath-fleck', {
        foot: shape.at, angle: way.angle, seed: seed + 1, at,
        tones: fire ? [namedTone('ash')] : [namedTone('rimeCrest')], toneB: namedTone(fire ? 'ash.shade' : 'bannerBlue.shade'),
        change: { speed: [way.length * 0.3, way.length * 0.95], spread: shape.half * 0.9 },
      });
      if (fire) for (const [i, p] of along(shape, 3, 0.6).entries()) burstAt(s, town, 'slam-tongue', { foot: p, seed: seed + 500 + i, at: at + 0.05 * i });
      break;
    }
    case 'shards':
      // Each shard breaks where its line ends; its flight was drawn as the mark filled (`boss-held.ts`).
      if (shape.kind === 'band') breakGround(s, town, shape.to, 0.45, at, seed, Family.Frost, { cracks: 3, chunks: 1, wave: false, flash: false });
      break;
    case 'charge': {
      // Dust kicked up along the way it crashed through, and the ground broken where it stopped.
      if (shape.kind !== 'band') break;
      const length = distance(shape.from, shape.to);
      for (let i = 1; i <= Math.ceil(length / 1.4); ++i) {
        const u = Math.min(1, (i * 1.4) / length), p = { x: shape.from.x + (shape.to.x - shape.from.x) * u, y: shape.from.y + (shape.to.y - shape.from.y) * u };
        breakGround(s, town, p, 0.5, at + u * 0.4, seed + i * 31, family, { cracks: 2, chunks: 1, flash: false });
      }
      breakGround(s, town, shape.to, 1, at + 0.4, seed + 900, family, { cracks: 5, chunks: 3 });
      thrownBack(s, town, { ...event, position: middle }, length / 2, seed);
      break;
    }
    case 'lunge': {
      // The lord's short lunge: snow kicked up in clods along the way it slid, a burst of snow where it stops. Snow
      // tones edged in deep ice blue, so they read on the snow of its step.
      if (shape.kind !== 'band') break;
      const length = distance(shape.from, shape.to), few = crowded(town),
        snow = [namedTone('rimeCrest'), namedTone('snow')], edge = namedTone('bannerBlue.shade');
      for (let i = 1, n = Math.max(2, Math.ceil(length / 0.8)); i <= n; ++i) {
        const u = i / n, p = { x: shape.from.x + (shape.to.x - shape.from.x) * u, y: shape.from.y + (shape.to.y - shape.from.y) * u };
        burstAt(s, town, 'slam-chunk', { foot: p, seed: seed + i * 17, at: at + u * 0.25, tones: snow, toneB: edge, change: { count: few ? 2 : 3, speed: [35, 70], size: [2.2, 3.2] } });
      }
      burstAt(s, town, 'slam-chunk', { foot: shape.to, seed: seed + 700, at: at + 0.25, tones: snow, toneB: edge, change: { count: few ? 6 : 12, speed: [60, 120], size: [2.4, 3.6] } });
      // A low cloud of snow thrown up where it stops.
      burstAt(s, town, 'boss-breath', { foot: shape.to, lift: 6, seed: seed + 703, at: at + 0.25, change: { spread: Math.PI, speed: [30, 70], count: few ? 6 : 10 } });
      burstAt(s, town, 'slam-wave', {
        foot: shape.to, seed: seed + 701, at: at + 0.27, tones: [namedTone('bannerBlue.shade@200')], toneB: namedTone('snow@230'),
        change: { ring: 8, count: few ? 6 : 10 },
      });
      burstAt(s, town, 'boss-breath-fleck', {
        foot: shape.to, seed: seed + 702, at: at + 0.27, tones: [namedTone('rimeCrest')], toneB: edge,
        change: { spread: Math.PI, speed: [30, 80], count: few ? 5 : 9 },
      });
      thrownBack(s, town, { ...event, position: middle }, length / 2, seed);
      break;
    }
    case 'graves': {
      // A grave breaks open: the earth heaves and cracks where the dead climb out.
      const p = shape.kind === 'round' ? shape.at : middle;
      breakGround(s, town, p, 0.5, at, seed, family, { cracks: 4, chunks: 2, wave: false, flash: false });
      break;
    }
    case 'rain':
    case 'pillars': {
      // A meteor lands (or a column bursts up): a short pillar of fire, molten chunks flung off, a crater ring of
      // flame tongues that sink, and the scorched break of the ground.
      const radius = shape.kind === 'round' ? shape.radius : 0.9, few = crowded(town);
      lineFire(s, town, middle, radius, at, seed);
      burstAt(s, town, 'fire-pillar', { foot: middle, seed: seed + 11, at, scale: name === 'pillars' ? 1.35 : 1 });
      burstAt(s, town, 'molten-chunk', { foot: middle, seed: seed + 12, at, change: few ? { count: 2 } : undefined });
      const ring = few ? 3 : 6;
      for (let i = 0; i < ring; ++i) {
        const a = (i / ring) * Math.PI * 2 + seed * 0.37;
        burstAt(s, town, 'slam-tongue', { foot: toward(middle, a, radius * 0.75), seed: seed + 20 + i, at: at + 0.04, change: { count: 1 } });
      }
      break;
    }
    // The storm call's bolts are drawn by `storm-call-fx.ts`.
    case 'storm':
      break;
    case 'eruption': {
      const radius = shape.kind === 'round' ? shape.radius : 3, few = crowded(town);
      breakGround(s, town, middle, radius, at, seed, Family.Fire, { cracks: 9, chunks: 8 });
      fireOver(s, town, middle, radius, at, seed, few ? 4 : 8);
      // The blast: one great pillar at his feet and a ring of pillars thrown outward, molten rock flung wide.
      burstAt(s, town, 'fire-pillar', { foot: middle, seed: seed + 11, at, scale: 2 });
      for (let i = 0, n = few ? 4 : 8; i < n; ++i)
        burstAt(s, town, 'fire-pillar', { foot: toward(middle, (i / n) * Math.PI * 2, radius * 0.55), seed: seed + 30 + i, at: at + 0.06 + 0.03 * (i % 3), scale: 1.25 });
      burstAt(s, town, 'molten-chunk', { foot: middle, seed: seed + 12, at, change: { count: few ? 5 : 12, speed: [110, 190] } });
      thrownBack(s, town, { ...event, position: middle }, radius, seed);
      break;
    }
    default:
      breakGround(s, town, middle, Math.min(1.6, event.radius), at, seed, family);
  }
}
