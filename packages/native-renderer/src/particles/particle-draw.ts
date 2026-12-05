// Particles drawn in batches but sorted with the world: one shape a tone a layer, in one group a tier (and, for
// what stands, one group a row of ground), keeping the outline while the drawings in it hold. A thousand
// particles are a few tens of nodes, and a particle born over a row of ground draws in front of every figure of
// that row and behind the rows in front of it.
import { project, tileHalfHeight } from '../../../engine/src/geometry';
import { odinOf } from '../../../engine/src/odin-identity';
import type { Town } from '../../../engine/src/town';
import { Rect } from '../../../native-ui/src/types';
import { DepthSlot } from '../combat-depth';
import { combatLayers, tone as combatTone } from '../combat-paint';
import { Curves } from '../outline-curves';
import { fleckPixels, particleFleck, particleOutline, smallParticleDiameter } from './particle-outline';
import { identity, SceneNode, ShapeNode } from '../paint';
import type { WorldRendererState } from '../world-renderer-state';
import { viewRect } from '../world-depth';
import { inSight } from './particle-emitters';
import { fadeStep, pose, recipeOfId, shapeOfId, type Compiled, type Pose } from './particle-motion';
import type { ParticlePool } from './particle-pool';
import type { RecipeName } from './particle-recipes';
import { drawTrail, trailRecipes, type Spine } from './trail-ribbon';
import { ArcSpine, FlightSpine, LineSpine } from './trail-spines';
import { ParticleTier, Priority } from './particle-recipe';
import { variantOf, type ParticleShape } from './particle-shapes';
import { liveParticles, particlesOf, type ParticleSystem } from './particle-system';
import { toneAt } from './particle-tones';

/** A row of ground without particles for this long gives its place in the world's order back. */
export const rowIdle = 1.2;
/** Rows of ground holding particles at once; a particle over a row past these is drawn in the nearest one held. */
export const rowLimit = 48;

interface Bucket {
  shape: ShapeNode;
  single?: Curves;
  mixed: boolean;
  held: boolean;
  frame: Affine;
  first?: Layer;
  last?: Layer;
  /** The outlines the shape shows, and the ones being drawn this frame: they change places only when they differ. */
  rings?: Curves;
  next?: Curves;
  /** What is in it this frame and was in it when last sent: an order-free sum over its particles' drawings. */
  sum: number;
  sent: number;
  key: number;
  used: boolean;
  shown: boolean;
  /** The night's paleness it was filled at. */
  pale: number;
}
/** One shape a particle, as the crowd's chips were drawn: kept for measuring against the batches. */
interface Pooled {
  nodes: ShapeNode[];
  used: number;
}
interface Group {
  node: SceneNode;
  buckets: Map<number, Bucket>;
  pooled: Map<number, Pooled>;
  slot?: DepthSlot;
  /** Where a row's group stands in the world's order, and its box. */
  front?: { x: number; y: number };
  box?: Rect;
  last: number;
}
interface Drawing {
  town: Town;
  ground: Group;
  air: Group;
  rows: Map<number, Group>;
  /** Where each followed person stands, and whether they can carry a body mark. */
  followed: Map<number, { x: number; y: number; active: boolean } | null>;
}
const drawings = new WeakMap<WorldRendererState, Drawing>();
const group = (): Group => ({ node: new SceneNode(), buckets: new Map(), pooled: new Map(), last: 0 });
/**
 * How particles are drawn: `batched` (one path a tone a depth a group, rebuilt only when a drawing in it changed) or
 * `pooled` (one baked shape a particle layer, posed by its transform). Batched is the choice: measured on the siege,
 * see `artifacts/refactor/fx-particles/HANDOFF.md`.
 */
export const particleDrawRules = { mode: 'batched' as 'batched' | 'pooled' };
function pooledNode(g: Group, shapeId: number, variant: number, layer: number, loops: readonly Float32Array[], tone: number): ShapeNode {
  const key = ((shapeId * 256 + variant) * 8 + layer) * 1024 + tone;
  let pool = g.pooled.get(key);
  if (!pool) g.pooled.set(key, (pool = { nodes: [], used: 0 }));
  let node = pool.nodes[pool.used];
  if (!node) {
    node = new ShapeNode();
    for (const loop of loops) {
      node.moveTo(loop[0], loop[1]);
      for (let j = 2; j + 5 < loop.length; j += 6) node.cubicTo(loop[j], loop[j + 1], loop[j + 2], loop[j + 3], loop[j + 4], loop[j + 5]);
      node.close();
    }
    const t = toneAt(tone);
    node.fill(t.rgb[0], t.rgb[1], t.rgb[2], t.alpha);
    pool.nodes.push(node);
    g.node.add(node);
  }
  pool.used++;
  return node;
}

function drawingOf(s: WorldRendererState, town: Town): Drawing {
  let d = drawings.get(s);
  if (!d || d.town !== town) {
    if (d) detach(s, d);
    d = { town, ground: group(), air: group(), rows: new Map(), followed: new Map() };
    drawings.set(s, d);
  }
  if (!s.combatGround.children.includes(d.ground.node)) s.combatGround.add(d.ground.node);
  const air = combatLayers(s).effects;
  if (!air.children.includes(d.air.node)) air.add(d.air.node);
  return d;
}
function detach(s: WorldRendererState, d: Drawing): void {
  for (const row of d.rows.values()) row.slot?.detach();
  d.rows.clear();
  s.combatGround.remove(d.ground.node);
  combatLayers(s).effects.remove(d.air.node);
}
/** The group of the row of ground `row`, placed once in the world's order at the row's front edge. */
function rowGroup(s: WorldRendererState, d: Drawing, row: number, x: number, y: number, now: number): Group {
  let g = d.rows.get(row);
  if (!g) {
    if (d.rows.size >= rowLimit) {
      let near: Group | undefined,
        gap = Infinity;
      for (const [index, other] of d.rows)
        if (Math.abs(index - row) < gap) {
          gap = Math.abs(index - row);
          near = other;
        }
      return near!;
    }
    g = group();
    g.slot = new DepthSlot(`particles:${row}`);
    g.slot.node.add(g.node);
    d.rows.set(row, g);
    const edge = (row + 0.999 - (x + y)) / 2,
      front = { x: x + edge, y: y + edge },
      foot = project(front.x, front.y);
    // Never culled, never moved: a row stands at its front edge, in front of every figure of that row.
    g.front = front;
    g.box = new Rect(-1e6, foot.y - 1e6, 2e6, 1e6 + 64);
  }
  // Placed again each frame it is used: it joins the rows anew when they are rebuilt (a save loaded).
  if (g.last !== now) g.slot!.place(s, g.front!, g.box!);
  g.last = now;
  return g;
}
/** The shape a group fills with one tone at one depth, made the first time it is wanted. */
function bucketOf(g: Group, key: number): Bucket {
  let b = g.buckets.get(key);
  if (!b) {
    b = { shape: new ShapeNode(), mixed: false, held: false, frame: { ...unitFrame }, sum: 0, sent: -1, key, used: false, shown: false, pale: -1 };
    b.shape.opacity(0);
    g.buckets.set(key, b);
    // Kept back to front by depth, then tone, so dark masses lie under their lighter companions.
    const order = [...g.buckets.values()].sort((p, q) => p.key - q.key);
    g.node.children = order.map((o) => o.shape);
    g.node.version++;
  }
  if (!b.used) {
    b.used = true;
    b.single = undefined;
    b.mixed = false;
    b.first = b.last = undefined;
    b.sum = 0;
  }
  return b;
}
const scratch: Pose = { x: 0, y: 0, a: 0, b: 0, c: 0, d: 0, tone: 0, toneB: 0, reach: 0, height: 0, t: 0, settled: false, flip: false };
/** How high a shot must be carried to draw over everything: a tree child's height and a half. */
const loft = 17;
/** How far each shape reaches from its own origin, in its own units. */
const reaches = new WeakMap<ParticleShape, number>();
function reachOf(shape: ParticleShape): number {
  let r = reaches.get(shape);
  if (r === undefined) {
    r = 0;
    for (const layer of shape.layers) for (const loop of layer) for (let j = 0; j < loop.length; j += 2) r = Math.max(r, Math.hypot(loop[j], loop[j + 1]));
    reaches.set(shape, r);
  }
  return r;
}
/** A shape's cubic loops, posed by the particle's frame, into a batch's curves (an affine frame keeps them cubics). */
type Affine = Pick<Pose, 'x' | 'y' | 'a' | 'b' | 'c' | 'd'>;
const unitFrame: Affine = { x: 0, y: 0, a: 1, b: 0, c: 0, d: 1 };
interface Layer extends Affine {
  path: Curves;
  next?: Layer;
}
const layers: Layer[] = [];
let layersUsed = 0;
function copyFrame(to: Affine, from: Affine): void {
  to.x = from.x; to.y = from.y; to.a = from.a; to.b = from.b; to.c = from.c; to.d = from.d;
}
/** An isolated particle moves one outline. Multiple particles of a tone still share one world-space path. */
function addLayer(bucket: Bucket, path: Curves, p: Pose, held: boolean): void {
  if (!bucket.single && !bucket.mixed) {
    bucket.single = path;
    bucket.held = held;
    copyFrame(bucket.frame, p);
  } else if (bucket.mixed || !bucket.held || !held) {
    batchCurves(bucket).appendTransformed(path.codes, path.points, p);
  } else {
    // A bucket of held drawings can use the last outline once its fingerprint is known.
    const layer = (layers[layersUsed] ??= { path, ...unitFrame });
    layersUsed++;
    layer.path = path;
    layer.next = undefined;
    copyFrame(layer, p);
    if (bucket.last) bucket.last.next = layer;
    else bucket.first = layer;
    bucket.last = layer;
  }
}
function batchCurves(bucket: Bucket): Curves {
  const curves = bucket.next ??= new Curves();
  if (!bucket.mixed) curves.clear();
  if (bucket.single) {
    curves.appendTransformed(bucket.single.codes, bucket.single.points, bucket.frame);
    bucket.single = undefined;
  }
  for (let layer = bucket.first; layer; layer = layer.next)
    curves.appendTransformed(layer.path.codes, layer.path.points, layer);
  bucket.first = bucket.last = undefined;
  bucket.mixed = true;
  return curves;
}
function showBucket(b: Bucket): void {
  if (b.single && !b.first) {
    if (b.shape.curves !== b.single) b.shape.curved(b.single);
    const f = b.frame;
    b.shape.transform([f.a, f.c, f.x, f.b, f.d, f.y, 0, 0, 1]);
  } else {
    const drawn = batchCurves(b);
    b.next = b.rings;
    b.rings = drawn;
    b.shape.curved(drawn).transform(identity);
  }
}
const flightSpine = new FlightSpine(),
  arcSpine = new ArcSpine(),
  lineSpine = new LineSpine();
const outExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
/** A particle's trail into its group's buckets of the trail's tones, sorted and held as its particles are. */
function drawParticleTrail(g: Group, r: Compiled, p: ParticlePool, i: number, now: number, dx: number, dy: number, depth: number, paleBit: number, t: number): void {
  const trail = r.trail!,
    recipe = trailRecipes[trail.name],
    lived = now - p.born[i],
    // A paced trail reaches its head as the dash it follows arrives (`arc` holds the dash's seconds), then runs on.
    age = trail.paced && p.arc[i] > 0 ? (lived < p.arc[i] ? (lived / p.arc[i]) * (recipe.reach / 60) : recipe.reach / 60 + lived - p.arc[i]) : lived,
    movingEnd = r.attachment === 'flightEnd',
    x0 = p.x[i] + (movingEnd ? 0 : dx),
    y0 = p.y[i] + (movingEnd ? 0 : dy),
    span = trail.span ?? [1, 0];
  let spine: Spine,
    width = 1;
  switch (trail.spine) {
    case 'flight': {
      const u1 = Math.max(0, t - span[1]),
        u0 = Math.max(0, t - span[0]);
      if (u1 - u0 < 0.005) return;
      spine = flightSpine.set(x0, y0,
        x0 + p.vx[i] + (movingEnd ? dx : 0), y0 + p.vy[i] + (movingEnd ? dy : 0), p.arc[i], u0, u1);
      break;
    }
    case 'landed':
      spine = flightSpine.set(x0, y0, x0 + p.vx[i], y0 + p.vy[i], p.arc[i], 1 - span[0], 1 - span[1]);
      break;
    // A swing's width grows with the burst's scale (a merged striker's, Odin's).
    case 'arc':
      spine = arcSpine.set(x0, y0, p.vx[i], p.arc[i], p.angle[i], p.vy[i]);
      width = p.size[i];
      break;
    case 'line':
      spine = lineSpine.set(x0, y0, x0 + p.vx[i], y0 + p.vy[i]);
      width = p.size[i];
      break;
    default: {
      // A quarter of a ground ring: it widens fast and slows, thins as it widens, its gaps opening.
      // A `linear` one keeps an even pace (a giant cry's wave, timed with the engine's).
      const radius = p.size[i] * (0.25 + 0.75 * (r.travel === 'linear' ? t : outExpo(t)));
      spine = arcSpine.set(x0, y0, radius, radius * 0.5, p.angle[i], Math.PI / 2 - 0.25 - 0.6 * t);
      width = 1 - 0.75 * t;
    }
  }
  const main = bucketOf(g, (depth * 2 + paleBit) * 1024 + r.trailTone),
    light = r.trailLight !== 0xffff ? bucketOf(g, ((depth + 1) * 2 + paleBit) * 1024 + r.trailLight) : null,
    drawing = Math.floor((age * 60) / recipe.held) + (trail.spine === 'flight' ? Math.round(t * 997) : 0),
    endpoint = movingEnd ? Math.round(dx * 16) * 31 + Math.round(dy * 16) : 0,
    mark = Math.imul(Math.imul(drawing + 1, 0x9e3779b1) ^ Math.imul(p.seed[i], 0x85ebca6b) ^ Math.round(p.born[i] * 4096) ^ endpoint, 0x27d4eb2f);
  drawTrail(batchCurves(main), light ? batchCurves(light) : null, recipe, spine, age, p.seed[i], width);
  main.sum = (main.sum + mark) | 0;
  if (light) light.sum = (light.sum + mark + 1) | 0;
}
/** A particle's sub-emitter: a burst where it is now, or along the flight it flew. */
function subEmit(s: WorldRendererState, town: Town, sys: ParticleSystem, i: number, r: Compiled, now: number, then: NonNullable<Compiled['then']>[number]): void {
  const p = sys.pool,
    foot = { x: p.followX[i], y: p.followY[i] },
    base = project(foot.x, foot.y),
    seed = (p.seed[i] * 31 + 7) >>> 0;
  if (then.inherit === 'flight') {
    if (Number.isFinite(p.depthFrom[i]) && !inSight(s, foot)) return;
    sys.burst(then.recipe as RecipeName, {
      foot, seed, flight: { x: p.x[i], y: p.y[i], vx: p.vx[i], vy: p.vy[i], arc: p.arc[i] },
      change: then.count ? { count: then.count } : undefined,
    }, s.view?.zoom ?? 1, 0, p.born[i] + then.at * p.life[i]);
    return;
  }
  if (!pose(p, i, r, now, scratch, 0, 0, 1)) return;
  sys.burst(then.recipe as RecipeName, {
    foot, dx: scratch.x - base.x, dy: scratch.y - base.y, seed, angle: -Math.PI / 2,
    ground: scratch.settled ? scratch.y : undefined, change: then.count ? { count: then.count } : undefined,
  }, s.view?.zoom ?? 1, town.climate?.().wind ?? 0, p.born[i] + then.at * p.life[i]);
}
/** How far night pales the combat look's particles, 0 by day. */
const nightPale = (town: Town) => 0.45 * (town.climate?.().night ?? 0);
const peach = combatTone.peach;

/** Ends spent particles and draws every live one. Called once a frame, after every effect has made its bursts. */
export function drawParticles(s: WorldRendererState, town: Town): void {
  const system = liveParticles(s);
  if (!system || system.town !== town) {
    const d = drawings.get(s);
    if (d && d.town !== town) {
      detach(s, d);
      drawings.delete(s);
    }
    if (!system) return;
  }
  const sys = system.town === town ? system : particlesOf(s, town),
    d = drawingOf(s, town),
    worldNow = sys.worldNow(),
    now = sys.clock.time(worldNow),
    view = viewRect(s),
    framed = s.viewWidth > 0 && s.viewHeight > 0,
    grow = 1,
    p = sys.pool,
    zoom = s.view?.zoom ?? 1,
    pale = Math.round(nightPale(town) * 32) / 32;
  const odin = town.titleShowcase ? undefined : odinOf(town);
  sys.focus = odin ? odin.position : null;
  layersUsed = 0;
  for (const g of [d.ground, d.air, ...d.rows.values()]) {
    for (const b of g.buckets.values()) b.used = false;
    for (const pool of g.pooled.values()) pool.used = 0;
  }
  d.followed.clear();
  for (let i = p.count - 1; i >= 0; i--) {
    const r = recipeOfId(p.recipe[i]);
    if (s.reducedMotion && (r.skipWithReducedMotion || p.priority[i] <= Priority.Work)) {
      sys.end(i);
      continue;
    }
    // A sub-emitter goes off once, at its share of the life (one at the end goes off as the particle ends).
    if (r.then)
      for (let k = 0; k < r.then.length; k++)
        if (!(p.fired[i] & (1 << k)) && now - p.born[i] >= r.then[k].at * p.life[i]) {
          p.fired[i] |= 1 << k;
          subEmit(s, town, sys, i, r, now, r.then[k]);
        }
    if (now - p.born[i] >= p.life[i] || p.born[i] - now > 5) {
      sys.end(i);
      continue;
    }
    let dx = 0,
      dy = 0;
    const who = p.follow[i];
    if (who >= 0 || who <= -2) {
      let at = d.followed.get(who);
      if (at === undefined) {
        // A person by its id, or a creature as minus its id less two (`followCreature`).
        const person = who >= 0 ? town.person?.(who) : undefined,
          beast = who <= -2 ? town.creature?.(-who - 2) : undefined;
        at = person ? {
          ...project(person.position.x, person.position.y), active: person.health > 0 && !person.inside && person.downedAt < 0,
        } : beast ? { ...project(beast.position.x, beast.position.y), active: beast.health > 0 } : null;
        d.followed.set(who, at);
      }
      if (r.attachment === 'body' && !at?.active) {
        sys.end(i);
        continue;
      }
      if (at) {
        const base = project(p.followX[i], p.followY[i]);
        dx = at.x - base.x;
        dy = at.y - base.y;
      }
    }
    if (!pose(p, i, r, now, scratch, dx, dy, grow)) continue;
    const shape = variantOf(shapeOfId(p.shape[i]), p.variant[i]);
    if (r.least) {
      // Seen from afar it keeps its least size on the screen.
      const shown = 2 * reachOf(shape) * scratch.reach * zoom;
      if (shown > 0 && shown < r.least) {
        const k = r.least / shown;
        scratch.a *= k;
        scratch.b *= k;
        scratch.c *= k;
        scratch.d *= k;
        scratch.reach *= k;
      }
    }
    // A trail reaches farther than its particle: its spine is culled by its point and a generous reach.
    const reach = r.trail ? 120 : scratch.reach * reachOf(shape) + 2;
    if (
      framed &&
      (scratch.x + reach < view.x || scratch.x - reach > view.x + view.w || scratch.y + reach < view.y || scratch.y - reach > view.y + view.h)
    )
      continue;
    let row = p.row[i];
    const depthFrom = p.depthFrom[i];
    if (r.attachment === 'body' || Number.isFinite(depthFrom)) {
      const endRow = p.followX[i] + p.followY[i] + dy / tileHalfHeight;
      row = Math.floor(r.attachment === 'body' ? endRow : depthFrom + (endRow - depthFrom) * scratch.t);
    }
    const g =
      r.tier === ParticleTier.Ground || scratch.settled
        ? d.ground
        : r.tier === ParticleTier.Overhead || (r.lofted && scratch.height > loft)
          ? d.air
          : rowGroup(s, d, row, p.followX[i], p.followY[i], now);
    const depth = (r.layer ?? 1) * 4,
      paleBit = r.pales ? 1 : 0;
    // Which drawing it is on: a held particle keeps one for `held` frames counted from its own birth.
    const age = now - p.born[i],
      drawing = r.still ? fadeStep(r, scratch.t) : r.held ? Math.floor((age * 60) / r.held) : Math.round(age * 600),
      mark = Math.imul((Math.imul(drawing + 1, 0x9e3779b1) ^ Math.round(p.born[i] * 4096) ^ Math.imul(p.seed[i], 0x85ebca6b)) + Math.round(dx * 16) * 31 + Math.round(dy * 16), 0x27d4eb2f);
    if (particleDrawRules.mode === 'pooled') {
      for (let layer = 0; layer < shape.layers.length; layer++) {
        const tone = layer === 0 ? scratch.tone : layer === 1 ? (scratch.toneB === 0xffff ? scratch.tone : scratch.toneB) : (r.layerToneIds[layer - 2] ?? scratch.tone),
          node = pooledNode(g, p.shape[i], shapeOfId(p.shape[i]).variants.length ? p.variant[i] % shapeOfId(p.shape[i]).variants.length : 0, layer, shape.layers[layer], tone),
          m = node.matrix;
        if (m[0] !== Math.fround(scratch.a) || m[1] !== Math.fround(scratch.c) || m[2] !== Math.fround(scratch.x) || m[3] !== Math.fround(scratch.b) || m[4] !== Math.fround(scratch.d) || m[5] !== Math.fround(scratch.y))
          node.transform([scratch.a, scratch.c, scratch.x, scratch.b, scratch.d, scratch.y, 0, 0, 1]);
        if (node.alpha !== 255) node.opacity(255);
      }
      continue;
    }
    const pixelScale = zoom * s.pixelRatio,
      scale = scratch.reach * pixelScale,
      diameter = 2 * reachOf(shape) * scale,
      detail = diameter <= smallParticleDiameter / 2 ? smallParticleDiameter / 2 : diameter <= smallParticleDiameter ? smallParticleDiameter : 0;
    const second = scratch.toneB === 0xffff ? scratch.tone : scratch.toneB;
    for (let layer = 0; layer < shape.layers.length; layer++) {
      let tone = layer === 0 ? scratch.tone : layer === 1 ? second : (r.layerToneIds[layer - 2] ?? scratch.tone);
      // A leaf turned over shows its other side; a mark at rest lies in its second tone.
      if (scratch.flip && layer < 2) tone = layer === 0 ? second : scratch.tone;
      if (scratch.settled) tone = second;
      const alpha = toneAt(tone).alpha;
      if (!alpha) continue;
      const loops = shape.layers[layer], fleck = detail && !r.trail && r.priority <= Priority.Crowd ? particleFleck(loops) : null;
      let rectangle: Curves | undefined;
      if (fleck && Math.max(Math.abs(scratch.a) * fleck.width + Math.abs(scratch.c) * fleck.height,
          Math.abs(scratch.b) * fleck.width + Math.abs(scratch.d) * fleck.height) * pixelScale <= fleckPixels) {
        // Even fully contrasting ink contributes under one colour value across the entire projected box.
        if (fleck.boxArea * Math.abs(scratch.a * scratch.d - scratch.b * scratch.c) * pixelScale * pixelScale * alpha < 1)
          continue;
        rectangle = fleck.path;
      }
      const b = bucketOf(g, ((depth + layer) * 2 + paleBit) * 1024 + tone);
      addLayer(b, rectangle ?? particleOutline(loops, detail), scratch, !!(r.still || r.held));
      b.sum = (b.sum + mark + layer + (rectangle ? 1 : detail) * 0x6f31) | 0;
    }
    if (r.trail) drawParticleTrail(g, r, p, i, now, dx, dy, depth, paleBit, scratch.t);
  }
  for (const [row, g] of d.rows) {
    if (now - g.last > rowIdle) {
      g.slot?.detach();
      d.rows.delete(row);
      continue;
    }
  }
  for (const g of [d.ground, d.air, ...d.rows.values()])
    for (const pool of g.pooled.values())
      for (let k = pool.used; k < pool.nodes.length; k++) if (pool.nodes[k].alpha) pool.nodes[k].opacity(0);
  for (const g of [d.ground, d.air, ...d.rows.values()])
    for (const b of g.buckets.values()) {
      if (!b.used) {
        if (b.shown) {
          b.shown = false;
          b.sent = -1;
          b.shape.opacity(0);
        }
        continue;
      }
      const toneIndex = b.key % 1024,
        pales = Math.floor(b.key / 1024) % 2 === 1,
        t = toneAt(toneIndex),
        k = pales ? pale : 0;
      if (b.pale !== k) {
        b.pale = k;
        b.shape.fill(t.rgb[0] + (peach[0] - t.rgb[0]) * k, t.rgb[1] + (peach[1] - t.rgb[1]) * k, t.rgb[2] + (peach[2] - t.rgb[2]) * k, t.alpha);
      }
      // Held drawings are not sent again: ThorVG prepares a shape anew only when its outline changed.
      if (b.sum !== b.sent || !b.shown) {
        b.sent = b.sum;
        showBucket(b);
      }
      if (!b.shown) {
        b.shown = true;
        b.shape.opacity(255);
      }
    }
  if (Math.floor(now) !== Math.floor(now - 1 / 60)) sys.sweepStreams();
}
/** Shapes and groups drawn now, for measurements and tests: nodes that hold a particle this frame. */
export function particleNodes(s: WorldRendererState): { shapes: number; groups: number } {
  const d = drawings.get(s);
  if (!d) return { shapes: 0, groups: 0 };
  let shapes = 0,
    groups = 0;
  for (const g of [d.ground, d.air, ...d.rows.values()]) {
    let any = false;
    for (const pool of g.pooled.values()) {
      shapes += pool.used;
      if (pool.used) any = true;
    }
    for (const b of g.buckets.values())
      if (b.shown) {
        shapes++;
        any = true;
      }
    if (any) groups++;
  }
  return { shapes, groups };
}
/** The world node of the row of ground `row`'s particles, if it has any: for tests of the world's order. */
export const particleRowNode = (s: WorldRendererState, row: number): SceneNode | undefined => drawings.get(s)?.rows.get(row)?.slot?.node;
/** The group nodes of the ground and the overhead particles. */
export const particleLayerNodes = (s: WorldRendererState): SceneNode[] => {
  const d = drawings.get(s);
  return d ? [d.ground.node, d.air.node] : [];
};
/** Where each live particle of a recipe is now (its position and the first column of its frame), for tests. */
export function particlePoses(s: WorldRendererState, town: Town, name: string): { x: number; y: number; a: number; b: number }[] {
  const sys = liveParticles(s),
    out: { x: number; y: number; a: number; b: number }[] = [];
  if (!sys) return out;
  const now = sys.clock.time(sys.worldNow()),
    p = sys.pool;
  for (let i = 0; i < p.count; i++) {
    const r = recipeOfId(p.recipe[i]);
    if (r.name !== name || !pose(p, i, r, now, scratch, 0, 0, 1)) continue;
    out.push({ x: scratch.x, y: scratch.y, a: scratch.a, b: scratch.b });
  }
  return out;
}
/** Live particles of each recipe by name, for tests and measurements. */
export function particleCensus(s: WorldRendererState): Record<string, number> {
  const sys = liveParticles(s),
    out: Record<string, number> = {};
  if (!sys) return out;
  for (let i = 0; i < sys.pool.count; i++) {
    const name = recipeOfId(sys.pool.recipe[i]).name;
    out[name] = (out[name] ?? 0) + 1;
  }
  return out;
}
/** Drops every particle and its nodes (a map reset, the editor). */
export function clearParticles(s: WorldRendererState): void {
  const d = drawings.get(s);
  if (d) detach(s, d);
  drawings.delete(s);
  liveParticles(s)?.clear();
}
export type { ParticleSystem };
