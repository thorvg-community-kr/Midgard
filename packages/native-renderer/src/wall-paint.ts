// A wall is a low palisade (the `walls` experiment): each tile is a post (its building asset), and between two standing
// tiles side by side a run of pointed stakes on a beam joins them as one form. Flat two tones of the timber; a tile
// torn at stands lower and darker with stakes broken off. Each run stands at its own depth, as a pen's rails do.
import { palette } from '../../content/src/midgard-palette';
import { Structure } from '../../engine/src/building-catalog';
import { point, project, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import type { Building } from '../../engine/src/town-models';
import { Rect } from '../../native-ui/src/types';
import { SceneNode, ShapeNode } from './paint';
import { appendPolygon } from './vector-paint';
import { registerDepth } from './world-depth';

export const wallLook = {
  /** World pixels from the ground to a stake's point: about a tree child's height. */
  height: 15,
  /** Stakes a tile's run holds. */
  stakes: 6,
};
/** 0 whole, 1 torn at, 2 nearly down. */
const harm = (b: Building): number => (b.health > 0.66 ? 0 : b.health > 0.33 ? 1 : 2);
interface Run { paint: SceneNode; row: number }
const runs = new Map<string, Run>();

function stakesBetween(a: Point, b: Point, across: boolean, level: number, seed: number): SceneNode {
  const from = project(a.x, a.y), to = project(b.x, b.y), n = wallLook.stakes;
  const lit = level >= 2 ? palette.wood.shade : palette.wood.lit, shade = palette.beam.shade;
  // Light comes from the screen's left: a run that faces it is lit, the other in its shade.
  const face = new ShapeNode().fill(...(across ? palette.wood.shade : lit)), back = new ShapeNode().fill(...shade),
    beam = new ShapeNode().fill(...palette.beam.lit);
  const dx = (to.x - from.x) / n, dy = (to.y - from.y) / n, half = Math.abs(dx) * 0.42 + 0.9;
  for (let i = 0; i < n; ++i) {
    const foot = point(from.x + dx * (i + 0.5), from.y + dy * (i + 0.5));
    const broken = level > 0 && hash01(seed, i, 0x3a11) < (level === 1 ? 0.3 : 0.6);
    const h = wallLook.height * (broken ? 0.45 + 0.2 * hash01(seed, i, 0x51) : 0.9 + 0.1 * hash01(seed, i, 0x77));
    const tip = broken ? 0 : 2.6;
    appendPolygon(back, [point(foot.x - half, foot.y), point(foot.x - half, foot.y - h), point(foot.x, foot.y - h - tip),
      point(foot.x + half, foot.y - h), point(foot.x + half, foot.y), point(foot.x, foot.y + 0.8)]);
    appendPolygon(face, [point(foot.x - half, foot.y), point(foot.x - half, foot.y - h), point(foot.x, foot.y - h - tip), point(foot.x, foot.y + 0.8)]);
  }
  for (const y of [0.35, 0.72]) {
    const lift = wallLook.height * y;
    appendPolygon(beam, [point(from.x, from.y - lift), point(to.x, to.y - lift), point(to.x, to.y - lift + 1.6), point(from.x, from.y - lift + 1.6)]);
  }
  return new SceneNode().add(back).add(face).add(beam);
}
/** Adds the runs between standing wall tiles to the rows of buildings, made again only where a tile changed. */
export function paintWallRuns(rows: SceneNode[], buildings: readonly Building[]): void {
  const standing = new Map<string, Building>();
  for (const b of buildings)
    if (b.kind === Structure.Wall && b.built() && b.health > 0) standing.set(`${Math.floor(b.center.x)},${Math.floor(b.center.y)}`, b);
  for (const [key, b] of standing) {
    const [x, y] = key.split(',').map(Number);
    for (const [dx, dy] of [[1, 0], [0, 1]] as const) {
      const other = standing.get(`${x + dx},${y + dy}`);
      if (!other) continue;
      const level = Math.max(harm(b), harm(other)), id = `${x},${y},${dx},${level}`;
      let run = runs.get(id);
      if (!run) {
        const a = point(x + 0.5, y + 0.5), c = point(x + dx + 0.5, y + dy + 0.5), foot = point(x + 0.5 + dx / 2, y + 0.5 + dy / 2),
          pa = project(a.x, a.y), pc = project(c.x, c.y), paint = stakesBetween(a, c, dy === 1, level, x * 7919 + y * 104729 + dx);
        registerDepth(paint, foot, `wall:${id}`,
          new Rect(Math.min(pa.x, pc.x) - 4, Math.min(pa.y, pc.y) - wallLook.height - 5, Math.abs(pa.x - pc.x) + 8, Math.abs(pa.y - pc.y) + wallLook.height + 8));
        runs.set(id, (run = { paint, row: Math.floor(foot.x) + Math.floor(foot.y) }));
      }
      rows[Math.max(0, Math.min(rows.length - 1, run.row))].add(run.paint);
    }
  }
}
