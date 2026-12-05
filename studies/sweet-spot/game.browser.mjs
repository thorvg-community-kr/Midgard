// The numbers' rationing in the real game: seed 5 at day 5's dawn, the usual zoom, a few stills once the fight is on.
//   NUMBERS=a|b|c node studies/sweet-spot/game.browser.mjs [--out dir]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const outAt = process.argv.indexOf('--out'),
  out = resolve(outAt >= 0 ? process.argv[outAt + 1] : '/tmp/claude-1000/s/555682106192/scratchpad/sweet-spot'),
  scheme = process.env.NUMBERS ?? 'b';
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-sweetspot'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5&day=5&numbers=${scheme}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy?.app.gameSession?.game?.town, undefined, { timeout: 180000 });
  const state = () => page.evaluate(async () => {
    const text = await import('/packages/native-renderer/src/combat-text.ts'), t = goldfantasy.app.gameSession.game.town;
    return { raiders: t.monsters().filter((m) => m.health > 0).length, numbers: text.shownBoxes.length, time: t.time };
  });
  // Driven frames (a hidden page draws none by itself); the cards are taken as they come so the world goes on.
  await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 1000; });
  const run = (n) => page.evaluate(async (n) => {
    const g = goldfantasy.app.gameSession.game, perks = await import('/packages/engine/src/odin-perks.ts');
    for (let i = 0; i < n; ++i) {
      g.paused = false;
      if (g.perkCards?.offer?.length) g.perkCards.choose?.(0);
      goldfantasy.host.render((window.clock += 1 / 60));
    }
    return !!perks;
  }, n);
  // The Æsir's offer at the night stands over the world: put it off.
  for (let i = 0; i < 90 && (await state()).numbers < 6; ++i) {
    await page.mouse.click(720, 666);
    await run(60);
  }
  for (let i = 0; i < 6; ++i) {
    await page.screenshot({ path: resolve(out, `${scheme}-game-${i}.png`) });
    console.log(JSON.stringify(await state()));
    await run(40);
  }
} finally {
  await browser?.close();
  await server.close();
}
