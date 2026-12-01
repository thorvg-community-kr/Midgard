/**
 * Odin's menu at the foot of the screen (the user, 2026-12-02: "just put Odin's menu at the bottom", then "Fix it again
 * to match the blue UI"): with a mouse at 1440x900 and 1280x720 and on a phone held upright (390x844, the drawer open),
 * English and Korean, by day (the menu with a notice, a window open over it, the menu hidden) and in the first night
 * with the formation tool open. Writes PNGs and gallery.html to artifacts/refactor/foot-menu/.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';
import { chromium } from '@playwright/test';

const root = resolve(import.meta.dirname, '../..');
const output = resolve(root, 'artifacts/refactor/foot-menu');
await mkdir(output, { recursive: true });
const rows = [];
let server, browser;

async function stage(page, locale, night, touch) {
  await page.evaluate(async ([locale, night, touch]) => {
    (await import('/packages/localization/src/index.ts')).storeLocale(locale);
    (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
    const [{ startNativeGame }, { Camera, project }, { ensureOdin }, { makeSprout, treeSpecies, firstSproutDeed }, { setInvasionDials }, { setExperiments }, { Structure, Resources }, { UnitType }] =
      await Promise.all([
        import('/apps/web/src/native/bootstrap.ts'),
        import('/packages/engine/src/geometry.ts'),
        import('/packages/engine/src/odin-player.ts'),
        import('/packages/engine/src/sprouts.ts'),
        import('/packages/engine/src/raid-progression.ts'),
        import('/packages/engine/src/experiments.ts'),
        import('/packages/engine/src/building-catalog.ts'),
        import('/packages/engine/src/unit-types.ts').catch(() => ({})),
      ]);
    setExperiments({ bosses: false, odinSkills: false, mashing: false, rounds: night, randomBirth: false, merge: false });
    // By day the stream is off, so the days of battle never begin; in the night they begin, in the first night's placement.
    setInvasionDials(night ? {} : { stream: false });
    const runtime = await startNativeGame(document.querySelector('#world'), { titleScreen: false, world: 'Random', seed: 5 }, 'gl', undefined, false);
    const game = runtime.app.game,
      town = game.town,
      odin = ensureOdin(town),
      map = town.map(),
      start = map.camp();
    void UnitType;
    game.touchMode = touch;
    odin.position = town.grid.nearestWalkable(start);
    for (let i = 0; i < 6; i++)
      makeSprout(town, treeSpecies(map, Math.floor(start.x), Math.floor(start.y), 0), town.grid.nearestWalkable({ x: start.x + 2 + i * 0.6, y: start.y + 2 }), i < 3 ? 'warrior' : undefined);
    town.told.push(firstSproutDeed);
    if (!night) town.editHour(11);
    const spiral = (kind, from = 2.5) => {
      for (let r = from; r < 18; r += 0.5)
        for (let a = 0; a < 32; ++a) {
          const p = { x: start.x + r * Math.cos((a * Math.PI) / 16), y: start.y + r * Math.sin((a * Math.PI) / 16) };
          if (town.canPlace(kind, p, 0).ok && town.place(kind, p, 0)) return town.placed.at(-1);
        }
      return null;
    };
    spiral(Structure.Tent);
    spiral(Structure.Campfire);
    town.completeConstruction();
    const { pendingPerks, takeOffered } = await import('/packages/engine/src/odin-perks.ts');
    for (let i = 0; i < 40 && pendingPerks(town) > 0; ++i) takeOffered(town, 0);
    town.stock(0).add(new Resources(0, 40, 12));
    if (night) for (let i = 0; i < 6; ++i) town.advance(1 / 60);
    game.paused = true;
    const at = project(odin.position.x, odin.position.y);
    game.setView(new Camera(at.x, at.y - 32, 1.6));
    window.probe = { runtime, game, town, odin, frame: 0 };
    runtime.app.services.frameTime = () => window.probe.frame / 60;
  }, [locale, night, touch]);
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

try {
  server = await createServer({
    root,
    base: '/',
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [
      {
        name: 'foot-menu-probe',
        configureServer(vite) {
          vite.middlewares.use('/foot-menu-probe', (_req, res) => {
            res.setHeader('Content-Type', 'text/html');
            res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/apps/web/src/native/native.css"><canvas id="world"></canvas>');
          });
        },
      },
    ],
  });
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const url = `http://127.0.0.1:${server.httpServer.address().port}/foot-menu-probe`;
  const viewports = [[1440, 900, false], [1280, 720, false], [1024, 640, false], [390, 844, true]];
  for (const [width, height, touch] of viewports)
    for (const locale of ['EN', 'KR'])
      for (const night of [false, true]) {
        const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(String(e)));
        await page.goto(url);
        await stage(page, locale, night, touch);
        if (touch) await page.evaluate(() => (window.probe.game.arcOpen = true));
        await frames(page, 20);
        const tag = `${width}x${height}-${locale.toLowerCase()}-${night ? 'night' : 'day'}`;
        const hide = (on) => page.evaluate((on) => (window.probe.game.arcOpen = !on), on);
        const notice = (text) =>
          page.evaluate(async (text) => {
            const { showNotice } = await import('/apps/web/src/native/notice-toast.ts');
            const g = window.probe.game;
            g.noticeFeed = [];
            showNotice(g, text, g.context.time());
          }, text);
        const shot = async (name, note, prepare) => {
          await page.evaluate(() => {
            const g = window.probe.game;
            g.globalCard = -1;
            g.inventoryOpen = false;
            g.selected = -1;
          });
          if (prepare) await prepare();
          await frames(page, 30);
          const file = `${tag}-${name}.png`;
          await page.screenshot({ path: `${output}/${file}` });
          const menu = await page.evaluate(() => window.probe.game.context.controls.find((c) => c.id === 'odin/drawer')?.bounds ?? null);
          rows.push({ file, width, height, locale, night, name, note, menu: menu && { ...menu } });
        };
        if (!touch) await page.mouse.move(Math.round(width * 0.5), Math.round(height * 0.3));
        if (!night) {
          await shot('01-menu', 'The menu at the foot, shown as a game begins, a notice above it', () => notice('The tent is finished.'));
          if (!touch) {
            await page.mouse.move(Math.round(width / 2), height - 40);
            await shot('02-hover', 'The pointer on the menu: full strength and a tooltip');
            await page.mouse.move(Math.round(width * 0.5), Math.round(height * 0.3));
          }
          await shot('03-build', 'The build menu standing on the top of the menu, a notice above it', async () => {
            await page.evaluate(() => (window.probe.game.globalCard = 0));
            await notice('Opened: Stores: Storehouse, Timber store, Stone store');
          });
          await shot('04-inventory', 'The inventory standing on the top of the menu', () => page.evaluate(() => (window.probe.game.inventoryOpen = true)));
          await shot('05-hidden', 'Q: the menu hidden; the notice falls to the foot', async () => {
            await hide(true);
            await notice('The tent is finished.');
          });
          await shot('06-hidden-window', 'The menu hidden, the inventory where it stood with the menu shown', () => page.evaluate(() => (window.probe.game.inventoryOpen = true)));
          await hide(false);
        } else {
          await shot('01-night', 'The first night: the menu shown by itself, Formation in it', () => notice('Night falls. Hold on.'));
          await shot('02-formation', 'F: the formation bar above the menu, a notice above both', async () => {
            await page.evaluate(async () => (await import('/apps/web/src/native/formation-tool.ts')).toggleFormation(window.probe.game));
            await notice('Night falls. Hold on.');
          });
          await shot('03-formation-window', 'The formation tool open with the build menu open', () => page.evaluate(() => (window.probe.game.globalCard = 0)));
        }
        if (errors.length) rows.push({ file: '', width, height, locale, night, name: 'errors', note: errors.join('\n') });
        await context.close();
      }
  // The contact sheet: the foot menu alone, cropped with a notice over it and enlarged 2x, for 1 to 5 kinds open, day
  // and night (Formation shown or not), hover with a mouse, English and Korean, every viewport.
  const sheet = [];
  for (const [width, height, touch] of viewports)
    for (const locale of ['EN', 'KR'])
      for (const night of [false, true]) {
        const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(String(e)));
        await page.goto(url);
        await stage(page, locale, night, touch);
        await page.evaluate(() => (window.probe.game.arcOpen = true));
        if (!touch) await page.mouse.move(Math.round(width * 0.5), Math.round(height * 0.3));
        for (let kinds = 1; kinds <= 5; ++kinds)
          for (const hover of touch ? [false] : kinds === 5 ? [false, true] : [false]) {
            await page.evaluate(async ([kinds, text]) => {
              const { givenPerks } = await import('/packages/engine/src/odin-perks.ts');
              const { showNotice } = await import('/apps/web/src/native/notice-toast.ts');
              const town = window.probe.town, g = window.probe.game;
              // 1: workers alone; 2: workers and warriors (given); then archers, mages, breakers.
              const given = givenPerks;
              if (!window.probe.given) window.probe.given = [...given];
              given.length = 0;
              if (kinds >= 2) given.push(...window.probe.given);
              // The choices made keep their number, so no level waits on a choice: a kind taken out is a placeholder.
              town.told = town.told.map((t) => (/^perk:type:(archer|mage|breaker)$/.test(t) ? 'study:kind-out' : t));
              const want = ['archer', 'mage', 'breaker'].slice(0, Math.max(0, kinds - 2));
              for (const k of want) {
                const at = town.told.indexOf('study:kind-out');
                if (at >= 0) town.told[at] = 'perk:type:' + k;
                else town.told.push('perk:type:' + k);
              }
              town.told = town.told.map((t) => (t === 'study:kind-out' ? 'perk:units:health' : t));
              g.noticeFeed = [];
              showNotice(g, text, g.context.time());
            }, [kinds, 'The tent is finished.']);
            await page.evaluate(() => (window.probe.game.arcOpen = true));
            await frames(page, 24);
            if (hover) {
              const tile = await page.evaluate(() => window.probe.game.context.controls.find((c) => c.id === 'odin/type-warrior')?.bounds ?? null);
              if (tile) await page.mouse.move(tile.x + tile.w / 2, tile.y + tile.h / 2);
              await frames(page, 12);
            }
            const box = await page.evaluate(() => {
              const g = window.probe.game,
                b = g.context.controls.find((c) => c.id === 'odin/drawer')?.bounds;
              return b ? { x: b.x, y: b.y, w: b.w, h: b.h } : null;
            });
            if (!box) continue;
            const clip = { x: Math.max(0, box.x - 24), y: Math.max(0, box.y - 90), width: Math.min(width, box.w + 48), height: Math.min(height - Math.max(0, box.y - 90), box.h + 110) };
            const file = `sheet-${width}x${height}-${locale.toLowerCase()}-${night ? 'night' : 'day'}-k${kinds}${hover ? '-hover' : ''}.png`;
            await page.screenshot({ path: `${output}/${file}`, clip });
            sheet.push({ file, width, height, locale, night, kinds, hover, box });
            if (hover) await page.mouse.move(Math.round(width * 0.5), Math.round(height * 0.3));
          }
        await page.evaluate(() => { if (window.probe.given) { const { given } = window.probe; void given; } });
        if (errors.length) sheet.push({ file: '', note: errors.join('\n') });
        await context.close();
      }
  const sheetCell = (r) =>
    r.file
      ? `<figure class="crop"><img src="${r.file}" loading="lazy"><figcaption>${r.width}x${r.height} ${r.locale} ${r.night ? 'night (Formation)' : 'day'} · ${r.kinds} kind${r.kinds > 1 ? 's' : ''}${r.hover ? ' · hover' : ''}</figcaption></figure>`
      : `<pre>${r.note}</pre>`;
  const cell = (r) =>
    r.file
      ? `<figure${r.width < 600 ? ' class="phone"' : ''}><a href="${r.file}"><img src="${r.file}" loading="lazy"></a><figcaption><b>${r.width}x${r.height} ${r.locale} ${r.night ? 'night' : 'day'}</b> ${r.note}</figcaption></figure>`
      : `<pre>${r.note}</pre>`;
  await writeFile(
    `${output}/gallery.html`,
    `<!doctype html><meta charset="utf-8"><title>Foot menu</title><style>body{font:14px sans-serif;background:#1d1c2b;color:#eee;margin:16px}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(560px,1fr));gap:16px}img{width:100%;border:1px solid #444}figure{margin:0}figure.phone img{width:auto;max-width:100%;max-height:640px}figure.crop img{width:auto;max-width:100%}section.sheet{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start}</style><h1>Odin's menu at the foot, in the windows' blue (desktop and phone)</h1><h2>Contact sheet: the foot menu alone, 2x</h2><section class="sheet">${sheet.map(sheetCell).join('')}</section><h2>Whole screens</h2><main>${rows.map(cell).join('')}</main>`,
  );
  await writeFile(`${output}/rects.json`, JSON.stringify(rows, null, 1));
  console.log(`${rows.length} rows into ${output}`);
} finally {
  await browser?.close();
  await server?.close();
}
