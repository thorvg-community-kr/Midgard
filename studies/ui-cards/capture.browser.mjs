/**
 * The HUD as cards: whole screens at 1920x1080, 1440x900 and a phone held upright (390x844), English and Korean, in
 * the night before day 4 (the menu, a notice, a hint, the build window), in its battle, and on day 5 with its boss.
 * `node studies/ui-cards/capture.browser.mjs <out-dir>` writes PNGs and shots.json there.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';
import { chromium } from '@playwright/test';

const root = resolve(import.meta.dirname, '../..');
const output = resolve(process.argv[2] ?? resolve(root, 'artifacts/refactor/ui-cards'));
const only = process.argv[3];
await mkdir(output, { recursive: true });
const rows = [];
let server, browser;

async function stage(page, locale, day, touch) {
  await page.evaluate(
    async ([locale, day, touch]) => {
      (await import('/packages/localization/src/index.ts')).storeLocale(locale);
      (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
      const [{ startNativeGame }, { Camera, project }, { odinOf }] = await Promise.all([
        import('/apps/web/src/native/bootstrap.ts'),
        import('/packages/engine/src/geometry.ts'),
        import('/packages/engine/src/odin-identity.ts'),
      ]);
      const runtime = await startNativeGame(document.querySelector('#world'), { titleScreen: false, world: 'Random', seed: 5, startDay: day }, 'gl', undefined, false);
      const game = runtime.app.game,
        town = game.town,
        odin = odinOf(town);
      game.touchMode = touch;
      game.paused = true;
      const at = project(odin.position.x, odin.position.y);
      game.setView(new Camera(at.x, at.y - 32, touch ? 2.2 : 1.8));
      window.probe = { runtime, game, town, odin, frame: 0 };
      runtime.app.services.frameTime = () => window.probe.frame / 60;
    },
    [locale, day, touch],
  );
}
const frames = (page, count = 2) =>
  page.evaluate((count) => {
    for (let i = 0; i < count; i++) {
      window.probe.runtime.app.dirty = true;
      const { app, host } = window.probe.runtime,
        seconds = ++window.probe.frame / 60;
      if (i >= count - 2) host.render(seconds);
      else app.render(host.width, host.height, seconds);
    }
  }, count);
/** Advance the world until `until` holds (or `most` seconds), rendering now and then so the HUD keeps step. */
const advance = (page, until, most) =>
  page.evaluate(
    async ([until, most]) => {
      const { roundOutlook } = await import('/packages/engine/src/raid-rounds.ts');
      const { bossAfield } = await import('/packages/engine/src/boss-raids.ts');
      const { aesirDue, deferAesir } = await import('/packages/engine/src/aesir.ts');
      const { pendingPerks, takeOffered } = await import('/packages/engine/src/odin-perks.ts');
      const { town, odin } = window.probe;
      const test = new Function('round', 'boss', 'odin', `return ${until};`);
      for (let s = 0; s < most * 60; ++s) {
        odin.health = 1;
        town.advance(1 / 60);
        // No choice stands in the way of the HUD: a level's cards are taken, the Æsir put off.
        for (let i = 0; i < 9 && pendingPerks(town) > 0; ++i) takeOffered(town, 0);
        if (aesirDue(town)) deferAesir(town);
        if (s % 60 === 0 && test(roundOutlook(town), bossAfield(town), odin)) break;
      }
      window.probe.frame += 1;
    },
    [until, most],
  );
const notice = (page, text) =>
  page.evaluate(async (text) => {
    const { showNotice } = await import('/apps/web/src/native/notice-toast.ts');
    const g = window.probe.game;
    g.noticeFeed = [];
    showNotice(g, text, g.context.time());
  }, text);
const allHintsTold = (page) => page.evaluate(() => window.probe.town.told.push('hint:give-life', 'hint:formation', 'hint:switch-kind'));

try {
  server = await createServer({
    root,
    base: '/',
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [
      {
        name: 'ui-cards-probe',
        configureServer(vite) {
          vite.middlewares.use('/ui-cards-probe', (_req, res) => {
            res.setHeader('Content-Type', 'text/html');
            res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/apps/web/src/native/native.css"><canvas id="world"></canvas>');
          });
        },
      },
    ],
  });
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const url = `http://127.0.0.1:${server.httpServer.address().port}/ui-cards-probe`;
  const viewports = [
    [1920, 1080, false],
    [1440, 900, false],
    [390, 844, true],
  ];
  for (const [width, height, touch] of viewports)
    for (const locale of ['EN', 'KR'])
      for (const day of [4, 5]) {
        const tag = `${width}x${height}-${locale.toLowerCase()}-d${day}`;
        if (only && !tag.includes(only)) continue;
        const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(String(e)));
        await page.goto(url);
        await stage(page, locale, day, touch);
        if (!touch) await page.mouse.move(Math.round(width * 0.5), Math.round(height * 0.3));
        await frames(page, 10);
        const shot = async (name, note, prepare) => {
          if (prepare) await prepare();
          await frames(page, 30);
          const file = `${tag}-${name}.png`;
          await page.screenshot({ path: `${output}/${file}` });
          rows.push({ file, width, height, locale, day, name, note });
        };
        if (day === 4) {
          await advance(page, 'false', 0.25);
          await shot('1-night', 'The night before day 4: the menu, a hint and a notice', () => notice(page, 'The tent is finished.'));
          await shot('2-build', 'The build window standing on the menu', async () => {
            await allHintsTold(page);
            await page.evaluate(() => (window.probe.game.globalCard = 0));
          });
          await page.evaluate(() => (window.probe.game.globalCard = -1));
          await shot('2b-formation', "The formation tool open: its bar in the menu's place", () =>
            page.evaluate(async () => (await import('/apps/web/src/native/formation-tool.ts')).toggleFormation(window.probe.game)),
          );
          await page.evaluate(async () => (await import('/apps/web/src/native/formation-tool.ts')).toggleFormation(window.probe.game));
          await advance(page, "round && round.phase === 'round' && round.since > 12", 200);
          await shot('3-battle', 'Day 4 in battle', () => notice(page, 'Raiders are wrecking the Tent.'));
          if (!touch) await shot('4-hidden', 'Q: the menu hidden', () => page.evaluate(() => (window.probe.game.arcOpen = false)));
        } else {
          await allHintsTold(page);
          await advance(page, 'boss', 300);
          await shot('5-boss', 'Day 5: the boss afield', () => notice(page, 'Odin reached level 30.'));
        }
        if (errors.length) rows.push({ file: '', width, height, locale, day, name: 'errors', note: errors.join('\n') });
        await context.close();
      }
  await writeFile(`${output}/shots.json`, JSON.stringify(rows, null, 1));
  console.log(`${rows.length} shots into ${output}`);
} finally {
  await browser?.close();
  await server?.close();
}
