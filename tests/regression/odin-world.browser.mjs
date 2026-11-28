// Play through the title on the normal world with both desktop and touch input.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const out = resolve('artifacts/regression/odin-world');
await mkdir(out, { recursive: true });
const server = await createServer({
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({
    headless: true,
    args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  for (const touch of [false, true]) {
    const viewport = touch ? { width: 390, height: 780 } : { width: 1200, height: 760 };
    const context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 });
    if (touch) await context.addInitScript(() => localStorage.setItem('midgard.locale', 'KR'));
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, {
        waitUntil: 'domcontentloaded',
      });
      await page.waitForFunction(
        () => window.goldfantasy || document.querySelector('#startup-error'),
        undefined,
        { timeout: 100000 },
      );
      await page.evaluate(() => {
        if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
        goldfantasy.host.stop();
        window.odinClock = Math.max(0, goldfantasy.app.lastFrame || 0);
      });
      const frames = (n) =>
        page.evaluate((n) => {
          for (let i = 0; i < n; i++) goldfantasy.host.render((window.odinClock += 0.16));
        }, n);
      const click = async (id, menu = false) => {
        const r = await page.evaluate(
          ({ id, menu }) => {
            const app = goldfantasy.app;
            return (menu ? app.overlay : app.gameSession.game.context).controls.find(
              (c) => c.enabled && c.id === id,
            )?.bounds;
          },
          { id, menu },
        );
        assert.ok(r, `Enabled ${id}`);
        assert.ok(
          r.x >= 0 && r.y >= 0 && r.x + r.w <= viewport.width + 0.1 && r.y + r.h <= viewport.height + 0.1,
        );
        if (touch) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
        else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
        await frames(2);
      };
      const state = () =>
        page.evaluate(() => {
          const app = goldfantasy.app.gameSession.game,
            t = app.town;
          return {
            people: t.folk.map((p) => p.name),
            at: { ...t.folk[0].position },
            auto: t.folk[0].autoMode,
            held: t.folk[0].holding,
            size: [t.world.width(), t.world.height()],
            population: t.population(),
            buttons: app.context.controls.map((c) => c.id),
            gates: t.world.sites.length,
          };
        });
      async function harvestTree() {
        const home = (await state()).at;
        const nearbyTrees = await page.evaluate(async () => {
          const game = goldfantasy.app.gameSession.game,
            town = game.town,
            map = town.world;
          const p = town.folk[0];
          const { walkOdin } = await import('/packages/engine/src/odin-player.ts');
          const { treePosition } = await import('/packages/engine/src/world-map.ts');
          const { distance } = await import('/packages/engine/src/geometry.ts');
          const grove = map.tiles
            .flatMap((tile, cell) => {
              if (!tile.trees) return [];
              const foot = treePosition(
                map,
                cell % map.width(),
                Math.floor(cell / map.width()),
                tile.trees - 1,
              );
              return distance(foot, p.position) < 14 && map.revealed(foot) ? [{ foot, id: cell }] : [];
            })
            .sort((a, b) => distance(a.foot, p.position) - distance(b.foot, p.position));
          for (const { foot } of grove) {
            const beside = town.grid.nearestWalkable({ x: foot.x + 0.8, y: foot.y + 0.8 });
            if (!walkOdin(town, beside)) continue;
            for (let i = 0; i < 300 && p.moving(); i++) town.advance(0.1);
            if (distance(p.position, foot) < 3)
              return grove.filter((tree) => distance(tree.foot, p.position) < 5);
          }
          throw Error('Odin could not reach a tree on the founding shore');
        });
        await frames(4);
        const hit = await page.evaluate((trees) => {
          const game = goldfantasy.app.gameSession.game;
          for (const { foot, id } of trees) {
            const at = game.toScreen(foot);
            for (const dy of [8, 16, 26, 38, 50, 64])
              for (const dx of [0, -5, 5, -10, 10]) {
                const x = Math.round(at.x + dx * game.camera.zoom),
                  y = Math.round(at.y - dy * game.camera.zoom);
                if (
                  x < 0 ||
                  x >= game.viewWidth ||
                  y < 0 ||
                  y >= game.viewHeight ||
                  game.context.controlAt(x, y)
                )
                  continue;
                const pick = game.renderer.pick({ x, y });
                if (pick?.kind === 'tree' && pick.id === id)
                  return { x, y, id, trees: game.town.world.tiles[id].trees };
              }
          }
          throw Error('No visible tree is available for a work order');
        }, nearbyTrees);
        if (touch) await page.touchscreen.tap(hit.x, hit.y);
        else await page.mouse.click(hit.x, hit.y);
        await frames(1);
        await page.evaluate(async ({ id }) => {
          const t = goldfantasy.app.gameSession.game.town,
            p = t.folk[0];
          const { Activity } = await import('/packages/engine/src/person.ts');
          if (p.task !== Activity.Felling || p.taskSite !== id)
            throw Error('The tree did not receive the work order');
          for (let i = 0; i < 300 && (p.activity !== Activity.Felling || p.moving()); i++) t.advance(0.1);
          if (p.activity !== Activity.Felling || p.moving()) throw Error('Odin did not start felling');
        }, hit);
        await frames(3);
        if (!touch) {
          const zoom = await page.evaluate(async (id) => {
            const game = goldfantasy.app.gameSession.game,
              zoom = game.camera.zoom,
              town = game.town;
            const { TreeWorkKind } = await import('/packages/engine/src/person.ts');
            game.setView({ ...game.camera, zoom: 3 });
            const strike = (event) =>
              event.cell === id && event.kind === TreeWorkKind.Chop && town.time - event.at < 0.08;
            for (let i = 0; i < 60 && !town.timberEvents.some(strike); i++) town.advance(0.05);
            return zoom;
          }, hit.id);
          await frames(1);
          await page.screenshot({ path: resolve(out, 'odin-felling.png') });
          await page.evaluate((zoom) => {
            const game = goldfantasy.app.gameSession.game;
            game.setView({ ...game.camera, zoom });
          }, zoom);
        }
        assert.ok(
          await page.evaluate(async ({ id, trees }) => {
            const t = goldfantasy.app.gameSession.game.town,
              p = t.folk[0];
            const { heldAmount } = await import('/packages/engine/src/carried-resources.ts');
            const { Product } = await import('/packages/engine/src/building-catalog.ts');
            for (let i = 0; i < 500 && !heldAmount(p, Product.Wood); i++) t.advance(0.1);
            return t.odinPiloted && t.world.tiles[id].trees === trees - 1 && heldAmount(p, Product.Wood) > 0;
          }, hit),
          'Felling gives Odin the wood from the picked tree',
        );
        await page.evaluate(async (at) => {
          const t = goldfantasy.app.gameSession.game.town;
          const { walkOdin } = await import('/packages/engine/src/odin-player.ts');
          if (!walkOdin(t, at)) throw Error('Odin could not return to the shore');
          for (let i = 0; i < 400 && t.folk[0].moving(); i++) t.advance(0.1);
        }, home);
        await frames(3);
      }
      async function startCamp() {
        const slot = 'isolated-solo-worker.sav';
        assert.ok(
          await page.evaluate((slot) => goldfantasy.app.gameSession.command('session.save', slot), slot),
        );
        await page.keyboard.press('c');
        await frames(2);
        const spot = await page.evaluate(async () => {
          const game = goldfantasy.app.gameSession.game,
            town = game.town,
            at = town.world.camp();
          const { project } = await import('/packages/engine/src/geometry.ts');
          const { Tool } = await import('/packages/engine/src/game-tools.ts');
          if (game.tool !== Tool.Camp || game.crew.length !== 1 || game.crew[0] !== town.folk[0].id)
            throw Error('The camp tool needs Odin as its builder');
          return game.camera.toScreen(project(at.x, at.y), game.viewWidth, game.viewHeight);
        });
        await page.mouse.click(spot.x, spot.y);
        await frames(2);
        assert.ok(
          await page.evaluate(async () => {
            const town = goldfantasy.app.gameSession.game.town,
              camp = town.camp(),
              odin = town.folk[0];
            const { Activity } = await import('/packages/engine/src/person.ts');
            return (
              town.odinPiloted &&
              town.folk.length === 1 &&
              !!camp &&
              odin.task === Activity.Building &&
              odin.taskSite === camp.id
            );
          }),
          'Odin takes the placed camp as his construction order',
        );
        assert.ok(
          await page.evaluate((slot) => goldfantasy.app.gameSession.command('session.load', slot), slot),
        );
        await frames(3);
      }
      await frames(4);
      await click('new-game', true);
      await frames(8);
      assert.equal(await page.evaluate(() => goldfantasy.app.intro), 'Saga');
      if (touch) {
        await page.keyboard.press('Escape');
        await frames(28);
      } else {
        const last = await page.evaluate(() => {
          let last = '';
          for (let i = 0; i < 600; i++) {
            goldfantasy.host.render((window.odinClock += 0.15));
            const app = goldfantasy.app,
              caption = app.saga?.caption();
            if (caption?.shown > 0) last = caption.text;
            if (app.current === 'Game' && app.intro === 'None') break;
          }
          return last;
        });
        assert.equal(last, 'They named it... Midgard.');
      }
      const first = await state();
      assert.deepEqual(first.people, ['Odin']);
      assert.deepEqual(first.size, [176, 176]);
      await page.screenshot({ path: resolve(out, touch ? 'odin-kr.png' : 'odin.png') });
      if (!touch) {
        await page.keyboard.down('d');
        await frames(5);
        assert.ok(
          await page.evaluate(() => {
            const game = goldfantasy.app.gameSession.game;
            return game.renderer.figures.get(game.town.folk[0].id).striding;
          }),
          'Odin strides under direct keyboard control',
        );
        await page.keyboard.down('Control');
        await page.keyboard.up('d');
        await page.keyboard.up('Control');
        const moved = await state();
        assert.ok(moved.at.x > first.at.x && moved.at.y < first.at.y, 'WASD moves Odin');
        await frames(5);
        assert.deepEqual((await state()).at, moved.at, 'Odin waits after the last key is released');
        await page.mouse.move(10, 8);
        await frames(2);
        assert.ok((await state()).auto, 'Odin resumes automatically after one second, even with mouse hover');
        await page.keyboard.down('d');
        await page.keyboard.press('h');
        const held = await state();
        assert.ok(held.held, 'H holds Odin directly');
        await page.keyboard.down('d');
        await frames(12);
        assert.deepEqual((await state()).at, held.at);
        await page.keyboard.up('d');
        await click('odin/hold');
        assert.equal((await state()).held, false);
        const foot = await page.evaluate(() => {
          const game = goldfantasy.app.gameSession.game;
          return game.toScreen(game.town.folk[0].position);
        });
        await page.mouse.move(foot.x, foot.y - 5);
        await page.mouse.down();
        await frames(12);
        assert.equal((await state()).auto, false, 'Holding the pointer keeps direct control');
        await page.keyboard.down('Control');
        await page.mouse.up();
        await page.keyboard.up('Control');
        await frames(3);
        assert.equal((await state()).auto, false);
        await frames(4);
        assert.ok((await state()).auto, 'The timer starts when the pointer is released');
        await harvestTree();
        await startCamp();
        await page.keyboard.press('e');
        await frames(2);
        await page.keyboard.press('e');
        await frames(2);
      } else {
        const destination = await page.evaluate(async () => {
          const game = goldfantasy.app.gameSession.game;
          const { project } = await import('/packages/engine/src/geometry.ts');
          const { x, y } = game.town.folk[0].position;
          return game.camera.toScreen(project(x + 2, y - 1), game.viewWidth, game.viewHeight);
        });
        await page.touchscreen.tap(destination.x, destination.y);
        await frames(8);
        const { at } = await state();
        assert.ok(
          Math.hypot(at.x - first.at.x, at.y - first.at.y) > 0.4,
          'A tap walks Odin across the shore',
        );
        await click('odin/hold');
        const held = await state();
        assert.ok(held.held, 'The touch control holds Odin');
        await frames(12);
        assert.deepEqual((await state()).at, held.at);
        await page.screenshot({ path: resolve(out, 'odin-hold-kr.png') });
        await click('odin/hold');
        await frames(3);
        assert.deepEqual((await state()).at, held.at, 'Releasing Hold starts a fresh second');
        await frames(2);
        assert.ok((await state()).auto, 'Odin works on his own again after releasing Hold');
        await harvestTree();
        await click('odin/people');
      }
      const made = await state();
      assert.deepEqual(made.people, ['Odin', 'Askr', 'Embla']);
      assert.equal(made.population, 2);
      assert.ok(!made.buttons.includes('odin/people'));
      if (touch) {
        await click('odin/pilot');
        if ((await state()).buttons.includes('guide-card/ok')) await click('guide-card/ok');
        await frames(12);
        const vitals = await page.evaluate(() => {
          const game = goldfantasy.app.gameSession.game,
            context = game.context;
          if (game.chosen[0] !== game.town.folk[0].id) throw Error('The selected resident must be Odin');
          const text = context.text,
            labels = [];
          context.text = function (bounds, label, ...style) {
            labels.push(label);
            return text.call(this, bounds, label, ...style);
          };
          try {
            goldfantasy.host.render((window.odinClock += 0.16));
          } finally {
            context.text = text;
          }
          return labels
            .filter((label) => /^(Health|Food|Water|Fatigue) \d+%$/.test(label))
            .map((label) => label.split(' ')[0]);
        });
        assert.deepEqual(vitals, ['Health', 'Food', 'Water']);
        await page.screenshot({ path: resolve(out, 'odin-vitals-kr.png') });
      } else {
        const founder = await page.evaluate(async () => {
          const game = goldfantasy.app.gameSession.game;
          const { project } = await import('/packages/engine/src/geometry.ts');
          const person = game.town.folk[1],
            foot = person.position;
          const at = game.camera.toScreen(project(foot.x, foot.y), game.viewWidth, game.viewHeight);
          for (let dy = -8; dy >= -32; dy -= 2) {
            for (const dx of [0, -3, 3, -6, 6]) {
              const screen = { x: at.x + dx, y: at.y + dy };
              const hit = game.renderer.pick(screen);
              if (hit?.kind === 'person' && hit.id === person.id) return { ...screen, id: person.id };
            }
          }
          throw Error('The founder is not visible for selection');
        });
        await page.mouse.click(founder.x, founder.y);
        await frames(2);
        assert.deepEqual(await page.evaluate(() => goldfantasy.app.gameSession.game.chosen), [founder.id]);
        await page.keyboard.press('Shift+O');
        await frames(2);
        await page.keyboard.down('ArrowRight');
        await frames(3);
        await page.keyboard.up('ArrowRight');
        assert.notDeepEqual((await state()).at, made.at);
        const persisted = await page.evaluate(() => {
          const game = goldfantasy.app.gameSession;
          return (
            game.command('session.save', 'isolated-odin.sav') &&
            game.command('session.load', 'isolated-odin.sav')
          );
        });
        assert.ok(persisted);
        await frames(2);
        assert.deepEqual((await state()).people, made.people);
        await page.screenshot({ path: resolve(out, 'settlement.png') });

        // Frame the same district at the same hour, before and after a completed siege.
        await page.keyboard.press('Shift+O');
        await frames(1);
        await page.evaluate(async () => {
          const a = goldfantasy.app.gameSession.game,
            t = a.town;
          const { monsterEntrance } = await import('/packages/engine/src/town-monsters.ts');
          const { project } = await import('/packages/engine/src/geometry.ts');
          const gate = 0,
            site = t.world.sites[gate],
            at = monsterEntrance(site);
          site.discovered = true;
          const p = t.folk[0];
          p.position = t.grid.nearestWalkable(at);
          p.path = [];
          a.paused = true;
          t.reveal(at.x, at.y, 22);
          t.sky.advance(0, 300, 0.25, 0.5);
          const focus = project(at.x, at.y);
          a.setView({ x: focus.x, y: focus.y, zoom: 0.78 });
          ++t.changes;
        });
        await frames(3);
        await page.screenshot({ path: resolve(out, 'dungeon-before.png') });
        await page.evaluate(async () => {
          const t = goldfantasy.app.gameSession.game.town;
          const { advanceSieges } = await import('/packages/engine/src/dungeon-siege.ts');
          t.sieges[0] = {
            health: 0,
            summonAt: t.time - 5,
            reviveAt: t.time + 15,
            guardian: 121,
            village: -1,
          };
          advanceSieges(t);
          if (t.world.purifiedLand.length !== 1 || t.world.purifiedLand[0].gate !== 0)
            throw Error('District was not restored');
        });
        await frames(4);
        await page.screenshot({ path: resolve(out, 'dungeon-purified.png') });
      }
      assert.deepEqual(errors, []);
      console.log(
        touch
          ? 'Korean touch movement, felling and creation passed'
          : 'Desktop movement, felling, ordinary settlement, local purification and saga passed',
      );
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  await server.close();
}
