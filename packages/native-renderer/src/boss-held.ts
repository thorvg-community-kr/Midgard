// What a boss holds and throws while its patterns run (`boss-patterns.ts`), and what its patterns leave burning: the
// map's own tree a giant pulled up (its picture from the land's own painter, `tree-painter.ts`) held at its hand, raised
// behind it as it winds up and swept down as the swing lands; a rock lifted over its head and thrown in an arc with its
// shadow running on the ground under it; molten rock the same in lava and ash; the frost lord's ice shards and Surtr's
// fire seen in flight as their marks fill; burning ground licking with flame until it goes out; the frozen breathing
// rime. A held tree follows the rig's hand, and a thrown prop keeps that release point for its flight.
import { coverClimate } from './ash-lies';
import { bossAfield } from '../../engine/src/boss-raids';
import { bossProps, frozenNow, phaseTwo, type Flight, type Held } from '../../engine/src/boss-patterns';
import { Family, familyOf } from '../../engine/src/campaign-steps';
import { CombatCue } from '../../engine/src/combat-events';
import { shapeMiddle, type MarkShape } from '../../engine/src/danger-marks';
import { project, type Point } from '../../engine/src/geometry';
import type { Monster } from '../../engine/src/person';
import type { Town } from '../../engine/src/town';
import { lit, shade } from '../../content/src/midgard-palette';
import { Rect } from '../../native-ui/src/types';
import { appendSmooth, cuesOf, ease, jitter, unit } from './combat-paint';
import { DepthSlot, inFront } from './combat-depth';
import { monsterHeight, windupOf } from './monster-rank-look';
import { SceneNode, ShapeNode, type Matrix } from './paint';
import { monsterHand } from './monster-figures';
import { monsterParts } from './world-sprites';
import { burstAt, streamAt } from './particles/particle-emitters';
import { namedTone } from './particles/particle-tones';
import { screenWay } from './boss-pattern-fx';
import { updateSurtrSword } from './surtr-sword-fx';
import { treeAt, TreeBatch } from './tree-painter';
import type { WorldRendererState } from './world-renderer-state';

export const heldRules = {
  /** The tree's size in the hand against its own, and its lean: resting on the shoulder, raised behind, swept down. */
  treeScale: 1.25,
  rest: -0.35,
  raised: -1.3,
  swept: 1.75,
  /** Seconds a swing takes to sweep down after it lands and to come back to rest. */
  sweep: 0.08,
  back: 0.55,
  /** A rock's size in pixels at the boss's usual height, and how high a throw arcs over its way. */
  rock: 6,
  arc: 0.22,
  /** Flame tongues a second over burning ground, at most this many places a ground. */
  burnRate: 2.4,
  burnPlaces: 5,
  frozenRate: 14,
  /** A meteor falls from `fall` pixels up and `slant` back along the light, over its last `flight` seconds. */
  meteor: { fall: 230, slant: 120, flight: 0.6 },
  eruptionPillars: 8,
  /** Particles a second off a boss in its second phase. */
  fierce: 6,
  /** More enemies afield than this ration the showy pieces. */
  crowd: 80,
};
export interface Piece {
  slot: DepthSlot;
  key: string;
  shapes: ShapeNode[];
  /** The screen point of the picture's own foot, which the transform carries to the hand. */
  foot: Point;
  shadow?: ShapeNode;
  release?: Point;
}
interface HeldState {
  town: Town;
  next: bigint;
  pieces: Map<string, Piece>;
  /** When each boss's last swing landed, for the sweep down. */
  swungAt: Map<number, number>;
  /** Burning grounds already scorched. */
  scorched: Set<number>;
}
const states = new WeakMap<WorldRendererState, HeldState>();

/** The picture of a held or thrown thing, built once: the map's own tree at its cell, or a rock of two flat tones. */
export function picture(s: WorldRendererState, town: Town, key: string, item: Held['item'], cell: number, index: number): Piece {
  const node = new SceneNode(), map = town.map();
  let shapes: ShapeNode[], foot: Point;
  if (item === 'tree' && cell >= 0) {
    const tree = treeAt(map, cell % map.width(), Math.floor(cell / map.width()), index),
      batch = new TreeBatch(coverClimate(town), tree.shoreLife);
    batch.add(tree);
    foot = project(tree.foot.x, tree.foot.y);
    shapes = batch.finish(foot.y).filter((shape) => shape.commands.length);
  } else {
    const molten = item === 'molten', size = heldRules.rock, seed = cell + 7,
      under = boulder(new ShapeNode(), size, seed, 0, 0).fill(...(molten ? shade('ash') : shade('stone'))),
      over = boulder(new ShapeNode(), size * 0.74, seed, -size * 0.14, -size * 0.18).fill(...(molten ? lit('lava') : lit('stone')));
    shapes = [under, over];
    foot = { x: 0, y: 0 };
  }
  for (const shape of shapes) node.add(shape);
  const slot = new DepthSlot(key);
  slot.node.add(node);
  return { slot, key, shapes, foot };
}
/** A rounded boulder of a few long swells about (dx, dy), a little flatter than it is wide. */
function boulder(node: ShapeNode, r: number, seed: number, dx: number, dy: number): ShapeNode {
  const pts: number[] = [];
  for (let i = 0; i < 7; ++i) {
    const a = (i / 7) * Math.PI * 2, k = 0.85 + 0.3 * jitter(seed, i);
    pts.push(dx + Math.cos(a) * r * k, dy + Math.sin(a) * r * k * 0.82);
  }
  return appendSmooth(node, pts, [], 1);
}
/** Sets `piece` with its own foot at `hand`, turned `angle` (screen radians) and mirrored by `facing`. */
export function pose(piece: Piece, hand: Point, angle: number, facing: number, k: number): void {
  const c = Math.cos(angle) * k, sn = Math.sin(angle) * k,
    a = facing * c, b = -facing * sn, cc = sn, d = c;
  piece.slot.node.transform([a, b, hand.x - a * piece.foot.x - b * piece.foot.y, cc, d, hand.y - cc * piece.foot.x - d * piece.foot.y, 0, 0, 1]);
}
const placed = ([a, b, x, c, d, y]: Matrix, p: Point): Point => ({ x: a * p.x + b * p.y + x, y: c * p.x + d * p.y + y });
/** The boss's drawn hand and foot, facing and height. */
function figureOf(s: WorldRendererState, town: Town, boss: Monster) {
  const sprite = s.beasts.get(boss.id), m = sprite?.paint.matrix,
    body = sprite && monsterParts(sprite.paint)?.body,
    joint = body && monsterHand(body);
  const foot = m ? { x: m[2], y: m[5] } : project(boss.position.x, boss.position.y);
  const hand = body && joint && m ? placed(m, placed(body.matrix, joint)) : undefined;
  return { foot, hand, facing: m && m[0] < 0 ? -1 : 1, height: monsterHeight(town, boss, s) };
}
const handOf = (fig: { foot: Point; facing: number; height: number }): Point =>
  ({ x: fig.foot.x + fig.facing * fig.height * 0.28, y: fig.foot.y - fig.height * 0.55 });

/** One frame of what bosses hold, throw and leave burning. */
export function updateBossHeld(s: WorldRendererState, town: Town): void {
  let state = states.get(s);
  if (!state || state.town !== town) {
    if (state) for (const piece of state.pieces.values()) piece.slot.detach();
    state = { town, next: 0n, pieces: new Map(), swungAt: new Map(), scorched: new Set() };
    states.set(s, state);
  }
  const now = town.clock(), boss = bossAfield(town), props = boss ? bossProps(boss) : undefined, wanted = new Set<string>();
  // What the marks foretell, seen in flight as they fill: shards along their lines, fire falling on its marks.
  for (const e of cuesOf(town)) {
    if (e.serial < state.next) continue;
    state.next = e.serial + 1n;
    if (e.cue === CombatCue.Slam && boss && (e.text === 'boss:treeswing' || e.text === 'boss:treebreak')) state.swungAt.set(boss.id, e.at);
    if (e.cue === CombatCue.Telegraph && e.text === 'boss:roar' && boss && now - e.at < 0.3) roar(s, town, boss, Number(e.serial % 100000n), e.at);
    if (e.cue !== CombatCue.Telegraph || !e.mark || now - e.at > 0.3) continue;
    const lands = e.at + e.duration, seed = Number(e.serial % 100000n);
    if (e.text === 'boss:shards' && e.mark.kind === 'band') {
      const way = screenWay(e.mark.from, e.mark.to);
      burstAt(s, town, 'boss-shard', { foot: e.mark.from, visibleFrom: e.mark.to, lift: 14, angle: way.angle, seed, at: lands - 0.24, change: { speed: way.length } });
    } else if (e.text === 'boss:rain' && e.mark.kind === 'round') meteor(s, town, e.mark.at, e.at, lands, seed);
    else if (e.text === 'boss:eruption' && e.mark.kind === 'round') {
      // Pillars of fire burst up round him one after another while the eruption fills, then the blast.
      const n = crowded(town) ? 5 : heldRules.eruptionPillars, r = e.mark.radius * 0.85;
      for (let i = 0; i < n; ++i) {
        const a = (i / n) * Math.PI * 2 + 0.4;
        burstAt(s, town, 'fire-pillar', {
          foot: { x: e.mark.at.x + Math.cos(a) * r, y: e.mark.at.y + Math.sin(a) * r }, seed: seed + i * 17,
          at: e.at + 0.25 + (i * (e.duration - 0.6)) / n, scale: 1.2,
        });
      }
    }
  }
  if (boss && props) {
    const fig = figureOf(s, town, boss), scale = Math.max(0.6, Math.min(1.4, fig.height / 110));
    if (props.held) holdItem(s, town, state, boss, props.held, fig, scale, now, wanted);
    for (const [i, flight] of props.flights.entries()) fly(s, town, state, boss, flight, i, fig, scale, now, wanted);
    for (const ground of props.burning) burnGround(s, town, state, ground.shape, ground.from, ground.until, now);
  }
  if (boss && phaseTwo(boss)) fiercer(s, town, boss, figureOf(s, town, boss).height);
  updateSurtrSword(s, town, boss);
  for (const [key, piece] of state.pieces) {
    if (wanted.has(key)) continue;
    piece.slot.detach();
    if (piece.shadow) s.combatGround.remove(piece.shadow);
    state.pieces.delete(key);
  }
  for (const p of town.folk) {
    if (p.health <= 0 || !frozenNow(town as never, p)) continue;
    streamAt(s, town, `frozen-${p.id}`, 'chill-fleck', heldRules.frozenRate, { foot: p.position, lift: 6, seed: p.id * 37 + 5, follow: p.id });
  }
}
function pieceFor(s: WorldRendererState, town: Town, state: HeldState, key: string, item: Held['item'], cell: number, index: number): Piece {
  let piece = state.pieces.get(key);
  if (!piece) state.pieces.set(key, (piece = picture(s, town, key, item, cell, index)));
  return piece;
}
function holdItem(s: WorldRendererState, town: Town, state: HeldState, boss: Monster, held: Held, fig: ReturnType<typeof figureOf>, scale: number, now: number, wanted: Set<string>): void {
  const key = `held-${boss.id}-${held.since}`, piece = pieceFor(s, town, state, key, held.item, held.cell, held.index);
  wanted.add(key);
  const rise = Math.min(1, Math.max(0, now - held.since) / 0.9);
  if (held.item === 'tree') {
    const wind = windupOf(town, boss), swung = state.swungAt.get(boss.id) ?? -Infinity, since = now - swung,
      { rest, raised, swept, sweep, back } = heldRules;
    // Coming up out of the ground, then raised behind as a swing winds up and swept down as it lands.
    let angle = rest;
    if (wind !== null && now - held.since > 0.9) angle = rest + (raised - rest) * ease.smooth(wind);
    else if (since < sweep) angle = raised + (swept - raised) * ease.out(since / sweep);
    else if (since < sweep + back) angle = swept + (rest - swept) * ease.smooth((since - sweep) / back);
    const grip = fig.hand ?? handOf(fig), u = ease.out(rise),
      hand = { x: fig.foot.x + (grip.x - fig.foot.x) * u, y: fig.foot.y + (grip.y - fig.foot.y) * u };
    pose(piece, hand, angle, fig.facing, heldRules.treeScale * scale * (0.7 + 0.3 * ease.out(rise)));
  } else {
    // A rock comes up from the ground at the boss's feet to over its head.
    const ground = { x: fig.foot.x + fig.facing * fig.height * 0.35, y: fig.foot.y },
      over = { x: fig.foot.x + fig.facing * fig.height * 0.1, y: fig.foot.y - fig.height * 1.08 },
      u = ease.smooth(rise);
    pose(piece, { x: ground.x + (over.x - ground.x) * u, y: ground.y + (over.y - ground.y) * u }, 0, fig.facing, scale * 1.5);
    if (held.item === 'molten') streamAt(s, town, `${key}-ember`, 'slam-ember', 3, { foot: boss.position, lift: fig.foot.y - (ground.y + (over.y - ground.y) * u), seed: boss.id * 13 });
  }
  piece.slot.place(s, inFront(boss.position, 0.06), new Rect(fig.foot.x - 120, fig.foot.y - 200, 240, 220));
}
function fly(s: WorldRendererState, town: Town, state: HeldState, boss: Monster, flight: Flight, i: number, fig: ReturnType<typeof figureOf>, scale: number, now: number, wanted: Set<string>): void {
  const key = `flight-${boss.id}-${flight.start}-${i}`, piece = pieceFor(s, town, state, key, flight.item, flight.cell, flight.index);
  wanted.add(key);
  const u = unit((now - flight.start) / Math.max(1e-6, flight.lands - flight.start)),
    from = (piece.release ??= flight.item === 'tree' ? fig.hand ?? handOf(fig)
      : { x: fig.foot.x + fig.facing * fig.height * 0.1, y: fig.foot.y - fig.height * 1.08 }),
    to = project(flight.to.x, flight.to.y),
    ground = { x: flight.from.x + (flight.to.x - flight.from.x) * u, y: flight.from.y + (flight.to.y - flight.from.y) * u },
    gp = project(ground.x, ground.y),
    arc = Math.hypot(to.x - from.x, to.y - from.y) * heldRules.arc * 4 * u * (1 - u),
    at = { x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u - arc };
  if (flight.item === 'tree') pose(piece, at, heldRules.raised + (heldRules.swept + 1.2 - heldRules.raised) * u, fig.facing, heldRules.treeScale * scale);
  else pose(piece, at, u * 5, fig.facing, scale * 1.5);
  // Its shadow runs on the ground under it, smaller the higher it is.
  if (!piece.shadow) {
    piece.shadow = new ShapeNode().fill(...shade('void'), 90);
    s.combatGround.add(piece.shadow);
  }
  const k = 1 / (1 + arc / 60), r = (flight.item === 'tree' ? 22 : 10) * scale * k;
  piece.shadow.reset().appendCircle(gp.x, gp.y, r, r * 0.45);
  if (flight.item === 'molten') streamAt(s, town, `${key}-ember`, 'slam-ember', 10, { foot: ground, lift: gp.y - at.y, seed: boss.id * 17 + i });
  piece.slot.place(s, inFront(ground, 0.1), new Rect(Math.min(at.x, gp.x) - 120, at.y - 160, 240, gp.y - at.y + 200));
}
/** A meteor of the fire rain: its shadow grows on the mark from the moment it is laid, and the burning rock falls in
 * at a slant from high up with its flame tail, to land as the mark strikes. */
function meteor(s: WorldRendererState, town: Town, at: Point, laid: number, lands: number, seed: number): void {
  const { fall, slant, flight } = heldRules.meteor;
  burstAt(s, town, 'boss-meteor-shadow', { foot: at, seed, at: laid, change: { life: lands - laid } });
  burstAt(s, town, 'boss-meteor', {
    foot: at, visibleFrom: at, dx: -slant, dy: -fall, angle: Math.atan2(fall, slant), seed: seed + 1, at: lands - flight,
    arc: 0, change: { speed: Math.hypot(fall, slant), life: flight },
  });
}
/** The roar into the second phase: its family's breath bursts off it all round, the fire's with pillars and molten
 * rock, the frost's with rime thrown over the ground, Ymir's thought's with the ground's dust. */
function roar(s: WorldRendererState, town: Town, boss: Monster, seed: number, at: number): void {
  const family = familyOf(town, boss), tall = figureOf(s, town, boss).height,
    cloud = family === Family.Fire ? ['fire@225', 'lava@235'] : family === Family.Frost ? ['rimeCrest@230', 'bannerBlue@240'] : ['void@210', 'rime@225'];
  for (let k = 0; k < 2; ++k)
    burstAt(s, town, 'boss-breath', {
      foot: boss.position, lift: tall * (0.5 + 0.25 * k), angle: k ? 0 : Math.PI, seed: seed + k, at: at + 0.1,
      tones: [namedTone(cloud[0])], toneB: namedTone(cloud[1]), change: { spread: Math.PI * 0.6, speed: [60, 120] },
    });
  if (family === Family.Fire) {
    burstAt(s, town, 'fire-pillar', { foot: boss.position, seed: seed + 3, at: at + 0.15, scale: 1.6 });
    burstAt(s, town, 'molten-chunk', { foot: boss.position, seed: seed + 4, at: at + 0.15 });
  } else
    burstAt(s, town, 'boss-breath-fleck', {
      foot: boss.position, seed: seed + 3, at: at + 0.15, change: { spread: Math.PI, speed: [40, 120], count: 12 },
      tones: [namedTone(family === Family.Frost ? 'rimeCrest' : 'bone')], toneB: namedTone(family === Family.Frost ? 'bannerBlue.shade' : 'bone.shade'),
    });
}
/** In its second phase a boss's look is a step fiercer: flames lick up off the fire's, rime clings and spreads about
 * the frost's and Ymir's thought's. Particles only, off its own figure. */
function fiercer(s: WorldRendererState, town: Town, boss: Monster, tall: number): void {
  const family = familyOf(town, boss), rate = heldRules.fierce * (crowded(town) ? 0.5 : 1);
  if (family === Family.Fire) {
    streamAt(s, town, `fierce-${boss.id}`, 'slam-tongue', rate, { foot: boss.position, seed: boss.id * 41, change: { count: 1, scatter: [14, 5] } });
    streamAt(s, town, `fierce-${boss.id}-ember`, 'slam-ember', rate, { foot: boss.position, lift: tall * 0.7, seed: boss.id * 43 });
  } else {
    streamAt(s, town, `fierce-${boss.id}`, 'chill-fleck', rate * 2, { foot: boss.position, lift: tall * 0.5, seed: boss.id * 41 });
    streamAt(s, town, `fierce-${boss.id}-ground`, 'boss-breath-fleck', rate * 0.4, { foot: boss.position, seed: boss.id * 47, change: { spread: Math.PI, count: 2, speed: [20, 60] } });
  }
}
/** A crowd on the field: the showy pieces of a pattern are rationed. */
export const crowded = (town: Town): boolean => town.monsters().length > heldRules.crowd;
/** Burning ground: a scorch laid once, and flame tongues licking up across it until it goes out. */
function burnGround(s: WorldRendererState, town: Town, state: HeldState, shape: MarkShape, from: number, until: number, now: number): void {
  const places = spots(shape, heldRules.burnPlaces), key = Math.round(from * 1000);
  if (!state.scorched.has(key)) {
    state.scorched.add(key);
    for (const [i, p] of places.entries())
      burstAt(s, town, 'slam-scar', { foot: p, seed: key + i, at: from, change: { life: until - from, size: 18 }, tones: [namedTone('ash.shade')], toneB: namedTone('ash') });
  }
  if (now >= until) return;
  for (const [i, p] of places.entries()) streamAt(s, town, `burn-ground-${key}-${i}`, 'slam-tongue', heldRules.burnRate, { foot: p, seed: key * 7 + i });
}
/** A few places spread over a shape. */
function spots(shape: MarkShape, count: number): Point[] {
  const middle = shapeMiddle(shape);
  if (shape.kind === 'round')
    return Array.from({ length: count }, (_, i) => i === 0 ? middle : {
      x: shape.at.x + Math.cos((i / (count - 1)) * Math.PI * 2) * shape.radius * 0.6,
      y: shape.at.y + Math.sin((i / (count - 1)) * Math.PI * 2) * shape.radius * 0.6,
    });
  if (shape.kind === 'sector')
    return Array.from({ length: count }, (_, i) => {
      const a = shape.facing + shape.half * 0.8 * ((i % 3) - 1), r = shape.inner + (shape.radius - shape.inner) * (0.3 + 0.6 * (i / Math.max(1, count - 1)));
      return { x: shape.at.x + Math.cos(a) * r, y: shape.at.y + Math.sin(a) * r };
    });
  return Array.from({ length: count }, (_, i) => {
    const u = (i + 0.5) / count;
    return { x: shape.from.x + (shape.to.x - shape.from.x) * u, y: shape.from.y + (shape.to.y - shape.from.y) * u };
  });
}
