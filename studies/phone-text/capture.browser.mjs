// Visits the screens a phone player sees, in English and Korean, shoots each and lists every text drawn wider than its
// box or cut with "…" (`textClips`, filled by Context.text only while the list is set).
//   node studies/phone-text/capture.browser.mjs [--out DIR] [--size 390x844] [--lang ENG|KR] [--only name,name] [--ids]
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2), opt = (n, f) => { const i = args.indexOf(`--${n}`); return i < 0 ? f : args[i + 1]; };
const out = opt('out', 'phone-text'), [vw, vh] = opt('size', '390x844').split('x').map(Number), only = opt('only', '').split(',').filter(Boolean),
  langs = opt('lang', 'ENG,KR').split(','), ids = args.includes('--ids'), desk = vw > 900;
mkdirSync(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-phonetext'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
const report = {};
let browser;
try {
  await listenLocal(server);
  const base = `http://127.0.0.1:${server.httpServer.address().port}/`;
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const lang of langs) {
    const context = await browser.newContext(desk ? { viewport: { width: vw, height: vh } } : { viewport: { width: vw, height: vh }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
    await context.addInitScript((l) => { try { localStorage.setItem('midgard.locale', l); localStorage.setItem('midgard.debug', '1'); } catch {} }, lang);
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log('ERR', e.message));
    const wait = (ms) => page.waitForTimeout(ms);
    const g = () => 'goldfantasy.app.gameSession?.game';
    const find = (prefix) => page.evaluate((prefix) => {
      const lists = [goldfantasy.app.gameSession?.game?.context.controls ?? [], goldfantasy.app.overlay.controls];
      for (const l of lists) { const c = l.find((c) => c.enabled && (c.id === prefix || c.id.startsWith(prefix))); if (c) return c.bounds; }
      return null;
    }, prefix);
    const tap = async (prefix, ms = 700) => {
      const r = await find(prefix);
      if (!r) { console.log(lang, 'no control', prefix); return false; }
      if (desk) await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); else await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
      await wait(ms);
      return true;
    };
    const dump = async (name) => { if (ids) console.log(name, JSON.stringify(await page.evaluate(() => [...(goldfantasy.app.gameSession?.game?.context.controls ?? []), ...goldfantasy.app.overlay.controls].map((c) => c.id)))); };
    const shot = async (name, ms = 600) => {
      if (only.length && !only.some((o) => name.startsWith(o))) return;
      await page.evaluate(() => { window.textClips = []; });
      await wait(ms);
      const clips = await page.evaluate(() => { const l = window.textClips; window.textClips = undefined; const seen = new Map(); for (const c of l) seen.set(c.value + '|' + c.room, c); return [...seen.values()]; });
      await page.screenshot({ path: `${out}/${name}-${lang}.png` });
      report[`${name}-${lang}`] = clips;
      console.log(`${name}-${lang}:`, clips.length ? clips.map((c) => `"${c.value}" ${c.need}>${c.room}`).join(' | ') : 'ok');
      await dump(name);
    };
    const scroll = async (id) => {
      const r = await find(id); if (!r) return;
      const cdp = await context.newCDPSession(page), x = r.x + r.w / 2, y = r.y + r.h * 0.8;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 1; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - i * 40 }] }); await wait(30); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach(); await wait(400);
    };
    const go = async (query) => {
      await page.goto(base + '?test&renderer=gl&seed=5' + query, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.goldfantasy?.app, undefined, { timeout: 120000 });
    };
    const inGame = () => page.waitForFunction(() => goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None', undefined, { timeout: 120000 });
    const stage = (fn, arg) => page.evaluate(fn, arg);
    const install = () => page.evaluate(async () => {
      window.m = {
        pouch: await import('/packages/engine/src/odin-pouch.ts'), cat: await import('/packages/engine/src/building-catalog.ts'),
        hud: await import('/apps/web/src/native/odin-perk-hud.ts'), perks: await import('/packages/engine/src/odin-perks.ts'),
      };
      window.G = () => goldfantasy.app.gameSession.game;
    });
    const takeCards = async () => { for (let i = 0; i < 8 && (await find('perk-cards/card-')); i++) { await tap('perk-cards/card-0', 1500); } if (await find('perk-cards/later')) await tap('perk-cards/later', 1200); };

    // Title and its settings.
    await go('');
    await page.waitForFunction(() => goldfantasy.app.overlay.controls.some((c) => c.id === 'new-game'), undefined, { timeout: 120000 }).catch(() => {});
    await wait(1500);
    await shot('title');
    if (await tap('title-settings')) {
      await shot('settings');
      await tap('settings/debug/On');
      await shot('settings-debug');
      for (const section of ['General', 'Invasion', 'Odin', 'Experiments']) {
        await tap('settings/section/' + section);
        await shot('settings-' + section);
        for (let k = 1; k <= 3; k++) { await scroll('settings/scroll'); await shot('settings-' + section + '-scroll' + k); }
      }
      await tap('settings/section/General');
      if (await tap('load')) { await shot('load'); await page.keyboard.press('Escape'); await wait(300); }
    }
    // A day's dawn with the Æsir's offer, then the game's interface.
    await go('&day=5');
    await inGame();
    await install();
    await wait(3500);
    await shot('aesir-offer');
    await stage(() => { const t = G().town; m.pouch.fromPool(t, m.cat.Product.Wood, 1e9); m.pouch.fromPool(t, m.cat.Product.Stone, 1e9); });
    await shot('aesir-offer-poor');
    await takeCards();
    await shot('hud', 1500);
    await tap('speed-toggle'); await shot('speed'); await tap('speed-toggle');
    await tap('tree-born-chip'); await shot('chip'); await page.keyboard.press('Escape'); await wait(300);
    if (await tap('odin/build')) {
      await shot('build-menu');
      for (const id of await page.evaluate(() => G().context.controls.filter((c) => c.enabled && c.id.startsWith('global/card-group-')).map((c) => c.id))) {
        await page.evaluate(async () => (await import('/apps/web/src/native/build-window.ts')).openBuildMenu(G(), 0));
        await wait(300);
        if (!(await tap(id))) continue;
        await shot('build-' + id.replace(/[^a-z0-9]+/gi, '_'));
        // A page of buildings: take the first in hand for the tool strip.
        const tile = await page.evaluate(() => G().context.controls.find((c) => c.enabled && c.id.startsWith('global/card-') && !/group|back/.test(c.id))?.id);
        if (tile && (await tap(tile))) { await shot('tool-' + id.replace(/[^a-z0-9]+/gi, '_')); await page.keyboard.press('Escape'); await wait(300); }
      }
    }
    await page.keyboard.press('Escape'); await wait(300);
    await tap('odin/inventory'); await shot('inventory'); await page.keyboard.press('Escape'); await wait(300);
    await tap('odin/formation'); await shot('formation'); await tap('formation/done'); await page.keyboard.press('Escape'); await wait(300);
    // Every kind of building standing: its window.
    const kinds = await page.evaluate(() => { const seen = new Map(); for (const b of G().town.buildings()) if (!seen.has(b.kind ?? b.structure)) seen.set(b.kind ?? b.structure, b.id); return [...seen.values()]; });
    for (const id of kinds) {
      await page.evaluate(async (id) => (await import('/apps/web/src/native/building-window.ts')).openBuildingWindow(G(), id), id);
      await shot('building-' + id);
    }
    await page.keyboard.press('Escape'); await wait(300);
    // Level cards: give Odin levels and look at several offers.
    for (let n = 0; n < 8; n++) {
      await stage(async () => { const odin = (await import('/packages/engine/src/odin-identity.ts')).odinOf(G().town); (await import('/packages/engine/src/level-up.ts')).gainExperience(G().town, odin, odin.experienceToNextLevel() - odin.experience, true); });
      await wait(2600);
      await shot('level-' + n, 400);
      if (n % 2 === 0 && (await tap('perk-cards/card-1/swap', 2000))) await shot('level-' + n + '-swapped', 400);
      await tap('perk-cards/card-' + (n % 3), 1500);
      await takeCards();
    }
    // The settings during play and the Log.
    await tap('settings'); await shot('game-settings');
    for (const id of await page.evaluate(() => [...G().context.controls, ...goldfantasy.app.overlay.controls].filter((c) => c.enabled && /^settings\/(tab|page)|^log$|difficulty/i.test(c.id)).map((c) => c.id))) { await tap(id); await shot('game-settings-' + id.replace(/[^a-z0-9]+/gi, '_')); }
    if (await tap('settings/log')) { await shot('log'); await scroll('log'); await page.keyboard.press('Escape'); await wait(300); }
    await page.keyboard.press('Escape'); await wait(300);
    // The run's two ends.
    await stage(async () => { const t = G().town, odin = (await import('/packages/engine/src/odin-identity.ts')).odinOf(t); (await import('/packages/engine/src/town-downed.ts')).strikeDown.call(t, odin, 'Fell'); });
    await wait(4500);
    await shot('fallen');
    await go('&epilogue=4520,9120,9,24');
    await page.waitForFunction(() => goldfantasy.app.current === 'Game', undefined, { timeout: 120000 });
    await wait(21000);
    await shot('victory');
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
  console.log(JSON.stringify(report).length, 'bytes of report');
}
