// A group coming in at each of the play area's entries, at the widest zoom, with Odin a step inside the rim by its
// gate (the view leaning out at its strongest): one picture as the group first shows at the view's edge and one a few
// seconds later as it walks in. Also counts the raiders that stood in view the moment they were born (none should).
// Run from the repository root: DEFENCE_SEED=5 node studies/defence/entries.browser.mjs [desk|phone]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve(process.env.DEFENCE_SHOTS ?? 'artifacts/refactor/codex-incremental/defence/entries');
await mkdir(out, { recursive: true });
const args = process.argv.slice(2),
  devices = ['desk', 'phone'].filter((d) => !args.length || args.includes(d)),
  seed = Number(process.env.DEFENCE_SEED ?? 5);
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
const notes = [];
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const device of devices) {
    const touch = device === 'phone',
      viewport = touch ? { width: 390, height: 844 } : { width: 1440, height: 900 };
    const context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}`, { waitUntil: 'domcontentloaded' });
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
      for (let i = 0; i < 8 && (await bounds('guide-card/ok')); i++) await click('guide-card/ok');
    };
    await frames(4);
    await click('new-game', true);
    await frames(8);
    await page.keyboard.press('Escape');
    await frames(30);
    await dismiss();
    if (!touch) await page.mouse.move(viewport.width - 60, viewport.height - 40);
    await page.evaluate(async () => {
      window.mods = {
        area: await import('/packages/engine/src/play-area.ts'),
        gates: await import('/packages/engine/src/gate-progression.ts'),
        raids: await import('/packages/engine/src/raid-progression.ts'),
        monsters: await import('/packages/engine/src/town-monsters.ts'),
        events: await import('/packages/engine/src/combat-events.ts'),
        geometry: await import('/packages/engine/src/geometry.ts'),
        names: await import('/packages/engine/src/thought-names.ts'),
        state: await import('/apps/web/src/native/game-app-state.ts'),
      };
      const g = () => goldfantasy.app.gameSession.game;
      window.game = g;
      // Where a point of the world stands on the screen now.
      window.onScreen = (p) => {
        const s = mods.geometry.project(p.x, p.y), v = g().view(), host = goldfantasy.host;
        return { x: (s.x - v.x) * v.zoom + host.width / 2, y: (s.y - v.y) * v.zoom + host.height / 2 };
      };
      window.inView = (p, inset = 0) => {
        const s = onScreen(p), host = goldfantasy.host;
        return s.x > -12 + inset && s.x < host.width + 12 - inset && s.y > -4 + inset && s.y < host.height + 32 - inset;
      };
    });
    const entries = await page.evaluate(() => mods.area.playArea(game().town.world).entries);
    for (let k = 0; k < entries.length; ++k) {
      // Quiet, Odin a step inside the rim by this entry's gate, the view at its widest.
      await page.evaluate((k) => {
        const t = game().town, area = mods.area.playArea(t.world), e = area.entries[k], c = t.world.camp(), o = t.folk[0];
        mods.raids.setInvasionDials({ stream: false });
        t.beasts = t.beasts.filter((m) => !m.raider);
        const d = Math.hypot(c.x - e.gate.x, c.y - e.gate.y) || 1;
        o.position = t.grid.nearestWalkable({ x: e.gate.x + ((c.x - e.gate.x) / d) * 2.2, y: e.gate.y + ((c.y - e.gate.y) / d) * 2.2 });
        o.path = [];
        o.ordered = false;
        o.health = 1;
        game().view().zoom = mods.state.widestZoom(game());
      }, k);
      await frames(40);
      await dismiss();
      // A group of the stream's make sent by this entry: the next group number whose lot falls on it.
      const sent = await page.evaluate((k) => {
        const t = game().town, R = mods.events.MonsterRank;
        let g = t.raidCount;
        while (mods.gates.groupEntry(t, g) !== k) ++g;
        t.raidCount = g;
        const group = mods.monsters.sendRanks(t, 0, [R.Grunt, R.Grunt, R.Swarmer, R.Swarmer, R.Swarmer, R.Swarmer, R.Grunt, R.Swarmer]);
        window.group = group;
        return { size: group.length, bornInView: group.filter((m) => inView(m.position)).length, kind: mods.names.thoughtName(t.world.dungeons(), group[0]) };
      }, k);
      let first = -1;
      for (let i = 0; i < 160; ++i) {
        await frames(2);
        const seen = await page.evaluate(() => group.some((m) => m.health > 0 && inView(m.position)));
        if (seen && first < 0) first = i;
        if (await page.evaluate(() => group.some((m) => m.health > 0 && inView(m.position, 70)))) break;
      }
      const name = `${device}-seed${seed}-entry${k}`;
      await dismiss();
      await frames(2);
      await page.screenshot({ path: resolve(out, `${name}-a-shows.png`) });
      await frames(30);
      await dismiss();
      await frames(2);
      await page.screenshot({ path: resolve(out, `${name}-b-walks-in.png`) });
      notes.push({ device, seed, entry: k, ...sent, secondsUntilSeen: first < 0 ? null : +(first * 2 * 0.16).toFixed(1) });
    }
    if (errors.length) console.log(`${device} page errors:`, errors.slice(0, 5));
    await context.close();
  }
  await writeFile(resolve(out, `shots-seed${seed}.json`), JSON.stringify(notes, null, 1));
  console.log(JSON.stringify(notes));
} finally {
  await browser?.close();
  await server.close();
}
