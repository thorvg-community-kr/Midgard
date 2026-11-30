// Captures of Odin's fall and the sheet that ends a run, his health at three zooms in a crowd, and the first-time cards
// of the defence, at desktop 1440x900 and phone 390x844, in English and Korean.
// Run from the repository root: node studies/defence/fall.browser.mjs [desk|phone] [en|kr]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve(process.env.FALL_SHOTS ?? 'artifacts/refactor/codex-incremental/defence/fall');
await mkdir(out, { recursive: true });
const args = process.argv.slice(2),
  devices = ['desk', 'phone'].filter((d) => !args.some((a) => ['desk', 'phone'].includes(a)) || args.includes(d)),
  languages = ['en', 'kr'].filter((l) => !args.some((a) => ['en', 'kr'].includes(a)) || args.includes(l));
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const device of devices)
    for (const language of languages) {
      const touch = device === 'phone',
        viewport = touch ? { width: 390, height: 844 } : { width: 1440, height: 900 };
      const context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 });
      if (language === 'kr') await context.addInitScript(() => localStorage.setItem('midgard.locale', 'KR'));
      const page = await context.newPage(),
        errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.text().startsWith('FALL')) console.log(m.text()); });
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
      await page.evaluate(() => {
        if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
        goldfantasy.host.stop();
        window.shotClock = Math.max(0, goldfantasy.app.lastFrame || 0);
      });
      const frames = (n, step = 0.16) =>
        page.evaluate(({ n, step }) => {
          const { host, app } = goldfantasy;
          for (let i = 0; i < n; i++) {
            const seconds = (window.shotClock += step);
            if (i >= n - 2) host.render(seconds);
            else app.render(host.width, host.height, seconds);
          }
        }, { n, step });
      const bounds = (id, menu = false) =>
        page.evaluate(({ id, menu }) => {
          const app = goldfantasy.app;
          return (menu ? app.overlay : app.gameSession.game.context).controls.find((c) => c.enabled && c.id === id)?.bounds;
        }, { id, menu });
      const click = async (id, menu = false) => {
        const r = await bounds(id, menu);
        if (!r) return false;
        if (touch) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
        else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
        await frames(2);
        return true;
      };
      const dismiss = async () => {
        for (let i = 0; i < 10 && (await bounds('guide-card/ok')); i++) await click('guide-card/ok');
      };
      const shot = (name) => page.screenshot({ path: resolve(out, `${device}-${language}-${name}.png`) });
      const card = () => page.evaluate(() => goldfantasy.app.gameSession.game.guide.card?.entry.key ?? '');
      await frames(4);
      await click('new-game', true);
      await frames(8);
      await page.keyboard.press('Escape');
      await frames(30);
      if (!touch) await page.mouse.move(viewport.width - 60, viewport.height - 40);
      await page.evaluate(async () => {
        window.defence = {
          sprouts: await import('/packages/engine/src/sprouts.ts'),
          raids: await import('/packages/engine/src/raid-progression.ts'),
          monsters: await import('/packages/engine/src/town-monsters.ts'),
          events: await import('/packages/engine/src/combat-events.ts'),
          pollution: await import('/packages/engine/src/pollution.ts'),
          perks: await import('/packages/engine/src/odin-perks.ts'),
        };
        window.game = () => goldfantasy.app.gameSession.game;
        window.town = () => game().town;
        defence.raids.setInvasionDials({ stream: false });
        window.takeChoices = () => {
          const t = town();
          for (let i = 0; i < 40 && defence.perks.pendingPerks(t); ++i) if (!defence.perks.takeOffered(t, 0)) break;
        };
        // Raiders of the stream set round Odin at `reach` tiles.
        window.ringRaiders = (n, reach) => {
          const t = town(), o = t.folk[0], group = defence.monsters.sendRanks(t, 0, Array.from({ length: n }, () => defence.events.MonsterRank.Grunt));
          group.forEach((m, i) => {
            const a = (i / n) * Math.PI * 2 + 0.3;
            m.position = t.grid.nearestWalkable({ x: o.position.x + Math.cos(a) * reach, y: o.position.y + Math.sin(a) * reach });
            m.path = [];
          });
          return group.length;
        };
      });
      await dismiss();
      // A crowd of tree children round Odin, so his bar is seen among theirs.
      await page.evaluate(() => {
        const t = town(), o = t.folk[0];
        for (let i = 0; i < 12; ++i) {
          const p = defence.sprouts.makeSprout(t, 0, t.grid.nearestWalkable({ x: o.position.x + 1.2 + (i % 4) * 0.7, y: o.position.y - 0.6 + Math.floor(i / 4) * 0.7 }));
          if (p && i % 3 === 0) p.health = 0.55;
        }
      });
      await frames(12);
      await page.evaluate(() => takeChoices());
      await frames(4);
      await dismiss();
      // 1. The first raiders on the shore: the card of the defence.
      await page.evaluate(() => ringRaiders(3, 4.5));
      for (let i = 0; i < 6 && (await card()) !== 'defence'; ++i) await frames(2);
      await frames(4);
      console.log(`FALL ${device}-${language} card: ${await card()}`);
      await shot('card-defence');
      await dismiss();
      // 2. Polluted ground in view: its card.
      await page.evaluate(() => {
        const t = town(), o = t.folk[0];
        t.beasts.length = 0;
        defence.pollution.pollute(t, { x: o.position.x - 3, y: o.position.y + 1.5 }, 2.2);
      });
      for (let i = 0; i < 6 && (await card()) !== 'polluted'; ++i) await frames(2);
      await frames(4);
      console.log(`FALL ${device}-${language} card: ${await card()}`);
      await shot('card-polluted');
      await dismiss();
      // 3. Odin hurt at the widest, a middle and the closest zoom, among hurt tree children and raiders.
      const zooms = await page.evaluate(async () => {
        const { widestZoom, GameAppState } = await import('/apps/web/src/native/game-app-state.ts');
        return { wide: widestZoom(game()), usual: 5, close: GameAppState.maxZoom };
      });
      await page.evaluate(() => ringRaiders(5, 1.1));
      for (const [name, zoom] of Object.entries(zooms)) {
        await page.evaluate((zoom) => {
          const g = game(), o = town().folk[0];
          g.camera.zoom = zoom;
          g.zoomGoal = zoom;
          o.health = 0.62;
          for (const m of town().beasts) m.health = 1e6;
        }, zoom);
        await frames(6);
        await page.evaluate(() => { town().folk[0].health = 0.62; });
        await frames(3);
        await shot(`hurt-${name}`);
        // Little left: the bar turns rust.
        if (name === 'wide') {
          await page.evaluate(() => { town().folk[0].health = 0.24; });
          await frames(3);
          await shot('hurt-low');
        }
      }
      // 4. The fall: first Odin seen lying where he fell, then the sheet.
      await page.evaluate((zoom) => {
        const g = game(), t = town();
        g.camera.zoom = zoom;
        g.zoomGoal = zoom;
        t.strikeDown(t.folk[0], 'Killed by monsters');
      }, zooms.wide);
      await frames(4);
      await shot('fall');
      // The sheet's moment runs on the frame clock (wall time), not on the steps given here.
      await frames(4);
      await page.waitForTimeout(2200);
      await frames(4);
      await shot('end');
      console.log('FALL state', JSON.stringify(await page.evaluate(() => { const g = game(); return { modal: g.context.inModal(), perks: defence.perks.pendingPerks(town()), fallenAt: g.fallenAt, now: g.context.time(), card: g.guide.card?.entry.key, log: g.guide.logOpen }; })));
      console.log(`FALL ${device}-${language} sheet buttons:`, JSON.stringify([await bounds('saga-again'), await bounds('saga-title')]));
      if (errors.length) console.log(`${device}-${language} page errors:`, errors.slice(0, 5));
      await context.close();
    }
} finally {
  await browser?.close();
  await server.close();
}
