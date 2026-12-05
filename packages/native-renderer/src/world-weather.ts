// Precipitation, cloud shadows and lightning in world space.
import { WorldRendererState } from './world-renderer-state';
import { PictureNode, SceneNode, ShapeNode } from './paint';
import { Rings } from './outline-rings';
import { viewRect } from './world-depth';
import { SUN_PASSES, appendStrip, ellipse, fill, glow, opaque } from './vector-paint';
import { CloudMottle } from './cloud-mottle';
import { CloudField, bankLobes, bankRules, cloudRules, cumulusLobes, lobeTransform, type Lobe } from './cloud-shapes';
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
  flakes?: Rings;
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
  if (s.storm.children.length) s.storm.remove();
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
  // Light rain or snow keeps a bright sky, the sun's shadows still showing (the user, 2026-12-06, of the campaign's
  // days 2 and 5: "light, weak rain ... clear, not dark"); from about half strength it is the full grey.
  const light = clamp(f(f(f(0.45) - climate.intensity) / f(0.25)), 0, 1);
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
      grey = f(f(12 + f(34 * climate.intensity)) * f(1 - f(0.7 * light)));
      sun = f(f(0.4) + f(f(0.5) * light));
      shade = light;
      break;
    case Weather.Snow:
      grey = f(34 * f(1 - f(0.7 * light)));
      sun = f(f(0.35) + f(f(0.55) * light));
      shade = light;
      break;
    case Weather.Storm:
      grey = 60;
      sun = f(0.25);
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
  const greyByte = byte(s.shownGrey);
  if (s.overcast.color?.[0] !== 24 || s.overcast.color[3] !== greyByte) s.overcast.fill(24, 28, 38, greyByte);
  const shape = s.precipitation;
  const snow = s.falling === Weather.Snow,
    storm = s.falling === Weather.Storm,
    fade = snow
      ? clamp(f(f(s.view.zoom - f(0.15)) / f(0.25)), 0, 1)
      : clamp(f(f(s.view.zoom - f(0.35)) / f(0.3)), 0, 1);
  if (s.shownWet < f(0.02) || s.viewWidth <= 0 || fade <= 0) {
    shape.opacity(0);
    return;
  }
  shape.opacity(byte(f(255 * fade)));
  if (shape.commands.length) shape.reset();
  const halfW = f(f(s.viewWidth / 2) / s.view.zoom), halfH = f(f(s.viewHeight / 2) / s.view.zoom),
    left = s.view.x - halfW, right = s.view.x + halfW, top = s.view.y - halfH, bottom = s.view.y + halfH;
  if (snow) {
    // Each flake has its place in the world: a lattice of cells for each of a few layers of depth, the layer moved by
    // the wind and the fall, so a zoom shows more or fewer of the same flakes and none jumps (the user, 2026-12-02:
    // "When it snows, if I scroll, the snow behaves strangely."; they were laid across the screen, and a zoom slid
    // the whole fall across it). A flake keeps its size on the screen.
    const pixel = f(1 / Math.max(s.view.zoom, f(0.15))),
      { cell, layers, most, fall } = snowRules,
      slots = Math.ceil(snowRules.perCell),
      show = f(f(clamp(s.fallingIntensity, 0, 1) * s.shownWet) * f(snowRules.perCell / slots)),
      view = viewRect(s),
      flakes = (motion.flakes ??= new Rings()).clear(),
      physicalScale = s.view.zoom * s.pixelRatio;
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
            ++drawn;
            if (x + r + pixel < left || x - r - pixel > right || y + r + pixel < top || y - r - pixel > bottom) continue;
            // Match the old round flake's area. Only flakes a few device pixels across can show a rounded edge.
            if (r * physicalScale <= 1.5) {
              const h = r * 0.88623;
              flakes.corner(x - h, y - h).corner(x + h, y - h).corner(x + h, y + h).corner(x - h, y + h).close();
            } else {
              const a = r * 0.97368, b = r * 0.40331;
              flakes.corner(x - b, y - a).corner(x + b, y - a).corner(x + a, y - b).corner(x + a, y + b)
                .corner(x + b, y + a).corner(x - b, y + a).corner(x - a, y + b).corner(x - a, y - b).close();
            }
          }
    }
    shape.outline(flakes);
    // On a dense display the blue rim reaches a physical pixel and keeps snow legible against ice.
    // Below that size a single cool fill carries the body and its subpixel edge.
    const rim = s.pixelRatio * 0.55 >= 0.9 ? f(f(0.55) * pixel) : 0;
    if (rim) {
      if (shape.color?.[0] !== 238) shape.fill(238, 244, 252, 225).strokeFill(75, 95, 130, 80);
    } else if (shape.color?.[0] !== 228) shape.fill(228, 235, 246, 220);
    if (shape.width !== rim) shape.strokeWidth(rim);
    return;
  }
  const tile = 320,
    wanted = Math.trunc(
      f(f((storm ? 420 : 260) * f(f(0.15) + f(f(0.85) * s.fallingIntensity))) * s.shownWet),
    ),
    k = f(1 / Math.max(s.view.zoom, f(0.6)));
  const x0 = Math.floor(f(f(s.view.x - halfW) / tile)) - 1,
    x1 = Math.floor(f(f(s.view.x + halfW) / tile)) + 1,
    y0 = Math.floor(f(f(s.view.y - halfH) / tile)) - 1,
    y1 = Math.floor(f(f(s.view.y + halfH) / tile)) + 1,
    tiles = (x1 - x0 + 1) * (y1 - y0 + 1),
    each = clamp(Math.trunc(wanted / Math.max(1, tiles)), 0, 40);
  const wind = f(50 + f(230 * climate.wind)),
    streak = f(9 + f(9 * s.fallingIntensity));
  // Keep the old density of each cell. Only cells within a streak's reach can contribute to the screen.
  const reach = 20 * k;
  if (shape.rings) {
    shape.rings = undefined;
    shape.reset();
  }
  for (let ty = Math.floor((top - reach) / tile); ty <= Math.floor((bottom + reach) / tile); ++ty)
    for (let tx = Math.floor((left - reach) / tile); tx <= Math.floor((right + reach) / tile); ++tx)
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
  const ink = byte(f(90 + f(50 * s.fallingIntensity)));
  if (shape.color?.[3] !== 0) shape.fill(0, 0, 0, 0);
  if (shape.width !== k) shape.strokeWidth(k);
  if (shape.strokeColor?.[3] !== ink) shape.strokeFill(150, 170, 200, ink);
}
const cloudTile = 1150,
  cloudCols = 6,
  cloudRows = 5;
/** Screen points a second the cloud shadows travel over the land: slow enough to watch one pass. */
const cloudWind = { x: 17, y: 6 };
/** How far a whole cloud strays from the wind's line, and the seconds of one such turn across and down. */
const cloudWander = { x: 34, y: 16, across: 61, down: 83 };
const cloudShown = new Uint8Array(32);
const puffsOf = new WeakMap<SceneNode, Lobe[]>(),
  turn = 6.2831853;
/** Every cloud lobe has the same soft rim. Share its pixels across sizes, poses and clouds. */
let cloudStamp: PictureNode | undefined;
function puffStamp(): PictureNode {
  if (!cloudStamp) {
    const size = 128, pixels = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const radius = Math.hypot(2 * (x + 0.5) / size - 1, 2 * (y + 0.5) / size - 1),
          opacity = clamp((1 - radius) / 0.4, 0, 1), pos = (y * size + x) * 4;
        pixels[pos] = Math.round(8 * opacity);
        pixels[pos + 1] = Math.round(14 * opacity);
        pixels[pos + 2] = Math.round(24 * opacity);
        pixels[pos + 3] = Math.round(255 * opacity);
      }
    cloudStamp = new PictureNode(pixels, size, size).size(2, 2);
  }
  return cloudStamp.duplicate();
}
/** The holder flattens the cloud by half. Test each moving lobe in its local space before submitting it. */
function billow(cloud: SceneNode, seconds: number, x: number, y: number, view: Rect): boolean {
  const left = view.x - x, right = left + view.w,
    top = (view.y - y) * 2, bottom = top + view.h * 2;
  let shown = false;
  for (const p of puffsOf.get(cloud) ?? []) {
    const at = lobeTransform(p, seconds), r = at.reach;
    const visible = at.x + r >= left && at.x - r <= right && at.y + r >= top && at.y - r <= bottom;
    const alpha = !visible ? 0 : p.fade ? Math.max(1, Math.round(255 * (0.5 + 0.5 * Math.sin(seconds * p.fade[0] + p.fade[1])))) : 255;
    if (alpha !== p.shape.alpha) p.shape.opacity(alpha);
    if (!visible) continue;
    p.shape.transform(at.m);
    shown = true;
  }
  if (shown) cloud.transform([1, 0, x, 0, 0.5, y, 0, 0, 1]);
  return shown;
}
function populateCloud(holder: SceneNode, seed: number): void {
  const shadow = new SceneNode(),
    puffs: Lobe[] = [];
  if (cloudRules.shape === 'a' || cloudRules.shape === 'b') {
    const shape = cloudRules.shape;
    puffs.push(...(shape === 'a' ? bankLobes(shadow, seed) : cumulusLobes(shadow, seed)));
    shadow.opacity(shape === 'a' ? bankRules.opacity : 116);
    holder.add(shadow);
    puffsOf.set(holder, puffs);
    return;
  }
  const puff = (x: number, y: number, r: number, stretch: number) => {
    const shape = puffStamp().opacity(0);
    shadow.add(shape);
    // One turn takes a quarter to half a minute, and no two puffs keep step.
    const roll = (salt: number) => hash01(43, seed, puffs.length, salt),
      pace = (salt: number) => turn / (16 + 18 * roll(salt));
    puffs.push({
      shape,
      x,
      y,
      rx: r * stretch,
      ry: r,
      angle: 0,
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
  holder.add(shadow);
  puffsOf.set(holder, puffs);
}
export function drift(s: WorldRendererState, climate: Climate, seconds: number): void {
  const sun = f(s.shownSun * f(1 - climate.night));
  for (let i = 0; i < s.sunPasses.length; ++i) {
    const spec = SUN_PASSES[i];
    const alpha = byte(f(spec.color[3] * sun));
    if (s.sunPasses[i].color?.[3] !== alpha) s.sunPasses[i].fill(spec.color[0], spec.color[1], spec.color[2], alpha);
  }
  s.sunlight.opacity(sun > f(0.01) ? 255 : 0);
  const shade = byte(f(255 * f(s.shownShade * f(1 - f(f(0.65) * climate.night))))),
    veil = cloudRules.shape === 'veil';
  s.clouds.opacity(veil && shade > 0 ? 255 : shade);
  const shown = shade > 0 && s.viewWidth > 0;
  const windX = f(f(seconds) * cloudWind.x),
    windY = f(f(seconds) * cloudWind.y);
  const banks = cloudRules.shape === 'a',
    objects = cloudRules.shape !== 'veil' && cloudRules.shape !== 'c' && cloudRules.shape !== 'none' && cloudRules.layers !== 'mottle',
    tileW = banks ? bankRules.tile.w : cloudTile,
    tileH = banks ? bankRules.tile.h : cloudTile,
    cols = banks ? bankRules.cols : cloudCols,
    rows = banks ? bankRules.rows : cloudRows,
    shownAt = cloudShown.fill(0);
  if (shown && objects) {
    if (!s.cloudShapes.length) {
      // Reserve painter order before the first cloud or mottle tile enters view.
      for (let i = 0; i < cols * rows; ++i) {
        const holder = new SceneNode().opacity(0);
        s.cloudShapes.push(holder);
        s.clouds.add(holder);
      }
    }
    const view = viewRect(s),
      halfW = f(f(f(s.viewWidth / 2) / s.view.zoom) + tileW),
      halfH = f(f(f(s.viewHeight / 2) / s.view.zoom) + tileH),
      y0 = Math.floor(f(f(f(s.view.y - halfH) - windY) / tileH)),
      y1 = Math.min(Math.floor(f(f(f(s.view.y + halfH) - windY) / tileH)), y0 + rows - 1),
      // A bank is in a share of the cells, more as the sky clouds over; each eases in and out rather than popping.
      share = f(bankRules.clear + f(f(bankRules.cloudy - bankRules.clear) * s.shownCloudy));
    for (let ty = y0; ty <= y1; ++ty) {
      // Banks' rows are shifted against each other, so they do not stand in columns.
      const shift = banks ? f(hash01(38, ty, 0) * tileW) : 0,
        x0 = Math.floor(f(f(f(f(s.view.x - halfW) - windX) - shift) / tileW)),
        x1 = Math.min(Math.floor(f(f(f(f(s.view.x + halfW) - windX) - shift) / tileW)), x0 + cols - 1);
      for (let tx = x0; tx <= x1; ++tx) {
        const presence = banks ? clamp(f(f(share - hash01(37, tx, ty, 21)) / f(0.08)), 0, 1) : hash01(37, tx, ty, 21) < f(0.7) ? 1 : 0;
        if (presence <= 0) continue;
        const seed = (((tx % cols) + cols) % cols) + (((ty % rows) + rows) % rows) * cols;
        const cloud = s.cloudShapes[seed];
        if (!puffsOf.has(cloud)) populateCloud(cloud, seed);
        // Each cloud wanders a little about the wind's line, so the sky is not one sheet sliding by. A bank keeps to its
        // cell: its jitter and wander leave a gap to the next cell's bank, so no two banks ever overlap.
        const wander = banks ? bankRules.wander : cloudWander,
          strayX = wander.x * Math.sin((seconds / cloudWander.across + hash01(37, tx, ty, 31)) * turn),
          strayY = wander.y * Math.sin((seconds / cloudWander.down + hash01(37, tx, ty, 32)) * turn),
          jitterX = banks ? f(0.2 * hash01(37, tx, ty)) : hash01(37, tx, ty),
          jitterY = banks ? f(0.1 * hash01(37, tx, ty, 9)) : hash01(37, tx, ty, 9),
          x = f(f(f(f(f(tx + jitterX) * tileW) + windX) + shift) + strayX),
          y = f(f(f(f(ty + jitterY) * tileH) + windY) + strayY);
        if (billow(cloud, seconds, x, y, view)) shownAt[seed] = Math.max(1, Math.round(255 * presence));
      }
    }
  }
  for (let i = 0; i < s.cloudShapes.length; ++i) if (s.cloudShapes[i].alpha !== shownAt[i]) s.cloudShapes[i].opacity(shownAt[i]);
  if (cloudRules.shape === 'c') {
    if (shown && !s.cloudField) {
      s.cloudField = new CloudField();
      s.clouds.add(s.cloudField.layer());
    }
    s.cloudField?.update(
      shown ? 1 : 0,
      s.shownCloudy,
      f(s.view.x - f(f(s.viewWidth / 2) / s.view.zoom)),
      f(s.view.y - f(f(s.viewHeight / 2) / s.view.zoom)),
      f(s.viewWidth / s.view.zoom),
      f(s.viewHeight / s.view.zoom),
      windX,
      windY,
    );
    return;
  }
  // A's banks carry the whole darkness of a cloudy sky: no second, finer layer under them.
  if (cloudRules.shape === 'none' || cloudRules.shape === 'a' || cloudRules.layers === 'objects') return;
  const mottleShown = shown ? f(s.shownCloudy * clamp(f(f(s.view.zoom - f(0.2)) / f(0.1)), 0, 1)) : 0;
  if (!s.mottle && mottleShown > 0) {
    s.mottle = new CloudMottle();
    s.clouds.add(s.mottle.layer());
  }
  s.mottle?.update(
    mottleShown,
    f(s.view.x - f(f(s.viewWidth / 2) / s.view.zoom)),
    f(s.view.y - f(f(s.viewHeight / 2) / s.view.zoom)),
    windX,
    windY,
    f(s.viewWidth / s.view.zoom),
    f(s.viewHeight / s.view.zoom),
    // Alone, the wide layer carries the overcast's darkness the clouds and it laid together.
    veil ? 146 : 120,
    veil ? shade : 255,
  );
}
