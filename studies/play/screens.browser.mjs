// The screens a player meets in the first quarter hour of a tree-born game, in the real app at 1200x760 and on a
// phone-width touch screen. The player of `player.ts` plays the game inside the page; at chosen moments the frame
// is drawn and captured: the dock, the quest panel and the chip, the stock, a station's list, a wave at the gates.
// `node studies/play/screens.browser.mjs [desk|touch] [minutes]`; writes artifacts/refactor/opus-play/screens/.
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const out = resolve('artifacts/refactor/opus-play/screens');
await mkdir(out, { recursive: true });
const only = ['desk', 'touch'].includes(process.argv[2]) ? process.argv[2] : null,
  seed = 5;
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
const shots = [];
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const touch of [false, true]) {
    if (only && (only === 'touch') !== touch) continue;
    const viewport = touch ? { width: 390, height: 780 } : { width: 1200, height: 760 };
    const context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
      await page.evaluate(() => {
        if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
        goldfantasy.host.stop();
        window.playClock = Math.max(0, goldfantasy.app.lastFrame || 0);
      });
      const frames = (n) =>
        page.evaluate((n) => {
          for (let i = 0; i < n; i++) goldfantasy.host.render((window.playClock += 0.16));
        }, n);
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
        for (let i = 0; i < 8 && (await click('guide-card/ok')); i++);
      };
      const shot = async (name, label) => {
        const file = (touch ? 'touch-' : 'desk-') + name + '.png';
        await page.screenshot({ path: resolve(out, file) });
        shots.push({ file, label, touch });
      };
      // The player plays inside the page: the real game is its app, so staked sites are handed out by the game.
      const play = (until) =>
        page.evaluate(async (until) => {
          const g = goldfantasy.app.gameSession.game;
          const { startPlay } = await import('/studies/play/player.ts');
          window.player ??= startPlay(g.town, g);
          const { waveAfield } = await import('/packages/engine/src/town-monsters.ts');
          const t = g.town,
            begun = (window.playBegun ??= t.time);
          for (let i = 0; i < 60 * 60 * 10; i++) {
            if (until.minutes && t.time - begun >= until.minutes * 60) break;
            if (until.wave && waveAfield(t) && t.beasts.some((m) => m.raider && m.health > 0 && Math.hypot(m.position.x - t.camp().center.x, m.position.y - t.camp().center.y) < 14)) break;
            t.advance(0.1);
            g.dispatchWork();
            if (!window.player.step(0.1)) break;
          }
          return { minutes: (t.time - begun) / 60, quest: window.player.log.length };
        }, until);
      await frames(4);
      await click('new-game', true);
      await frames(8);
      await page.keyboard.press('Escape');
      await frames(30);
      if (!touch) await page.mouse.move(1100, 120);
      await dismiss();
      await shot('01-start', 'A new game: Odin alone, the quest, the dock');

      await play({ minutes: 5.5 });
      await frames(6);
      await shot('02-camp', 'Five minutes in: the camp, a tent, the workbench; the guide card of the moment');
      await dismiss();
      await frames(2);
      await shot('03-dock', 'The dock and the quest panel with the chip by the Log');

      if (touch) await click('odin/stock');
      else {
        await page.keyboard.press('i');
        await frames(2);
      }
      await shot('04-stock', "Odin's stock");
      await click('stock-panel/close');

      await play({ minutes: 7 });
      await frames(4);
      await dismiss();
      // A station's list: Odin stands at the smithy and acts on it.
      const opened = await page.evaluate(async () => {
        const g = goldfantasy.app.gameSession.game,
          t = g.town;
        const { Structure } = await import('/packages/engine/src/building-catalog.ts');
        const { openStation } = await import('/apps/web/src/native/craft-station-hud.ts');
        const smithy = t.placed.find((b) => b.kind === Structure.Weaponsmith && b.built()) ?? t.placed.find((b) => b.kind === Structure.Workbench && b.built());
        if (!smithy) return false;
        const odin = t.folk[0];
        odin.position = t.grid.nearestWalkable(smithy.door());
        openStation(g, smithy);
        return true;
      });
      await frames(20);
      if (process.env.PROBE)
        console.log(await page.evaluate(() => JSON.stringify(goldfantasy.app.gameSession.game.context.controls.filter((c) => c.bounds.w * c.bounds.h > 6000).map((c) => [c.id, Math.round(c.bounds.x), Math.round(c.bounds.y), Math.round(c.bounds.w), Math.round(c.bounds.h)]))));
      if (opened) await shot('05-station', "A station's list for the stock");
      await page.keyboard.press('Escape');
      await frames(2);

      await play({ wave: true, minutes: 30 });
      await frames(6);
      await shot('06-wave', 'The night wave at the gates: the Raid! strip');
      await dismiss();
      await play({ minutes: 16 });
      await frames(6);
      await dismiss();
      await shot('07-later', 'Sixteen minutes in');
      const log = await page.evaluate(() => window.player.log.slice(-1)[0]);
      console.log(touch ? 'touch' : 'desk', log?.split('\n')[0]);
      if (errors.length) console.log('errors', errors);
    } finally {
      await context.close();
    }
  }
  const cells = [];
  for (const s of shots) {
    const data = (await readFile(resolve(out, s.file))).toString('base64');
    cells.push(`<figure class="${s.touch ? 't' : 'd'}"><img src="data:image/png;base64,${data}"><figcaption>${s.file}<br>${s.label}</figcaption></figure>`);
  }
  const sheet = await browser.newPage({ viewport: { width: 2440, height: 800 } });
  await sheet.setContent(`<style>body{margin:10px;background:#222;color:#eee;font:15px sans-serif;display:flex;flex-wrap:wrap;gap:10px}
figure{margin:0}figure.d img{width:800px;display:block}figure.t img{width:300px;display:block}figcaption{padding:4px 0;max-width:800px}figure.t figcaption{max-width:300px;font-size:12px}</style>${cells.join('')}`);
  await sheet.screenshot({ path: resolve(out, `sheet-${only ?? 'all'}.jpg`), type: 'jpeg', quality: 84, fullPage: true });
} finally {
  await browser?.close();
  await server.close();
}
