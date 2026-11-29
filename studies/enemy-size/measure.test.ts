// Measures every monster kind and rank as drawn (posed standing, scaled by rank), beside a tree child and Odin.
// Run: npx vitest run --config studies/enemy-size/vitest.config.ts
import { it } from 'vitest';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { DungeonKind } from '../../packages/engine/src/world-types';
import { monsterBody, poseMonster } from '../../packages/native-renderer/src/monster-figures';
import { rankScale } from '../../packages/native-renderer/src/monster-rank-look';
import { SceneNode, ShapeNode, type Matrix, type PaintNode } from '../../packages/native-renderer/src/paint';
import { sproutHeight } from '../../packages/native-renderer/src/sprout-figure';
import { odinHeight } from '../../packages/native-renderer/src/odin-figure';
import { kindSize } from '../../packages/engine/src/monster-size';

const mul = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[1] * b[3], a[0] * b[1] + a[1] * b[4], a[0] * b[2] + a[1] * b[5] + a[2],
  a[3] * b[0] + a[4] * b[3], a[3] * b[1] + a[4] * b[4], a[3] * b[2] + a[4] * b[5] + a[5], 0, 0, 1];
function bounds(node: PaintNode, m: Matrix, box: number[]): void {
  if (!node.alpha && node.alpha !== undefined) return;
  const t = mul(m, node.matrix);
  const at = (x: number, y: number) => {
    const X = t[0] * x + t[1] * y + t[2], Y = t[3] * x + t[4] * y + t[5];
    box[0] = Math.min(box[0], X); box[1] = Math.min(box[1], Y); box[2] = Math.max(box[2], X); box[3] = Math.max(box[3], Y);
  };
  if (node instanceof SceneNode) for (const c of node.children) bounds(c, t, box);
  else if (node instanceof ShapeNode) {
    for (const c of node.commands) {
      if (c[0] === 'M' || c[0] === 'L') at(c[1] as number, c[2] as number);
      else if (c[0] === 'C') { at(c[1] as number, c[2] as number); at(c[3] as number, c[4] as number); at(c[5] as number, c[6] as number); }
      else if (c[0] === 'R') { at(c[1] as number, c[2] as number); at((c[1] as number) + (c[3] as number), (c[2] as number) + (c[4] as number)); }
      else if (c[0] === 'E') { at((c[1] as number) - (c[3] as number), (c[2] as number) - (c[4] as number)); at((c[1] as number) + (c[3] as number), (c[2] as number) + (c[4] as number)); }
    }
    if (node.rings) for (let i = 0; i < node.rings.used; i += 2) at(node.rings.points[i], node.rings.points[i + 1]);
  }
}
const lairs: [string, DungeonKind][] = [['Cave (hound)', DungeonKind.Cave], ['Crypt (dead)', DungeonKind.Crypt], ['Ruin (creeper)', DungeonKind.Ruin], ['Portal (flitter)', DungeonKind.Portal], ['GiantHall (jotunn)', DungeonKind.GiantHall]];
const ranks: [string, MonsterRank][] = [['grunt', MonsterRank.Grunt], ['brute', MonsterRank.Brute], ['stalker', MonsterRank.Stalker], ['swarmer', MonsterRank.Swarmer], ['spitter', MonsterRank.Spitter], ['guardian', MonsterRank.Guardian]];
it('measures', () => {
  const rows = [`tree child height ${sproutHeight}, Odin height ${odinHeight}`];
  for (const [ln, lair] of lairs) for (const [rn, rank] of ranks) {
    const body = new SceneNode();
    monsterBody(body, lair, 3, rank);
    poseMonster(body, { walking: false, moved: 0, blow: -1, clock: 0 });
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    bounds(body, [1, 0, 0, 0, 1, 0, 0, 0, 1], box);
    for (const treeBorn of [false, true]) {
    const k = kindSize(treeBorn, lair, rank), [sx, sy] = rankScale(rank, lair === DungeonKind.GiantHall);
    const h = -box[1] * sy * k, w = (box[2] - box[0]) * sx * k;
    rows.push((treeBorn ? 'tree-born ' : 'residents ') + `${ln.padEnd(20)} ${rn.padEnd(9)} height ${h.toFixed(1).padStart(5)} (${(h / sproutHeight).toFixed(2)} tc, ${(h / odinHeight).toFixed(2)} odin)  length ${w.toFixed(1).padStart(5)} (${(w / sproutHeight).toFixed(2)} tc-heights)`);
    }
  }
  console.log(rows.join('\n'));
});
