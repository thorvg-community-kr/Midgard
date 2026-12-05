// Odin's drawn facing while he walks away from the tree a press of Give life chose (the user, 2026-12-06: he shook
// left and right when the walk and the tree were in opposite directions). Prints the facing flips while walking.
//   node studies/movement/face-tree.browser.mjs [--map 1|2] [--day 1|4]
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1]; };
const map = opt('map', 1), day = opt('day', 1);
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-walkshake'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5&day=${day}&map=${map}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy, undefined, { timeout: 100000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.T = 0; window.frame = () => goldfantasy.host.render((window.T += 1 / 60)); });
  const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) { window.frame(); window.settle?.(); } }, n);
  const click = async (id) => { const r = await page.evaluate((id) => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === id)?.bounds, id); if (r) await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); return !!r; };
  for (let i = 0; i < 60 && !(await click('new-game')); i++) await frames(10);
  for (let i = 0; i < 160 && !(await page.evaluate(() => goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None')); i++) { await page.keyboard.press('Escape'); await frames(10); }
  await frames(30);
  await page.mouse.move(1430, 450);
  await page.evaluate(async () => {
    const perks = await import('/packages/engine/src/odin-perks.ts'), odin = await import('/packages/engine/src/odin-identity.ts'), pm = await import('/apps/web/src/native/placement-mode.ts');
    const g = goldfantasy.app.gameSession.game, t = g.town;
    window.settle = () => { while (perks.pendingPerks(t) && perks.perkOffer(t) && perks.takeOffered(t, 0)); g.paused = false; };
    window.info = () => { const o = odin.odinOf(t), tr = pm.nearestLifeTree(t); return { o: o.position, tree: tr?.at, facing: g.renderer.figures?.get(o.id)?.facing ?? g.renderer.state?.figures?.get(o.id)?.facing }; };
    window.facing = () => { const o = odin.odinOf(t), fig = g.renderer.figures.get(o.id); if (fig && !fig.paint.hooked) { const tr = fig.paint.transform.bind(fig.paint); fig.paint.transform = (m) => { fig.paint.drawnSign = m[0]; return tr(m); }; fig.paint.hooked = true; } return fig?.paint.drawnSign ?? fig?.facing; };
    window.facingOld = () => { const o = odin.odinOf(t); for (const k of Object.keys(g.renderer)) { const v = g.renderer[k]; if (v?.figures?.get) return v.figures.get(o.id)?.facing; } return g.renderer.figures?.get(o.id)?.facing; };
  });
  for (const presses of [0, 2, 'held', 'mash', 'rmb']) {
    await frames(240);
    const i = await page.evaluate(() => window.info());
    if (!i.tree) { console.log('no tree'); continue; }
    // Walk to the tree first so it is in reach, then press, then walk the other way on the screen.
    await page.evaluate((tr) => { const g = goldfantasy.app.gameSession.game, o = g.town.folk.find((p) => p.isOdin?.() ?? true); }, i.tree);
    await page.evaluate(async (tr) => { const odin = await import('/packages/engine/src/odin-identity.ts'), t = goldfantasy.app.gameSession.game.town, o = odin.odinOf(t); o.position = { x: tr.x + 0.9, y: tr.y - 0.9 }; t.orderStop([o.id]); o.path = []; }, i.tree);
    await frames(5);
    i.o = await page.evaluate(() => window.info().o);
    const sx = (i.tree.x - i.o.x) - (i.tree.y - i.o.y), away = sx > 0 ? 'a' : 'd';
    if (presses === 'held') await page.keyboard.down('Shift');
    if (presses === 'rmb') await page.mouse.down({ button: 'right' });
    else for (let k = 0; k < presses; k++) { await page.keyboard.press('Shift'); await frames(10); }
    await frames(20);
    const giving = await page.evaluate(() => JSON.stringify(goldfantasy.app.gameSession.game.town.giving && { since: goldfantasy.app.gameSession.game.town.giving.since, done: goldfantasy.app.gameSession.game.town.giving.done }));
    console.log('giving before walk', giving);
    await page.keyboard.down(away);
    const log = [];
    for (let f = 0; f < 120; f++) { if (presses === 'mash' && f % 8 === 0) await page.keyboard.press('Shift'); await frames(1); log.push(await page.evaluate(() => window.facing())); if (presses === 'mash' && f > 50 && f < 75) console.log(f, await page.evaluate(() => { const t = goldfantasy.app.gameSession.game.town, o = t.folk.find((p) => p.id === window.oid) ?? null; const i = window.info(); return JSON.stringify({ o: [i.o.x.toFixed(3), i.o.y.toFixed(3)], dir: t.odinDirection, giving: t.giving && [t.giving.since, t.giving.done, t.giving.cell], f: window.facing() }); })); }
    await page.keyboard.up(away);
    if (presses === 'held') await page.keyboard.up('Shift');
    if (presses === 'rmb') await page.mouse.up({ button: 'right' });
    const end = await page.evaluate(() => window.info());
    console.log('moved from', i.o, 'to', end.o, 'tree', i.tree);
    let flips = 0; for (let f = 1; f < log.length; f++) if (log[f] !== log[f - 1]) ++flips;
    console.log(`map ${map} day ${day} presses ${presses} walk ${away}: facing flips ${flips}  ${log.map((v) => (v > 0 ? '>' : '<')).join('')}`);
  }
} finally { await browser?.close(); await server.close(); }
