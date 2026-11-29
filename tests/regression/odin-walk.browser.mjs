// Walks the opening of a new game through real input, on desktop and on the phone layout: Odin alone, a tree
// given life, the camp staked and built by the tree children, then the band.
// Run from the repository root: node tests/regression/odin-walk.browser.mjs [desk|touch]
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve('artifacts/regression/odin-walk');
await mkdir(out, { recursive: true });
const only = process.argv[2];
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
const shots = [];
let browser;
try {
  await listenLocal(server);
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
      // The arc beside Odin waits for Q (on touch its handle beside Act); every key works without it.
      assert.ok(!first.controls.includes('odin/build') && !first.controls.includes('odin/rally'), 'The arc begins hidden');
      assert.equal(first.controls.includes('odin/arc'), touch, 'Touch has the arc\'s handle');
      if (touch) await click('odin/arc');
      else {
        await page.keyboard.press('q');
        await frames(2);
      }
      const shown = await state();
      // Call and Post stand dimmed while no tree child lives: only what can be pressed is listed.
      assert.ok(shown.controls.includes('odin/build') && shown.controls.includes('odin/inventory') && !shown.controls.includes('odin/rally'), 'Q shows the arc');
      assert.ok(!shown.controls.includes('odin/stock'), 'There is no stock in the arc');
      assert.ok(first.controls.includes('objectives-panel'), 'The quest is shown from the first frame');
      assert.equal(
        await page.evaluate(async () => {
          const { actInReach } = await import('/packages/engine/src/odin-act.ts');
          return actInReach(goldfantasy.app.gameSession.game.town)?.kind ?? null;
        }),
        null,
        'No prompt until Odin is near something',
      );
      await shot('01-first', 'First frame: the guide card, the quest, the arc shown by Q, and no prompt yet');
      await dismiss();

      // Walk: keys on desktop, a tap on touch.
      if (!touch) {
        // Long enough for his steady gait to come up to pace.
        await page.keyboard.down('d');
        await frames(10);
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
      if (!touch) {
        // D held, a click to his left walks him there. An autonomous birth can open a guide while he is standing.
        const across = (at) => at.x - at.y;
        await page.keyboard.down('d');
        await frames(2);
        await dismiss();
        const from = (await state()).at;
        const spot = await page.evaluate(async (from) => {
          const g = goldfantasy.app.gameSession.game, t = g.town;
          const { project } = await import('/packages/engine/src/geometry.ts');
          for (const distance of [1.2, 1.6, 2]) for (const offset of [0, -0.65, 0.65, -1.2, 1.2]) {
            const target = t.grid.nearestWalkable({ x: from.x - distance + offset, y: from.y + distance + offset });
            const screen = g.camera.toScreen(project(target.x, target.y), g.viewWidth, g.viewHeight);
            if (target.x - target.y > from.x - from.y - 1.5 || screen.x < 8 || screen.x > g.viewWidth - 8
              || screen.y < 8 || screen.y > g.viewHeight - 8 || g.context.controlAt(screen.x, screen.y)) continue;
            if (!g.renderer.pick(screen)) return screen;
          }
          return null;
        }, from);
        assert.ok(spot, 'The click-walk starts on exposed ground to his left');
        await page.mouse.click(spot.x, spot.y);
        const seen = [];
        for (let i = 0; i < 16; i++) {
          await frames(1);
          seen.push(across((await state()).at));
        }
        await page.keyboard.up('d');
        const least = Math.min(...seen);
        assert.ok(least < across(from) - 1, 'The click walks him left while D is held');
        assert.ok(seen.at(-1) > least + 0.5, 'After the click-walk the held D steers him again');
        await page.mouse.move(900, 200);
      }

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
      // Left be, Odin gives trees life on his own as well: count from what stands before the press.
      const before = (await state()).people.length;
      await act();
      await settle(0.3);
      assert.equal((await state()).people.length, before, 'His spear is on the tree for a moment');
      await frames(1);
      await shot('03-giving', 'Act: Odin holds his spear to the tree');
      await settle(1.2);
      await frames(4);
      await dismiss();
      const people = (await state()).people;
      assert.ok(people.length > before && people.slice(1).every((name) => name === 'Tree child'), 'The tree is a tree child');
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
      // Odin gives trees life on his own between the presses too: at least four, enough hands for a camp.
      assert.ok((await state()).people.length >= 5, 'Four tree children at the least');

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
        await shot('06-ghost', 'Touch: the placement reticle and its panel beside the arc');
        await page.evaluate(async (home) => {
          const g = goldfantasy.app.gameSession.game;
          g.touchPlacement = { ...home };
          g.confirmTouchPlacement();
        }, home);
      }
      await frames(4);
      assert.equal(await page.evaluate(() => goldfantasy.app.gameSession.game.town.placed.length), 1, 'The camp is staked');
      // Tree children carry one at a time, so a builder is often off fetching its one: wait for the first to take
      // the camp up rather than sampling one moment.
      const building = await page.evaluate(async () => {
        const t = goldfantasy.app.gameSession.game.town;
        const { Activity } = await import('/packages/engine/src/person.ts');
        const others = () => t.folk.slice(1).filter((p) => p.task === Activity.Building).length;
        let steps = 0;
        for (; steps < 300 && (steps < 80 || !others()); steps++) t.advance(0.1);
        return { odin: t.folk[0].task === Activity.Building, others: others(), seconds: steps / 10 };
      });
      console.log('camp taken up after', building.seconds, 's');
      await frames(4);
      await dismiss();
      // Left be, Odin does what Act would do (`odin-on-his-own.ts`), building among them; the tree children build unasked.
      assert.ok(building.others > 0, 'The tree children build the camp unasked');
      await shot('07-children-build', 'The tree children build the camp unasked; beside it the prompt says Build');
      // Each is born with the wooden tools of work and holds no weapon.
      const tools = await page.evaluate(async () => {
        const t = goldfantasy.app.gameSession.game.town;
        const { heldGear } = await import('/packages/engine/src/sprout-gear.ts');
        return t.folk.slice(1).map((p) => heldGear(p).map((item) => item.id).sort().join('+'));
      });
      assert.ok(tools.length > 0 && tools.every((held) => held === 'wooden-axe+wooden-mallet+wooden-pick+wooden-shovel'), 'Born with wooden tools: ' + JSON.stringify(tools));
      const built = await page.evaluate(() => {
        const t = goldfantasy.app.gameSession.game.town;
        for (let i = 0; i < 2400 && !t.camp()?.built(); i++) t.advance(0.1);
        return !!t.camp()?.built();
      });
      assert.ok(built, 'They finish it by themselves');
      await frames(4);
      await dismiss();
      await shot('07b-camp-built', 'The camp stands; the count and the room beside the Log button');

      // A level gained: the game stops and the cards come at once; nothing puts them off.
      await page.evaluate(() => {
        const t = goldfantasy.app.gameSession.game.town,
          odin = t.folk[0];
        t.rewardExperience(odin, odin.experienceForLevels(odin.level, 1) - odin.experience);
      });
      await frames(10);
      const cards = () =>
        page.evaluate(async () => {
          const g = goldfantasy.app.gameSession.game;
          const { perkOffer } = await import('/packages/engine/src/odin-perks.ts');
          return { paused: g.paused, cards: perkOffer(g.town)?.cards.map((row) => row.id) ?? [], tool: g.tool };
        });
      const offer = await cards();
      assert.equal(offer.paused, true, 'A level gained stops the game');
      // The cards are dealt on the interface's own clock, which is the wall clock here.
      for (let i = 0; i < 60 && !(await bounds('perk-cards/card-2/take')); i++) {
        await page.waitForTimeout(50);
        await frames(1);
      }
      assert.ok(await bounds('perk-cards/card-0/take'), 'The cards are open at once');
      await page.keyboard.press('Escape');
      await frames(2);
      assert.ok(await bounds('perk-cards/card-0/take'), 'Esc does not put the choice off');
      await shot('07c-level-cards', 'A level gained: the world dimmed, the cards dealt, the game stopped');
      const homes = offer.cards.indexOf('set:homes');
      assert.ok(homes >= 0, 'Homes is offered: ' + offer.cards);
      await click(`perk-cards/card-${homes}/take`);
      // Odin may have gained more than one level by now (his blows fell the first raiders): every waiting choice is
      // taken before play goes on, as a player would; a card that opens no building leaves the tent in hand.
      for (let more = 0; more < 4; more++) {
        for (let i = 0; i < 40 && (await cards()).paused && !(await bounds('perk-cards/card-0/take')); i++) {
          await page.waitForTimeout(50);
          await frames(1);
        }
        const waiting = await cards();
        if (!waiting.paused || !waiting.cards.length) break;
        const plain = waiting.cards.findIndex((id) => !id.startsWith('set:'));
        await click(`perk-cards/card-${Math.max(0, plain)}/take`);
      }
      for (let i = 0; i < 40 && (await cards()).paused; i++) {
        await page.waitForTimeout(50);
        await frames(1);
      }
      const chosen = await cards();
      assert.equal(chosen.paused, false, 'Play goes on after the choice');
      // 5 is `Tool.Tent`.
      assert.equal(chosen.tool, 5, 'Homes chosen puts the tent in hand');
      await shot('07d-tent-in-hand', 'Homes chosen: the tent is in hand at once');
      await page.evaluate(() => goldfantasy.app.gameSession.game.selectTool(0));
      await frames(2);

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
      // Following Odin they keep what they were born with: nothing is handed out.
      const arms = await page.evaluate(async () => {
        const t = goldfantasy.app.gameSession.game.town;
        const { heldGear } = await import('/packages/engine/src/sprout-gear.ts');
        for (let i = 0; i < 3; i++) t.advance(0.1);
        return t.folk.slice(1).filter((p) => t.band.has(p.id)).flatMap((p) => heldGear(p).filter((item) => item.category !== 'tool'));
      });
      assert.deepEqual(arms, [], 'The band holds no weapons nobody made');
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
      const foe = await page.evaluate(async (touch) => {
        const g = goldfantasy.app.gameSession.game,
          t = g.town,
          p = t.folk[0];
        const { Monster } = await import('/packages/engine/src/person.ts');
        // The raid stream never stops: a raider already at hand would be Act's nearer target, so it is taken away.
        for (let i = t.beasts.length - 1; i >= 0; i--)
          if (Math.hypot(t.beasts[i].position.x - p.position.x, t.beasts[i].position.y - p.position.y) < 14) t.beasts.splice(i, 1);
        const m = new Monster(t.nextMonster++, 0, t.grid.nearestWalkable({ x: p.position.x + 4, y: p.position.y - 2 }));
        m.health = m.vigor = 900;
        m.ready = t.clock() + 1000;
        t.reveal(m.position.x, m.position.y, 4);
        t.beasts.push(m);
        // A monster notices only whom it can reach: left be, it wanders about its home and Odin goes about his work.
        // It is set down again where Act reaches it from where Odin now stands.
        for (let i = 0; i < 30; i++) t.advance(0.1);
        if (touch) {
          m.position = t.grid.nearestWalkable({ x: p.position.x + 4, y: p.position.y - 2 });
        } else {
          // Stage the click on visible ground. At the playable zoom the old fixed offset can be outside the window.
          const { project } = await import('/packages/engine/src/geometry.ts');
          const spots = [[4, -2], [-3, 2], [-2, -3], [2, 3], [-4, 0], [0, 4], [0, -4], [4, 0]]
            .map(([dx, dy]) => t.grid.nearestWalkable({ x: p.position.x + dx, y: p.position.y + dy }))
            .filter(at => Math.hypot(at.x - p.position.x, at.y - p.position.y) < 8)
            .map(at => ({ at, screen: g.camera.toScreen(project(at.x, at.y), g.viewWidth, g.viewHeight) }))
            .filter(({ screen }) => screen.x > 28 && screen.x < g.viewWidth - 28 && screen.y > 60 && screen.y < g.viewHeight - 60
              && !g.context.controlAt(screen.x, screen.y - 12) && !g.renderer.pick({ x: screen.x, y: screen.y - 12 }))
            .sort((a, b) => Math.hypot(a.screen.x - g.viewWidth / 2, a.screen.y - g.viewHeight / 2)
              - Math.hypot(b.screen.x - g.viewWidth / 2, b.screen.y - g.viewHeight / 2));
          if (!spots.length) throw Error('The staged monster needs exposed ground within Act reach');
          m.position = spots[0].at;
        }
        m.path = [];
        m.home = { ...m.position };
        t.reveal(m.position.x, m.position.y, 4);
        return { id: m.id, at: m.position };
      }, touch);
      await frames(4);
      if (touch) await act();
      else {
        const at = await page.evaluate(async (foe) => {
          const g = goldfantasy.app.gameSession.game;
          const { project } = await import('/packages/engine/src/geometry.ts');
          const live = g.town.creature(foe.id).position;
          const base = g.camera.toScreen(project(live.x, live.y), g.viewWidth, g.viewHeight);
          for (let dy = 6; dy >= -60; dy -= 3)
            // Wide enough to reach past the Act tag when Odin, on his own, has stepped up to the monster.
            for (const dx of [0, -4, 4, -8, 8, -14, 14, -20, 20]) {
              const hit = g.renderer.pick({ x: base.x + dx, y: base.y + dy });
              if (hit?.kind === 'monster' && hit.id === foe.id && !g.context.controlAt(base.x + dx, base.y + dy))
                return { x: base.x + dx, y: base.y + dy };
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
