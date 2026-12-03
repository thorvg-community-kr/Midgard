// The first night's teaching in the real app: the hint over the nearest tree, each of the four presses of Give life,
// the first child standing and its card, the view easing back, then the tent's hint and the build menu, on a desk
// window and a phone held upright. Each device also writes a run of frames for a GIF (`<device>-gif/`).
//   node studies/tutorial/capture.browser.mjs [--out dir]
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  outAt = args.indexOf('--out'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/tutorial');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const devices = {
    desk: { viewport: { width: 1440, height: 900 }, touch: false },
    phone: { viewport: { width: 390, height: 844 }, touch: true },
  };
  for (const [device, { viewport, touch }] of Object.entries(devices)) {
    const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch }),
      page = await context.newPage(),
      gifDir = resolve(out, `${device}-gif`);
    await rm(gifDir, { recursive: true, force: true });
    await mkdir(gifDir, { recursive: true });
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
    let gifFrame = 0;
    const shot = (name) => page.screenshot({ path: resolve(out, `${device}-${name}.png`) });
    // Seconds of play, a GIF frame every twentieth of a second.
    const play = async (seconds) => {
      for (let i = 0; i < Math.round(seconds * 20); ++i) {
        await frames(3);
        await page.screenshot({ path: resolve(gifDir, `${String(gifFrame++).padStart(4, '0')}.png`) });
      }
    };
    await frames(4, 0.16);
    await press(await bounds('new-game', true));
    await frames(8, 0.16);
    await page.keyboard.press('Escape');
    await frames(30, 0.16);
    await page.evaluate(async () => {
      const game = goldfantasy.app.gameSession.game;
      goldfantasy.app.gameSession.services.frameTime = () => window.shotClock;
      window.game = game;
      window.mods = {
        place: await import('/apps/web/src/native/placement-mode.ts'),
        geo: await import('/packages/engine/src/geometry.ts'),
        tools: await import('/packages/engine/src/game-tools.ts'),
      };
    });
    for (let i = 0; i < 600 && !(await bounds('perk-cards/card-0')); ++i) await frames(1, 0.05);
    if (await bounds('perk-cards/card-0')) {
      await press(await bounds('perk-cards/card-0'));
      await frames(60);
    }
    // A building set chosen puts its tool in hand; the hints wait for it to be put down.
    await page.evaluate(() => window.game.selectTool(mods.tools.Tool.Select));
    await frames(120);
    if (!touch) await page.mouse.move(viewport.width - 40, 120);
    await frames(2);
    await shot('0-hint');
    await play(1);
    // A press of Give life: Shift with a mouse; on touch a tap on the tree, once a thumb has walked him near it.
    const treeOnScreen = () =>
      page.evaluate(() => {
        const g = window.game, act = mods.place.nearestLifeTree(g.town);
        if (!act) return null;
        const p = g.camera.toScreen(mods.geo.project(act.at.x, act.at.y), g.viewWidth, g.viewHeight);
        return { x: p.x, y: p.y - 8 };
      });
    const givePress = async () => {
      if (touch) {
        const at = await treeOnScreen();
        if (at) await page.touchscreen.tap(at.x, at.y);
      } else await page.keyboard.press('Shift');
    };
    if (touch) {
      await page.evaluate(() => {
        const g = window.game, odin = g.town.folk[0], act = mods.place.nearestLifeTree(g.town);
        g.town.moveOrder([odin.id], g.town.grid.nearestWalkable({ x: act.at.x + 0.9, y: act.at.y + 0.9 }), false);
      });
      await play(3);
      await shot('0b-near');
    }
    const born = () => page.evaluate(() => window.game.town.folk.some((p) => p.id !== window.game.town.folk[0].id && p.health > 0));
    // Mashed every quarter second, he walking to the tree meanwhile, until its children stand.
    for (let n = 1; n <= 16 && !(await born()); ++n) {
      await givePress();
      await frames(6);
      if (process.env.DEBUG_GIVE) console.log(device, n, await page.evaluate(() => JSON.stringify(window.game.town.giving)));
      await shot(`press-${String(n).padStart(2, '0')}`);
      await play(0.2);
    }
    await shot('5-born');
    await play(1.2);
    await shot('6-card');
    await play(2.5);
    await shot('7-card-later');
    await play(4);
    await shot('8-back');
    await frames(60);
    await shot('9-next-hint');
    if (!touch) await page.keyboard.press('b');
    else {
      const build = await page.evaluate(() => window.game.context.controls.find((c) => c.id.includes('build'))?.bounds);
      if (build) await press(build);
    }
    await frames(30);
    await shot('10-build-menu');
    await context.close();
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '20', '-i', resolve(gifDir, '%04d.png'), '-vf',
      `scale=${touch ? 390 : 720}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse`, resolve(out, `${device}.gif`)]);
  }
} finally {
  await browser?.close();
  await server.close();
}
console.log('pictures in', out);
