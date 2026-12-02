import type { BossMotion } from '../../engine/src/boss-motion';
import { isSurtr } from '../../engine/src/campaign-steps';
import { project, type Point } from '../../engine/src/geometry';
import type { Monster } from '../../engine/src/person';
import type { Town } from '../../engine/src/town';
import { lit } from '../../content/src/midgard-palette';
import { Rect } from '../../native-ui/src/types';
import { bossStrokeStart, visibleBossMotion } from './boss-poses';
import { DepthSlot, inFront } from './combat-depth';
import { surtrBlade } from './foe-families';
import { monsterWeaponGrip } from './monster-figures';
import { ShapeNode, type Matrix } from './paint';
import { burstAt, streamAt } from './particles/particle-emitters';
import { drawTrail, TrailHistory, trailRecipes } from './particles/trail-ribbon';
import { monsterParts } from './world-sprites';
import type { WorldRendererState } from './world-renderer-state';

const sweepTrail = { ...trailRecipes.swordArc, reach: 0, peak: 14, breakAt: 20, life: 29, stations: 9, thinStart: 0.44 };
const sampleSpan = 0.16, afterContact = 0.052;
const transform = ([a, b, x, c, d, y]: Matrix, p: Point): Point => ({ x: a * p.x + b * p.y + x, y: c * p.x + d * p.y + y });
const along = (from: Point, to: Point, share: number): Point => ({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share });
const origin = (foot: Point, at: Point) => {
  const ground = project(foot.x, foot.y);
  return { foot, dx: at.x - ground.x, lift: ground.y - at.y };
};

interface Sweep {
  boss: Monster;
  motion: BossMotion;
  trail: TrailHistory;
  samples: Float32Array;
  slot: DepthSlot;
  fire: ShapeNode;
  hot: ShapeNode;
  drawing: number;
  lastFrame?: number;
  sampledAt: number;
  struck: boolean;
}
const sweeps = new WeakMap<WorldRendererState, Sweep>();

/** The blade carries its fire with the hand. Its slash is the recent path of its tip. */
export function updateSurtrSword(s: WorldRendererState, town: Town, boss: Monster | undefined): void {
  const sprite = boss && s.beasts.get(boss.id)?.paint,
    body = sprite && monsterParts(sprite)?.body,
    grip = body && monsterWeaponGrip(body),
    previous = sweeps.get(s);
  if (s.reducedMotion || !boss || !isSurtr(boss) || !sprite?.alpha || !body || !grip) {
    previous?.slot.detach();
    sweeps.delete(s);
    return;
  }
  const bladePoint = (point: Point, matrix = grip.matrix) => transform(sprite.matrix, transform(body.matrix, transform(matrix, point))),
    heel = bladePoint(surtrBlade.heel), tip = bladePoint(surtrBlade.tip), scale = Math.abs(sprite.matrix[0]),
    seed = boss.id * 197, foot = inFront(boss.position, 0.04), smoke = inFront(boss.position, -0.08),
    middle = along(heel, tip, 0.47), outer = along(heel, tip, 0.8);
  streamAt(s, town, `surtr-flame-near-${boss.id}`, 'surtr-edge-fire', 6, { ...origin(foot, middle), seed, scale });
  streamAt(s, town, `surtr-flame-tip-${boss.id}`, 'surtr-edge-fire', 7, { ...origin(foot, outer), seed: seed + 1, scale }, 0.6);
  streamAt(s, town, `surtr-smoke-${boss.id}`, 'surtr-edge-smoke', 3, { ...origin(smoke, outer), seed: seed + 2, scale });
  streamAt(s, town, `surtr-spark-${boss.id}`, 'surtr-edge-spark', 5, { ...origin(foot, outer), seed: seed + 3, scale });

  const now = town.clock(), motion = visibleBossMotion(boss, now), start = motion ? bossStrokeStart(grip.clip, motion) : now;
  if (!motion?.swing || now < start - 1 / 24) {
    previous?.slot.detach();
    sweeps.delete(s);
    return;
  }
  let sweep = previous;
  if (!sweep || sweep.boss !== boss || sweep.motion !== motion) {
    sweep?.slot.detach();
    const slot = new DepthSlot(`surtr-sweep-${boss.id}`), trail = new TrailHistory(12, 1.2),
      fire = new ShapeNode().fill(...lit('fire')), hot = new ShapeNode().fill(...lit('lava'));
    slot.node.add(fire).add(hot);
    sweep = { boss, motion, trail, samples: new Float32Array(trail.capacity * 2), slot, fire, hot, drawing: -1, sampledAt: now, struck: false };
    sweeps.set(s, sweep);
  }
  const contact = now >= motion.contact - 1e-6, landed = contact && !sweep.struck;
  if (now <= motion.contact + afterContact || landed) {
    const { drawing } = grip, { lastFrame, sampledAt } = sweep;
    // A 24 Hz drawing can skip several authored frames of the fast stroke. Follow their curved path too.
    if (drawing !== undefined && lastFrame !== undefined) for (let frame = lastFrame + 1; frame < drawing; ++frame) {
      const point = bladePoint(surtrBlade.tip, grip.atDrawing(frame)), share = (frame - lastFrame) / (drawing - lastFrame);
      sweep.trail.push(sampledAt + (now - sampledAt) * share, point.x, point.y);
    }
    sweep.trail.push(now, tip.x, tip.y);
    sweep.lastFrame = drawing;
    sweep.sampledAt = now;
  }
  const spine = sweep.trail.spine(Math.min(now, motion.contact + afterContact), sampleSpan, sweep.samples);
  if (landed) {
    sweep.struck = true;
    const tangent = spine?.at(1, { x: 0, y: 0, tx: 0, ty: 0 });
    burstAt(s, town, 'surtr-edge-spark', {
      ...origin(foot, tip), angle: tangent && Math.atan2(tangent.ty, tangent.tx), seed: seed + Math.trunc(motion.contact * 60),
      at: motion.contact, scale, change: { count: 7, lean: 4 },
    });
  }
  const age = now - start;
  if (!spine || age < 0 || age >= sweepTrail.life / 60) {
    sweep.slot.detach();
    return;
  }
  const drawing = Math.floor(age * 60 / sweepTrail.held);
  if (drawing !== sweep.drawing || landed) {
    sweep.drawing = drawing;
    drawTrail(sweep.fire.reset(), sweep.hot.reset(), sweepTrail, spine, age, seed, scale);
  }
  const x = sprite.matrix[2], y = sprite.matrix[5];
  sweep.slot.place(s, smoke, new Rect(x - 75 * scale, y - 115 * scale, 150 * scale, 128 * scale));
}
