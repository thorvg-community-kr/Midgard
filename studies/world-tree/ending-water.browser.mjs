// The ending's last shot at the World Tree's shore, on Ymir's brow and on the old strand, whole and close on the water
// line of its limbs (where their shadow and foam lie on the sea, which the ending turns blue), and the wreath's piece
// nearest it. node studies/world-tree/ending-water.browser.mjs OUT
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const root = resolve(import.meta.dirname, '../..');
const out = resolve(root, process.argv[2] ?? 'artifacts/refactor/opus-tree/ending');
await mkdir(out, { recursive: true });
const server = await createServer({ root, logLevel: 'silent', optimizeDeps: { noDiscovery: true, entries: [] }, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  const port = server.httpServer.address().port;
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const map of ['brow', 'old']) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    await context.addInitScript((on) => localStorage.setItem('midgard.experiments', JSON.stringify({ arena: on, bosses: true })), map === 'brow');
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${port}/?test&renderer=gl&seed=5&epilogue=900,4210,9,60`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 120000 });
    const at = await page.evaluate(async () => {
      goldfantasy.host.stop();
      let clock = 0;
      for (let i = 0; i < 150; i++) goldfantasy.host.render((clock += 0.1));
      const { project } = await import('/packages/engine/src/geometry.ts'),
        { worldTreeFoot } = await import('/packages/engine/src/world-tree-bough.ts'),
        game = goldfantasy.app.gameSession.game,
        foot = worldTreeFoot(game.town.map()),
        base = project(foot.x, foot.y),
        cam = game.camera;
      // The screen point of the low limb's water line, about 450 px right of the foot (times the branch's size).
      const grand = (await import('/packages/native-renderer/src/world-tree.ts')).branchPlan(game.town.map()).grand ?? 1,
        p = { x: base.x + 420 * grand, y: base.y - 20 * grand };
      return { x: (p.x - cam.x) * cam.zoom + goldfantasy.host.width / 2, y: (p.y - cam.y) * cam.zoom + goldfantasy.host.height / 2 };
    });
    await page.screenshot({ path: resolve(out, `${map}-ending.png`) });
    const w = 420, h = 260, x = Math.max(0, Math.min(1440 - w, at.x - w / 2)), y = Math.max(0, Math.min(900 - h, at.y - h / 2));
    await page.screenshot({ path: resolve(out, `${map}-ending-water.png`), clip: { x, y, width: w, height: h } });
    console.log(map, JSON.stringify(at));
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
