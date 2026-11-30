// Level cards as the player meets them after the founding, in the real app: the offer of the same state on seed 5 at
// desktop 1440x900 and phone 390x844, in English and Korean; and the first offer with a rare card.
//   node studies/fun/cards.browser.mjs [--out dir] [--tag name]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  at = (name) => (args.indexOf(name) >= 0 ? args[args.indexOf(name) + 1] : undefined),
  out = resolve(at('--out') ?? 'artifacts/refactor/opus-fun/round-1/cards'),
  tag = at('--tag') ?? 'after',
  // `--masteries`: every kind open and its strength chosen three times, and the offer searched for one with a mastery.
  masteries = args.includes('--masteries');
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
      if (language === 'kr') await context.addInitScript(() => localStorage.setItem('midgard.locale', 'KR'));
      const page = await context.newPage();
      page.on('pageerror', (e) => console.log('page error', e.message));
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
      const click = async (id) => {
        const r = await page.evaluate((id) => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === id)?.bounds, id);
        if (!r) return false;
        if (touch) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
        else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
        await frames(2);
        return true;
      };
      await frames(4);
      for (let i = 0; i < 60 && !(await click('new-game')); i++) await frames(10);
      for (let i = 0; i < 120 && !(await page.evaluate(() => !!goldfantasy.app.gameSession?.game?.town)); i++) {
        await page.keyboard.press('Escape');
        await frames(10);
      }
      await frames(20);
      if (!touch) await page.mouse.move(viewport.width - 40, 40);
      // Past the founding and Homes, choosing the first card each time, until `rare` asks for an offer with a rare card.
      const offer = (rare) =>
        page.evaluate(async ({ rare, masteries }) => {
          const perks = await import('/packages/engine/src/odin-perks.ts');
          const t = goldfantasy.app.gameSession.game.town, odin = t.folk[0];
          if (!t.told.includes('perk:set:homes'))
            for (const id of ['set:campfire', 'set:roads', 'set:yards', 'set:stores', 'set:homes', 'set:defence']) t.told.push('perk:' + id);
          if (masteries && !t.told.includes('perk:type:mage'))
            for (const kind of ['warrior', 'archer', 'mage', 'breaker'])
              for (const id of ['type:' + kind, 'units:' + kind, 'units:' + kind, 'units:' + kind, ...(kind === 'warrior' ? ['units:shields'] : [])]) t.told.push('perk:' + id);
          odin.level = perks.perksOf(t).length + 60;
          const wanted = (c) => (masteries ? c.mastery : c.rare);
          for (let i = 0; i < 50 && rare && !perks.perkOffer(t).cards.some(wanted); ++i) perks.takeOffered(t, perks.perkOffer(t).cards.findIndex((c) => !c.mastery) ?? 0);
          // One level short, then the level gained as the game gains it, so its moment and the cards come.
          odin.level = perks.perksOf(t).length + 1;
          odin.experience = 0;
          t.rewardExperience(odin, odin.experienceToNextLevel());
          return perks.perkOffer(t)?.cards.map((c) => (c.rare ? 'RARE ' : c.mastery ? 'MASTERY ' : '') + c.name);
        }, { rare, masteries });
      for (const rare of [false, true]) {
        const cards = (await offer(rare)) ?? [];
        // The moment runs on the interface's clock, the wall clock here.
        for (let i = 0; i < 8; ++i) {
          await frames(4);
          await page.waitForTimeout(250);
        }
        const file = `${tag}-${device}-${language}-${rare ? (masteries ? 'mastery' : 'rare') : 'offer'}.png`;
        await page.screenshot({ path: resolve(out, file) });
        console.log(file, cards.join(' | '));
        if (!rare) {
          // Take the first card and let the moment pass before the next offer is set up.
          await page.evaluate(async () => (await import('/packages/engine/src/odin-perks.ts')).takeOffered(goldfantasy.app.gameSession.game.town, 0));
          await frames(60);
        }
      }
      await context.close();
    }
} finally {
  await browser?.close();
  await server.close();
}
