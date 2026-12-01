// Follow the debugging tools from the shipping title with real pointer and touch input.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const output = 'artifacts/regression/developer-tools';
let browser, server;
try {
  await mkdir(output, { recursive: true });
  server = await createServer({
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  });
  await server.listen();
  browser = await chromium.launch({
    headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  for (const [name, width, height] of [['desktop', 1280, 800], ['portrait', 390, 844], ['landscape', 568, 320]]) {
    const touch = name !== 'desktop';
    const context = await browser.newContext({
      viewport: { width, height }, isMobile: touch, hasTouch: touch, reducedMotion: 'reduce',
    });
    if (touch) await context.addInitScript(() => localStorage.setItem('midgard.locale', 'KR'));
    // The Combat Simulator's entry is shown only in debug mode.
    await context.addInitScript(() => localStorage.setItem('midgard.debug', 'on'));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`,
        { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!window.goldfantasy || !!document.querySelector('#startup-error'),
        undefined, { timeout: 90000 });
      await page.evaluate(() => {
        if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
        goldfantasy.host.stop();
        window.testTime = 0;
      });
      const frames = (count = 3) => page.evaluate(count => {
        for (let i = 0; i < count; i++) goldfantasy.host.render(window.testTime += 0.1);
      }, count);
      const scene = () => page.evaluate(() => goldfantasy.app.current);
      const press = async (id, editor = false) => {
        const bounds = await page.evaluate(({ id, editor }) => {
          const app = goldfantasy.app;
          const ui = editor ? app.editorSession.game.context : app.overlay;
          return ui.controls.find(c => c.id === id && c.enabled)?.bounds;
        }, { id, editor });
        assert.ok(bounds, `${name}: ${id} is enabled`);
        const { x, y, w, h } = bounds;
        assert.ok(w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= width + 0.01 && y + h <= height + 0.01,
          `${name}: ${id} is in view ${JSON.stringify(bounds)}`);
        if (touch && !editor) assert.ok(w >= 44 && h >= 44, `${id} is a touch target`);
        if (touch) await page.touchscreen.tap(x + w / 2, y + h / 2);
        else await page.mouse.click(x + w / 2, y + h / 2);
        await frames();
      };

      await frames();
      let people;
      if (!touch) {
        await press('new-game');
        await frames(9);
        await press('saga-skip');
        await frames(35);
        assert.equal(await scene(), 'Game');
        await press('settings');
        await press('settings/title');
        assert.equal(await scene(), 'Title');
        people = await page.evaluate(() => {
          const { app, files } = goldfantasy;
          window.campaign = app.gameSession;
          window.autoPath = app.savePath + '.auto';
          window.originalSave = files.readSync(autoPath);
          return campaign.game.state().people().map(person => person.name);
        });
      }
      await page.screenshot({ path: `${output}/title-${name}.png`, scale: 'css' });
      // The Character Studio is gone: tree children's looks come from the seed.
      assert.equal(await page.evaluate(() => goldfantasy.app.overlay.controls.some(c => c.id === 'character-studio')), false,
        `${name}: the title offers no Character Studio`);
      // The title's tools stand in its Settings.
      await press('title-settings');
      await press('combat-simulator');
      assert.equal(await scene(), 'CombatSimulator');
      const forces = () => page.evaluate(() => {
        const town = goldfantasy.app.editorSession.game.state();
        return [town.people().length, town.monsters().length];
      });
      const initial = await forces();
      assert.ok(initial.every(n => n > 0), 'Both sides enter the battle');
      const clock = () => page.evaluate(() => goldfantasy.app.editorSession.game.state().clock());
      const ready = await clock();
      await frames();
      assert.equal(await clock(), ready, 'The sides stand ready until the fight is started');
      await press('simulator/pause');
      assert.ok(await clock() > ready, 'The fight starts');
      await press('simulator/pause');
      const paused = await clock();
      await frames();
      assert.equal(await clock(), paused);
      await page.screenshot({ path: `${output}/combat-${name}.png`, scale: 'css' });
      await press('simulator/pause');
      assert.ok(await clock() > paused, 'The battle resumes');
      await press('simulator/scenario');
      const next = await forces();
      assert.notDeepEqual(next, initial, 'The next scenario fields different forces');
      await page.evaluate(() => { window.foughtTown = goldfantasy.app.editorSession.game.state(); });
      await press('simulator/restart');
      assert.deepEqual(await forces(), next, 'Restart fields the chosen forces again');
      assert.ok(await page.evaluate(() => foughtTown !== goldfantasy.app.editorSession.game.state()));
      await press('simulator/back');
      assert.equal(await scene(), 'Title');
      if (touch) {
        assert.equal(await page.evaluate(() => goldfantasy.app.overlay.controls.some(c => c.id === 'continue' && c.enabled)), false);
      } else {
        assert.ok(await page.evaluate(() =>
          goldfantasy.app.gameSession === campaign && goldfantasy.files.readSync(autoPath) === originalSave));
        await press('continue');
        await frames(30);
        assert.equal(await scene(), 'Game');
        assert.deepEqual(await page.evaluate(() => goldfantasy.app.gameSession.game.state().people().map(p => p.name)),
          people, 'Continue resumes the same people');
        // A run that has ended is not offered to continue: not in memory, not by the autosave written during it.
        await page.evaluate(async () => {
          const { odinOf } = await import('/packages/engine/src/odin-identity.ts');
          const town = goldfantasy.app.gameSession.game.state();
          const odin = odinOf(town);
          odin.health = 0;
          town.strikeDown(odin, 'Killed by monsters');
        });
        // The end sheet rises on the interface's own clock.
        const sheet = () => page.evaluate(() =>
          goldfantasy.app.gameSession.game.context.controls.find(c => c.id === 'saga-title' && c.enabled)?.bounds);
        let end;
        for (let i = 0; i < 60 && !(end = await sheet()); i++) {
          await page.waitForTimeout(100);
          await frames(1);
        }
        assert.ok(end, 'The end sheet offers the title');
        await page.mouse.click(end.x + end.w / 2, end.y + end.h / 2);
        await frames(5);
        assert.equal(await scene(), 'Title');
        assert.equal(await page.evaluate(() => goldfantasy.app.overlay.controls.some(c => c.id === 'continue' && c.enabled)), false,
          'Continue does not offer a run that is over');
      }
      assert.deepEqual(errors, []);
      console.log(`${name}: the Combat Simulator round-tripped, battle controls worked and campaign state was preserved.`);
      await page.evaluate(() => goldfantasy.dispose());
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  await server?.close();
}
