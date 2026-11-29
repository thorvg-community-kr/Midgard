/** Bake the editable Aurum anchors into the game's rest-space cubic paths. */
import { readFileSync, writeFileSync } from 'node:fs';

type Anchor = readonly [number, number, number, number, number, number, number];
type Point = readonly [number, number];
type MapPoint = (x: number, y: number) => Point;
interface Node {
  name: string;
  path?: readonly { closed: boolean; anchors: readonly Anchor[] }[];
  fill?: { color?: { swatch?: number } };
  children?: readonly Node[];
  transform?: { position?: Point; pivot?: Point; scale?: Point; rotation?: number; skewX?: number };
}

const source = process.argv[2];
if (!source) throw new Error('Usage: node studies/sprout-rig/import-art.ts path/to/tree-child.aurum');
const document = JSON.parse(readFileSync(source, 'utf8')) as {
  root: Node;
  palettes: { colors: string[] }[];
  activePalette: number;
};
const order = [
  'far-leg', 'near-leg', 'far-hand', 'far-sleeve', 'neck', 'bodice', 'hem', 'hem-facing', 'belt', 'mail',
  'near-hand', 'near-sleeve', 'shoulder-cape', 'hair', 'face', 'eye', 'cap', 'helmet',
];
const shapes = new Map<string, { path: number[]; color?: string }>();
function collect(node: Node, parent: MapPoint): void {
  let map = parent;
  if (node.transform) {
    const { position: [x, y] = [0, 0], pivot: [px, py] = [0, 0], scale: [sx, sy] = [1, 1],
      rotation = 0, skewX = 0 } = node.transform;
    const radians = Math.PI / 180, c = Math.cos(rotation * radians), s = Math.sin(rotation * radians);
    const skew = Math.tan(skewX * radians);
    map = (localX, localY) => {
      const ly = (localY - py) * sy;
      const lx = (localX - px) * sx + ly * skew;
      return parent(x + c * lx - s * ly, y + s * lx + c * ly);
    };
  }
  if (node.path) {
    const [contour] = node.path;
    if (node.path.length !== 1 || !contour.closed || contour.anchors.length < 3 || shapes.has(node.name))
      throw new Error(`Expected one closed contour for ${node.name}`);
    const swatch = node.fill?.color?.swatch;
    shapes.set(node.name, {
      path: cubic(contour.anchors, map),
      color: swatch === undefined ? undefined : document.palettes[document.activePalette].colors[swatch],
    });
  }
  for (const child of node.children ?? []) collect(child, map);
}
collect(document.root, (x, y) => [x - 105, y - 190]);

function cubic(anchors: readonly Anchor[], map: MapPoint): number[] {
  const out = [...map(anchors[0][0], anchors[0][1])];
  for (const [index, [x, y, , , dx, dy]] of anchors.entries()) {
    const [nextX, nextY, inX, inY] = anchors[(index + 1) % anchors.length];
    out.push(...map(x + dx, y + dy), ...map(nextX + inX, nextY + inY), ...map(nextX, nextY));
  }
  return out.map(value => Math.round(value * 100) / 100);
}
const lines = order.map(name => {
  const shape = shapes.get(name);
  if (!shape) throw new Error(`Missing Aurum path ${name}`);
  return `    "${name}": ${JSON.stringify(shape.path)}`;
});
const tail = shapes.get('cape-tail')?.path;
if (!tail) throw new Error('Missing Aurum path cape-tail');
// The front panel supplies the tail's two shoulder cubics and its closing anchor.
const capeSeamCubics = 2;
const capeFold = tail.slice(2 + 6 * capeSeamCubics, -2);
const portrait = Object.fromEntries(['hair', 'face', 'eye'].map(name => {
  const color = shapes.get(name)?.color;
  if (!color || !/^#[\da-f]{6}(?:ff)?$/i.test(color))
    throw new Error(`Expected an opaque Aurum swatch for ${name}`);
  return [name, [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16))];
}));
writeFileSync(
  new URL('../../packages/native-renderer/src/assets/sprout-modular.json', import.meta.url),
  `{\n  "paths": {\n${lines.join(',\n')}\n  },\n  "capeSeamCubics": ${capeSeamCubics},\n  "capeFold": ${JSON.stringify(capeFold)},\n  "portraitInk": ${JSON.stringify(portrait)}\n}\n`,
);
