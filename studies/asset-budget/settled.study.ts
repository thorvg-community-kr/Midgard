// The rise animation and the still of every building the tree children can build: kilobytes, groups, paths, vertices,
// strokes and gradients. npx vitest run --config studies/asset-budget/vitest.config.ts settled
import { writeFileSync } from 'node:fs';
import { test } from 'vitest';
import { riseAnimation } from '../../packages/native-renderer/src/building-assets';
import { settledBuilding } from '../../packages/native-renderer/src/building-settled';
import { Structure } from '../../packages/engine/src/building-catalog';
const count = (json: string) => {
  const d = JSON.parse(json);
  let groups = 0, paths = 0, verts = 0, strokes = 0, gradients = 0;
  for (const l of d.layers) for (const g of l.shapes) {
    groups++;
    for (const it of g.it) {
      if (it.ty === 'sh') { paths++; const k = it.ks.a ? it.ks.k.at(-1).s[0] : it.ks.k; verts += k.v.length; }
      if (it.ty === 'st') strokes++;
      if (it.ty === 'gf') gradients++;
    }
  }
  return { kb: Math.round(json.length / 1024), groups, paths, verts, strokes, gradients };
};
test('settled sizes', () => {
  const rows: string[] = [];
  for (const k of [Structure.Camp, Structure.Tent, Structure.Cottage, Structure.Townhouse, Structure.Manor, Structure.Keep, Structure.Castle, Structure.Palisade, Structure.Lumberyard, Structure.Quarry, Structure.Storehouse, Structure.WoodStore, Structure.StoneStore, Structure.Watchtower, Structure.Torch, Structure.Sawmill, Structure.Stoneworks, Structure.Campfire]) {
    const l = riseAnimation(k, 0, [], 0), s = settledBuilding(l.json, l.frames - 1);
    rows.push(`| ${Structure[k]} | ${JSON.stringify(count(l.json))} | ${JSON.stringify(count(s))} |`);
  }
  writeFileSync(process.env.OUT ?? 'artifacts/refactor/opus-assets/settled-buildings.md', rows.join('\n'));
});
