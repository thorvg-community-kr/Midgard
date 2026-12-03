// The Æsir in the world (`aesir-heroes.ts`): each god's figure sorted with everyone else and posed by what he does, and
// the pictures of their skills through the particle system. Thor's lightning is the bolt his visits call down
// (`world-thor.ts` draws it from `town.thor.bolts`). The other skills use particles or retained figures.
import { lit, shade } from '../../content/src/midgard-palette';
import { distance, lerp, project, type Point } from '../../engine/src/geometry';
import { aesirCasts, aesirQuarry, aesirRules, heroesOf, type AesirCast, type Hero } from '../../engine/src/aesir-heroes';
import type { CombatTown } from '../../engine/src/town-monsters';
import type { Town } from '../../engine/src/town';
import { SceneNode, ShapeNode } from './paint';
import { goldenBoar } from './aesir-boar-figure';
import { aesirFlyingHammer, aesirParts, AesirPose, aesirPoseSpan, poseAesir, type AesirParts } from './aesir-figures';
import { monsterHeight } from './monster-rank-look';
import { unitAnimationFrame } from './unit-animation';
import { cullAround, registerDepth, standingRow } from './world-depth';
import { burstAt, burstOver, inSight } from './particles/particle-emitters';
import type { WorldRendererState } from './world-renderer-state';

/** The gods stand a little under Odin's height. */
const scale = 1;
interface Drawn {
  id: Hero['id'];
  parts: AesirParts;
  row: number;
  last: Point | null;
  stride: number;
  clock: number;
  frame?: number;
}
interface Pantheon {
  town: Town;
  rows: unknown;
  drawn: Drawn[];
  hammer: { node: SceneNode; row: number };
  boar?: ReturnType<typeof goldenBoar> & { row: number };
  quarry?: { node: SceneNode; row: number };
  seen: number;
}
const pantheons = new WeakMap<WorldRendererState, Pantheon>();
const px = (p: Point, lift = 0) => project(p.x, p.y, lift);
function place(s: WorldRendererState, town: Town, node: SceneNode, row: number, at: Point, key: string): number {
  const next = standingRow(town, at, s.rows.length);
  if (next !== row) {
    if (row >= 0) s.rows[row]?.remove(node);
    s.rows[next].add(node);
  }
  registerDepth(node, at, key);
  cullAround(node, at);
  return next;
}
/** A skill's picture, once, when it is cast. */
function show(s: WorldRendererState, town: Town, cast: AesirCast, archer?: { grip: Point; facing: number }): void {
  const seed = cast.serial * 31 + 7, at = cast.at;
  switch (cast.kind) {
    case 'thunder':
      burstAt(s, town, 'shock-arc', { foot: cast.to, seed, at, change: { size: 14 * cast.radius } });
      burstAt(s, town, 'skill-scorch', { foot: cast.to, seed: seed + 1, at });
      burstOver(s, town, 'clod', cast.to, cast.radius * 0.6, 4, { seed: seed + 2, at });
      break;
    case 'fire': {
      burstAt(s, town, 'skill-scorch', { foot: cast.to, seed, at, change: { size: 2.6 * cast.radius } });
      // Fewer, larger tongues while it burns: a handful at the call and again each half second.
      const crowd = s.view.zoom < 3;
      for (let k = 0; k < Math.ceil(cast.span / 0.5); ++k)
        burstOver(s, town, 'skill-flame', cast.to, cast.radius * 0.8, crowd ? 3 : 5, { seed: seed + 10 + k * 17, at: at + k * 0.5 });
      break;
    }
    case 'bolt': {
      // Freyja's falcon feather, flung as the ravens' are.
      const start = px(cast.from, 22), tip = px(cast.to, 8);
      burstAt(s, town, 'raven-feather', {
        foot: cast.to, visibleFrom: cast.from, lift: 22, seed, at, change: { life: Math.max(0.05, cast.span) },
        flight: { ...start, vx: tip.x - start.x, vy: tip.y - start.y, arc: 3, depthFrom: cast.from.x + cast.from.y },
      });
      break;
    }
    case 'mend':
      burstAt(s, town, 'level-leaf', { foot: cast.from, lift: 10, seed, at, change: { count: 5, size: 2.6 } });
      burstOver(s, town, 'level-leaf', cast.from, cast.radius * 0.7, 6, { seed: seed + 1, at, lift: 6, change: { count: 1, size: 2 } });
      break;
    case 'spear':
      burstAt(s, town, 'skill-stuck', { foot: cast.to, seed, at: at + cast.span, angle: Math.PI / 2 + 0.3, change: { size: 2.2 } });
      burstAt(s, town, 'shock-arc', { foot: cast.to, seed: seed + 1, at: at + cast.span, change: { size: 12 * cast.radius } });
      burstAt(s, town, 'land-dust', { foot: cast.to, seed: seed + 2, at: at + cast.span, change: { count: 2 } });
      break;
    case 'sweep':
      burstAt(s, town, 'shock-arc', { foot: cast.from, seed, at, change: { size: 14 * cast.radius } });
      burstAt(s, town, 'land-dust', { foot: cast.from, seed: seed + 1, at, change: { count: 3 } });
      break;
    case 'hammer':
      burstAt(s, town, 'land-dust', { foot: cast.to, seed, at: at + cast.span, change: { count: 3 } });
      burstAt(s, town, 'shock-arc', { foot: cast.to, seed: seed + 1, at: at + cast.span, change: { size: 10 } });
      break;
    case 'arrow': {
      const target = cast.creature === undefined ? null : town.creature(cast.creature);
      const start = px(cast.from), tip = px(cast.to, target ? monsterHeight(town, target, s) * 0.62 : 8);
      start.x += archer ? (archer.grip.x + 2) * archer.facing * scale : 4;
      start.y += archer ? archer.grip.y * scale : -15;
      burstAt(s, town, 'arrow', {
        foot: cast.to, visibleFrom: cast.from, seed, at, change: { life: cast.span },
        flight: { ...start, vx: tip.x - start.x, vy: tip.y - start.y, arc: 3, depthFrom: cast.from.x + cast.from.y },
      });
      break;
    }
    case 'boar':
      burstAt(s, town, 'land-dust', { foot: cast.from, seed, at });
      burstAt(s, town, 'land-dust', { foot: cast.to, seed: seed + 1, at: at + cast.span });
      break;
    case 'join':
      burstAt(s, town, 'level-leaf', { foot: cast.from, lift: 14, seed, at, change: { count: 8, size: 2.8 } });
      burstAt(s, town, 'land-dust', { foot: cast.from, seed: seed + 1, at, change: { count: 3 } });
      break;
    case 'fall':
      burstAt(s, town, 'land-dust', { foot: cast.from, seed, at, change: { count: 4 } });
      break;
  }
}
/** Mjölnir between Thor's hand and its mark: out along the line, and back to him. */
function flyHammer(s: WorldRendererState, town: Town, p: Pantheon, now: number): boolean {
  const thor = heroesOf(town as unknown as CombatTown).find((h) => h.id === 'thor'),
    cast = [...aesirCasts(town as unknown as CombatTown)].reverse().find((c) => c.kind === 'hammer');
  const age = cast ? now - cast.at : Infinity, back = cast ? cast.span + 0.15 : 0;
  if (!cast || !thor || age < 0 || age > cast.span + back) {
    if (p.hammer.node.alpha) p.hammer.node.opacity(0);
    return false;
  }
  const going = age < cast.span, u = going ? age / cast.span : (age - cast.span) / back,
    from = going ? cast.from : cast.to, to = going ? cast.to : thor.position,
    ground = { x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u },
    a = px(from), b = px(to), lift = 16 + 22 * u * (1 - u) * (1 + distance(from, to) * 0.15), spin = now * 22,
    x = a.x + (b.x - a.x) * u, y = a.y + (b.y - a.y) * u - lift, c = Math.cos(spin), sn = Math.sin(spin);
  p.hammer.row = place(s, town, p.hammer.node, p.hammer.row, ground, 'aesir:hammer');
  p.hammer.node.transform([c, -sn, x, sn, c, y, 0, 0, 1]);
  if (p.hammer.node.alpha !== 255) p.hammer.node.opacity(255);
  return true;
}
/** The boar takes the same line and time as the charge swept by the simulation. */
function runBoar(s: WorldRendererState, town: Town, p: Pantheon, now: number, cast: AesirCast | undefined): void {
  const age = cast ? now - cast.at : Infinity;
  if (!cast || age < 0 || age >= cast.span) {
    p.boar?.node.opacity(0);
    return;
  }
  const at = lerp(cast.from, cast.to, age / cast.span);
  if (!inSight(s, at)) {
    p.boar?.node.opacity(0);
    return;
  }
  const boar = p.boar ??= { ...goldenBoar(), row: -1 };
  const ground = px(at), facing = px(cast.to).x >= px(cast.from).x ? 1 : -1;
  boar.run(age);
  boar.row = place(s, town, boar.node, boar.row, at, 'aesir:boar');
  boar.node.transform([facing, 0, ground.x, 0, 1, ground.y, 0, 0, 1]);
  boar.node.opacity(Math.round(255 * Math.min(1, age / 0.05, (cast.span - age) / 0.07)));
}
function markQuarry(s: WorldRendererState, town: Town, p: Pantheon): void {
  const target = aesirQuarry(town as unknown as CombatTown);
  if (!target || !inSight(s, target.position)) {
    p.quarry?.node.opacity(0);
    return;
  }
  const quarry = p.quarry ??= {
    node: new SceneNode()
      .add(new ShapeNode().fill(...shade('ink')).moveTo(-5, -1).lineTo(0, 2.6).lineTo(5, -1).lineTo(0, 4.3).close())
      .add(new ShapeNode().fill(...lit('rime')).moveTo(-4.4, -1.6).lineTo(0, 1.3).lineTo(4.4, -1.6).lineTo(0, 2.8).close()),
    row: -1,
  };
  const at = px(target.position);
  quarry.row = place(s, town, quarry.node, quarry.row, target.position, 'aesir:quarry');
  quarry.node.translate(at.x, at.y + 3).opacity(255);
}
function poseOf(h: Hero, drawn: Drawn, moved: number, now: number): { pose: AesirPose; t: number } {
  if (h.struckAt >= 0 && now - h.struckAt < aesirPoseSpan.strike) return { pose: AesirPose.Strike, t: now - h.struckAt };
  if (h.castAt >= 0 && now - h.castAt < aesirPoseSpan.call) return { pose: AesirPose.Call, t: now - h.castAt };
  if (moved > 0.0005) {
    drawn.stride += moved * 13;
    return { pose: AesirPose.Run, t: drawn.stride };
  }
  return { pose: AesirPose.Idle, t: 0 };
}
/** Each frame: the gods where they are, posed, and their skills' pictures as they are cast. */
export function updateAesir(s: WorldRendererState, town: Town, seconds = s.renderedAt): void {
  const heroes = heroesOf(town as unknown as CombatTown);
  let p = pantheons.get(s);
  if (p && (p.town !== town || p.rows !== s.rows)) {
    if (p.rows === s.rows) {
      for (const d of p.drawn) if (d.row >= 0) s.rows[d.row]?.remove(d.parts.node);
      if (p.hammer.row >= 0) s.rows[p.hammer.row]?.remove(p.hammer.node);
      if (p.boar && p.boar.row >= 0) s.rows[p.boar.row]?.remove(p.boar.node);
      if (p.quarry && p.quarry.row >= 0) s.rows[p.quarry.row]?.remove(p.quarry.node);
    }
    p = undefined;
  }
  if (!p) {
    if (!heroes.length) return;
    pantheons.set(s, (p = { town, rows: s.rows, drawn: [], hammer: { node: aesirFlyingHammer(), row: -1 }, seen: -1 }));
    p.hammer.node.opacity(0);
  }
  const now = town.clock();
  const casts = aesirCasts(town as unknown as CombatTown);
  const away = flyHammer(s, town, p, now);
  let archer: { grip: Point; facing: number } | undefined;
  for (const h of heroes) {
    let drawn = p.drawn.find((d) => d.id === h.id);
    if (!drawn) p.drawn.push((drawn = { id: h.id, parts: aesirParts(h.id), row: -1, last: null, stride: 0, clock: -1 }));
    const node = drawn.parts.node;
    if (h.down >= 0 || !inSight(s, h.position)) {
      if (node.alpha) node.opacity(0);
      drawn.last = null;
      continue;
    }
    drawn.row = place(s, town, node, drawn.row, h.position, `aesir:${h.id}`);
    const moved = drawn.last ? distance(drawn.last, h.position) : 0;
    drawn.last = { ...h.position };
    const { pose, t } = poseOf(h, drawn, moved, now), frame = unitAnimationFrame(seconds);
    if (drawn.frame !== frame) {
      const elapsed = drawn.clock < 0 ? 1 : Math.max(0, Math.min(0.25, seconds - drawn.clock));
      poseAesir(drawn.parts, pose, t, now, elapsed);
      [drawn.frame, drawn.clock] = [frame, seconds];
    }
    if (h.id === 'thor') drawn.parts.held.opacity(away ? 0 : 255);
    if (h.id === 'skadi') {
      const { frame, skeleton } = drawn.parts.figure, hand = skeleton.bone('hand.r');
      archer = { grip: { x: frame.jointX[hand], y: frame.jointY[hand] }, facing: h.facing };
    }
    const at = px(h.position);
    node.transform([h.facing * scale, 0, at.x, 0, scale, at.y, 0, 0, 1]);
    if (node.alpha !== 255) node.opacity(255);
  }
  let boar: AesirCast | undefined;
  for (const cast of casts) {
    if (cast.kind === 'boar') boar = cast;
    if (cast.serial <= p.seen) continue;
    p.seen = cast.serial;
    if (now - cast.at <= 0.3) show(s, town, cast, archer);
  }
  runBoar(s, town, p, now, boar);
  markQuarry(s, town, p);
  for (const d of p.drawn) if (!heroes.some((h) => h.id === d.id) && d.parts.node.alpha) d.parts.node.opacity(0);
}
export const aesirLook = { scale, rules: aesirRules };
