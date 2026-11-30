// Round 2 in the real app: the title with the best run kept in this browser, the tally with the best under it, an
// elite group's champion walking at Odin, and the sheet that ends a run that beat the best. Desktop 1440x900 and phone
// 390x844, English and Korean, seed 5.
//   node studies/fun/round2.browser.mjs [--out dir]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  out = resolve(args.indexOf('--out') >= 0 ? args[args.indexOf('--out') + 1] : 'artifacts/refactor/opus-fun/round-2/shots');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const device of ['desk', 'phone'])
    for (const language of ['en', 'kr']) {
      const touch = device === 'phone',
        viewport = touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
        context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 });
      await context.addInitScript((kr) => {
        localStorage.setItem('midgard.best', JSON.stringify({ held: 1500, felled: 9120 }));
        if (kr) localStorage.setItem('midgard.locale', 'KR');
      }, language === 'kr');
      const page = await context.newPage(), errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
      await page.evaluate(() => {
        goldfantasy.host.stop();
        window.shotClock = Math.max(0, goldfantasy.app.lastFrame || 0);
      });
      const frames = (n, step = 1 / 30) =>
        page.evaluate(({ n, step }) => {
          const { host, app } = goldfantasy;
          for (let i = 0; i < n; i++) {
            const seconds = (window.shotClock += step);
            if (i >= n - 2) host.render(seconds);
            else app.render(host.width, host.height, seconds);
          }
        }, { n, step });
      const shot = (name) => page.screenshot({ path: resolve(out, `${device}-${language}-${name}.png`) });
      const click = async (id) => {
        const r = await page.evaluate((id) => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === id)?.bounds, id);
        if (!r) return false;
        if (touch) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
        else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
        await frames(2);
        return true;
      };
      await frames(20);
      await shot('1-title');
      for (let i = 0; i < 60 && !(await click('new-game')); i++) await frames(10);
      for (let i = 0; i < 120 && !(await page.evaluate(() => !!goldfantasy.app.gameSession?.game?.town)); i++) {
        await page.keyboard.press('Escape');
        await frames(10);
      }
      await frames(20);
      if (!touch) await page.mouse.move(viewport.width - 40, viewport.height - 40);
      // The elite group of minute ten, set down a few steps from Odin so its walk at him is in view.
      await page.evaluate(async () => {
        const elite = await import('/packages/engine/src/elite-groups.ts'),
          state = await import('/packages/engine/src/town-state.ts'),
          perks = await import('/packages/engine/src/odin-perks.ts'),
          g = goldfantasy.app.gameSession.game, t = g.town, odin = t.folk[0];
        window.takeChoices = () => { for (let i = 0; i < 40 && perks.pendingPerks(t); ++i) if (!perks.takeOffered(t, 0)) break; };
        t.time = state.TownState.startingTime + 10 * 60;
        elite.sendElite(t, 0);
        const group = t.beasts.filter((m) => m.raider);
        group.forEach((m, i) => {
          m.position = t.grid.nearestWalkable({ x: odin.position.x + 4.5 + (i % 2) * 0.9, y: odin.position.y - 1 + Math.floor(i / 2) * 0.9 });
          m.path = [];
        });
      });
      for (let i = 0; i < 6; ++i) {
        await page.evaluate(() => { takeChoices(); goldfantasy.app.gameSession.game.town.advance(0.1); });
        await frames(4);
      }
      await shot('2-champion');
      // The end of a run that held longer than the best: the sheet says so.
      await page.evaluate(async () => {
        const state = await import('/packages/engine/src/town-state.ts'), t = goldfantasy.app.gameSession.game.town;
        t.time = state.TownState.startingTime + 26 * 60 + 12;
      });
      await frames(3);
      await shot('3-tally-new-best');
      await page.evaluate(() => {
        const t = goldfantasy.app.gameSession.game.town, o = t.folk[0];
        o.health = 0;
        t.strikeDown(o, 'Killed by monsters');
      });
      await frames(3);
      await page.waitForTimeout(2400);
      await frames(6);
      await shot('4-end');
      if (errors.length) console.log(device, language, 'page errors', errors.slice(0, 4));
      await context.close();
    }
} finally {
  await browser?.close();
  await server.close();
}
