// A run reads as a run (the user, 2026-12-05: "when it's Run, I'd like dust clouds or trails or the like to come out
// more clearly — with feel."): at a runner's footfalls a low two-tone cloud of the ground's own dust is kicked back
// from the way it runs, a burst of it at the push-off and at a skid to a stop, and flat speed wisps lie along the
// ground behind it. Tree children running to a fight or their place and raiders rushing in alike, scaled by the
// runner's size. A crowd keeps fewer, larger clouds, so a charging horde reads as one wave of dust; nothing out of
// view (`burstAt`), none with reduced motion (the caller's).
import type { Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import type { Town } from '../../engine/src/town';
import { burstAt } from './particles/particle-emitters';
import { particleBudget } from './particles/particle-budget';
import { namedTone } from './particles/particle-tones';
import { sharedRecipeChange } from './particles/particle-motion';
import type { WorldRendererState } from './world-renderer-state';

export const runDustRules = {
  /** Off since 2026-12-06 (the user: the ellipse-like things in a running tree child's dust; "remove them"): no flat
   * speed wisps lie behind a runner, only its clouds. */
  wisps: false,
  /** More drawn walkers than this is a crowd; its share of footfalls that raise a cloud, under the wide zoom and closer. */
  crowd: 40,
  crowdWide: 0.2,
  crowdNear: 0.4,
  /** A crowd's clouds are this much larger, so fewer read as one mass. */
  crowdSize: 1.35,
  /** The share of footfalls that lay wisps: alone and in a crowd. */
  wisp: 0.6,
  crowdWisp: 0.12,
  /** Pixels behind the foot (times the runner's size) the cloud is born: clear of the body, on the ground it has
   * left (the user, 2026-12-06: "it should come where they have walked, not in place"; the smaller, flatter look tried with it was taken back). */
  behind: 8,
};
/** The two tones of what a ground raises, or null where nothing is raised: bone, sand, snow, ash, water. */
export type RunGround = 'bone' | 'sand' | 'snow' | 'ash' | 'water';
export interface RunStep {
  id: number;
  foot: Point;
  dx: number;
  dy: number;
  /** The way back from where it runs, in screen radians. */
  back: number;
  size: number;
  ground: RunGround;
  /** A push-off or a skid: a fuller burst. */
  kick: boolean;
  /** Whether flat speed wisps lie behind it: a running tree child's only (the user had the raiders' taken out). */
  trail: boolean;
  steps: number;
}
const toneCache = new Map<string, number>();
const tone = (name: string): number => {
  let t = toneCache.get(name);
  if (t === undefined) toneCache.set(name, (t = namedTone(name)));
  return t;
};
const burstCloud = sharedRecipeChange({ count: 3, lean: 2 });
const crowdCloud = sharedRecipeChange({ count: 1 });
const splash = sharedRecipeChange({ count: 5, lean: 2, spread: 1.8, speed: [4, 7] });

export function runDust(s: WorldRendererState, town: Town, r: RunStep, walkers: number): void {
  const rules = runDustRules,
    crowd = walkers > rules.crowd,
    seed = (hash01(town.map().seed(), r.id, r.steps, 0x52a7) * 4294967295) >>> 0,
    keep = r.kick ? 1 : crowd ? (s.view.zoom < particleBudget.wide ? rules.crowdWide : rules.crowdNear) : 1;
  if (hash01(seed, r.id, 0x11) < keep) {
    const size = r.size * (crowd ? rules.crowdSize : 1) * (r.kick ? 1.25 : 1),
      behind = rules.behind * r.size,
      burst = {
        foot: r.foot, seed, angle: r.back, scale: size,
        dx: r.dx + Math.cos(r.back) * behind, dy: r.dy + Math.sin(r.back) * behind * 0.5,
      };
    if (r.ground === 'water') {
      burstAt(s, town, 'step-fleck', { ...burst, scale: size * 1.5, angle: -Math.PI / 2, tones: [tone('water'), tone('water.shade')], change: splash });
    } else {
      const change = r.kick ? burstCloud : crowd ? crowdCloud : undefined;
      burstAt(s, town, 'run-cloud-under', { ...burst, dx: burst.dx + 0.8 * size, dy: burst.dy + 0.8 * size, tones: [tone(`${r.ground}.shade`)], change });
      burstAt(s, town, 'run-cloud', { ...burst, tones: [tone(r.ground)], change });
    }
  }
  if (runDustRules.wisps && r.trail && r.ground !== 'water' && hash01(seed, r.id, 0x12) < (crowd ? rules.crowdWisp : rules.wisp)) {
    const wisp = r.ground;
    burstAt(s, town, 'run-wisp', {
      foot: r.foot, seed: (seed ^ 0x9e37) >>> 0, angle: r.back, scale: r.size,
      dx: r.dx + Math.cos(r.back) * rules.behind * r.size, dy: r.dy - 1 + Math.sin(r.back) * rules.behind * r.size * 0.5,
      tones: [tone(wisp)], toneB: tone(`${wisp}.shade`),
    });
  }
}
