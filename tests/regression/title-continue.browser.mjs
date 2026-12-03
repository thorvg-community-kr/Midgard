// Exercise Continue from a real autosave, including a return to the title during the saga's dissolve.
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

let server, browser;
try {
  server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
  await server.listen();
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=11`);
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 120000 });
  const startupError = await page.locator('#startup-error').allTextContents();
  assert.deepEqual(startupError, [], 'The native runtime starts');
  await page.evaluate(() => {
    const { app, host } = goldfantasy;
    if (host.canvas.renderer !== 'gl') throw Error('Expected the WebGL title');
    host.stop();
    let time = app.lastFrame;
    window.tick = () => host.render(time += 0.05);
    tick();
  });
  const click = async id => {
    const point = await page.evaluate(id => {
      const bounds = goldfantasy.app.overlay.controls.find(control => control.id === id)?.bounds;
      if (!bounds) throw Error(`Missing control ${id}`);
      return { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 };
    }, id);
    await page.mouse.click(point.x, point.y);
  };
  await click('new-game');
  const savedHour = await page.evaluate(async () => {
    const app = goldfantasy.app;
    for (let i = 0; i < 16; i++) tick();
    if (!app.saga) throw Error('Expected the new-game saga');
    app.command('scene.skip-saga');
    tick();
    const session = app.gameSession, command = session.command.bind(session);
    window.writes = [];
    session.command = (id, path) => {
      if (id === 'session.save' || id === 'session.save-later') writes.push([id, path]);
      return command(id, path);
    };
    const town = app.gameSession.game.state();
    const { firstNightLength, stepRounds } = await import('/packages/engine/src/raid-rounds.ts');
    const { beyond } = await import('/packages/engine/src/gate-progression.ts');
    stepRounds(town, beyond);
    town.time += firstNightLength + 1;
    for (let i = 0; !app.autosaveOfRun && i < 10; i++) tick();
    if (!app.autosaveOfRun || !app.property('world.hour', 17.5)) throw Error('Expected a round-start save');
    return app.properties().find(p => p.id === 'world.hour').value;
  });
  await click('settings');
  await page.evaluate(() => tick());
  await click('settings/title');
  await page.evaluate(() => tick());
  await click('continue');
  const result = await page.evaluate(() => {
    const app = goldfantasy.app;
    for (let i = 0; i < 52; i++) {
      tick();
      if (app.saga) throw Error('Continue replayed the new-game saga');
    }
    return { playing: app.command('scene.is-game'), transitioning: app.command('scene.is-transitioning'),
      hour: app.properties().find(p => p.id === 'world.hour')?.value };
  });
  assert(result.playing && !result.transitioning, 'One press takes the player back into the saved game');
  assert(Math.abs(result.hour - savedHour) < 0.15, 'The saved hour survives Continue');
  const check = await page.evaluate(async () => {
    const { app, files } = goldfantasy, session = app.gameSession;
    const { finishPendingSaves } = await import('/apps/web/src/native/game-application.ts');
    const { roundOutlook } = await import('/packages/engine/src/raid-rounds.ts');
    const auto = app.slotPath(-1), manual = app.slotPath(2);
    await finishPendingSaves(files);
    const initial = JSON.parse(files.readSync(auto)).boundary;
    document.dispatchEvent(new Event('visibilitychange'));
    tick();
    const leftTitle = [...writes];
    if (!app.command('session.save', '3')) throw Error('Manual save failed');
    const manualSave = JSON.parse(files.readSync(manual));
    if (!session.command('session.load', manual)) throw Error('Manual load failed');
    const manualPhase = roundOutlook(session.game.state())?.phase;
    if (!session.command('session.load', auto)) throw Error('Checkpoint load failed');
    const restored = roundOutlook(session.game.state());
    tick();
    tick();
    return { auto, manual, initial, leftTitle, manualBoundary: manualSave.boundary, manualPhase, restored, writes };
  });
  assert.deepEqual(check.leftTitle, [['session.save-later', check.auto]], 'The round starts once; leaving and returning write nothing');
  assert.deepEqual(check.initial, { round: 1, phase: 'round' });
  assert.deepEqual(check.writes, [...check.leftTitle, ['session.save', check.manual]]);
  assert.equal(check.manualBoundary, undefined);
  assert.equal(check.manualPhase, undefined);
  assert.deepEqual([check.restored.round, check.restored.phase, check.restored.since, check.restored.left], [1, 'round', 0, 0]);
  await page.evaluate(() => goldfantasy.files.sync());
  const reopened = await page.context().newPage();
  try {
    const url = new URL(page.url());
    url.searchParams.set('seed', '97');
    await reopened.goto(url.href);
    await reopened.waitForFunction(() => window.goldfantasy, undefined, { timeout: 120000 });
    await reopened.evaluate(() => goldfantasy.app.command('scene.continue'));
    await reopened.waitForFunction(() => goldfantasy.app.command('scene.is-game'), undefined, { timeout: 120000 });
    const resumed = await reopened.evaluate(async () => {
      goldfantasy.host.stop();
      const { roundOutlook } = await import('/packages/engine/src/raid-rounds.ts');
      const town = goldfantasy.app.gameSession.game.state();
      return { seed: town.world.seed(), round: roundOutlook(town)?.round, phase: roundOutlook(town)?.phase };
    });
    const slotSeed = await page.evaluate(path => JSON.parse(goldfantasy.files.readSync(path)).shore.seed, check.auto);
    assert.deepEqual(resumed, { seed: slotSeed, round: 1, phase: 'round' });
  } finally {
    await reopened.close();
  }
  const retired = await page.evaluate(async () => {
    const { app, files } = goldfantasy, town = app.gameSession.game.state();
    const { finishPendingSaves } = await import('/apps/web/src/native/game-application.ts');
    const { battleLength, roundOutlook, stepRounds } = await import('/packages/engine/src/raid-rounds.ts');
    const { beyond } = await import('/packages/engine/src/gate-progression.ts');
    const { sagaWon } = await import('/packages/engine/src/gate-seals.ts');
    town.time += battleLength(1) + 1;
    stepRounds(town, beyond);
    if (roundOutlook(town)?.phase !== 'dusk') throw Error('Expected the field to reach dusk');
    for (const m of town.beasts) if (m.raider) m.health = 0;
    stepRounds(town, beyond);
    const previous = writes.length;
    app.gameSession.checkRoundBoundary();
    if (roundOutlook(town)?.phase !== 'night') throw Error('Expected a clear field');
    // End the run before the worker's reply can be delivered.
    town.told.push(sagaWon);
    tick();
    await finishPendingSaves(files);
    return { writes: writes.slice(previous), meta: JSON.parse(files.readSync(app.slotPath(-1) + '.meta')) };
  });
  assert.deepEqual(retired.writes, [['session.save-later', check.auto]], 'Only the cleared battle gets a checkpoint');
  assert.equal(retired.meta.over, true, 'The outstanding write cannot reopen the finished campaign');
  assert.deepEqual(errors, []);
} finally {
  try { await browser?.close(); } finally { await server?.close(); }
}
