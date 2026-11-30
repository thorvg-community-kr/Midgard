// A hearth's flame, and the smoke and embers that rise from it. The flame is two flat shapes redrawn as it
// flickers; the smoke and the embers are particle streams (`hearth-smoke`, `ember`), sorted with the world at the
// hearth's own ground.
import { point, project, type Point } from '../../engine/src/geometry';
import { f32 } from '../../engine/src/numeric';
import type { Town } from '../../engine/src/town';
import { Flicker, flare } from './light-flicker';
import { ellipse } from './vector-paint';
import { SceneNode, ShapeNode } from './paint';
import { streamAt } from './particles/particle-emitters';
import type { WorldRendererState } from './world-renderer-state';

/**
 * How large a campfire is drawn beside the people round it: a tree child is 16 pixels tall, and a fire at full
 * size (its flame 18 pixels tall, its smoke 60) stood taller than they do.
 */
export const campfireScale = 0.6;
export interface HearthFire {
  /** Pixel of the flame's foot, and the ground point it is sorted at. */
  at: Point;
  foot: Point;
  key: string;
  /** Size of its smoke (and flame) against a full fire's. */
  scale: number;
  /** How many wisps of smoke are in the air at once. */
  wisps: number;
  phase: number;
  /** A campfire's own flame and its embers; a torch or a gate's fire has its own flame. */
  outer?: ShapeNode;
  core?: ShapeNode;
  /** Whether it could be seen in the last frame's view; undefined before its first. */
  seen?: boolean;
}
/** How long one wisp of smoke takes to rise and thin away. */
const smokeSeconds = 3.8;

/** The stone ring under the flame, shared by the world and the still shown in the build menu and level cards. */
export function hearthStones(parent: SceneNode, at: Point): ShapeNode[] {
  const k = campfireScale, stones: ShapeNode[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = f32(i * f32(1.047)),
      stone = ellipse(
        point(f32(at.x + f32(f32(Math.cos(angle)) * 6 * k)), f32(at.y + f32(f32(Math.sin(angle)) * 3 * k))),
        f32(2 * k),
        f32(1.4 * k),
        [70, 66, 70, 255],
      );
    stones.push(stone);
    parent.add(stone);
  }
  return stones;
}
/** A hearth at pixel `at` over ground point `foot`: a campfire draws its flame into `parent` and sends embers up. */
export function makeHearth(parent: SceneNode, at: Point, foot: Point, key: string, camp: boolean, phase: number): HearthFire {
  const fire: HearthFire = { at, foot, key, phase, scale: camp ? campfireScale : 0.48, wisps: camp ? 3 : 2 };
  if (camp) {
    fire.outer = new ShapeNode();
    fire.core = new ShapeNode();
    parent.add(fire.outer).add(fire.core);
  }
  poseHearth(fire, 0);
  return fire;
}
/** Keeps every hearth's smoke and embers rising while it is in view. */
export function smokeHearths(s: WorldRendererState, town: Town): void {
  for (const fire of s.hearths) {
    const base = project(fire.foot.x, fire.foot.y),
      k = fire.scale,
      burst = { foot: fire.foot, dx: fire.at.x - base.x, dy: fire.at.y - base.y, seed: fire.phase * 1e6, scale: k };
    streamAt(s, town, `smoke:${fire.key}`, 'hearth-smoke', fire.wisps / smokeSeconds, {
      ...burst, change: { drift: 9 * k, wind: 13 * k, sway: [5 * k, 6, 1] },
    }, fire.phase * fire.wisps);
    if (fire.outer) streamAt(s, town, `embers:${fire.key}`, 'ember', 1.4, { ...burst, dy: burst.dy - 6 * k, scale: 1 }, fire.phase);
  }
}
/** The campfire's flame at time `t`: it licks and leans with its flicker. */
export function poseHearth(fire: HearthFire, t: number): void {
  if (!fire.outer || !fire.core) return;
  const p = fire.at,
    k = f32(fire.scale),
    pulse = flare(Flicker.Fire, p, t),
    lift = f32(f32(pulse.brightness - 1) * 20),
    lean = f32(pulse.sway.x * f32(0.8)),
    a = f32(f32(f32(Math.sin(f32(t * f32(9.1)))) * f32(1.6)) + lean),
    b = f32(f32(f32(Math.sin(f32(f32(t * f32(13.7)) + 1))) * f32(2.2)) + lean),
    c = f32(f32(Math.sin(f32(f32(t * f32(7.3)) + 2))) * f32(1.2)),
    // Offsets of the full-size flame, drawn `k` times as large about its foot.
    x = (dx: number) => f32(p.x + f32(dx * k)),
    y = (dy: number) => f32(p.y + f32(dy * k));
  fire.outer
    .reset()
    .moveTo(x(-5), p.y)
    .cubicTo(x(-6), y(-6), x(-2 + a), y(-9), x(-1 + a), y(-15 + c - lift))
    .cubicTo(x(1), y(-10), x(3 + b), y(-12), x(2 + b), y(-18 - c - lift))
    .cubicTo(x(6), y(-10), x(7), y(-5), x(5), p.y)
    .close()
    .fill(226, 104, 40);
  fire.core
    .reset()
    .moveTo(x(-2.6), p.y)
    .cubicTo(x(-3), y(-4), x(a * 0.5), y(-6), x(a * 0.6), y(-10 + c - lift * 0.6))
    .cubicTo(x(2), y(-6), x(3.4), y(-3), x(2.6), p.y)
    .close()
    .fill(255, 200, 96);
}
