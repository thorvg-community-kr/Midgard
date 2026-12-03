// The level's cards in the real app, each a card of its own over the dimmed world: their backs as they are dealt, face
// up, one under the pointer, the round swap button unused, under the pointer and used, a rare offer (a boss's boon)
// and the choice flying off, on a desk window, a phone held upright and a touch screen held sideways (a tablet; a phone sideways is asked to turn upright); `back2x`
// is the desk window at twice the pixels, for a close look at a card's back.
//   node studies/level-cards/capture.browser.mjs [--out dir]
// Pictures are <device>-<name>.png in --out (default artifacts/refactor/level-cards).
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  outAt = args.indexOf('--out'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/level-cards');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const devices = {
    desk: { viewport: { width: 1440, height: 900 }, touch: false, scale: 1 },
    phone: { viewport: { width: 390, height: 844 }, touch: true, scale: 1 },
    short: { viewport: { width: 1024, height: 600 }, touch: true, scale: 1 },
    back2x: { viewport: { width: 1440, height: 900 }, touch: false, scale: 2 },
  };
  for (const [device, { viewport, touch, scale }] of Object.entries(devices)) {
    const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: scale }),
      page = await context.newPage();
    page.on('pageerror', (e) => console.log('page error', e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
    await page.evaluate(() => {
      if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
      goldfantasy.host.stop();
      window.shotClock = Math.max(0, goldfantasy.app.lastFrame || 0);
    });
    const frames = (n, step = 1 / 60) =>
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
    const press = async (r) => {
      if (touch) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
      else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
    };
    const shot = (name, clip) => page.screenshot({ path: resolve(out, `${device}-${name}.png`), clip });
    await frames(4, 0.16);
    await press(await bounds('new-game', true));
    await frames(8, 0.16);
    await page.keyboard.press('Escape');
    await frames(30, 0.16);
    for (let i = 0; i < 8 && (await bounds('guide-card/ok')); i++) await press(await bounds('guide-card/ok')), await frames(2, 0.16);
    if (!touch) await page.mouse.move(viewport.width - 60, viewport.height - 40);
    await page.evaluate(async () => {
      const game = goldfantasy.app.gameSession.game;
      goldfantasy.app.gameSession.services.frameTime = () => window.shotClock;
      window.mods = {
        level: await import('/packages/engine/src/level-up.ts'),
        perks: await import('/packages/engine/src/odin-perks.ts'),
        person: await import('/packages/engine/src/person.ts'),
        boss: await import('/packages/engine/src/boss-raids.ts'),
      };
      window.game = game;
      window.levelUp = () => {
        const odin = game.town.folk[0];
        mods.level.gainExperience(game.town, odin, mods.person.odinLevelNeed(odin.level) - odin.experience);
      };
      // The first choices made out of sight, so the next level deals three.
      window.ready = () => {
        for (let i = 0; i < 16; ++i) {
          window.levelUp();
          const three = mods.perks.perkOffer(game.town)?.fixed === false;
          mods.perks.takeOffered(game.town, 0);
          if (three) break;
        }
      };
    });
    // Let the opening choice come and take it, then deal a plain offer of three.
    for (let i = 0; i < 600 && !(await bounds('perk-cards/card-0')); ++i) await frames(1, 0.05);
    if (await bounds('perk-cards/card-0')) {
      await press(await bounds('perk-cards/card-0'));
      await frames(60);
    }
    await page.evaluate(() => window.ready());
    await frames(30, 0.16);
    await page.evaluate(() => window.levelUp());
    // The backs: at 0.4 s the second card lies flat on its back, the first turning and the third rising.
    for (const [t, name] of [[24, 'deal-a'], [6, 'deal-b'], [6, 'deal-c']]) {
      await frames(t);
      await shot(name);
    }
    // Where the second card stands once dealt: a close crop of `deal-a` round it shows its back.
    for (let i = 0; i < 60 && !(await bounds('perk-cards/card-1')); ++i) await frames(1);
    await writeFile(resolve(out, `${device}-back.json`), JSON.stringify({ card: await bounds('perk-cards/card-1'), scale }));
    if (device === 'back2x') {
      await context.close();
      continue;
    }
    await frames(30);
    await shot('cards');
    if (!touch) {
      const card = await bounds('perk-cards/card-1');
      await page.mouse.move(card.x + card.w / 2, card.y + card.h / 3);
      await frames(2);
      await shot('hover');
      const swap = await bounds('perk-cards/card-2/swap');
      await page.mouse.move(swap.x + swap.w / 2, swap.y + swap.h / 2);
      await frames(2);
      await shot('swap-hover');
    }
    await press(await bounds('perk-cards/card-2/swap'));
    for (let i = 0; i < 40; ++i) await frames(1);
    if (!touch) await page.mouse.move(viewport.width - 60, viewport.height - 40), await frames(2);
    await shot('swapped');
    await press(await bounds('perk-cards/card-1'));
    await frames(6);
    await shot('chosen-a');
    await frames(6);
    await shot('chosen-b');
    await frames(60);
    // A boss's boon: every card of the next offer that can be taken again is rare.
    await page.evaluate(() => {
      game.town.told.push(mods.boss.bossBoon);
      window.levelUp();
    });
    for (let i = 0; i < 120 && !(await bounds('perk-cards/card-2')); ++i) await frames(1);
    await frames(30);
    if (!touch) await page.mouse.move(viewport.width - 60, viewport.height - 40), await frames(2);
    await shot('rare');
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
console.log('pictures in', out);
