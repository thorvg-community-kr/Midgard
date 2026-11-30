// The wall tool in the real app: Defences chosen, the wall taken from the build menu's tool, a stroke drawn by the
// mouse (desktop 1440x900) or a finger (phone 390x844), captured mid-stroke and after, then built and torn at.
//   node studies/walls/tool.browser.mjs [desk|phone] [--out dir]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  devices = ['desk', 'phone'].filter((d) => !args.some((a) => a === 'desk' || a === 'phone') || args.includes(d)),
  outAt = args.indexOf('--out'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/exp-walls/tool');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const device of devices) {
    const touch = device === 'phone', viewport = touch ? { width: 390, height: 844 } : { width: 1440, height: 900 };
    const context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 });
    await context.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ walls: true })));
    const page = await context.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
    await page.evaluate(() => {
      if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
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
    const click = async (id, menu = false) => {
      const r = await page.evaluate(({ id, menu }) => {
        const app = goldfantasy.app;
        return (menu ? app.overlay : app.gameSession?.game?.context)?.controls.find((c) => c.enabled && c.id === id)?.bounds;
      }, { id, menu });
      if (!r) return false;
      if (touch) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
      else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
      await frames(2);
      return true;
    };
    await frames(4);
    for (let i = 0; i < 60 && !(await click('new-game', true)); i++) await frames(10);
    for (let i = 0; i < 120 && !(await page.evaluate(() => !!goldfantasy.app.gameSession?.game?.town)); i++) {
      await page.keyboard.press('Escape');
      await frames(10);
    }
    await frames(30);
    // Defences chosen, wood in the stores, the stream quiet: the picture is of the tool.
    const ends = await page.evaluate(async (touch) => {
      const g = goldfantasy.app.gameSession.game, t = g.town;
      const raids = await import('/packages/engine/src/raid-progression.ts');
      const tools = await import('/packages/engine/src/game-tools.ts');
      const geo = await import('/packages/engine/src/geometry.ts');
      raids.setInvasionDials({ stream: false });
      t.beasts.length = 0;
      t.told.push('perk:set:defence');
      t.provisions.stock.wood = 200;
      window.walls = { tools, geo, raids };
      g.selectTool(tools.Tool.Wall);
      const o = t.folk[0].position, screen = (p) => {
        const s = g.toScreen(p);
        return { x: s.x, y: s.y };
      };
      const sp = await import('/packages/engine/src/sprouts.ts');
      t.told.push('perk:type:warrior', 'perk:type:archer');
      for (let i = 0; i < 16; ++i) sp.makeSprout(t, 0, t.grid.nearestWalkable({ x: o.x - 1 - (i % 4) * 0.6, y: o.y - 1.5 + Math.floor(i / 4) * 0.8 }), i % 2 ? 'archer' : 'warrior');
      const k = touch ? 0.55 : 1;
      window.wallX = Math.floor(o.x + 3 * k) + 0.5;
      return { from: screen({ x: o.x + 3 * k, y: o.y - 4.5 * k }), to: screen({ x: o.x + 3 * k, y: o.y + 6.5 * k }), tool: g.tool, wall: tools.Tool.Wall };
    }, touch);
    if (ends.tool !== ends.wall) throw Error('the wall tool was not taken up');
    await frames(4);
    const steps = 12, at = (i) => ({ x: ends.from.x + ((ends.to.x - ends.from.x) * i) / steps, y: ends.from.y + ((ends.to.y - ends.from.y) * i) / steps });
    let cdp;
    if (touch) {
      cdp = await context.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...at(0), id: 1 }] });
    } else {
      await page.mouse.move(at(0).x, at(0).y);
      await page.mouse.down();
    }
    for (let i = 1; i <= steps; ++i) {
      if (touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...at(i), id: 1 }] });
      else await page.mouse.move(at(i).x, at(i).y);
      await frames(1);
    }
    await frames(3);
    await page.screenshot({ path: resolve(out, `${device}-1-stroke.png`) });
    if (touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    else await page.mouse.up();
    await frames(4);
    const staked = await page.evaluate(() => goldfantasy.app.gameSession.game.town.placed.filter((b) => b.kind === 43).length);
    await page.screenshot({ path: resolve(out, `${device}-2-staked.png`) });
    // The tree children build it; then a few raiders come at it from the side away from Odin.
    await page.evaluate(() => goldfantasy.app.gameSession.game.town.completeConstruction());
    await frames(20);
    await page.screenshot({ path: resolve(out, `${device}-3-built.png`) });
    // A gap of two tiles in the middle; a group comes at the wall from the far side and funnels through it.
    const spawn = (count, health) => page.evaluate(async ({ count, health }) => {
      const g = goldfantasy.app.gameSession.game, t = g.town, mods = { ranks: await import('/packages/engine/src/monster-ranks.ts'), person: await import('/packages/engine/src/person.ts'), ev: await import('/packages/engine/src/combat-events.ts') };
      const o = t.folk[0].position;
      for (let i = 0; i < count; ++i) {
        const m = new mods.person.Monster(t.nextMonster++, 0, t.home.open.nearestWalkable({ x: o.x + 9 + (i % 4) * 0.6, y: o.y - 3 + (i % 9) * 0.8 }));
        m.raider = true;
        m.home = { ...m.position };
        m.health = m.vigor = health;
        t.beasts.push(mods.ranks.rankMonster(m, i % 3 ? mods.ev.MonsterRank.Swarmer : mods.ev.MonsterRank.Grunt));
      }
    }, { count, health });
    await page.evaluate(() => {
      const t = goldfantasy.app.gameSession.game.town, o = t.folk[0].position;
      for (const b of t.placed.filter((b) => b.kind === 43 && Math.abs(b.center.y - (Math.floor(o.y) + 0.5)) < 1.2)) t.raze(b.id);
    });
    await spawn(24, 3);
    for (let i = 0; i < 5; ++i) await frames(20, 1 / 15);
    await page.screenshot({ path: resolve(out, `${device}-4-funnel.png`) });
    for (let i = 0; i < 5; ++i) await frames(20, 1 / 15);
    await page.screenshot({ path: resolve(out, `${device}-5-funnel-later.png`) });
    // Closed: the gap staked and built again; another group stands at the wall and tears at it.
    await page.evaluate(async () => {
      const g = goldfantasy.app.gameSession.game, t = g.town, o = t.folk[0].position, ws = await import('/packages/engine/src/wall-stroke.ts');
      t.beasts.length = 0;
      ws.stakeWall(t, [{ x: window.wallX, y: Math.floor(o.y) - 0.5 }, { x: window.wallX, y: Math.floor(o.y) + 1.5 }]);
      t.completeConstruction();
    });
    await frames(10);
    await spawn(24, 3);
    for (let i = 0; i < 8; ++i) await frames(20, 1 / 15);
    await page.screenshot({ path: resolve(out, `${device}-6-closed-torn-at.png`) });
    const walls = await page.evaluate(() => goldfantasy.app.gameSession.game.town.placed.filter((b) => b.kind === 43).map((b) => +b.health.toFixed(2)));
    console.log(device, 'staked', staked, 'walls health', walls.join(' '), errors.length ? 'errors ' + errors.slice(0, 3).join(' | ') : 'no page errors');
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
