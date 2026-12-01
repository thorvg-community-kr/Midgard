// Geri and Freki on the four-legged hunter's rig, from Codex's approved sheet (`studies/odin-wolves/bake.py` writes
// `assets/odin-wolves.json`): Geri darker pewter with a low plume, Freki paler ash with a raised one, each with a woad
// collar and a gilt clasp. They run, bite and stand by the rig's own clips; two figures, sorted with the world.
import { distance, project } from '../../engine/src/geometry';
import { skillRules, wolvesOf, type Wolf } from '../../engine/src/odin-skills';
import type { CombatTown } from '../../engine/src/town-monsters';
import type { Town } from '../../engine/src/town';
import { duskInk, mixTone, palette, type MaterialName } from '../../content/src/midgard-palette';
import { ShapeNode, SceneNode, type Rgb } from './paint';
import { quadrupedClips, quadrupedFigure } from './quadruped-rig';
import { PoseBank } from './rig-pose-bank';
import { RigSkin } from './rig-skin';
import type { RigClip } from './rig-clip';
import { oval } from './sprite-primitives';
import { cullAround, registerDepth, standingRow } from './world-depth';
import { inSight } from './particles/particle-emitters';
import type { WorldRendererState } from './world-renderer-state';
import baked from './assets/odin-wolves.json';

interface Fill {
  ink: string;
  loops: number[][][];
}
type Piece = [bone: string, fills: Fill[]];
const sheet = baked as unknown as Record<'geri' | 'freki', Piece[]>;

/** Their size on the rig (a frost wolf is 0.72), clip frames a tile of their run, and their shadow's radii. */
export const wolfLook = { size: 0.9, pace: 13, shadow: [9.5, 3.2] as const };

/** A palette tone, or `edge`: the coat's shade a step toward dusk, the dark rim under the body. */
function tone(ink: string): Rgb {
  const [name, side] = ink.split('.') as [MaterialName, 'lit' | 'shade' | 'edge'];
  return side === 'edge' ? (mixTone(palette[name].shade, duskInk, 0.4) as Rgb) : palette[name][side];
}
function paints(fills: readonly Fill[]): ShapeNode[] {
  return fills.map(({ ink, loops }) => {
    const [r, g, b] = tone(ink), shape = new ShapeNode().fill(r, g, b, 255);
    for (const loop of loops) {
      loop.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
      shape.close();
    }
    return shape;
  });
}

const figure = quadrupedFigure(), bank = new PoseBank(figure);
interface Drawn {
  root: SceneNode;
  skin: RigSkin;
  row: number;
  last: { x: number; y: number } | null;
  stride: number;
  shown: unknown;
}
interface Pack {
  town: Town;
  rows: unknown;
  wolves: Drawn[];
}
const packs = new WeakMap<WorldRendererState, Pack>();

function build(name: 'geri' | 'freki'): Drawn {
  const skin = new RigSkin(figure.skeleton), root = new SceneNode();
  for (const [bone, fills] of sheet[name]) skin.piece(bone, ...paints(fills));
  root.add(oval([0, 0], wolfLook.shadow[0], wolfLook.shadow[1], [0, 0, 0, 110])).add(skin.node);
  return { root, skin, row: -1, last: null, stride: 0, shown: null };
}
function drop(s: WorldRendererState, pack: Pack): void {
  for (const wolf of pack.wolves) if (wolf.row >= 0) s.rows[wolf.row]?.remove(wolf.root);
}

/** The clip and frame for what a wolf is doing: running, biting (its wind-up toward the next contact and the
 * follow-through after one), or standing. */
function poseOf(wolf: Wolf, drawn: Drawn, moved: number, now: number, phase: number): [RigClip, number] {
  const { bite, run, idle } = quadrupedClips, contact = bite.markers.contact ?? bite.frames;
  if (wolf.biteAt >= 0 && now - wolf.biteAt < (bite.frames - contact) / 30) return [bite, contact + (now - wolf.biteAt) * 30];
  if (moved > 0.0005) {
    drawn.stride += moved * wolfLook.pace;
    return [run, drawn.stride];
  }
  if (wolf.foe >= 0 && wolf.ready > now && wolf.ready - now < skillRules.wolves.every)
    return [bite, Math.max(0, contact - (wolf.ready - now) * 30)];
  return [idle, (now + phase) * 30];
}

/** Each frame: Geri and Freki where they are, posed by what they do. */
export function drawOdinWolves(s: WorldRendererState, town: Town, now: number): void {
  let pack = packs.get(s);
  if (pack && (pack.town !== town || pack.rows !== s.rows)) {
    if (pack.rows === s.rows) drop(s, pack);
    pack = undefined;
  }
  const wolves = wolvesOf(town as unknown as CombatTown);
  if (!pack) {
    if (!wolves.length) return;
    packs.set(s, (pack = { town, rows: s.rows, wolves: [build('geri'), build('freki')] }));
  }
  pack.wolves.forEach((drawn, i) => {
    const wolf = wolves[i];
    if (!wolf || wolf.down >= 0 || !inSight(s, wolf.position)) {
      if (drawn.root.alpha) drawn.root.opacity(0);
      drawn.last = null;
      return;
    }
    const row = standingRow(town, wolf.position, s.rows.length);
    if (row !== drawn.row) {
      if (drawn.row >= 0) s.rows[drawn.row]?.remove(drawn.root);
      s.rows[row].add(drawn.root);
      drawn.row = row;
    }
    registerDepth(drawn.root, wolf.position, `odin-wolf:${i}`);
    cullAround(drawn.root, wolf.position);
    const moved = drawn.last ? distance(drawn.last, wolf.position) : 0;
    drawn.last = { ...wolf.position };
    const [clip, frame] = poseOf(wolf, drawn, moved, now, i * 1.7),
      matrices = bank.pose(clip, frame, s.reducedMotion && clip === quadrupedClips.idle ? 30 : 1);
    if (matrices !== drawn.shown) {
      drawn.shown = matrices;
      drawn.skin.pose(matrices);
    }
    const at = project(wolf.position.x, wolf.position.y), k = wolfLook.size;
    drawn.root.transform([wolf.facing * k, 0, at.x, 0, k, at.y, 0, 0, 1]);
    if (drawn.root.alpha !== 255) drawn.root.opacity(255);
  });
}

/** One of them standing or in a bite as a still picture (the level card), facing `facing` (-1 to the left). */
export function wolfPicture(name: 'geri' | 'freki', biting: boolean, facing = -1): SceneNode {
  const { skin } = build(name), { bite, idle } = quadrupedClips;
  skin.pose(bank.pose(biting ? bite : idle, biting ? (bite.markers.contact ?? 0) - 6 : 0));
  const holder = new SceneNode();
  holder.add(skin.node);
  holder.transform([facing, 0, 0, 0, 1, 0, 0, 0, 1]);
  return holder;
}
