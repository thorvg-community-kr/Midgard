// Loses and restores the WebGL context of every canvas in a running game and reports whether the world goes on.
//   node studies/freeze/context-loss.browser.mjs [--phone] [--day 4] [--no-restore]
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2), phone = args.includes('--phone'), day = args.includes('--day') ? Number(args[args.indexOf('--day') + 1]) : 4;
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-freeze'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 } : { viewport: { width: 1440, height: 900 } })).newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.stack ?? e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5&day=${day}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy?.app.current === 'Game' && goldfantasy.app.intro === 'None', undefined, { timeout: 120000 });
  const time = () => page.evaluate(() => ({ time: goldfantasy.app.gameSession.game.town.time, running: goldfantasy.host.loop.running, lost: goldfantasy.host.surfaceLost }));
  await page.waitForTimeout(3000);
  console.log('before', JSON.stringify(await time()));
  await page.evaluate(() => {
    window.lost = [...document.querySelectorAll('canvas')].map((c) => (c.getContext('webgl2') ?? c.getContext('webgl'))?.getExtension('WEBGL_lose_context')).filter(Boolean);
    for (const e of lost) e.loseContext();
  });
  await page.waitForTimeout(2000);
  console.log('lost', JSON.stringify(await time()), await page.evaluate(() => lost.length));
  if (!args.includes('--no-restore')) await page.evaluate(() => { for (const e of lost) e.restoreContext(); });
  await page.waitForTimeout(4000);
  const a = await time();
  await page.waitForTimeout(3000);
  const b = await time();
  console.log('reload offered:', await page.evaluate(() => document.querySelector('#picture-lost')?.textContent ?? 'no'));
  console.log('after', JSON.stringify(a), JSON.stringify(b), b.time > a.time ? 'WORLD GOES ON' : 'WORLD STANDS');
  await page.screenshot({ path: `/tmp/claude-1000/s/555682106192/scratchpad/freeze-shots/context-${phone ? 'phone' : 'desk'}.png` });
  console.log(errors.length ? 'LOG:\n' + [...new Set(errors)].slice(0, 12).join('\n---\n') : 'no errors');
} finally {
  await browser?.close();
  await server.close();
}
