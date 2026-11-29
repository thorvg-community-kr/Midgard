// The World Tree in full leaf (8 sprays): its shapes and cubics, and every outline over 40 cubics.
// npx vitest run --config studies/asset-budget/vitest.config.ts branch
import { writeFileSync } from 'node:fs';
import { test } from 'vitest';
import { SceneNode, ShapeNode, type PaintNode } from '../../packages/native-renderer/src/paint';
import { paintWorldTree } from '../../packages/native-renderer/src/world-tree';
test('branch cost', () => {
  const objects = new SceneNode();
  paintWorldTree(objects, { x: 0, y: 0 }, { leaf: true, sprays: 8 } as never, -1, 0);
  const rows: string[] = [];
  let shapes = 0, cubics = 0, lines = 0;
  const walk = (n: PaintNode, path: string) => {
    if (n instanceof ShapeNode) {
      shapes++;
      const c = n.commands.filter((x) => x[0] === 'C').length, l = n.commands.filter((x) => x[0] === 'L').length;
      cubics += c; lines += l;
      if (c > 40) rows.push(`${path} cubics ${c} alpha ${n.alpha}`);
    } else if (n instanceof SceneNode) n.children.forEach((ch, i) => walk(ch, `${path}/${i}${n.alpha ? '' : '(hidden)'}`));
  };
  walk(objects, '');
  rows.unshift(`shapes ${shapes} cubics ${cubics} lines ${lines}`);
  writeFileSync(process.env.OUT ?? 'artifacts/refactor/opus-assets/world-tree-outlines.txt', rows.join('\n'));
});
