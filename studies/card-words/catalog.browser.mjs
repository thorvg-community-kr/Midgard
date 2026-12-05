// Every level card and every card of the Æsir, three at a time, in English and Korean: shoots each offer and lists every
// text drawn wider than its box or cut with "…" (`textClips`). The rows of a held level offer are dressed as the others.
//   node studies/card-words/catalog.browser.mjs [--out DIR] [--sizes 390x844,1440x900] [--lang ENG,KR]
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2), opt = (n, f) => { const i = args.indexOf(`--${n}`); return i < 0 ? f : args[i + 1]; };
const out = opt('out', 'card-words'), sizes = opt('sizes', '390x844,360x740,320x568,844x390,1440x900').split(','),
  langs = opt('lang', 'ENG,KR').split(',');
mkdirSync(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-phonetext'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
const report = {}, shots = [];
let browser;
try {
  await listenLocal(server);
  const base = `http://127.0.0.1:${server.httpServer.address().port}/`;
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const size of sizes) {
    const [vw, vh] = size.split('x').map(Number), desk = vw > 900;
    for (const lang of langs) {
      const context = await browser.newContext(desk ? { viewport: { width: vw, height: vh } }
        : { viewport: { width: vw, height: vh }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
      await context.addInitScript((l) => { try { localStorage.setItem('midgard.locale', l); localStorage.setItem('midgard.debug', '1'); } catch {} }, lang);
      const page = await context.newPage();
      page.on('pageerror', (e) => { if (!/TVGERR/.test(e.message)) console.log('ERR', e.message, (e.stack ?? '').split('\n').slice(1, 4).join(' ')); });
      await page.goto(base + '?test&renderer=gl&seed=5&day=5', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.goldfantasy?.app, undefined, { timeout: 120000 });
      await page.waitForFunction(() => goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None', undefined, { timeout: 120000 });
      await page.waitForTimeout(3500);
      // Take what is waiting, then raise a level and hold its offer open.
      const count = await page.evaluate(async () => {
        const G = () => goldfantasy.app.gameSession.game, perks = await import('/packages/engine/src/odin-perks.ts'),
          aesir = await import('/packages/engine/src/aesir.ts'), odinOf = (await import('/packages/engine/src/odin-identity.ts')).odinOf;
        for (let i = 0; i < 20 && perks.perkOffer(G().town); i++) {
          const o = perks.perkOffer(G().town);
          if (o.kind === 'aesir') G().town.told.push('aesir-later:99'); else perks.choosePerk?.(G().town, o.cards[0].id);
        }
        const odin = odinOf(G().town);
        (await import('/packages/engine/src/level-up.ts')).gainExperience(G().town, odin, odin.experienceToNextLevel() - odin.experience, true);
        const all = perks.perkRows().filter((r) => !perks.trainedRows.includes(r.id) && !r.id.startsWith('units:breaker') && r.id !== 'type:breaker' && !/^units:(skill|tough|pace|quick)-breaker$/.test(r.id)).map((r) => ({ ...r }));
        for (const g of aesir.aesirGods) {
          all.push({ id: 'aesir:' + g.id, kind: 'aesir', name: g.name, line: 'Summon ' + g.name, most: 1, cost: g.cost });
          for (const u of g.ups) all.push({ id: 'aesir-up:' + u.id, kind: 'aesir', name: u.name, line: u.line, most: 1, cost: u.cost });
        }
        // A few dressed rare and as masteries.
        all.forEach((r, i) => { if (r.most === Infinity && i % 5 === 0) all.push({ ...r, rare: true }); });
        window.cardAll = all;
        return all.length;
      });
      await page.waitForTimeout(2500);
      const n = Math.ceil(count / 3);
      for (let k = 0; k < n; k++) {
        const staged = await page.evaluate(async (k) => {
          const perks = await import('/packages/engine/src/odin-perks.ts'), G = () => goldfantasy.app.gameSession.game;
          if (!perks.perkOffer(G().town)) return 'no offer';
          globalThis.stagedCards = [0, 1, 2].map((i) => window.cardAll[k * 3 + i] ?? window.cardAll[i]);
          window.textClips = [];
          return globalThis.stagedCards.map((r) => r.id).join(' ');
        }, k);
        await page.waitForTimeout(250);
        const clips = await page.evaluate(() => { const l = window.textClips ?? []; window.textClips = undefined; const seen = new Map(); for (const c of l) seen.set(c.value + '|' + c.room, c); return [...seen.values()]; });
        const name = `${size}-${lang}-${String(k).padStart(2, '0')}`;
        await page.screenshot({ path: `${out}/${name}.png` });
        shots.push({ name, size, lang, ids: staged });
        report[name] = clips;
        if (clips.length) console.log(name, staged, clips.map((c) => `"${c.value}" ${c.need}>${c.room}`).join(' | '));
      }
      console.log(size, lang, 'offers', n, 'clipped', Object.entries(report).filter(([k, v]) => k.startsWith(`${size}-${lang}-`) && v.length).length);
      await context.close();
    }
  }
} finally {
  await browser?.close();
  await server.close();
  writeFileSync(`${out}/report.json`, JSON.stringify({ report, shots }, null, 1));
}
