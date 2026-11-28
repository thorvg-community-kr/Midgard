// Rewrites every building asset in the current format (named materials). An asset still holding literal
// colours is read by the game's own decoder, which names the nearest material of each face, so this can be
// run again at any time:  node studies/building-materials/migrate.mjs
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';

const root = resolve(import.meta.dirname, '../..'),
  folder = resolve(root, 'packages/content/assets/buildings');
const server = await createServer({ root, logLevel: 'error', server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
try {
  const { decodeBuildingAsset, encodeBuildingAsset } = await server.ssrLoadModule('/packages/native-renderer/src/building-asset.ts');
  const used = {};
  for (const file of (await readdir(folder)).filter((name) => name.endsWith('.json')).sort()) {
    const path = resolve(folder, file),
      before = await readFile(path, 'utf8'),
      asset = decodeBuildingAsset(before),
      after = encodeBuildingAsset(asset) + '\n';
    for (const model of asset.variants) {
      for (const b of model.blocks) for (const m of [`wall:${b.wallMaterial}`, `roof:${b.roofMaterial}`]) used[m] = (used[m] ?? 0) + 1;
      for (const p of model.patches) used[`ground:${p.material}`] = (used[`ground:${p.material}`] ?? 0) + 1;
    }
    if (after !== before) await writeFile(path, after);
    console.log(`${after !== before ? 'rewrote' : 'kept   '} ${file}`);
  }
  console.log(JSON.stringify(Object.fromEntries(Object.entries(used).sort()), null, 1));
} finally {
  await server.close();
}
