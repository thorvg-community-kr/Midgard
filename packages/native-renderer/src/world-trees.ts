import { palette } from '../../content/src/midgard-palette';
import { coverClimate } from './ash-lies';
import { point, project, type Point } from '../../engine/src/geometry';
import { f32, clamp, hash01 } from '../../engine/src/numeric';
import { WorldMap } from '../../engine/src/world-map';
import { Town } from '../../engine/src/town';
import { TreeWorkKind, type TreeWorkEvent } from '../../engine/src/person';
import { makingTiming } from './world-sprouts';
import { sproutRules } from '../../engine/src/sprout-rules';
import { treeFallTiming } from '../../engine/src/work-timing';
import { harvestProduct } from '../../engine/src/harvest-material';
import * as mining from '../../engine/src/mining';
import type { Climate } from '../../engine/src/climate';
import { Rect } from '../../native-ui/src/types';
import { identity, SceneNode, ShapeNode } from './paint';
import { depositPaint } from './mining-stone';
import { TreeBatch, TreeKind, treeAt, treeCrown, type Tree } from './tree-painter';
import { mix } from './vector-paint';
import { leafColors, registerLeafCrown } from './wind-leaves';
import { gustMost, gustOn, gustsActive } from './cry-gust';
import { toneOf } from './particles/particle-tones';
import { burstAt } from './particles/particle-emitters';
import { formationAt, insideSkullBed, limestone, outcropShapes, skullSite } from './first-land-scenery';
import { PeakBatch, peakAt } from './mountain-peaks';
import { addOccluder, clearOccluders } from './occluder-fade';
import { WorldRendererState, builds } from './world-renderer-state';
import { registerDepth, viewRect } from './world-depth';
import { registerPick } from './world-pick-registry';
import { distantSceneryZoom, fullyRemembered, registerScenery, sceneryBox } from './scenery-batches';
import type { WorldObjectRef } from './world-picking-types';
import { registerResourceHit, setResourceWind } from './resource-hit';
import { castRow, moundShadow, peakShadow, shadowRules, treeShadow, type Caster } from './cast-shadows';
import { Curves } from './outline-curves';
const canopyBases = new WeakMap<SceneNode, number>();
/** Each canopy's foot in tiles, for the gust of a giant's cry (`cry-gust.ts`). */
const canopyFeet = new WeakMap<SceneNode, { x: number; y: number }>();
export const sprouting = (s: WorldRendererState, cell: number, index: number): boolean =>
  s.growingTrees.some((tree) => tree.cell === cell && tree.index === index);
export function shapesBounds(shapes: readonly ShapeNode[], padding = 10): Rect {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  const include = (x: number, y: number) => {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  };
  for (const shape of shapes)
    for (const command of shape.commands) {
      if (command[0] === 'M' || command[0] === 'L') include(command[1], command[2]);
      else if (command[0] === 'C') {
        include(command[1], command[2]);
        include(command[3], command[4]);
        include(command[5], command[6]);
      } else if (command[0] === 'E') {
        include(command[1] - command[3], command[2] - command[4]);
        include(command[1] + command[3], command[2] + command[4]);
      } else if (command[0] === 'R') {
        include(command[1], command[2]);
        include(command[1] + command[3], command[2] + command[4]);
      }
    }
  return Number.isFinite(left)
    ? new Rect(left - padding, top, right - left + 2 * padding, Math.max(1, bottom - top))
    : new Rect();
}
export function buildTreeRow(
  s: WorldRendererState,
  map: WorldMap,
  climate: Readonly<Climate>,
  row: number,
): void {
  const trees = s.rowTrees[row];
  trees.remove();
  s.rowCanopies[row] = [];
  const wasThin = clearOccluders(s, row);
  const bounds: Rect[] = [],
    casters: Caster[] = [];
  // A rock, an outcrop or a bed of stone: a low mound as wide as it is drawn.
  const mound = (at: Point, shapes: readonly ShapeNode[], tall: number) => {
    const body = shapesBounds(shapes, 0),
      foot = project(at.x, at.y);
    casters.push(moundShadow({ x: body.x + body.w / 2, y: foot.y }, body.w * 0.46, body.w * 0.18, body.h * tall));
  };
  const append = (
    at: Point,
    key: string,
    shapes: ShapeNode[],
    tree?: Tree,
    ref: WorldObjectRef | null = null,
  ) => {
    const scene = new SceneNode(),
      body = shapesBounds(shapes, 0),
      box = new Rect(body.x - 10, body.y, body.w + 20, body.h);
    for (const shape of shapes) if (shape.commands.length) scene.add(shape);
    if (!scene.children.length) return;
    trees.add(scene);
    bounds.push(box);
    registerDepth(scene, at, key, box);
    registerScenery(scene, body, project(at.x, at.y).y);
    registerPick(scene, {
      ref,
      body: [scene],
      foot: { ...at },
      ellipse: ref?.kind === 'rock' ? { rx: body.w * 0.54, ry: body.w * 0.20 }
        : tree ? { rx: 7, ry: 3 } : { rx: 9, ry: 4 },
    });
    if (ref?.kind === 'tree' || ref?.kind === 'rock')
      registerResourceHit(scene, ref.kind, ref.id, ref.instanceIndex ?? 0, at);
    // Trees and every form of rock (peaks, ribs and outcrops, beds of limestone) may stand in front of the fight and
    // thin there (`occluder-fade.ts`); a stone to quarry is too low to hide anything.
    if (tree || /^(peak|outcrop|bed):/.test(key)) addOccluder(s, row, { scene, box, foot: project(at.x, at.y).y, shown: 1, key }, wasThin);
    if (tree) {
      s.rowCanopies[row].push(scene);
      canopyBases.set(scene, project(at.x, at.y).y);
      canopyFeet.set(scene, { x: at.x, y: at.y });
      if (tree.kind === TreeKind.Fir) registerLeafCrown(scene, at, body, tree.shoreLife);
    }
  };
  const skull = skullSite(map);
  for (let x = Math.max(0, row - map.height() + 1); x <= Math.min(row, map.width() - 1); x++) {
    const y = row - x,
      tile = map.at(x, y);
    if (!builds(s, x, y)) continue;
    for (let i = 0; i < tile.trees; i++) {
      if (sprouting(s, y * map.width() + x, i)) continue;
      const tree = treeAt(map, x, y, i),
        batch = new TreeBatch(climate, tree.shoreLife);
      batch.add(tree);
      casters.push(treeShadow(tree));
      append(tree.foot, `tree:${x}:${y}:${i}`, batch.finish(project(tree.foot.x, tree.foot.y).y), tree, {
        kind: 'tree',
        id: y * map.width() + x,
        instanceIndex: i,
      });
    }
    const offsetX = skull ? (x - y - skull.x + skull.y) * 32 : 0;
    const offsetY = skull ? (x + y + 1 - skull.x - skull.y) * 16 : 0;
    const inCranium = skull && insideSkullBed(offsetX, offsetY);
    const peak = inCranium ? undefined : peakAt(map, x, y);
    const form = inCranium ? 'buried' : formationAt(map, x, y, peak);
    if (form === 'limestone' && peak) {
      const west = peak.foot.x / map.width() - peak.foot.y / map.height() > -.06;
      const bed = limestone(peak, west);
      mound(peak.foot, bed, 0.6);
      append(peak.foot, `bed:${x}:${y}`, bed);
    } else if (form === 'ice' || form === 'vent' || form === 'rib') {
      const foot = peak?.foot ?? point(x + .5, y + .5);
      const west = foot.x / map.width() - foot.y / map.height() > -.06;
      let width = (form === 'vent' ? 68 : form === 'ice' ? 90 : 116) * (.82 + .35 * hash01(map.seed(), x, y, 911));
      if (form === 'rib' && peak?.summit) width = Math.min(2 * peak.half, peak.height * 1.42);
      const flip = form === 'rib' ? west : hash01(map.seed(), x, y, 912) < .5;
      const outcrop = outcropShapes(form, foot, width, flip);
      mound(foot, outcrop, 0.6);
      append(foot, `outcrop:${x}:${y}`, outcrop);
    } else if (peak && form !== 'buried') {
      const batch = new PeakBatch(climate);
      batch.add(peak);
      casters.push(peakShadow(peak));
      append(peak.foot, `peak:${x}:${y}`, batch.finish(project(peak.foot.x, peak.foot.y).y));
    }
    if (mining.deposit(map, x, y)) {
      const foot = mining.position(x, y), product = harvestProduct(map, x, y, true),
        shapes = depositPaint(product, project(foot.x, foot.y), map, x, y);
      mound(foot, shapes, 0.8);
      append(foot, `stone:${x}:${y}`, shapes, undefined, { kind: 'rock', id: y * map.width() + x });
    }
  }
  castRow(s.castShadows, row, 'scenery', casters);
  if (!bounds.length) {
    s.treeBounds[row] = new Rect();
    return;
  }
  const left = Math.min(...bounds.map((b) => b.x)),
    top = Math.min(...bounds.map((b) => b.y));
  s.treeBounds[row] = new Rect(
    left,
    top,
    Math.max(...bounds.map((b) => b.x + b.w)) - left,
    Math.max(...bounds.map((b) => b.y + b.h)) - top,
  );
}
const distantTreesZoom = f32(0.33);
export function cullTrees(s: WorldRendererState): void {
  // Prepare row paints before they reach the screen, just as the object pass does.
  const visible = viewRect(s);
  // This far out a tree is a few pixels, yet most of the map's trees are in view.
  const distant = s.editorView && s.view.zoom < distantTreesZoom;
  for (let i = 0; i < s.rowTrees.length; i++) {
    // `intersect` written out, without a rectangle a row a frame.
    const b = s.treeBounds[i],
      w = Math.fround(Math.min(Math.fround(b.x + b.w), Math.fround(visible.x + visible.w)) - Math.max(b.x, visible.x)),
      h = Math.fround(Math.min(Math.fround(b.y + b.h), Math.fround(visible.y + visible.h)) - Math.max(b.y, visible.y));
    const alpha = !distant && w > 0 && h > 0 ? 255 : 0;
    if (s.rowTrees[i].alpha !== alpha) s.rowTrees[i].opacity(alpha);
  }
}
export function swayTrees(s: WorldRendererState, wind: number, seconds: number): void {
  const blowing = wind > f32(0.2) && s.view.zoom >= f32(0.45), gusting = gustsActive(s);
  if (!blowing) wind = 0;
  const active = blowing || gusting;
  if (!active) {
    if (s.swaying)
      for (const canopies of s.rowCanopies)
        for (const canopy of canopies) setResourceWind(canopy, identity);
    s.swaying = false;
    return;
  }
  if (s.swaying && !gusting && seconds >= s.swayAt && seconds - s.swayAt < 1 / 24) return;
  let bent = 0;
  s.swayAt = seconds;
  s.swaying = true;
  const distant = !s.editorView && s.fogged && !s.mistLifted && s.view.zoom <= distantSceneryZoom,
    tau = f32(6.2831853),
    amplitude = f32(f32(0.012) + f32(f32(f32(0.07) * wind) * wind)),
    lean = f32(f32(f32(0.45) * amplitude) * wind),
    pace = f32(f32(0.35) + f32(f32(0.3) * wind)),
    t = f32(seconds),
    // A row runs right across the map: only what stands near the view sways. Off it, a tree keeps its last lean until
    // it comes this near, a step of the wind before it can show.
    view = viewRect(s),
    near = 96 / s.view.zoom,
    left = view.x - near,
    right = view.x + view.w + near,
    top = view.y - near,
    bottom = view.y + view.h + near;
  for (let i = 0; i < s.rowCanopies.length; i++) {
    const canopies = s.rowCanopies[i];
    if (!canopies.length || s.rowTrees[i].alpha === 0) continue;
    const phase = f32(i * f32(0.45)),
      k = f32(
        lean +
          f32(
            amplitude *
              f32(
                f32(f32(0.65) * f32(Math.sin(f32(f32(f32(tau * pace) * t) - phase)))) +
                  f32(
                    f32(0.35) *
                      f32(Math.sin(f32(f32(f32(f32(tau * pace) * f32(2.3)) * t) - f32(f32(1.7) * phase)))),
                  ),
              ),
          ),
      );
    for (const canopy of canopies) {
      if (distant && fullyRemembered(canopy)) {
        if (canopy.matrix[1] !== 0 || canopy.matrix[2] !== 0) setResourceWind(canopy, identity);
        continue;
      }
      const box = sceneryBox(canopy);
      if (box && (box.x > right || box.x + box.w < left || box.y > bottom || box.y + box.h < top)) continue;
      const base = canopyBases.get(canopy)!;
      const gust = gusting && bent < gustMost ? gustOn(s, canopyFeet.get(canopy)!) : null;
      if (gust) {
        ++bent;
        const g = f32((blowing ? k : 0) + gust[0]), sy = f32(1 - gust[1]);
        setResourceWind(canopy, [1, -g, f32(g * base), 0, sy, f32(base * (1 - sy)), 0, 0, 1]);
      } else if (blowing) setResourceWind(canopy, [1, -k, f32(k * base), 0, 1, 0, 0, 0, 1]);
      else if (canopy.matrix[1] !== 0 || canopy.matrix[4] !== 1) setResourceWind(canopy, identity);
    }
  }
}
export function sprout(
  s: WorldRendererState,
  map: WorldMap,
  climate: Readonly<Climate>,
  x: number,
  y: number,
  index: number,
  row: number,
): void {
  if (s.growingTrees.length >= 64) return;
  const tree = treeAt(map, x, y, index),
    foot = project(tree.foot.x, tree.foot.y),
    screen = point(
      f32(f32(f32(foot.x - s.view.x) * s.view.zoom) + f32(s.viewWidth / 2)),
      f32(f32(f32(foot.y - s.view.y) * s.view.zoom) + f32(s.viewHeight / 2)),
    );
  if (
    s.currentVisibility.sample(tree.foot) < 119 ||
    screen.x < -128 ||
    screen.x > f32(s.viewWidth + 128) ||
    screen.y < -128 ||
    screen.y > f32(s.viewHeight + 128)
  )
    return;
  const paint = new SceneNode(),
    body = new SceneNode(),
    batch = new TreeBatch(climate, tree.shoreLife);
  batch.add(tree);
  const shapes = batch.finish(foot.y);
  for (const shape of shapes) body.add(shape);
  const leaves = new ShapeNode();
  for (let i = 0; i < 6; i++) {
    const a = f32(-f32(2.9) + f32(i * f32(0.52)));
    leaves.appendCircle(
      f32(foot.x + f32(f32(f32(Math.cos(a)) * 10) * tree.size)),
      f32(f32(foot.y - f32(3 * tree.size)) + f32(f32(f32(Math.sin(a)) * 5) * tree.size)),
      f32(1.4),
      1,
    );
  }
  leaves.fill(...mix(palette.leather.lit, palette.pine.lit, tree.shoreLife ?? 1)).opacity(0);
  paint.add(leaves).add(body);
  // A grown tree is taller than the default culling box.
  registerDepth(paint, tree.foot, `sprout:${x}:${y}:${index}`, shapesBounds(shapes));
  registerPick(paint, {
    ref: { kind: 'tree', id: y * map.width() + x, instanceIndex: index },
    body: [body],
    foot: { ...tree.foot },
    ellipse: { rx: 7 * tree.size, ry: 3 * tree.size },
  });
  s.rows[row].add(paint);
  s.growingTrees.push({
    paint,
    body,
    leaves,
    foot,
    row,
    cell: f32(f32(y * map.width()) + x),
    index,
    at: s.renderedAt,
  });
}
export function updateGrowth(s: WorldRendererState, town: Town, seconds: number): void {
  const map = town.map(),
    settled: number[] = [];
  s.growingTrees = s.growingTrees.filter((tree) => {
    const x = tree.cell % map.width(),
      y = Math.trunc(f32(tree.cell / map.width())),
      gone = !map.inside(x, y) || tree.index >= map.at(x, y).trees;
    if (!gone && seconds >= tree.at && seconds - tree.at < 1.3) return true;
    s.rows[tree.row].remove(tree.paint);
    settled.push(tree.row);
    return false;
  });
  for (const row of [...new Set(settled)].sort((a, b) => f32(a - b)))
    buildTreeRow(s, map, coverClimate(town), row);
  const back = (u: number) => {
    u = f32(clamp(u, 0, 1) - 1);
    return f32(f32(1 + f32(f32(f32(f32(2.7) * u) * u) * u)) + f32(f32(f32(1.7) * u) * u));
  };
  for (const tree of s.growingTrees) {
    const t = f32((seconds - tree.at) / 1.3),
      up = back(f32(t * f32(1.15))),
      out = f32(f32(0.15) + f32(f32(0.85) * back(f32(f32(t * f32(1.3)) - f32(0.1))))),
      p = tree.foot;
    tree.body.transform([out, 0, f32(p.x * f32(1 - out)), 0, up, f32(p.y * f32(1 - up)), 0, 0, 1]);
    const burst = clamp(f32(t * f32(1.5)), 0, 1),
      spread = f32(f32(0.3) + f32(f32(1.4) * burst));
    tree.leaves.transform([
      spread,
      0,
      f32(p.x * f32(1 - spread)),
      0,
      spread,
      f32(f32(p.y * f32(1 - spread)) - f32(6 * burst)),
      0,
      0,
      1,
    ]);
    tree.leaves.opacity(Math.trunc(f32(200 * f32(Math.sin(f32(burst * f32(3.14159265)))))));
  }
}
// The making of tree children. Odin's spear rests on the trunk: a notch of fresh wood opens there. The tree gives
// way: it draws down into its own foot while its caps go out to where the children will stand (world-sprouts.ts
// brings each cap out, stands it up and has it hop in a small cloud of the ground's dust, gilt leaves rising).
interface WakingTree {
  paint: SceneNode;
  body: SceneNode;
  /** Its shadow, drawn down with it. */
  shadow: ShapeNode | null;
  pivot: Point;
  row: number;
  at: number;
}
interface Making {
  town: Town;
  trees: WakingTree[];
  notch: ShapeNode;
  notchRow: number;
  /** The tree being given life, a copy of it paled step by step while Odin's spear rests on it. */
  white?: { key: string; presses: number; paint: SceneNode; row: number; at: number; pivot: Point; back?: { at: number; from: number } };
  /** The cell of the last tree paled, which folds into its children white. */
  whiteCell?: number;
}
/** The tree paling toward limewash in flat steps over the hold of Give life, with a little shake at each step. */
export const whitening = { steps: [0, 0.3, 0.55, 0.8, 1], shake: 1.6, shakeSeconds: 0.18, back: 0.1 };
const limewashTones = [palette.limewash.lit, palette.limewash.shade] as const;
/** Each shape's own tone mixed `by` toward the limewash tone of its lightness: the two tones of the form stay two. */
function paleShapes(shapes: readonly ShapeNode[], by: number): void {
  const pale = (c: readonly number[]): [number, number, number, number] => {
    const light = (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) / 255;
    return [...mix([c[0], c[1], c[2]], light > 0.42 ? limewashTones[0] : limewashTones[1], by), c[3] ?? 255];
  };
  for (const shape of shapes) {
    if (shape.gradient) shape.fillGradient({ ...shape.gradient, stops: shape.gradient.stops.map((stop) => ({ ...stop, color: pale(stop.color) })) });
    else if (shape.color) shape.fill(...pale(shape.color));
  }
}
const makings = new WeakMap<WorldRendererState, Making>();
const makingOf = (s: WorldRendererState, town: Town): Making => {
  let making = makings.get(s);
  if (!making || making.town !== town) {
    making = { town, trees: [], notch: new ShapeNode().fill(...palette.glass.shade), notchRow: -1 };
    makings.set(s, making);
  }
  return making;
};
/** How high on the trunk the spear rests, in world units above the tree's foot. */
export const notchHeight = 8;
function beginMaking(s: WorldRendererState, town: Town, event: TreeWorkEvent): void {
  const now = town.clock(),
    making = makingOf(s, town),
    map = town.map();
  if (now - event.at >= makingTiming.down || making.trees.length >= 16 || s.reducedMotion) return;
  const x = event.cell % map.width(),
    y = Math.trunc(event.cell / map.width()),
    row = clamp(x + y, 0, s.rows.length - 1);
  if (!map.inside(x, y) || !s.rows[row]) return;
  const tree = treeAt(map, x, y, event.index),
    pivot = project(tree.foot.x, tree.foot.y);
  if (s.currentVisibility.sample(tree.foot) < 119 || !viewRect(s).contains(pivot.x, pivot.y)) return;
  const paint = new SceneNode(),
    body = new SceneNode(),
    batch = new TreeBatch(coverClimate(town), tree.shoreLife);
  batch.add(tree);
  const shapes = batch.finish(pivot.y);
  // A tree mashed white folds into its children white.
  if (making.whiteCell === event.cell) paleShapes(shapes, 1);
  for (const shape of shapes) body.add(shape);
  paint.add(body);
  registerDepth(paint, tree.foot, `making:${event.serial}`, shapesBounds(shapes));
  s.rows[row].add(paint);
  // Its own shadow stands in for the row's, which went with the tree, and fades as it draws down.
  const light = s.castShadows.light;
  let shadow: ShapeNode | null = null;
  if (light) {
    const curves = new Curves(),
      [r, g, b] = shadowRules.ink;
    treeShadow(tree).cast(curves, light);
    shadow = new ShapeNode().fill(r, g, b, 255).curved(curves);
    s.shadows.add(shadow);
  }
  making.trees.push({ paint, body, shadow, pivot, row, at: event.at });
  // A few of its leaves come down from where its crown was.
  const crown = treeCrown(tree),
    climate = coverClimate(town),
    seed = Number(BigInt.asUintN(32, event.serial));
  if (tree.kind !== TreeKind.Snag)
    for (let i = 0; i < 4; i++) {
      const u = (salt: number) => hash01(seed, event.cell, i, salt),
        colors = leafColors(tree.kind === TreeKind.SnowySpruce ? 0 : climate.autumn, u(1), tree.shoreLife);
      burstAt(s, town, 'shed-leaf', {
        foot: tree.foot, dx: (u(2) - 0.5) * crown.halfWidth * 1.2, dy: -5 * tree.size - crown.height * (0.3 + 0.5 * u(3)), angle: 0,
        seed: seed + i, at: event.at + 0.04 * i, ground: pivot.y + 1 + 2 * u(4), tones: [toneOf(colors.face)], toneB: toneOf(colors.fold),
        change: { speed: (u(5) - 0.5) * 16, life: 0.6 + 0.25 * u(6), size: 0.7 + 0.3 * u(7) },
      });
    }
}
function updateMaking(s: WorldRendererState, town: Town): void {
  const making = makings.get(s)?.town === town ? makings.get(s)! : null,
    now = town.clock(),
    giving = (town as unknown as { giving?: GivingShown | null }).giving;
  if (!making && !giving) return;
  const state = making ?? makingOf(s, town),
    whole = makingTiming.down + makingTiming.stand + makingTiming.hop;
  state.trees = state.trees.filter((tree) => {
    const age = now - tree.at;
    if (age >= whole || age < 0 || !s.rows[tree.row]) {
      s.rows[tree.row]?.remove(tree.paint);
      if (tree.shadow) s.shadows.remove(tree.shadow);
      return false;
    }
    // The tree draws down into its foot, faster as it goes, and is gone when its caps have landed.
    const t = clamp(age / makingTiming.down, 0, 1),
      e = t * t,
      wide = 1 - 0.62 * e,
      tall = 1 - 0.94 * e,
      p = tree.pivot;
    if (t >= 1) {
      if (tree.paint.alpha) tree.paint.opacity(0);
      if (tree.shadow?.alpha) tree.shadow.opacity(0);
    } else {
      tree.body.transform([wide, 0, p.x * (1 - wide), 0, tall, p.y * (1 - tall), 0, 0, 1]);
      // The shadow shortens with the tree and fades out.
      tree.shadow?.transform([tall, 0, p.x * (1 - tall), 0, wide, p.y * (1 - wide), 0, 0, 1]).opacity(Math.round(255 * (1 - e)));
    }
    return true;
  });
  paleGiving(s, town, state, giving ?? null);
  // While the spear rests on the trunk: one small notch of fresh wood at the point, opening as he holds.
  const map = town.map(),
    held = giving && giving.since >= 0 && !s.reducedMotion ? clamp((now - giving.since) / 0.5, 0, 1) : 0;
  let row = -1;
  if (held > 0 && giving) {
    const x = giving.cell % map.width(),
      y = Math.trunc(giving.cell / map.width());
    if (map.inside(x, y) && giving.index < map.at(x, y).trees) {
      const tree = treeAt(map, x, y, giving.index),
        foot = project(tree.foot.x, tree.foot.y),
        cy = foot.y - notchHeight,
        // No wider than the trunk it is cut in.
        w = (0.5 + 0.7 * held) * Math.min(1.3, tree.size + 0.3),
        h = (1 + 1.3 * held) * Math.min(1.3, tree.size + 0.3);
      row = clamp(x + y, 0, s.rows.length - 1);
      state.notch.reset().moveTo(foot.x, cy - h).cubicTo(foot.x + w, cy - h * 0.4, foot.x + w, cy + h * 0.4, foot.x, cy + h)
        .cubicTo(foot.x - w, cy + h * 0.4, foot.x - w, cy - h * 0.4, foot.x, cy - h).close();
      // Sorted just in front of its tree.
      registerDepth(state.notch, { x: tree.foot.x + 0.03, y: tree.foot.y + 0.03 }, 'making:notch');
    }
  }
  if (row !== state.notchRow) {
    if (state.notchRow >= 0) s.rows[state.notchRow]?.remove(state.notch);
    if (row >= 0) s.rows[row]?.add(state.notch);
    state.notchRow = row;
  }
}
/**
 * While Odin holds his spear to a tree, it is drawn again over itself, a flat step paler each quarter of the hold and
 * shaken a little at each, so it folds white into its children (the user liked "the tree turns white").
 */
/** The tree of a cell drawn again a flat step paler (`step` of `whitening.steps`), sorted just in front of it. */
function whitePaint(town: Town, x: number, y: number, index: number, step: number): SceneNode {
  const tree = treeAt(town.map(), x, y, index),
    pivot = project(tree.foot.x, tree.foot.y),
    batch = new TreeBatch(coverClimate(town), tree.shoreLife);
  batch.add(tree);
  const shapes = batch.finish(pivot.y),
    paint = new SceneNode();
  paleShapes(shapes, whitening.steps[Math.min(step, whitening.steps.length - 1)]);
  for (const shape of shapes) paint.add(shape);
  registerDepth(paint, { x: tree.foot.x + 0.02, y: tree.foot.y + 0.02 }, 'making:white', shapesBounds(shapes));
  return paint;
}
/** A tree burning (`boss-wreck.ts`) charred toward ash in flat steps: its wood by `wood`, its crown by `crown`. */
export function charPaint(town: Town, cell: number, index: number, wood: number, crown: number): SceneNode | undefined {
  const map = town.map(), x = cell % map.width(), y = Math.trunc(cell / map.width());
  if (!map.inside(x, y) || index >= map.at(x, y).trees) return undefined;
  const tree = treeAt(map, x, y, index),
    pivot = project(tree.foot.x, tree.foot.y),
    batch = new TreeBatch(coverClimate(town), tree.shoreLife);
  batch.add(tree);
  const shapes = batch.finish(pivot.y), paint = new SceneNode();
  for (const shape of shapes) {
    darkShapes([shape], batch.wood.has(shape) ? wood : crown);
    paint.add(shape);
  }
  registerDepth(paint, { x: tree.foot.x + 0.02, y: tree.foot.y + 0.02 }, 'burning:char', shapesBounds(shapes));
  return paint;
}
const charTones = [palette.ash.lit, palette.ash.shade] as const;
function darkShapes(shapes: readonly ShapeNode[], by: number): void {
  const dark = (c: readonly number[]): [number, number, number, number] => {
    const light = (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) / 255;
    return [...mix([c[0], c[1], c[2]], light > 0.42 ? charTones[0] : charTones[1], by), c[3] ?? 255];
  };
  for (const shape of shapes) {
    if (shape.gradient) shape.fillGradient({ ...shape.gradient, stops: shape.gradient.stops.map((stop) => ({ ...stop, color: dark(stop.color) })) });
    else if (shape.color) shape.fill(...dark(shape.color));
  }
}
/** The engine's record of a tree being given life (`town.giving`), as much of it as the picture reads. */
interface GivingShown { cell: number; index: number; since: number; done?: number }
function paleGiving(s: WorldRendererState, town: Town, state: Making,
  giving: GivingShown | null): void {
  const now = town.clock(),
    steps = whitening.steps.length - 1,
    // The engine's own progress (`done`): a press of Give life adds a step at once, a held press runs on. The first step
    // shows as his spear comes to the trunk.
    presses = giving && giving.since >= 0 && !s.reducedMotion
      ? Math.min(steps, Math.max(1, Math.floor(clamp(giving.done ?? (now - giving.since) / sproutRules.giveSeconds, 0, 0.999) * steps + 1e-6)))
      : 0,
    map = town.map(),
    key = giving ? `${giving.cell}:${giving.index}` : '';
  let white = state.white;
  if (white && (white.key !== key || !presses)) {
    // Let go before the end: while the tree still stands it goes back to its colour a flat step at a time.
    const [cell, index] = white.key.split(':').map(Number),
      wx = cell % map.width(),
      wy = Math.trunc(cell / map.width()),
      stands = map.inside(wx, wy) && index < map.at(wx, wy).trees;
    if (!giving && stands && !s.reducedMotion && white.presses > 0) {
      white.back ??= { at: now, from: white.presses };
      const presses = Math.max(0, white.back.from - 1 - Math.floor((now - white.back.at) / whitening.back));
      if (presses > 0) {
        if (presses !== white.presses) {
          const paint = whitePaint(town, wx, wy, index, presses);
          s.rows[white.row]?.remove(white.paint);
          s.rows[white.row]?.add(paint);
          white.paint = paint;
          white.presses = presses;
        }
        return;
      }
    }
    s.rows[white.row]?.remove(white.paint);
    white = state.white = undefined;
  }
  if (!giving || !presses) return;
  const x = giving.cell % map.width(),
    y = Math.trunc(giving.cell / map.width());
  if (!map.inside(x, y) || giving.index >= map.at(x, y).trees) return;
  if (!white || white.presses !== presses) {
    const tree = treeAt(map, x, y, giving.index),
      pivot = project(tree.foot.x, tree.foot.y),
      paint = whitePaint(town, x, y, giving.index, presses);
    if (white) s.rows[white.row]?.remove(white.paint);
    const row = clamp(x + y, 0, s.rows.length - 1);
    s.rows[row]?.add(paint);
    white = state.white = { key, presses, paint, row, at: now, pivot };
    state.whiteCell = giving.cell;
  }
  const age = now - white.at,
    shake = s.reducedMotion ? 0 : Math.sin(age * 70) * whitening.shake * Math.max(0, 1 - age / whitening.shakeSeconds),
    p = white.pivot;
  // It sways about its foot: the crown moves, the foot stays.
  white.paint.transform([1, shake / 24, -shake / 24 * p.y, 0, 1, 0, 0, 0, 1]);
}
export function updateFelling(s: WorldRendererState, town: Town): void {
  const now = town.clock();
  s.fallingTrees = s.fallingTrees.filter((tree) => {
    if (now - tree.at < treeFallTiming.duration) return true;
    s.rows[tree.row].remove(tree.paint);
    return false;
  });
  const map = town.map();
  for (const event of town.treeEvents()) {
    if (event.serial < s.seenTreeEvent) continue;
    s.seenTreeEvent = event.serial + 1n;
    if (event.kind === TreeWorkKind.Wake) {
      beginMaking(s, town, event);
      continue;
    }
    if (
      event.kind !== TreeWorkKind.Fall ||
      now - event.at >= treeFallTiming.duration ||
      s.fallingTrees.length >= 64
    )
      continue;
    const x = event.cell % map.width(),
      y = Math.trunc(f32(event.cell / map.width())),
      tree = treeAt(map, x, y, event.index),
      pivot = project(tree.foot.x, tree.foot.y),
      screen = point(
        f32(f32(f32(pivot.x - s.view.x) * s.view.zoom) + f32(s.viewWidth / 2)),
        f32(f32(f32(pivot.y - s.view.y) * s.view.zoom) + f32(s.viewHeight / 2)),
      );
    if (
      s.currentVisibility.sample(tree.foot) < 119 ||
      screen.x < -128 ||
      screen.x > f32(s.viewWidth + 128) ||
      screen.y < -128 ||
      screen.y > f32(s.viewHeight + 128)
    )
      continue;
    const paint = new SceneNode(),
      body = new SceneNode(),
      batch = new TreeBatch(coverClimate(town), tree.shoreLife);
    batch.add(tree);
    const shapes = batch.finish(pivot.y),
      standing = shapesBounds(shapes),
      reach = f32(pivot.y - standing.y);
    for (const shape of shapes) body.add(shape);
    paint.add(body);
    // Dust where the trunk meets the ground, from a little before the crown lands.
    burstAt(s, town, 'fell-dust', { foot: tree.foot, seed: Number(BigInt.asUintN(32, event.serial)), at: event.at + treeFallTiming.duration * 0.45, change: { life: [0.4, 0.5] } });
    const row = clamp(f32(x + y), 0, f32(s.rows.length - 1));
    // The whole arc of the fall: a tree's height to either side of its foot.
    registerDepth(
      paint,
      tree.foot,
      `fall:${event.serial}`,
      new Rect(f32(pivot.x - f32(reach + 12)), standing.y, f32(f32(2 * reach) + 24), f32(reach + 24)),
    );
    s.rows[row].add(paint);
    const worker = project(event.worker.x, event.worker.y);
    s.fallingTrees.push({ paint, body, pivot, row, at: event.at, side: pivot.x < worker.x ? -1 : 1 });
  }
  for (const tree of s.fallingTrees) {
    const t = f32(clamp((now - tree.at) / treeFallTiming.duration, 0, 1)),
      contact = f32(clamp((now - tree.at) / treeFallTiming.impact, 0, 1)),
      angle = f32(f32(f32(tree.side * f32(1.46)) * contact) * contact),
      c = f32(Math.cos(angle)),
      sin = f32(Math.sin(angle)),
      flat = f32(1 - f32(f32(0.65) * t)),
      p = tree.pivot;
    tree.body.transform([
      c,
      -sin,
      f32(f32(p.x - f32(c * p.x)) + f32(sin * p.y)),
      f32(sin * flat),
      f32(c * flat),
      f32(f32(p.y - f32(f32(sin * flat) * p.x)) - f32(f32(c * flat) * p.y)),
      0,
      0,
      1,
    ]);
    tree.paint.opacity(Math.trunc(f32(255 * clamp(f32(f32(1 - t) / f32(0.18)), 0, 1))));
  }  updateMaking(s, town);
}
