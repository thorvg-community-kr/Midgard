// The cloud shadow study (`cloudRules.shape`, `?clouds=`): today's puffs and the three alternatives on the real shore,
// Cloudy at the usual zoom and on a phone's widest view, Clear and Rain stills, a time-lapse of each, and the mean shade
// each lays (against `none`).
//   node studies/clouds/capture.browser.mjs [--out dir] [--shapes puffs,a,b,c,none] [--lapse 40]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const arg = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at >= 0 ? process.argv[at + 1] : fallback; };
const out = resolve(arg('out', '/tmp/claude-1000/s/555682106192/scratchpad/clouds')),
  shapes = arg('shapes', 'none,puffs,a,b,c').split(','),
  lapse = Number(arg('lapse', 40)),
  extra = arg('query', ''),
  views = arg('views', 'desk,phone').split(','),
  suffix = arg('tag', '');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-clouds'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const errors = [], stats = {};
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const sizes = {
    desk: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
    phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  };
  for (const shape of shapes)
    for (const viewName of views) {
      const page = await (await browser.newContext(sizes[viewName])).newPage(), tag = `${shape}${suffix}-${viewName}`;
      page.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5&day=2&clouds=${shape}${extra}`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
      await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 0; });
      const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 60)); }, n);
      const click = async (id) => {
        const r = await page.evaluate((id) => goldfantasy.app.overlay?.controls.find((c) => c.enabled && c.id === id)?.bounds, id);
        if (!r) return false;
        await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
        return true;
      };
      await frames(4);
      for (let i = 0; i < 60 && !(await click('new-game')); i++) await frames(10);
      for (let i = 0; i < 160 && !(await page.evaluate(() => goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None')); i++) {
        await page.keyboard.press('Escape');
        await frames(10);
      }
      await page.evaluate(async () => {
        window.mod = {
          exp: await import('/packages/engine/src/experiments.ts'), climate: await import('/packages/engine/src/climate.ts'),
          perks: await import('/packages/engine/src/odin-perks.ts'), state: await import('/apps/web/src/native/game-app-state.ts'),
          odin: await import('/packages/engine/src/odin-identity.ts'),
        };
        window.game = () => goldfantasy.app.gameSession.game;
        mod.exp.setExperiments({ ...mod.exp.currentExperiments(), steps: false });
        window.settle = () => { const t = game().town; for (let n = 0; n < 40; ++n) { const offer = mod.perks.perkOffer(t); if (!offer?.cards?.length || !mod.perks.choosePerk(t, offer.cards[0].id)) break; } const o = mod.odin.odinOf(t); if (o) o.health = 1; };
        window.sky = (w) => game().town.weather().force(mod.climate.Weather[w], w === 'Rain' ? 0.6 : 0);
        window.zoom = (z) => { const g = game(); g.camera.zoom = z; g.zoomGoal = z; };
        // Into the light of day.
        const t = game().town;
        for (let k = 0; k < 20000 && t.climate().night > 0.002; ++k) { t.advance(1 / 60); settle(); }
      });
      const shot = async (name) => { await page.evaluate(() => settle()); await page.screenshot({ path: resolve(out, `${tag}-${name}.png`) }); };
      await page.evaluate((v) => { sky('Cloudy'); zoom(v === 'desk' ? 2.5 : mod.state.widestZoom(game())); }, viewName);
      await frames(400);
      await shot('cloudy');
      if (viewName === 'desk') {
        for (let i = 0; i < lapse; ++i) {
          await frames(60);
          await shot(`lapse-${String(i).padStart(2, '0')}`);
        }
        await page.evaluate(() => sky('Clear'));
        await frames(500);
        await shot('clear');
        for (let i = 0; i < 12; ++i) { await frames(120); await shot(`clearlapse-${String(i).padStart(2, '0')}`); }
        await page.evaluate(() => sky('Rain'));
        await frames(500);
        await shot('rain');
      }
      await page.close();
    }
} finally {
  await browser?.close();
  await server.close();
}
await writeFile(resolve(out, 'errors.txt'), errors.join('\n'));
console.log(`${errors.length} errors`, errors.slice(0, 5).join('\n'));
