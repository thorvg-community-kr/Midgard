import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';
import { benchmarkSettings, comparisonModes, mixedCount } from './benchmark-settings.ts';

const root = resolve(import.meta.dirname, '../..');
const out = resolve(root, 'artifacts/sprout-rig');
await mkdir(out, { recursive: true });
const server = await createServer({
  root, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  plugins: [{
    name: 'sprout-capture',
    configureServer(vite) {
      vite.middlewares.use('/sprout-game', (_req, res) => {
        res.setHeader('Content-Type', 'text/html');
        res.end('<!doctype html><meta charset="utf-8"><title>Midgard rig capture</title><style>body{margin:0}canvas{display:block;width:100vw!important;height:100vh!important}</style><canvas id="world"></canvas>');
      });
    },
  }],
});
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({
    headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  const context = await browser.newContext({
    viewport: { width: 1100, height: 760 }, deviceScaleFactor: 1, reducedMotion: 'reduce',
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/sprout-game`);
  const game = await page.evaluate(async () => {
    const [
      { startNativeGame }, { beginGiveLife, makeSprout, TreeSpecies }, { odinOf }, { treePosition },
      { point, project, distance }, { ModularSproutFigure }, { Activity, TreeWorkKind },
      { makingTiming, sproutHand }, { harvestSwingPeriod, harvestDuration, harvestTiming }, { unitTypes },
    ] = await Promise.all([
      import('/apps/web/src/native/bootstrap.ts'),
      import('/packages/engine/src/sprouts.ts'),
      import('/packages/engine/src/odin-player.ts'),
      import('/packages/engine/src/world-map.ts'),
      import('/packages/engine/src/geometry.ts'),
      import('/packages/native-renderer/src/sprout-modular-figure.ts'),
      import('/packages/engine/src/person.ts'),
      import('/packages/native-renderer/src/world-sprouts.ts'),
      import('/packages/engine/src/work-timing.ts'),
      import('/packages/engine/src/unit-types.ts'),
    ]);
    const runtime = await startNativeGame(
      document.querySelector('#world'), { titleScreen: false, world: 'Random', seed: 1 }, 'gl', undefined, false,
    );
    const isLeftRig = sprite => sprite?.figure instanceof ModularSproutFigure && sprite.figure.primary === 'left';
    runtime.host.stop();
    const game = runtime.app.game, town = game.town, odin = odinOf(town);
    game.paused = true;
    runtime.app.command('session.world-only', 'on');
    game.guide.quietUntil = Infinity;
    let time = 0;
    const render = () => {
      game.render(window.innerWidth, window.innerHeight, time += 1 / 60, false, .25, -1, true);
      runtime.host.present();
    };
    const view = (foot, zoom, offset = 0) => {
      const screen = project(foot.x, foot.y);
      game.setView({ x: screen.x, y: screen.y + offset, zoom });
      render();
    };
    const trees = () => town.world.tiles.flatMap((tile, cell) => {
      const x = cell % town.world.width(), y = Math.floor(cell / town.world.width());
      return tile.trees ? [{ cell, at: treePosition(town.world, x, y, tile.trees - 1) }] : [];
    });
    const start = trees().filter(tree => distance(odin.position, tree.at) < 9)
      .sort((a, b) => distance(odin.position, a.at) - distance(odin.position, b.at))
      .find(tree => beginGiveLife(town, tree.cell));
    if (!start) throw new Error('No tree near the founding shore accepted Give life.');
    for (let i = 0; i < 800 && town.folk.length < 2; i++) town.advance(1 / 60);
    const child = town.folk.find(person => person !== odin);
    const birth = town.treeEvents().find(event => event.kind === TreeWorkKind.Wake);
    if (!child || !birth) throw new Error('Odin did not bring the first tree child to life.');
    view(child.position, 7, -4);
    for (let i = 0; town.clock() - birth.at < makingTiming.down + makingTiming.stand + makingTiming.hop * .39 && i < 120; i++)
      town.advance(1 / 60);
    render();
    let sprite = game.renderer.sprouts.get(child.id);
    if (!isLeftRig(sprite) || sprite.clip !== 'hop')
      throw new Error('The newborn did not use the left-hand rig for its hop.');
    window.capture = {
      runtime,
      wide() {
        while (town.clock() - birth.at < makingTiming.down + makingTiming.stand + makingTiming.hop + .15)
          town.advance(1 / 60);
        const focus = point((odin.position.x + child.position.x) / 2, (odin.position.y + child.position.y) / 2);
        view(focus, 1.4, -35);
      },
      chop() {
        const nearby = trees().filter(tree => distance(child.position, tree.at) < 6)
          .sort((a, b) => distance(child.position, a.at) - distance(child.position, b.at));
        const target = nearby.find(tree => town.orderChop([child.id], tree.cell));
        if (!target) throw new Error('No nearby tree accepted a normal felling order.');
        const duration = harvestDuration(child, false), period = harvestSwingPeriod(duration);
        for (let i = 0; i < 540; i++) {
          const elapsed = town.clock() - (child.until - duration);
          const work = child.activity === Activity.Felling && !child.moving() && elapsed >= 0;
          if (work && elapsed % period >= harvestTiming.impact) break;
          town.advance(1 / 60);
        }
        // Keep the work tree and make a clear foreground for the rendering study.
        for (const tree of trees()) {
          if (tree.cell === child.tree || distance(child.position, tree.at) > 4.5) continue;
          town.world.tiles[tree.cell].trees = 0;
        }
        town.animals.length = 0;
        child.position = point(child.position.x + .2, child.position.y + .2);
        ++town.changes;
        view(child.position, 9, -4);
        // The first rendered displacement after simulation catches up is a step. Let it settle.
        render();
        sprite = game.renderer.sprouts.get(child.id);
        if (!isLeftRig(sprite) || sprite.clip !== 'axe') {
          const reason = { clip: sprite?.clip, shown: sprite?.shown, activity: child.activity, tree: child.tree,
            path: child.path.length, position: child.position, drawn: sprite?.at, clock: town.clock() };
          throw new Error(`The game did not use the left-hand axe clip: ${JSON.stringify(reason)}`);
        }
        return { clip: sprite.clip, phase: sprite.pose.phase, facing: Math.sign(sprite.paint.matrix[0]) };
      },
      roster() {
        const centers = [odin.position, town.world.camp(), child.position];
        const rows = centers.map(center => unitTypes.map((_, i) => {
          const offset = (i - 2) * .45;
          return point(center.x + offset, center.y - offset);
        }));
        const feet = rows.find(row => row.every(at => town.grid.walkable(at)));
        if (!feet) throw new Error('No space for the five unit types on the founding shore.');
        const center = feet[2];
        const species = [TreeSpecies.GreenFir, TreeSpecies.RussetFir, TreeSpecies.SnowTree, TreeSpecies.Snag];
        const kinds = unitTypes.map(({ id }, i) => {
          const tree = species[i % species.length];
          const person = makeSprout(town, tree, feet[i], id);
          person.activity = id === 'worker' ? Activity.Roadwork : Activity.Fighting;
          person.ready = town.clock() + .3;
          return { id, person, tree };
        });
        for (const tree of trees()) {
          if (distance(center, tree.at) < 7) town.world.tiles[tree.cell].trees = 0;
        }
        odin.position = point(center.x + 1.8, center.y + 1.8);
        child.position = point(center.x + 1.8, center.y + 2.1);
        ++town.changes;
        view(center, 6, -4);
        return kinds.map(({ id, person, tree }) => {
          const sprite = game.renderer.sprouts.get(person.id);
          if (!isLeftRig(sprite) || !sprite.shown || sprite.wears.type !== id || sprite.wears.tree !== tree)
            throw new Error(`The game did not draw a left-hand ${id} with the birth tree dye ${tree}.`);
          const gear = sproutHand(person, id === 'worker' ? 'construction' : null, id !== 'worker');
          return { role: id, clip: sprite.clip, name: gear?.name, portrait: sprite.wears.person,
            tree: sprite.wears.tree, hand: sprite.figure.primary };
        });
      },
    };
    return { seed: town.world.seed(), child: child.id, birth: sprite.clip, phase: sprite.pose.phase, time: town.clock() };
  });
  await page.screenshot({ path: resolve(out, 'game-hop.png'), clip: { x: 236, y: 125, width: 628, height: 400 } });
  await page.evaluate(() => window.capture.wide());
  await page.screenshot({ path: resolve(out, 'game-wide.png'), clip: { x: 220, y: 146, width: 660, height: 400 } });
  game.chop = await page.evaluate(() => window.capture.chop());
  await page.screenshot({ path: resolve(out, 'game-detail.png'), clip: { x: 220, y: 146, width: 660, height: 400 } });
  game.roster = await page.evaluate(() => window.capture.roster());
  assert.deepEqual(game.roster.map(unit => unit.role), ['worker', 'warrior', 'archer', 'mage', 'breaker']);
  const [worker, warrior, archer, mage, breaker] = game.roster;
  assert.deepEqual([worker.clip, archer.clip, mage.clip, breaker.clip], ['dig', 'bow', 'cast', 'maul']);
  assert.ok(['thrust', 'axe', 'cut'].includes(warrior.clip));
  await page.screenshot({ path: resolve(out, 'game-roster.png'), clip: { x: 100, y: 275, width: 900, height: 174 } });
  await page.evaluate(() => window.capture.runtime.dispose());
  console.log('Game:', game);

  await page.goto(pathToFileURL(resolve(out, 'index.html')).href);
  await page.waitForFunction(() => window.sproutReview || document.querySelector('#status').hasAttribute('data-error'));
  assert.equal(await page.locator('#status[data-error]').count(), 0, await page.locator('#status').textContent());
  const checks = [['idle', 0], ['walk', .62], ['run', .13], ['run', .33], ['hop', .39], ['axe', .42]];
  for (const [clip, phase] of checks) {
    await page.evaluate(([clip, phase]) => window.sproutReview.seek(clip, phase), [clip, phase]);
    await page.locator('.canvas-wrap').screenshot({ path: resolve(out, `compare-${clip}-${phase}.png`) });
  }
  const frameCheck = await page.evaluate(() => window.sproutReview.inspectFrames());
  for (const row of frameCheck) {
    assert.ok(row.silhouette >= .995 && row.lower >= .995 && row.paintOrder >= .995, JSON.stringify(row));
    assert.ok((row.capeContinuity ?? 1) >= .98, JSON.stringify(row));
  }
  await writeFile(resolve(out, 'frame-check.json'), JSON.stringify(frameCheck, null, 2) + '\n');
  console.log('Lottie frames:', frameCheck);
  const timings = [];
  if (!process.argv.includes('--skip-benchmark')) {
    for (const count of benchmarkSettings.counts) {
      for (const mode of ['cels', ...comparisonModes]) {
        const row = await page.evaluate(([mode, count]) => window.sproutReview.benchmark(mode, count), [mode, count]);
        timings.push(row);
        console.log('Benchmark:', row);
      }
    }
    const mixed = await page.evaluate(count => window.sproutReview.benchmark('mixed', count), mixedCount);
    timings.push(mixed);
    console.log('Benchmark:', mixed);
    const source = `Headless Chromium ${browser.version()}`;
    await writeFile(resolve(out, 'measurements.json'), JSON.stringify({ source, game, timings }, null, 2) + '\n');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
