// The user's repro in real time: a new game, an optional wheel zoom, Shift mashed until the first tree child stands,
// then D held for six seconds. Records per presented frame the camera drawn and Odin's screen position.
//   node studies/movement/first-life-walk.browser.mjs [--wheel -3|0|3] [--renderer gl|default] [--out DIR]
//     [--throttle 2] [--cadence 144] (a stepped clock at that rate, +-3 ms) [--speed 1.5] [--mashwalk]
import { resolve } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (n, f) => { const i = args.indexOf(`--${n}`); return i < 0 ? f : args[i + 1]; },
  wheel = Number(opt('wheel', 0)), throttle = Number(opt('throttle', 1)), cadence = Number(opt('cadence', 0)), speed = Number(opt('speed', 1)), mashwalk = args.includes('--mashwalk'), renderer = opt('renderer', 'gl'), out = opt('out', ''), map = opt('map', '1');
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-walkshake3'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  const flags = ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'];
  if (renderer !== 'gl') flags.push('--enable-unsafe-webgpu', '--enable-features=Vulkan');
  browser = await chromium.launch({ headless: true, args: flags });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&seed=5&map=${map}${renderer === 'gl' ? '&renderer=gl' : ''}`);
  await page.waitForFunction(() => window.goldfantasy, undefined, { timeout: 100000 });
  const click = async (id) => {
    const r = await page.evaluate((id) => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === id)?.bounds, id);
    if (r) await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
    return !!r;
  };
  for (let i = 0; i < 120 && !(await click('new-game')); i++) await page.waitForTimeout(250);
  for (let i = 0; i < 200 && !(await page.evaluate(() => goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None')); i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(2500);
  // Opening cards: take any that stand.
  for (let i = 0; i < 10; i++) { await page.keyboard.press('1'); await page.waitForTimeout(300); }
  if (throttle > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: throttle });
  const backend = await page.evaluate(async ({ cadence, speed }) => {
    goldfantasy.app.gameSession.game.speed = speed;
    if (cadence) {
      // A stepped clock: each real frame presents the next stamp of a display at that rate, a few ms off at random (seeded).
      goldfantasy.host.stop();
      let stamp = performance.now() / 1000, seed = 7;
      const step = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        stamp += 1 / cadence + ((seed / 2147483648) * 2 - 1) * 0.003 * Math.min(1, 60 / cadence);
        goldfantasy.host.render(stamp);
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
    const geo = await import('/packages/engine/src/geometry.ts'), odin = await import('/packages/engine/src/odin-identity.ts');
    const g = goldfantasy.app.gameSession.game, t = g.town;
    window.log = [];
    const update = g.renderer.update.bind(g.renderer);
    g.renderer.update = (...a) => {
      const o = odin.odinOf(t), p = geo.project(o.position.x, o.position.y), c = a[2];
      window.log.push({ t: goldfantasy.app.gameSession.game.last * 1000, cx: c.x, cy: c.y, z: c.zoom, ox: (p.x - c.x) * c.zoom, oy: (p.y - c.y) * c.zoom, wx: o.position.x, wy: o.position.y, tick: t.time });
      return update(...a);
    };
    const canvas = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    return canvas.getContext('webgl2') || canvas.getContext('webgl') ? 'gl' : 'wg';
  }, { cadence, speed });
  await page.mouse.move(900, 300);
  for (let i = 0; i < Math.abs(wheel); i++) { await page.mouse.wheel(0, Math.sign(wheel) * 100); await page.waitForTimeout(120); }
  await page.waitForTimeout(600);
  await page.evaluate(() => { window.log = []; window.mark = {}; });
  let born = false;
  for (let i = 0; i < 40 && !born; i++) {
    await page.keyboard.press('Shift');
    await page.waitForTimeout(160);
    born = await page.evaluate(async () => { const s = await import('/packages/engine/src/sprouts.ts'); return goldfantasy.app.gameSession.game.town.folk.some((p) => s.isSprout(p) && p.health > 0); });
  }
  await page.waitForTimeout(400);
  await page.evaluate(() => { window.mark.walk = window.log.length; });
  await page.keyboard.down('d');
  if (mashwalk) for (let i = 0; i < 40; i++) { await page.keyboard.press('Shift'); await page.waitForTimeout(150); }
  else await page.waitForTimeout(6000);
  await page.keyboard.up('d');
  const L = await page.evaluate(() => ({ log: window.log, walk: window.mark.walk }));
  const f = L.log, w = L.walk;
  const second = (k, from, to) => {
    let sum = 0, most = 0, n = 0, at = 0;
    for (let i = Math.max(from, 2); i < to; i++) {
      const v = (j) => [(f[j][k + 'x'] - f[j - 1][k + 'x']), (f[j][k + 'y'] - f[j - 1][k + 'y'])];
      const [ax, ay] = v(i - 1), [bx, by] = v(i), j = Math.hypot(bx - ax, by - ay);
      sum += j * j; n++;
      if (j > most) { most = j; at = i; }
    }
    return { rms: +Math.sqrt(sum / Math.max(1, n)).toFixed(2), most: +most.toFixed(2), at };
  };
  // Camera in screen px: cx*z; Odin on screen (relative to the view's middle).
  for (const r of f) { r.vx = r.cx * r.z; r.vy = r.cy * r.z; }
  let back = 0, reversals = 0;
  for (let i = w + 1; i < f.length; i++) {
    const d = f[i].ox - f[i - 1].ox, prev = i > w + 1 ? f[i - 1].ox - f[i - 2].ox : 0;
    if (f[i].cx - f[i - 1].cx < -0.05) back++;
    if (d * prev < 0 && Math.abs(d) > 0.5) reversals++;
  }
  const dts = f.slice(w).map((r, i, a) => (i ? r.t - a[i - 1].t : 0)).slice(1).sort((a, b) => a - b);
  console.log(`renderer ${backend} wheel ${wheel}: frames ${f.length} (walk from ${w}), frame ms median ${dts[dts.length >> 1]?.toFixed(1)} p95 ${dts[Math.floor(dts.length * 0.95)]?.toFixed(1)}`);
  console.log('mash+birth  view', second('v', 0, w), ' odin', second('o', 0, w));
  console.log('walk        view(world)', second('c', w, f.length), ' odin', second('o', w, f.length), ` view steps backward ${back}, odin x reversals ${reversals}`);
  // From 2.5 s into the walk: per-frame dx against the window's median rate times the frame's length.
  const span = f.at(-1).t - f[w].t, steady = f.filter((r, i) => i > w && r.t - f[w].t > Math.min(2500, 0.45 * span));
  const dev = (k) => {
    const rates = [];
    for (let i = 1; i < steady.length; i++) rates.push((steady[i][k] - steady[i - 1][k]) / (steady[i].t - steady[i - 1].t));
    const mid = [...rates].sort((a, b) => a - b)[rates.length >> 1];
    let sum = 0, most = 0;
    for (let i = 1; i < steady.length; i++) {
      const e = Math.abs(steady[i][k] - steady[i - 1][k] - mid * (steady[i].t - steady[i - 1].t));
      sum += e * e; most = Math.max(most, e);
    }
    return `${Math.sqrt(sum / Math.max(1, steady.length - 1)).toFixed(3)} / ${most.toFixed(3)}`;
  };
  for (const r of steady) { r.camx = r.cx * r.z; }
  console.log(`steady (${steady.length} frames, zoom ${steady[0]?.z.toFixed(2)}): camera screen dx dev ${dev('camx')}  odin screen dx dev ${dev('ox')}  odin screen dy dev ${dev('oy')}`);
  const zs = f.slice(w).map((r) => r.z.toFixed(3));
  console.log('walk zoom from', zs[0], 'to', zs.at(-1), 'distinct', new Set(zs).size);
  if (out) { mkdirSync(out, { recursive: true }); writeFileSync(`${out}/trace-wheel${wheel}-${renderer}.json`, JSON.stringify(L)); }
  if (errors.length) console.log(errors.slice(0, 3));
} finally {
  await browser?.close();
  await server.close();
}
