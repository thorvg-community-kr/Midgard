// Capture the same fixtures with the prototype, old renderer, and live renderer.
// node studies/unit-design/rig-board.browser.mjs --before /path/to/baseline [--mode after] [--only figures]
import assert from 'node:assert/strict';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const argument = (key) => {
  const index = process.argv.indexOf(key);
  return index < 0 ? undefined : process.argv[index + 1];
};
const root = resolve(import.meta.dirname, '../..');
const baseline = argument('--before');
const modeFilter = argument('--mode'), plateFilter = argument('--only');
if ((!modeFilter || modeFilter === 'before') && !baseline) throw new Error('Supply the baseline directory with --before');
const study = 'studies/unit-design';
const out = resolve(root, 'artifacts/tree-child-modules/game-review/boards');
await mkdir(out, { recursive: true });
if (baseline && (!modeFilter || modeFilter === 'before')) {
  await mkdir(resolve(baseline, study), { recursive: true });
  for (const name of ['rig-board.html', 'rig-board.ts'])
    await copyFile(resolve(root, study, name), resolve(baseline, study, name));
}

const plates = [
  ...['large', 'usual', 'crowd'].flatMap(cut => [0, 1].map(tree => ({ plate: 'figures', cut, tree, enabled: true }))),
  ...['large', 'usual', 'crowd'].flatMap(cut => [0, 1].map(tree => ({ plate: 'gear', cut, tree, enabled: true }))),
  { plate: 'motion', cut: 'large', tree: 0, enabled: true },
  { plate: 'figures', cut: 'usual', tree: 0, enabled: false },
  { plate: 'figures', cut: 'crowd', tree: 1, enabled: false },
];
const browser = await chromium.launch({
  headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  for (const [mode, directory] of [['after', root], ['before', baseline], ['reference', root]]) {
    if (modeFilter && mode !== modeFilter) continue;
    const server = await createServer({
      root: directory, configFile: resolve(directory, 'vite.config.ts'), logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    });
    try {
      await listenLocal(server);
      const context = await browser.newContext({ viewport: { width: 1350, height: 950 }, deviceScaleFactor: 1 });
      const items = [], notes = {};
      try {
        for (const fixture of plates) {
          if (plateFilter && fixture.plate !== plateFilter) continue;
          if (mode === 'reference' && (!fixture.enabled || (fixture.plate === 'figures' && fixture.cut === 'crowd'))) continue;
          const file = `${fixture.plate}-${mode}-${fixture.cut}-${fixture.tree}${fixture.enabled ? '' : '-off'}.png`;
          const page = await context.newPage();
          const error = new Promise((_, reject) => page.once('pageerror', reject));
          const query = new URLSearchParams({ ...fixture, mode });
          await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/${study}/rig-board.html?${query}`);
          await Promise.race([page.waitForFunction(() => window.rigBoard, null, { timeout: 30000 }), error]);
          const info = await page.evaluate(() => window.rigBoard);
          await page.locator('canvas').screenshot({ path: resolve(out, file) });
          items.push({ ...fixture, ...info, file });
          if (mode === 'after' && fixture.plate === 'figures' && fixture.cut === 'large' && fixture.tree === 0)
            Object.assign(notes, await page.evaluate(() => window.checkRig()));
          await page.close();
          console.log(file);
        }
      } finally {
        await context.close();
      }
      const manifest = resolve(out, `${mode}.json`);
      if (plateFilter) {
        const prior = await readFile(manifest, 'utf8').then(JSON.parse, error => {
          if (error.code !== 'ENOENT') throw error;
          return { items: [], notes: {} };
        });
        items.push(...prior.items.filter(item => item.plate !== plateFilter));
        if (!notes.failures) Object.assign(notes, prior.notes);
      }
      await writeFile(manifest, JSON.stringify({ items, notes }, null, 2));
      if (notes.failures) assert.deepEqual(notes.failures, []);
    } finally {
      await server.close();
    }
  }
} finally {
  await browser.close();
}
