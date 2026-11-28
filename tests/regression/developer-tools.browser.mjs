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
      let residents;
      if (!touch) {
        await press('new-game');
        await frames(9);
        await press('saga-skip');
        await frames(35);
        assert.equal(await scene(), 'Game');
        await press('settings');
        await press('settings/title');
        assert.equal(await scene(), 'Title');
        residents = await page.evaluate(() => {
          const { app, files } = goldfantasy;
          window.campaign = app.gameSession;
          window.autoPath = app.savePath + '.auto';
          window.originalSave = files.readSync(autoPath);
          return campaign.game.state().people().map(person => person.name);
        });
      }
      await page.screenshot({ path: `${output}/title-${name}.png`, scale: 'css' });
      await press('character-studio');
      assert.equal(await scene(), 'CharacterStudio');
      await page.screenshot({ path: `${output}/studio-${name}.png`, scale: 'css' });
      const previews = await page.evaluate(() => goldfantasy.app.editorSession.game.context.rootLayer.drawn
        .map(({ key }) => key).filter(key => key.startsWith('studio-portrait') || key.startsWith('studio-body'))
        .map(key => key.startsWith('studio-portrait') ? 'portrait' : 'outfit'));
      assert.deepEqual(previews, ['portrait'], 'The character preview shows only the portrait');
      const checkIdentity = async () => {
        const ids = await page.evaluate(() => goldfantasy.app.editorSession.game.context.controls.map(c => c.id));
        for (const id of ['studio-name', 'studio-gender-next', 'studio-race-next', 'studio-calling-next'])
          assert.ok(ids.includes(id), `${name}: identity still offers ${id}`);
        assert.ok(!ids.some(id => id.startsWith('studio-reference-')), `${name}: no reference pickers in Identity`);
      };
      const editHair = async () => {
        const hair = () => page.evaluate(() => goldfantasy.app.editorSession.game.editor.current().look.hairAsset);
        const before = await hair();
        if (name === 'landscape') {
          while (await page.evaluate(() => goldfantasy.app.editorSession.game.context.controls
            .find(c => c.id === 'studio-hair-asset-next').bounds.h === 0)) await press('studio-controls-next', true);
        }
        await press('studio-hair-asset-next', true);
        assert.notEqual(await hair(), before, `${name}: choosing a hairstyle changes the portrait's hair asset`);
      };
      const hasColorControl = () => page.evaluate(() =>
        goldfantasy.app.editorSession.game.context.controls.some(c => c.id === 'studio-head-color-next'));
      if (!touch) {
        await checkIdentity();
        await press('studio-tab-4', true);
        assert.ok(await hasColorControl(), 'Colors follows Hair in the desktop sidebar');
        const portrait = { x: 260, y: 240, width: 520, height: 290 };
        const founder = await page.screenshot({ clip: portrait, scale: 'css' });
        const version = await page.evaluate(async () => {
          const { encodeCharacter, maxPresetBytes } = await import('/packages/engine/src/character-preset.ts');
          const { files, app } = goldfantasy;
          const editor = app.editorSession.game.editor, preset = editor.current();
          preset.look.outfitAsset = 13;
          const text = encodeCharacter(preset);
          await files.write(`characters/character-${editor.personId()}.character`, text, maxPresetBytes);
          return text.split('\n')[0];
        });
        assert.equal(version, 'hearthold-character 9');
        await press('studio-load', true);
        await page.waitForFunction(() => goldfantasy.app.editorSession.game.editor.current().look.outfitAsset === 13);
        assert.ok(founder.equals(await page.screenshot({ clip: portrait, scale: 'css' })),
          'Loading only a different legacy outfit preserves the founder portrait');
        await press('studio-tab-3', true);
        await editHair();
      }
      const previewClip = { x: Math.floor(width * .20), y: Math.floor(height * .40),
        width: Math.floor(width * .60), height: Math.floor(height * .30) };
      const before = touch ? await page.screenshot({ clip: previewClip, scale: 'css' }) : null;
      await press('studio-random', true);
      assert.ok(await page.evaluate(() => goldfantasy.app.editorSession.game.editor.changed()));
      if (touch) {
        const after = await page.screenshot({ clip: previewClip, scale: 'css' });
        assert.ok(!before.equals(after), 'Vary face redraws the visible preview');
        await press('studio-compare', true);
        assert.ok(before.equals(await page.screenshot({ clip: previewClip, scale: 'css' })),
          'Original shows the starting portrait');
        await press('studio-compare', true);
        assert.ok(after.equals(await page.screenshot({ clip: previewClip, scale: 'css' })),
          'Leaving Original restores the edited portrait');
        await press('studio-customize', true);
        await checkIdentity();
        await page.screenshot({ path: `${output}/studio-identity-${name}.png`, scale: 'css' });
        await press('studio-category-next', true);
        const upperSkull = () => page.evaluate(() => goldfantasy.app.editorSession.game.editor.current().look.scalpAsset);
        const previous = await upperSkull();
        if (name === 'landscape') await press('studio-controls-next', true);
        await press('studio-cranium-base-next', true);
        assert.notEqual(await upperSkull(), previous, 'The face editor changes the selected upper skull');
        await page.screenshot({ path: `${output}/studio-customize-${name}.png`, scale: 'css' });
        await press('studio-category-next', true);
        await press('studio-category-next', true);
        await editHair();
        await press('studio-category-next', true);
        assert.ok(await hasColorControl(), 'Colors follows Hair in compact customization');
        await press('studio-presets', true);
        const appearance = () => page.evaluate(() => {
          const { name, seed, look } = goldfantasy.app.editorSession.game.editor.current();
          return { name, seed, scalp: look.scalpAsset, hair: look.hairAsset, skin: look.skin };
        });
        const saved = await appearance();
        await press('studio-save', true);
        await page.waitForFunction(() => goldfantasy.app.editorSession.game.editor.message() === 'Preset saved.');
        await press('studio-preview', true);
        await press('studio-random', true);
        assert.notEqual((await appearance()).seed, saved.seed, 'A second variation changes the current preset');
        await press('studio-presets', true);
        await press('studio-load', true);
        assert.deepEqual(await appearance(), saved, 'Loading restores the saved face and its manual edits');
        await press('studio-preview', true);
      } else {
        await press('studio-save', true);
        await page.waitForFunction(() => goldfantasy.app.editorSession.game.editor.message() === 'Preset saved.');
        const saved = await page.evaluate(() => {
          const { files, app } = goldfantasy;
          return files.readSync(`characters/character-${app.editorSession.game.editor.personId()}.character`);
        });
        assert.match(saved, /^assets \d+ \d+ \d+ 13$/m, 'Saving an edited face preserves the legacy outfit');
      }
      await press('studio-cancel', true);
      assert.equal(await scene(), 'Title');
      await press('combat-simulator');
      assert.equal(await scene(), 'CombatSimulator');
      const forces = () => page.evaluate(() => {
        const town = goldfantasy.app.editorSession.game.state();
        return [town.people().length, town.monsters().length];
      });
      const initial = await forces();
      assert.ok(initial.every(n => n > 0), 'Both sides enter the battle');
      const clock = () => page.evaluate(() => goldfantasy.app.editorSession.game.state().clock());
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
        assert.equal(await page.evaluate(() => goldfantasy.app.overlay.controls.find(c => c.id === 'continue').enabled), false);
      } else {
        assert.ok(await page.evaluate(() =>
          goldfantasy.app.gameSession === campaign && goldfantasy.files.readSync(autoPath) === originalSave));
        await press('continue');
        await frames(30);
        assert.equal(await scene(), 'Game');
        assert.deepEqual(await page.evaluate(() => goldfantasy.app.gameSession.game.state().people().map(p => p.name)),
          residents, 'Continue resumes the same settlers');
      }
      assert.deepEqual(errors, []);
      console.log(`${name}: both tools round-tripped, battle controls worked and campaign state was preserved.`);
      await page.evaluate(() => goldfantasy.dispose());
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  await server?.close();
}
