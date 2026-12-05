// The World Tree's branch alone as an SVG, as the renderer paints it, over a plain sea and the play area's ground, for
// checking each limb, stalk and leaf close up. node studies/side-map/run.mjs branch-svg <1|2> <out dir> <seeds...>
import { writeFileSync } from 'node:fs';
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { playArea } from '../../packages/engine/src/play-area';
import { isWater } from '../../packages/engine/src/world-types';
import { project } from '../../packages/engine/src/geometry';
import { boughGrowth, worldTreeFoot } from '../../packages/engine/src/world-tree-bough';
import { branchPlan, paintWorldTree } from '../../packages/native-renderer/src/world-tree';
import { SceneNode, ShapeNode, type PaintNode } from '../../packages/native-renderer/src/paint';

const [which, out, ...rest] = process.argv.slice(2);
setExperiments({ ...experimentDefaults(), sideMap: which === '2' });
let clips = 0;
const path = (s: ShapeNode) => s.commands.map((c) => c[0] + ' ' + c.slice(1).join(' ')).join(' ');
function svg(node: PaintNode, defs: string[]): string {
  const m = node.matrix, t = m.every((v, i) => v === (i % 4 === 0 ? 1 : 0)) ? '' : ` transform="matrix(${m[0]},${m[3]},${m[1]},${m[4]},${m[2]},${m[5]})"`;
  let clip = '';
  if (node.clipper) {
    const id = `c${clips++}`;
    defs.push(`<clipPath id="${id}">${svg(node.clipper, defs)}</clipPath>`);
    clip = ` clip-path="url(#${id})"`;
  }
  const a = node.alpha / 255;
  if (node instanceof SceneNode) return `<g${t}${clip} opacity="${a}">${node.children.map((c) => svg(c, defs)).join('')}</g>`;
  if (node instanceof ShapeNode && node.color) {
    const [r, g, b] = node.color;
    return `<path${t}${clip} d="${path(node)}" fill="rgb(${r},${g},${b})" opacity="${a}"/>`;
  }
  return '';
}
for (const seed of rest.map(Number)) {
  const map = newOdinTown(seed).world, foot = worldTreeFoot(map)!, base = project(foot.x, foot.y), plan = branchPlan(map),
    root = new SceneNode(), tree = paintWorldTree(root, base, boughGrowth(), -1, 0, plan), area = playArea(map), defs: string[] = [];
  tree.veil.opacity(0);
  const x0 = base.x - 1700, y0 = base.y - 2000, w = 2300, h = 2300;
  let ground = '';
  for (let cell = 0; cell < area.inside.length; ++cell) {
    const x = cell % area.width, y = Math.floor(cell / area.width);
    if (!area.inside[cell] || isWater(map.at(x, y).terrain)) continue;
    const p = project(x, y);
    ground += `M${p.x} ${p.y}l32 16l-32 16l-32 -16z`;
  }
  const body = svg(root, defs);
  writeFileSync(`${out}/branch-map${which}-${seed}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${w} ${h}" width="${w / 2}" height="${h / 2}"><rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#5a2a3a"/><path d="${ground}" fill="#6f8f5a"/><defs>${defs.join('')}</defs>${body}<circle cx="${base.x}" cy="${base.y}" r="12" fill="#fff"/></svg>`);
  console.log(seed, JSON.stringify(plan));
}
