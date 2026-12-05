// The World Tree's branch alone as an SVG, as the renderer paints it, over a plain sea and the play area's ground, for
// checking each limb, stalk and leaf close up; and a debug copy with arrows for each limb's growth and each twig's way,
// and how far each twig leaves its limb forward (the dot of their directions, > 0 forward).
// node studies/side-map/run.mjs branch-svg <1|2> <out dir> <seeds...>
import { writeFileSync } from 'node:fs';
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { playArea } from '../../packages/engine/src/play-area';
import { isWater } from '../../packages/engine/src/world-types';
import { project } from '../../packages/engine/src/geometry';
import { boughGrowth, worldTreeFoot } from '../../packages/engine/src/world-tree-bough';
import { branchPlan, branchTwigs, paintWorldTree } from '../../packages/native-renderer/src/world-tree';
import { SceneNode, ShapeNode, type PaintNode } from '../../packages/native-renderer/src/paint';

const [which, out, ...rest] = process.argv.slice(2);
setExperiments({ ...experimentDefaults(), sideMap: which === '2' });
let clips = 0;
const path = (s: ShapeNode) => s.commands.map((c) => {
  if (c[0] !== 'E') return c[0] + ' ' + c.slice(1).join(' ');
  const [, x, y, rx, ry] = c as [string, number, number, number, number];
  return `M ${x - rx} ${y} A ${rx} ${ry} 0 1 0 ${x + rx} ${y} A ${rx} ${ry} 0 1 0 ${x - rx} ${y} Z`;
}).join(' ');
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
  const body = svg(root, defs), g = plan.grand ?? 1, W = (p: { x: number; y: number }) => ({ x: base.x + p.x * g, y: base.y + p.y * g });
  const unit = (a: { x: number; y: number }, b: { x: number; y: number }) => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: (b.x - a.x) / l, y: (b.y - a.y) / l }; };
  const twigs = branchTwigs(plan), all = twigs.limbs.flat(), arrows: string[] = [];
  const arrow = (from: { x: number; y: number }, d: { x: number; y: number }, len: number, colour: string) => {
    const a = W(from), b = { x: a.x + d.x * len, y: a.y + d.y * len };
    arrows.push(`<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${colour}" stroke-width="6"/><circle cx="${b.x}" cy="${b.y}" r="9" fill="${colour}"/>`);
  };
  let least = Infinity, sideLeast = Infinity;
  for (const spray of twigs.sprays) {
    const main = spray.stalks[spray.stalks.length - 1].samples, root = main[0].at,
      limb = all.reduce((a, b) => (Math.hypot(b.at.x - root.x, b.at.y - root.y) < Math.hypot(a.at.x - root.x, a.at.y - root.y) ? b : a)),
      way = unit(root, main[main.length - 1].at), dot = way.x * limb.dir.x + way.y * limb.dir.y;
    least = Math.min(least, dot);
    arrow(root, limb.dir, 90, '#3af');
    arrow(root, way, 140, dot > 0 ? '#ff0' : '#f00');
    for (const side of spray.stalks.slice(0, -1)) {
      const r = side.samples[0].at, at = main.reduce((a, b) => (Math.hypot(b.at.x - r.x, b.at.y - r.y) < Math.hypot(a.at.x - r.x, a.at.y - r.y) ? b : a)),
        sw = unit(r, side.samples[side.samples.length - 1].at);
      sideLeast = Math.min(sideLeast, sw.x * at.dir.x + sw.y * at.dir.y);
    }
  }
  console.log(`seed ${seed}: twigs against their limbs, least dot ${least.toFixed(2)}; side stalks against their main stalk, least ${sideLeast.toFixed(2)}`);
  writeFileSync(`${out}/branch-map${which}-${seed}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${w} ${h}" width="${w / 2}" height="${h / 2}"><rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#5a2a3a"/><path d="${ground}" fill="#6f8f5a"/><defs>${defs.join('')}</defs>${body}<circle cx="${base.x}" cy="${base.y}" r="12" fill="#fff"/></svg>`);
  writeFileSync(`${out}/branch-map${which}-${seed}-debug.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${w} ${h}" width="${w / 2}" height="${h / 2}"><rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#5a2a3a"/><defs>${defs.join('')}</defs>${body}${arrows.join('')}</svg>`);
  console.log(seed, JSON.stringify(plan));
}
