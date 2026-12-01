// Native WorldRenderer weather, cloud drift and lightning, without replacement masks or artwork.
import { WorldRendererState } from './world-renderer-state';
import { SceneNode, ShapeNode } from './paint';
import { viewRect } from './world-depth';
import { SUN_PASSES, appendStrip, ellipse, fill, glow, opaque } from './vector-paint';
import { CloudMottle } from './cloud-mottle';
import { Climate, Weather } from '../../engine/src/climate';
import { Reach } from '../../engine/src/thunderstorm';
import { point, add, lerp, distance, type Point } from '../../engine/src/geometry';
import { f32 as f, clamp, hash01 } from '../../engine/src/numeric';
import type { Rect } from '../../native-ui/src/types';
const byte = (value: number) => Math.trunc(value) & 255;
interface PrecipitationMotion {
  at: number;
  rainX: number;
  rainFall: number;
  snowX: number;
  snowFall: number;
}
const precipitationMotion = new WeakMap<WorldRendererState, PrecipitationMotion>();
/** Falling snow: world pixels a cell of its lattice, its layers of depth, flakes a cell at full fall (as many to the
 * screen at the usual zoom as when they were laid across it), the most drawn, and its fall in screen pixels a second. */
export const snowRules = { cell: 128, layers: [0.7, 0.9, 1.1, 1.3] as const, perCell: 10, most: 900, fall: 47 };
function advancePrecipitation(s: WorldRendererState, wind: number, seconds: number): PrecipitationMotion {
  const scale = f(1 / Math.max(s.view.zoom, f(0.6))),
    rainSpeed = f(f(50 + f(230 * wind)) * scale),
    snowSpeed = f(24 + f(60 * wind));
  let motion = precipitationMotion.get(s);
  if (!motion || seconds < motion.at) {
    motion = {
      at: seconds,
      rainX: rainSpeed * seconds,
      rainFall: scale * seconds,
      snowX: snowSpeed * scale * seconds,
      snowFall: scale * seconds,
    };
    precipitationMotion.set(s, motion);
  } else {
    const elapsed = seconds - motion.at;
    // Integrate velocity. Multiplying a changing gust by absolute time makes
    // particles jump or travel against the wind when the gust weakens.
    motion.rainX += rainSpeed * elapsed;
    motion.rainFall += scale * elapsed;
    // Snow drifts and falls in the world at a pace that reads the same on the screen at any zoom, integrated so a
    // change of zoom changes only the pace from now on, never where a flake already is.
    motion.snowX += snowSpeed * scale * elapsed;
    motion.snowFall += scale * elapsed;
    motion.at = seconds;
  }
  motion.rainX = ((motion.rainX % 320) + 320) % 320;
  return motion;
}
export function paintStorm(s: WorldRendererState, seconds: number, night: number): void {
  s.storm.remove();
  const strike = s.strike;
  if (!strike) return;
  const t = f(seconds - strike.at);
  if (t > f(0.9)) s.strike = null;
  if (t < 0 || t > f(0.9)) return;
  const pulse =
    t < f(0.05) ? 1 : t < f(0.1) ? f(0.3) : t < f(0.16) ? f(0.9) : f(Math.exp(f(-f(t - f(0.16)) / f(0.14))));
  const strength = Math.min(1, f(f(strike.brightness * pulse) * f(f(0.55) + f(f(0.45) * night)))),
    halfWidth = f(f(s.viewWidth / 2) / s.view.zoom),
    halfHeight = f(f(s.viewHeight / 2) / s.view.zoom),
    pixel = f(1 / s.view.zoom);
  const sheet = new ShapeNode().appendRect(
    f(s.view.x - halfWidth),
    f(s.view.y - halfHeight),
    f(2 * halfWidth),
    f(2 * halfHeight),
  );
  fill(sheet, opaque([214, 224, 255], byte(f(95 * strength))));
  s.storm.add(sheet);
  s.storm.add(
    glow(s.struck, f(halfWidth * f(1.5)), f(halfHeight * f(1.3)), [236, 240, 255], byte(f(160 * strength))),
  );
  const inView = strike.across >= 0 && strike.across <= 1;
  if (strike.reach > Reach.Middle || !inView || t >= f(0.26)) return;
  const seed = strike.seed,
    top = point(
      f(s.struck.x + f(f(f(hash01(seed, 1, 0, 0xb017) - f(0.5)) * halfWidth) * f(0.4))),
      f(f(s.view.y - halfHeight) - f(60 * pixel)),
    ),
    reach = distance(top, s.struck);
  let sway = 0;
  const steps = 14,
    path: Point[] = [top];
  for (let i = 1; i < steps; ++i) {
    sway = f(f(sway * f(0.6)) + f(f(f(hash01(seed, i, 1, 0xb017) - f(0.5)) * reach) * f(0.09)));
    path.push(add(lerp(top, s.struck, f(i / steps)), point(sway, 0)));
  }
  path.push({ ...s.struck });
  const outer = new ShapeNode(),
    core = new ShapeNode();
  appendStrip(outer, path, f(5 * pixel), f(8 * pixel));
  appendStrip(core, path, f(f(1.6) * pixel), f(3 * pixel));
  for (let k = 0; k < 2; ++k) {
    const fork: Point[] = [path[Math.trunc(f(4 + f(hash01(seed, k, 2, 0xb017) * 6)))]],
      side = k ? 1 : -1;
    for (let i = 1; i <= 5; ++i)
      fork.push(
        add(
          fork[fork.length - 1],
          point(
            f(f(side * reach) * f(f(0.02) + f(f(0.03) * hash01(seed, k * 8 + i, 3, 0xb017)))),
            f(reach * f(0.045)),
          ),
        ),
      );
    appendStrip(outer, fork, f(3 * pixel), f(f(0.5) * pixel));
    appendStrip(core, fork, pixel, f(f(0.3) * pixel));
  }
  fill(outer, opaque([168, 186, 255], byte(f(220 * pulse))));
  fill(core, opaque([255, 255, 255], byte(f(255 * Math.min(1, f(pulse * f(1.2)))))));
  s.storm.add(outer).add(core);
  s.storm.add(glow(s.struck, f(70 * pixel), f(30 * pixel), [236, 242, 255], byte(f(230 * pulse))));
  s.storm.add(ellipse(s.struck, f(9 * pixel), f(4 * pixel), opaque([255, 255, 255], byte(f(255 * pulse)))));
}
export function weather(s: WorldRendererState, climate: Climate, seconds: number): void {
  const motion = advancePrecipitation(s, climate.wind, seconds);
  let grey = 0,
    sun = 1,
    shade = 1,
    cloudy = 0;
  switch (climate.weather) {
    case Weather.Cloudy:
      sun = f(0.85);
      cloudy = 1;
      break;
    case Weather.Rain:
      grey = f(20 + f(55 * climate.intensity));
      sun = f(0.15);
      shade = 0;
      break;
    case Weather.Snow:
      grey = 34;
      sun = f(0.35);
      shade = 0;
      break;
    case Weather.Storm:
      grey = 78;
      sun = f(0.1);
      shade = 0;
      break;
    case Weather.Clear:
      break;
  }
  const step = s.weatherAt < 0 ? 1 : f(1 - f(Math.exp(f(-f(seconds - s.weatherAt) * f(0.22)))));
  s.weatherAt = seconds;
  s.shownGrey = f(s.shownGrey + f(f(grey - s.shownGrey) * step));
  s.shownSun = f(s.shownSun + f(f(sun - s.shownSun) * step));
  s.shownShade = f(s.shownShade + f(f(shade - s.shownShade) * step));
  s.shownCloudy = f(s.shownCloudy + f(f(cloudy - s.shownCloudy) * step));
  if (climate.precipitating()) {
    s.falling = climate.weather;
    s.fallingIntensity = climate.intensity;
  }
  s.shownWet = f(s.shownWet + f(f((climate.precipitating() ? 1 : 0) - s.shownWet) * step));
  s.overcast.fill(24, 28, 38, byte(s.shownGrey));
  s.precipitation.reset();
  const snow = s.falling === Weather.Snow,
    storm = s.falling === Weather.Storm,
    fade = snow
      ? clamp(f(f(s.view.zoom - f(0.15)) / f(0.25)), 0, 1)
      : clamp(f(f(s.view.zoom - f(0.35)) / f(0.3)), 0, 1);
  s.precipitation.opacity(byte(f(255 * fade)));
  if (s.shownWet < f(0.02) || s.viewWidth <= 0 || fade <= 0) return;
  if (snow) {
    // Each flake has its place in the world: a lattice of cells for each of a few layers of depth, the layer moved by
    // the wind and the fall, so a zoom shows more or fewer of the same flakes and none jumps (the user, 2026-12-02:
    // "When it snows, if I scroll, the snow behaves strangely."; they were laid across the screen, and a zoom slid
    // the whole fall across it). A flake keeps its size on the screen.
    const pixel = f(1 / Math.max(s.view.zoom, f(0.15))),
      { cell, layers, most, fall } = snowRules,
      slots = Math.ceil(snowRules.perCell),
      show = f(f(clamp(s.fallingIntensity, 0, 1) * s.shownWet) * f(snowRules.perCell / slots)),
      view = viewRect(s);
    let drawn = 0;
    for (let layer = 0; layer < layers.length && drawn < most; ++layer) {
      const depth = layers[layer],
        ox = f(motion.snowX * depth),
        oy = f(f(fall * depth) * motion.snowFall),
        x0 = Math.floor(f(view.x - ox) / cell) - 1,
        x1 = Math.floor(f(f(view.x + view.w) - ox) / cell) + 1,
        y0 = Math.floor(f(view.y - oy) / cell) - 1,
        y1 = Math.floor(f(f(view.y + view.h) - oy) / cell) + 1;
      for (let cy = y0; cy <= y1 && drawn < most; ++cy)
        for (let cx = x0; cx <= x1 && drawn < most; ++cx)
          for (let i = 0; i < slots; ++i) {
            const salt = (cx * 7919 + cy * 104729 + layer * 31) | 0;
            // Thinner snow keeps the same flakes and lets some go, one by one.
            if (hash01(9, i, salt, 4) >= show) continue;
            const x = f(f(f(f(cx + hash01(9, i, salt, 1)) * cell) + ox) + f(f(Math.sin(f(f(seconds * f(1.3)) + i + cx)) * 6) * pixel)),
              y = f(f(f(cy + hash01(9, i, salt, 2)) * cell) + oy),
              r = f(f(f(f(0.9) + f(hash01(9, i, salt, 5) * f(1.3))) * depth) * pixel);
            if (x < view.x - 8 || x > view.x + view.w + 8 || y < view.y - 8 || y > view.y + view.h + 8) continue;
            s.precipitation.appendCircle(x, y, r, r);
            ++drawn;
          }
    }
    s.precipitation
      .fill(238, 244, 252, 225)
      .strokeWidth(f(f(0.55) * pixel))
      .strokeFill(75, 95, 130, 80);
    return;
  }
  const tile = 320,
    wanted = Math.trunc(
      f(f((storm ? 420 : 260) * f(f(0.15) + f(f(0.85) * s.fallingIntensity))) * s.shownWet),
    ),
    k = f(1 / Math.max(s.view.zoom, f(0.6))),
    halfW = f(f(s.viewWidth / 2) / s.view.zoom),
    halfH = f(f(s.viewHeight / 2) / s.view.zoom);
  const x0 = Math.floor(f(f(s.view.x - halfW) / tile)) - 1,
    x1 = Math.floor(f(f(s.view.x + halfW) / tile)) + 1,
    y0 = Math.floor(f(f(s.view.y - halfH) / tile)) - 1,
    y1 = Math.floor(f(f(s.view.y + halfH) / tile)) + 1,
    tiles = (x1 - x0 + 1) * (y1 - y0 + 1),
    each = clamp(Math.trunc(wanted / Math.max(1, tiles)), 0, 40);
  const wind = f(50 + f(230 * climate.wind)),
    streak = f(9 + f(9 * s.fallingIntensity));
  for (let ty = y0; ty <= y1; ++ty)
    for (let tx = x0; tx <= x1; ++tx)
      for (let i = 0; i < each; ++i) {
        const fallSpeed = f(620 + f(hash01(9, i, tx, 3) * 260)),
          speed = f(fallSpeed * k),
          x = f(f(tx * tile) + f(f(f(hash01(9, i, tx * 131 + ty, 1) * tile) + motion.rainX) % tile)),
          y = f(
            f(ty * tile) +
              f(f(f(hash01(9, i, tx * 131 + ty, 2) * tile) + fallSpeed * motion.rainFall) % tile),
          ),
          trailTime = f(f(streak * k) / speed);
        // The trail points backward along this drop's actual velocity, including
        // its individual falling speed, rather than an unrelated fixed x offset.
        s.precipitation.moveTo(x, y).lineTo(f(x - f(f(wind * k) * trailTime)), f(y - f(streak * k)));
      }
  s.precipitation
    .fill(0, 0, 0, 0)
    .strokeWidth(k)
    .strokeFill(150, 170, 200, byte(f(90 + f(50 * s.fallingIntensity))));
}
const cloudTile = 1150,
  cloudCols = 6,
  cloudRows = 5;
/** Screen points a second the cloud shadows travel over the land: slow enough to watch one pass. */
const cloudWind = { x: 17, y: 6 };
/** How far a whole cloud strays from the wind's line, and the seconds of one such turn across and down. */
const cloudWander = { x: 34, y: 16, across: 61, down: 83 };
/** A puff at rest in its cloud, and the slow turns that keep the cloud's outline from ever standing still. */
interface Puff {
  shape: ShapeNode;
  x: number;
  y: number;
  radius: number;
  stretch: number;
  /** How far the puff strays from its place. */
  sway: number;
  /** Turns a second across, down and of its swelling, and where each begins. */
  rate: [number, number, number];
  phase: [number, number, number];
}
const puffsOf = new WeakMap<SceneNode, Puff[]>(),
  turn = 6.2831853;
/** The holder flattens the cloud by half. Test each moving puff in its local space before submitting it. */
function billow(cloud: SceneNode, seconds: number, x: number, y: number, view: Rect): void {
  const left = view.x - x, right = left + view.w,
    top = (view.y - y) * 2, bottom = top + view.h * 2;
  let shown = false;
  for (const p of puffsOf.get(cloud) ?? []) {
    const swell = 1 + 0.07 * Math.sin(seconds * p.rate[2] + p.phase[2]),
      stretch = p.stretch * swell,
      px = p.x + p.sway * Math.sin(seconds * p.rate[0] + p.phase[0]),
      py = p.y + p.sway * Math.sin(seconds * p.rate[1] + p.phase[1]),
      rx = p.radius * stretch, ry = p.radius * swell;
    const visible = px + rx >= left && px - rx <= right && py + ry >= top && py - ry <= bottom;
    if (visible !== (p.shape.alpha > 0)) p.shape.opacity(visible ? 255 : 0);
    if (!visible) continue;
    p.shape.transform([stretch, 0, px, 0, swell, py, 0, 0, 1]);
    shown = true;
  }
  if (shown) cloud.opacity(255).transform([1, 0, x, 0, 0.5, y, 0, 0, 1]);
}
export function drift(s: WorldRendererState, climate: Climate, seconds: number): void {
  const sun = f(s.shownSun * f(1 - climate.night));
  for (let i = 0; i < s.sunPasses.length; ++i) {
    const spec = SUN_PASSES[i];
    s.sunPasses[i].fill(spec.color[0], spec.color[1], spec.color[2], byte(f(spec.color[3] * sun)));
  }
  s.sunlight.opacity(sun > f(0.01) ? 255 : 0);
  if (!s.cloudShapes.length) {
    const cluster = (seed: number) => {
      const shadow = new SceneNode(),
        puffs: Puff[] = [];
      const puff = (x: number, y: number, r: number, stretch: number) => {
        const shape = new ShapeNode()
          .appendCircle(0, 0, r, r)
          .fillGradient({
            type: 'radial',
            coordinates: [0, 0, r, 0, 0, 0],
            stops: [
              { offset: 0, color: [8, 14, 24, 255] },
              { offset: f(0.6), color: [8, 14, 24, 255] },
              { offset: 1, color: [8, 14, 24, 0] },
            ],
          })
          .transform([stretch, 0, x, 0, 1, y, 0, 0, 1]);
        shadow.add(shape);
        // One turn takes a quarter to half a minute, and no two puffs keep step.
        const roll = (salt: number) => hash01(43, seed, puffs.length, salt),
          pace = (salt: number) => turn / (16 + 18 * roll(salt));
        puffs.push({
          shape,
          x,
          y,
          radius: r,
          stretch,
          sway: r * (0.1 + 0.08 * roll(1)),
          rate: [pace(2), pace(3), pace(4)],
          phase: [roll(5) * turn, roll(6) * turn, roll(7) * turn],
        });
      };
      // Each body grows off a random earlier one, so the mass branches into an
      // uneven clump; a chain of large overlapping puffs read as one plain ellipse.
      const bodies: { x: number; y: number; r: number; stretch: number }[] = [],
        tau = f(6.2831853);
      for (let blob = 0; blob < 10; ++blob) {
        const roll = (salt: number) => hash01(31, seed, blob, salt),
          r = f(75 + f(roll(1) * 90)),
          stretch = f(f(1.2) + f(roll(4) * f(0.5)));
        let x = 0,
          y = 0;
        if (bodies.length) {
          const from = bodies[Math.min(bodies.length - 1, Math.trunc(f(roll(5) * bodies.length)))],
            angle = f(roll(2) * tau),
            reach = f(f(0.56) + f(roll(3) * f(0.41)));
          x = f(from.x + f(f(Math.cos(angle) * f(f(from.r * from.stretch) + f(r * stretch))) * reach));
          y = f(from.y + f(f(Math.sin(angle) * f(from.r + r)) * reach));
        }
        bodies.push({ x, y, r, stretch });
        puff(x, y, r, stretch);
        // A small lobe on the rim breaks the body's outline.
        const rim = f(roll(6) * tau),
          lobe = f(r * f(f(0.35) + f(roll(7) * f(0.3))));
        puff(
          f(x + f(f(Math.cos(rim) * f(r * stretch)) * f(0.85))),
          f(y + f(f(Math.sin(rim) * r) * f(0.85))),
          lobe,
          f(1.25),
        );
      }
      shadow.opacity(105);
      const holder = new SceneNode().add(shadow);
      puffsOf.set(holder, puffs);
      s.clouds.add(holder);
      return holder;
    };
    for (let i = 0; i < cloudCols * cloudRows; ++i) s.cloudShapes.push(cluster(i));
    s.mottle = new CloudMottle();
    s.clouds.add(s.mottle.layer());
  }
  const shade = f(s.shownShade * f(1 - f(f(0.65) * climate.night)));
  s.clouds.opacity(byte(f(255 * shade)));
  const shown = shade > 0 && s.viewWidth > 0;
  const windX = f(f(seconds) * cloudWind.x),
    windY = f(f(seconds) * cloudWind.y);
  for (const shape of s.cloudShapes) shape.opacity(0);
  if (shown) {
    const view = viewRect(s),
      halfW = f(f(f(s.viewWidth / 2) / s.view.zoom) + cloudTile),
      halfH = f(f(f(s.viewHeight / 2) / s.view.zoom) + cloudTile),
      x0 = Math.floor(f(f(f(s.view.x - halfW) - windX) / cloudTile)),
      y0 = Math.floor(f(f(f(s.view.y - halfH) - windY) / cloudTile));
    const x1 = Math.min(Math.floor(f(f(f(s.view.x + halfW) - windX) / cloudTile)), x0 + cloudCols - 1),
      y1 = Math.min(Math.floor(f(f(f(s.view.y + halfH) - windY) / cloudTile)), y0 + cloudRows - 1);
    for (let ty = y0; ty <= y1; ++ty)
      for (let tx = x0; tx <= x1; ++tx) {
        if (hash01(37, tx, ty, 21) >= f(0.7)) continue;
        const cloud =
          s.cloudShapes[
            (((tx % cloudCols) + cloudCols) % cloudCols) +
              (((ty % cloudRows) + cloudRows) % cloudRows) * cloudCols
          ];
        // Each cloud wanders a little about the wind's line, so the sky is not one sheet sliding by.
        const strayX = cloudWander.x * Math.sin((seconds / cloudWander.across + hash01(37, tx, ty, 31)) * turn),
          strayY = cloudWander.y * Math.sin((seconds / cloudWander.down + hash01(37, tx, ty, 32)) * turn),
          x = f(f(f(f(tx + hash01(37, tx, ty)) * cloudTile) + windX) + strayX),
          y = f(f(f(f(ty + hash01(37, tx, ty, 9)) * cloudTile) + windY) + strayY);
        billow(cloud, seconds, x, y, view);
      }
  }
  const mottleShown = shown ? f(s.shownCloudy * clamp(f(f(s.view.zoom - f(0.2)) / f(0.1)), 0, 1)) : 0;
  s.mottle!.update(
    mottleShown,
    f(s.view.x - f(f(s.viewWidth / 2) / s.view.zoom)),
    f(s.view.y - f(f(s.viewHeight / 2) / s.view.zoom)),
    windX,
    windY,
    f(s.viewWidth / s.view.zoom),
    f(s.viewHeight / s.view.zoom),
  );
}
