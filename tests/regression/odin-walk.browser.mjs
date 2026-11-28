// Walks the opening of a new game through real input, on desktop and on the phone layout: Odin alone, a tree
// given life, the camp staked and built by the tree children, then the band.
// Run from the repository root: node tests/regression/odin-walk.browser.mjs [desk|touch]
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const out = resolve('artifacts/regression/odin-walk');
await mkdir(out, { recursive: true });
const only = process.argv[2];
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
const shots = [];
let browser;
try {
  await server.listen();
  browser = await chromium.launch({
    headless: true,
    args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  for (const touch of [false, true]) {
    if (only && (only === 'touch') !== touch) continue;
    const viewport = touch ? { width: 390, height: 780 } : { width: 1200, height: 760 };
    const context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, {
        waitUntil: 'domcontentloaded',
      });
      await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, {
        timeout: 100000,
      });
      await page.evaluate(() => {
        if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
        goldfantasy.host.stop();
        window.odinClock = Math.max(0, goldfantasy.app.lastFrame || 0);
      });
      const frames = (n) =>
        page.evaluate((n) => {
          for (let i = 0; i < n; i++) goldfantasy.host.render((window.odinClock += 0.16));
        }, n);
      const bounds = (id, menu = false) =>
        page.evaluate(
          ({ id, menu }) => {
            const app = goldfantasy.app;
            return (menu ? app.overlay : app.gameSession.game.context).controls.find((c) => c.enabled && c.id === id)
              ?.bounds;
          },
          { id, menu },
        );
      const tapAt = async (x, y) => {
        if (touch) await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
      };
      const click = async (id, menu = false) => {
        const r = await bounds(id, menu);
        assert.ok(r, `Enabled ${id}`);
        await tapAt(r.x + r.w / 2, r.y + r.h / 2);
        await frames(2);
      };
      const dismiss = async () => {
        for (let i = 0; i < 6 && (await bounds('guide-card/ok')); i++) await click('guide-card/ok');
      };
      const state = () =>
        page.evaluate(() => {
          const g = goldfantasy.app.gameSession.game,
            t = g.town,
            o = t.folk[0];
          return {
            people: t.folk.map((p) => p.name),
            at: { ...o.position },
            task: o.task,
            auto: o.autoMode,
            band: [...t.band.members],
            posted: t.band.posted,
            tool: g.tool,
            card: g.globalCard,
            controls: g.context.controls.filter((c) => c.enabled).map((c) => c.id),
          };
        });
      const shot = async (name, label) => {
        const file = (touch ? 'touch-' : 'desk-') + name + '.png';
        await page.screenshot({ path: resolve(out, file) });
        shots.push({ file, label, touch });
      };
      const screenOf = (world) =>
        page.evaluate(async (world) => {
          const g = goldfantasy.app.gameSession.game;
          const { project } = await import('/packages/engine/src/geometry.ts');
          return g.camera.toScreen(project(world.x, world.y), g.viewWidth, g.viewHeight);
        }, world);
      const act = async () => {
        if (touch) await click('odin/act');
        else {
          await page.keyboard.press('e');
          await frames(2);
        }
      };
      await frames(4);
      await click('new-game', true);
      await frames(8);
      assert.equal(await page.evaluate(() => goldfantasy.app.intro), 'Saga');
      if (touch) {
        await page.keyboard.press('Escape');
        await frames(28);
      } else {
        // The saga plays to its last caption and arrives on the shore.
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
        await page.mouse.move(900, 200);
      }
      await frames(3);
      const first = await state();
      assert.deepEqual(first.people, ['Odin']);
      assert.ok(first.controls.includes('odin/build') && first.controls.includes('odin/rally') && first.controls.includes('odin/post'));
      assert.ok(first.controls.includes('odin/stock'), 'The stock has its tile on the dock');
      assert.ok(first.controls.includes('objectives-panel'), 'The quest is shown from the first frame');
      assert.equal(
        await page.evaluate(async () => {
          const { actInReach } = await import('/packages/engine/src/odin-act.ts');
          return actInReach(goldfantasy.app.gameSession.game.town)?.kind ?? null;
        }),
        null,
        'No prompt until Odin is near something',
      );
      await shot('01-first', 'First frame: the guide card, the quest, the dock, and no prompt yet');
      await dismiss();

      // Walk: keys on desktop, a tap on touch.
      if (!touch) {
        await page.keyboard.down('d');
        await frames(6);
        await page.keyboard.up('d');
      } else {
        const to = await screenOf({ x: first.at.x + 2, y: first.at.y - 1 });
        await page.touchscreen.tap(to.x, to.y);
        await frames(10);
      }
      const walked = await state();
      assert.ok(Math.hypot(walked.at.x - first.at.x, walked.at.y - first.at.y) > 0.5, 'Odin walks');
      await frames(30);
      const stood = await state();
      assert.equal(stood.auto, false);
      assert.equal(stood.task, 0, 'Odin stands when nothing is asked of him');

      // Give life: he walks up to a green fir, the prompt says so, and Act turns the tree into a tree child.
      const walkToTree = () =>
        page.evaluate(async () => {
          const g = goldfantasy.app.gameSession.game,
            town = g.town,
            map = town.world,
            p = town.folk[0];
          const { treePosition } = await import('/packages/engine/src/world-map.ts');
          const { distance } = await import('/packages/engine/src/geometry.ts');
          const { walkOdin } = await import('/packages/engine/src/odin-player.ts');
          const { TreeSpecies, treeSpecies } = await import('/packages/engine/src/sprouts.ts');
          const grove = map.tiles
            .flatMap((tile, cell) => {
              const x = cell % map.width(),
                y = Math.floor(cell / map.width());
              if (!tile.trees || treeSpecies(map, x, y, tile.trees - 1) !== TreeSpecies.GreenFir) return [];
              const foot = treePosition(map, x, y, tile.trees - 1);
              return distance(foot, p.position) < 14 ? [{ foot, cell }] : [];
            })
            .sort((a, b) => distance(a.foot, p.position) - distance(b.foot, p.position));
          const { foot } = grove[0];
          walkOdin(town, town.grid.nearestWalkable({ x: foot.x + 0.7, y: foot.y + 0.7 }));
          for (let i = 0; i < 300 && p.moving(); i++) town.advance(0.1);
          return grove[0];
        });
      const settle = (seconds) =>
        page.evaluate((seconds) => {
          const t = goldfantasy.app.gameSession.game.town;
          for (let i = 0; i < seconds * 10; i++) t.advance(0.1);
        }, seconds);
      const prompt = () =>
        page.evaluate(async () => {
          const { actInReach } = await import('/packages/engine/src/odin-act.ts');
          const act = actInReach(goldfantasy.app.gameSession.game.town);
          return act ? [act.kind, act.word, act.note ?? ''] : null;
        });
      await walkToTree();
      await frames(6);
      await dismiss();
      if (!touch) await page.mouse.move(900, 200);
      await frames(2);
      assert.deepEqual(await prompt(), ['wake', 'Give life', '']);
      await shot('02-prompt-tree', 'Beside a green fir: the prompt says Give life and the tree is ringed');
      await act();
      await settle(0.3);
      assert.deepEqual((await state()).people, ['Odin'], 'His spear is on the tree for a moment');
      await frames(1);
      await shot('03-giving', 'Act: Odin holds his spear to the tree');
      await settle(1.2);
      await frames(4);
      await dismiss();
      assert.deepEqual((await state()).people, ['Odin', 'Tree child'], 'The tree is a tree child');
      await shot('03b-tree-child', 'The tree is gone and a tree child stands at its foot, with nothing in its hands yet');
      // Three more, the same way: enough hands for a camp.
      for (let i = 0; i < 3; i++) {
        await walkToTree();
        await frames(2);
        await dismiss();
        await act();
        await settle(1.6);
        await frames(2);
      }
      await dismiss();
      assert.equal((await state()).people.length, 5, 'Each tree gives one at the first level');

      // Build: the menu, the reach, the ghost, the site.
      const home = await page.evaluate(async () => {
        const t = goldfantasy.app.gameSession.game.town;
        const { walkOdin } = await import('/packages/engine/src/odin-player.ts');
        const at = t.grid.nearestWalkable({ x: t.world.camp().x - 3, y: t.world.camp().y + 1 });
        walkOdin(t, at);
        for (let i = 0; i < 400 && t.folk[0].moving(); i++) t.advance(0.1);
        return t.world.camp();
      });
      await frames(6);
      if (touch) await click('odin/build');
      else {
        await page.keyboard.press('b');
        await frames(8);
      }
      await frames(8);
      assert.ok((await state()).card >= 0, 'B opens the build menu');
      await shot('04-build-menu', 'Build: the build menu');
      const camp = (await state()).controls.find((id) => /pick-Camp$/.test(id));
      assert.ok(camp, 'The camp is offered');
      await click(camp);
      await frames(4);
      const spot = await screenOf(home);
      if (!touch) {
        const far = await screenOf({ x: home.x + 13, y: home.y });
        await page.mouse.move(far.x, far.y);
        await frames(3);
        await shot('05-too-far', 'A camp in hand: the reach round Odin, and a ghost beyond it that cannot be staked');
        await page.mouse.click(far.x, far.y);
        await frames(2);
        assert.equal(await page.evaluate(() => goldfantasy.app.gameSession.game.town.placed.length), 0, 'Nothing is staked beyond reach');
        await page.mouse.move(spot.x, spot.y);
        await frames(3);
        await shot('06-ghost', 'The ghost within reach');
        await page.mouse.click(spot.x, spot.y);
      } else {
        await frames(3);
        await shot('06-ghost', 'Touch: the placement reticle and its dock');
        await page.evaluate(async (home) => {
          const g = goldfantasy.app.gameSession.game;
          g.touchPlacement = { ...home };
          g.confirmTouchPlacement();
        }, home);
      }
      await frames(4);
      assert.equal(await page.evaluate(() => goldfantasy.app.gameSession.game.town.placed.length), 1, 'The camp is staked');
      await page.evaluate(() => {
        const t = goldfantasy.app.gameSession.game.town;
        for (let i = 0; i < 80; i++) t.advance(0.1);
      });
      await frames(4);
      await dismiss();
      const building = await page.evaluate(async () => {
        const t = goldfantasy.app.gameSession.game.town;
        const { Activity } = await import('/packages/engine/src/person.ts');
        return { odin: t.folk[0].task, others: t.folk.slice(1).filter((p) => p.task === Activity.Building).length };
      });
      assert.equal(building.odin, 0, 'Odin does not join by himself');
      assert.ok(building.others > 0, 'The tree children build the camp unasked');
      await shot('07-children-build', 'The camp is built by the tree children alone; beside it the prompt says Build');
      // Each took the tool of its work from Odin's stock: nobody at work holds a weapon, and whoever the share takes
      // along holds one.
      const tools = await page.evaluate(async () => {
        const t = goldfantasy.app.gameSession.game.town;
        const { heldGear, stockRows } = await import('/packages/engine/src/odin-stock.ts');
        const kinds = (follow) => t.folk.slice(1).filter((p) => t.band.has(p.id) === follow).flatMap((p) => heldGear(p).map((item) => item.category));
        return { work: kinds(false), band: kinds(true), hands: stockRows(t).reduce((sum, row) => sum + row.hands, 0) };
      });
      assert.ok(tools.hands > 0 && tools.work.length > 0 && tools.work.every((category) => category === 'tool'), 'Workers hold tools from the stock: ' + JSON.stringify(tools));
      assert.ok(tools.band.every((category) => category !== 'tool'), 'Whoever follows gave its tool back: ' + JSON.stringify(tools));
      // The stock: I, or its tile on the dock.
      if (touch) await click('odin/stock');
      else {
        await page.keyboard.press('i');
        await frames(2);
      }
      assert.ok((await state()).controls.includes('stock-panel/close'), 'The stock opens');
      await shot('07a-stock', "Odin's stock: every item, how many lie in stock and how many are in hands");
      await click('stock-panel/close');
      assert.ok(!(await state()).controls.includes('stock-panel/close'), 'And closes');
      const built = await page.evaluate(() => {
        const t = goldfantasy.app.gameSession.game.town;
        for (let i = 0; i < 2400 && !t.camp()?.built(); i++) t.advance(0.1);
        return !!t.camp()?.built();
      });
      assert.ok(built, 'They finish it by themselves');
      await frames(4);
      await dismiss();
      await shot('07b-camp-built', 'The camp stands; the count and the room beside the Log button');

      // The band.
      await page.evaluate(async () => {
        const t = goldfantasy.app.gameSession.game.town;
        const { TreeSpecies, makeSprout } = await import('/packages/engine/src/sprouts.ts');
        const at = t.folk[0].position;
        // Two more stand by him: a quarter of so few takes nobody along until the player takes more.
        for (const dx of [-0.8, 0.8]) makeSprout(t, TreeSpecies.RussetFir, t.grid.nearestWalkable({ x: at.x + dx, y: at.y + 0.6 }));
      });
      // A quarter of so few takes nobody along; the player takes more until two follow.
      for (let i = 0; i < 3 && (await state()).band.length < 2; i++) {
        if (touch) await click('odin/share-more');
        else {
          await page.keyboard.press('x');
          await frames(2);
        }
      }
      const taken = (await state()).band;
      assert.ok(taken.length >= 2, 'Taking more of them along brings a band: ' + taken);
      // Following Odin they gave their tools back and took the stock's two weapons.
      const arms = await page.evaluate(async () => {
        const t = goldfantasy.app.gameSession.game.town;
        const { heldGear } = await import('/packages/engine/src/odin-stock.ts');
        for (let i = 0; i < 3; i++) t.advance(0.1);
        return t.folk.slice(1).filter((p) => t.band.has(p.id)).flatMap((p) => heldGear(p).map((item) => item.id)).sort();
      });
      assert.deepEqual(arms, ['short-bow', 'wooden-sword'], 'The band holds the weapons of the stock and no tools');
      await shot('08-rally-answer', 'Rally: how many answered, beside Odin');
      await page.evaluate(async () => {
        const t = goldfantasy.app.gameSession.game.town;
        const { walkOdin } = await import('/packages/engine/src/odin-player.ts');
        const p = t.folk[0];
        walkOdin(t, t.grid.nearestWalkable({ x: p.position.x - 6, y: p.position.y + 4 }));
        for (let i = 0; i < 120; i++) t.advance(0.1);
      });
      await frames(6);
      await shot('09-band-follows', 'The band follows: a ring under each fighter, the count on Rally');
      if (touch) await click('odin/post');
      else {
        await page.keyboard.press('g');
        await frames(2);
      }
      assert.equal((await state()).posted, true, 'Post holds the band');
      await page.evaluate(async () => {
        const t = goldfantasy.app.gameSession.game.town;
        const { walkOdin } = await import('/packages/engine/src/odin-player.ts');
        const p = t.folk[0];
        walkOdin(t, t.grid.nearestWalkable({ x: p.position.x + 4, y: p.position.y + 1 }));
        for (let i = 0; i < 60; i++) t.advance(0.1);
      });
      await frames(6);
      await shot('10-band-posted', 'Posted: the standard marks the line; Odin has walked on');
      if (touch) await click('odin/rally');
      else {
        await page.keyboard.press('f');
        await frames(2);
      }
      const foe = await page.evaluate(async () => {
        const g = goldfantasy.app.gameSession.game,
          t = g.town,
          p = t.folk[0];
        const { Monster } = await import('/packages/engine/src/person.ts');
        const m = new Monster(t.nextMonster++, 0, t.grid.nearestWalkable({ x: p.position.x + 4, y: p.position.y - 2 }));
        m.health = m.vigor = 900;
        m.ready = t.clock() + 1000;
        t.reveal(m.position.x, m.position.y, 4);
        t.beasts.push(m);
        for (let i = 0; i < 30; i++) t.advance(0.1);
        return { id: m.id, at: m.position };
      });
      await frames(4);
      if (touch) await act();
      else {
        const at = await page.evaluate(async (foe) => {
          const g = goldfantasy.app.gameSession.game;
          const { project } = await import('/packages/engine/src/geometry.ts');
          const live = g.town.creature(foe.id).position;
          const base = g.camera.toScreen(project(live.x, live.y), g.viewWidth, g.viewHeight);
          for (let dy = 6; dy >= -60; dy -= 3)
            for (const dx of [0, -4, 4, -8, 8, -14, 14]) {
              const hit = g.renderer.pick({ x: base.x + dx, y: base.y + dy });
              if (hit?.kind === 'monster' && hit.id === foe.id) return { x: base.x + dx, y: base.y + dy };
            }
          throw Error('The monster cannot be picked');
        }, foe);
        await page.mouse.click(at.x, at.y);
        await frames(2);
      }
      const focus = await page.evaluate(async (id) => {
        const t = goldfantasy.app.gameSession.game.town;
        const { Activity } = await import('/packages/engine/src/person.ts');
        return { on: t.folk.filter((p) => p.ordered && p.task === Activity.Fighting && p.taskSite === id).length, band: t.band.members.length };
      }, foe.id);
      assert.ok(focus.band >= 2 && focus.on === focus.band + 1, 'Odin and all who follow focus the monster: ' + JSON.stringify(focus));
      await page.evaluate(() => {
        const t = goldfantasy.app.gameSession.game.town;
        for (let i = 0; i < 25; i++) t.advance(0.1);
      });
      await frames(4);
      await shot('11-focus', touch ? 'Act on a monster in reach: Odin and the band strike it together' : 'A click on a monster: Odin and the band strike it together');
      assert.deepEqual(errors, []);
      console.log(touch ? 'touch walk passed' : 'desktop walk passed');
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
