import { add, project, unproject } from '../../engine/src/geometry';
import { litClimate } from './evening-light';
import { ashfall } from './step-sky';
import { f32 } from '../../engine/src/numeric';
import { Town } from '../../engine/src/town';
import { clearMarks } from '../../engine/src/town-clearing';
import { WorldRendererState, type Pool } from './world-renderer-state';
import { viewRect } from './world-depth';
import type { Rect } from '../../native-ui/src/types';
import { poseHearth, smokeHearths } from './hearth-fire';
import { flare, brightest, Flicker } from './light-flicker';
import { weather, drift } from './world-weather';
import { paintSplashes } from './rain-splash';
import { behindWorldTree, driftGoldLeaves, stirWorldTree } from './world-tree';
import { odinOf } from '../../engine/src/odin-identity';
import { showStanding } from './building-settled';
import { fadeOccluders } from './occluder-fade';
import { nightVeil } from './world-vision';
/** Whether a pool of light, its glow, its flame's halo and its warm tint can reach the view. */
function poolInView(s: WorldRendererState, view: Rect, pool: Pool): boolean {
  if (s.viewWidth <= 0 || s.viewHeight <= 0) return true;
  const wide = f32(pool.rx * 2 + 64),
    high = f32(pool.ry * 2 + 64);
  return (
    pool.center.x + wide > view.x &&
    pool.center.x - wide < view.x + view.w &&
    pool.center.y + high > view.y &&
    pool.center.y - high - 96 < view.y + view.h
  );
}
export function animate(s: WorldRendererState, town: Town, seconds: number): void {
  const elapsed = s.lastAnimate < 0 ? 0 : f32(seconds - s.lastAnimate);
  s.lastAnimate = seconds;
  if (s.worldTree) {
    const odin = town.titleShowcase ? null : odinOf(town),
      behind = !!odin && behindWorldTree(s.worldTree.base, project(odin.position.x, odin.position.y), s.worldTree.plan);
    stirWorldTree(s.worldTree, town.climate().wind, seconds, s.reducedMotion, s.view, s.viewWidth, s.viewHeight, behind);
    driftGoldLeaves(s, town, s.worldTree, unproject(s.worldTree.base.x, s.worldTree.base.y));
  }
  fadeOccluders(s, town, elapsed);
  const marks = clearMarks(town), view = viewRect(s),
    pixels = s.editorView || town.titleShowcase ? 0 : s.view.zoom * s.pixelRatio;
  for (const b of town.buildings()) {
    const item = s.visuals.get(b.id);
    if (!item) continue;
    const stage = !b.built() ? f32(f32(b.progress * item.layout.frames) * f32(0.92)) : item.layout.frames,
      removed = marks.length
        ? (marks.find((mark) => mark.kind === 'building' && mark.id === b.id)?.done ?? 0)
        : 0,
      // Dismantle only what stands. Keeping even a half-built frame lets it rise smoothly back into place.
      target = f32(stage * (1 - removed)),
      frame = Math.min(target, f32(item.frame + f32(Math.max(0, elapsed) * item.layout.frameRate)));
    if (item.nestEggs) {
      const eggs = b.storedProduce;
      item.nestEggs.forEach((egg, i) => {
        const alpha = i < eggs ? 255 : 0;
        if (egg.alpha !== alpha) egg.opacity(alpha);
      });
    }
    if (frame !== item.frame) {
      item.rise.frame(Math.min(frame, f32(item.layout.frames - 1)));
      item.frame = frame;
    }
    const at = item.rise.matrix, inView = at[2] + item.layout.width >= view.x && at[2] <= view.x + view.w &&
      at[5] + item.layout.height >= view.y && at[5] <= view.y + view.h;
    showStanding(item, b.built() && !removed && frame >= item.layout.frames,
      inView && pixels > 0 ? s.buildingPictures : undefined, pixels);
  }
  const climate = litClimate(town),
    dark = climate.night > f32(0.002);
  s.darkness.opacity(dark ? 255 : 0);
  s.warmth.opacity(dark ? 255 : 0);
  // Update the ThorVG fill only when the light crosses an opacity step.
  const alpha = Math.trunc(f32(nightVeil.maxAlpha * climate.night));
  if (s.darkVeil && s.darkVeil.color?.[3] !== alpha) s.darkVeil.fill(...nightVeil.color, alpha);
  s.lights.opacity(Math.trunc(f32(70 + f32(100 * climate.night))));
  weather(s, climate, seconds);
  // Muspell's step of the campaign: ash and embers, and a reddened overcast (`step-sky.ts`).
  ashfall(s, town, seconds);
  s.overcast.opacity(s.overcast.color?.[3] ? 255 : 0);
  paintSplashes(s, { terrainAt: (p) => town.map().terrainAt(p), buildingAt: (p) => town.buildingAt(p) }, seconds);
  drift(s, climate, seconds);
  smokeHearths(s, town);
  for (let i = 0; i < s.wisps.length; ++i) {
    const alpha = !s.fogged || s.mistLifted || s.editorView || s.currentVisibility.sample(s.wisps[i].foot) >= 119 ? 255 : 0;
    if (s.wispPaints[i].alpha !== alpha) s.wispPaints[i].opacity(alpha);
  }
  // A pool of light off the screen is left out of the scene and not flickered; one coming into view is lit at once.
  let entered = false;
  for (const pool of s.pools) {
    const seen = poolInView(s, view, pool);
    if (seen && pool.seen === false) entered = true;
    pool.seen = seen;
  }
  for (const fire of s.hearths) {
    const seen =
      s.viewWidth <= 0 ||
      (fire.at.x + 24 > view.x && fire.at.x - 24 < view.x + view.w && fire.at.y + 8 > view.y && fire.at.y - 40 < view.y + view.h);
    if (seen && fire.seen === false) entered = true;
    fire.seen = seen;
  }
  if (!entered && seconds >= s.lastFlicker && seconds - s.lastFlicker < 1 / 20) return;
  s.lastFlicker = seconds;
  const t = f32(seconds);
  for (let i = 0; i < s.pulses.length; i++)
    s.pulses[i].opacity(Math.trunc(f32(170 + f32(f32(Math.sin(f32(f32(t * f32(2.2)) + i))) * 70))));
  for (let i = 0; i < s.wispPaints.length; i++) {
    const wisp = s.wisps[i],
      phase = f32(f32(t * f32(f32(0.7) + f32(f32(0.13) * (i % 5)))) + f32(i * f32(2.1)));
    s.wispPaints[i].transform([
      1,
      0,
      f32(wisp.center.x + f32(f32(Math.cos(phase)) * wisp.radius)),
      0,
      1,
      f32(
        f32(f32(wisp.center.y - 22) + f32(f32(f32(Math.sin(phase)) * wisp.radius) * f32(0.45))) +
          f32(f32(Math.sin(f32(f32(t * f32(2.6)) + i))) * 4),
      ),
      0,
      0,
      1,
    ]);
  }
  for (const pool of s.pools) {
    if (!pool.seen) {
      for (const paint of [pool.glow, pool.hole, pool.tint]) if (paint?.alpha) paint.opacity(0);
      continue;
    }
    const f = flare(pool.flicker, pool.center, seconds),
      at = add(pool.center, f.sway),
      reach = f.reach,
      squash = f32(pool.ry / pool.rx);
    const tile = unproject(pool.center.x, pool.center.y);
    const found = !s.fogged || s.mistLifted || !s.mistField || s.mistField.depth('bank', tile.x, tile.y) <= 0;
    if (pool.glow) {
      // A fire's glow is part of its light at night: by day a fire changes nothing round it.
      const fire = pool.flicker === Flicker.Fire || pool.flicker === Flicker.Flame;
      pool.glow.opacity(found ? (fire ? Math.round(255 * Math.min(1, climate.night * 2)) : 255) : 0);
      const m = pool.glowAt;
      pool.glow.transform([
        f32(m[0] * reach),
        m[1],
        f32(m[2] + f.sway.x),
        m[3],
        f32(m[4] * reach),
        f32(m[5] + f.sway.y),
        m[6],
        m[7],
        m[8],
      ]);
    }
    if (pool.halo) {
      const swell = f32(1 + f32(2 * f32(f.brightness - 1)));
      pool.halo.transform([
        swell,
        0,
        f32(pool.flame.x * f32(1 - swell)),
        0,
        swell,
        f32(pool.flame.y * f32(1 - swell)),
        0,
        0,
        1,
      ]);
    }
    if (!pool.hole) continue;
    pool.hole.transform([reach, 0, at.x, 0, f32(reach * squash), at.y, 0, 0, 1]);
    pool.hole.opacity(found ? Math.trunc(f32(f32(255 * f.brightness) / brightest)) : 0);
    if (!pool.tint) continue;
    pool.tint.transform([
      reach,
      0,
      at.x,
      0,
      f32(reach * squash),
      f32(at.y - f32(pool.ry * f32(0.25))),
      0,
      0,
      1,
    ]);
    pool.tint.opacity(found ? Math.trunc(f32(f32(90 * climate.night) * f.brightness)) : 0);
  }
  // A campfire's flame is drawn again only where it can be seen.
  for (const fire of s.hearths) if (fire.seen) poseHearth(fire, s.reducedMotion ? 0 : seconds);
}
