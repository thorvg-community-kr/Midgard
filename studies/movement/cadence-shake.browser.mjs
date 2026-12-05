// The first-life repro (new game, wheel zoom, Shift mashed to the first tree child, D held 6 s) driven by a stepped clock
// at several display cadences. Deviations are measured against the TRUE display time of each frame, so a clock that is
// quantised or jittered shows as uneven motion on a display that presents evenly.
//   node studies/movement/cadence-shake.browser.mjs [--smooth] (stamps through the frame loop's FrameClock) [--wheel 3] [--modes 60,75,75r,75j,144,120,50,30,75d] [--out DIR]
import { resolve } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (n, f) => { const i = args.indexOf(`--${n}`); return i < 0 ? f : args[i + 1]; },
  wheel = Number(opt('wheel', 3)), out = opt('out', ''), smooth = args.includes('--smooth'), modes = opt('modes', '60,75,75r,75j,144,120,50,30,75d').split(',');
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-walkshake3'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const results = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const mode of modes) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&seed=5&renderer=gl`);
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
    for (let i = 0; i < 10; i++) { await page.keyboard.press('1'); await page.waitForTimeout(300); }
    await page.evaluate(async ({ mode, smooth }) => {
      const clock = smooth ? new (await import('/apps/web/src/native/browser-presentation.ts')).FrameClock() : null;
      const hz = { 60: 60, 75: 74.89, '75r': 74.89, '75j': 74.89, '75d': 74.89, 144: 144, 120: 120, 50: 50, 30: 30 }[mode];
      goldfantasy.host.stop();
      let real = performance.now(), seed = 7, n = 0;
      window.trueT = 0;
      const step = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        const r = seed / 2147483648;
        real += 1000 / hz * (mode === '75d' && ++n % 40 === 0 ? 2 : 1);
        let stamp = real;
        if (mode === '75r') stamp = Math.round(real);
        if (mode === '75j') stamp = real + (r * 2 - 1) * 2;
        window.trueT = real;
        goldfantasy.host.render((clock ? clock.next(stamp) : stamp) / 1000);
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      const geo = await import('/packages/engine/src/geometry.ts'), odin = await import('/packages/engine/src/odin-identity.ts');
      const g = goldfantasy.app.gameSession.game, t = g.town;
      window.log = [];
      const update = g.renderer.update.bind(g.renderer);
      g.renderer.update = (...a) => {
        const o = odin.odinOf(t), p = geo.project(o.position.x, o.position.y), c = a[2];
        window.log.push({ t: window.trueT, cx: c.x, cy: c.y, z: c.zoom, px: p.x, py: p.y, tick: t.time });
        return update(...a);
      };
    }, { mode, smooth });
    await page.mouse.move(900, 300);
    for (let i = 0; i < Math.abs(wheel); i++) { await page.mouse.wheel(0, Math.sign(wheel) * 100); await page.waitForTimeout(120); }
    await page.waitForTimeout(600);
    let born = false;
    for (let i = 0; i < 40 && !born; i++) {
      await page.keyboard.press('Shift');
      await page.waitForTimeout(160);
      born = await page.evaluate(async () => { const s = await import('/packages/engine/src/sprouts.ts'); return goldfantasy.app.gameSession.game.town.folk.some((p) => s.isSprout(p) && p.health > 0); });
    }
    await page.waitForTimeout(400);
    const w = await page.evaluate(() => window.log.length);
    await page.keyboard.down('d');
    await page.waitForTimeout(6000);
    await page.keyboard.up('d');
    const f = (await page.evaluate(() => window.log)).slice(w);
    await page.close();
    // Steady window: the last 3.5 s of the walk. Per frame, x in screen px of: camera, Odin on screen, a fixed world
    // point on screen, Odin's drawn world position. Deviation from the window's mean rate times the true frame length.
    const end = f.at(-1).t, s = f.filter((r) => r.t > end - 3500 && r.t <= end), z = s[0].z;
    const series = {
      camera: s.map((r) => r.cx * r.z), odin: s.map((r) => (r.px - r.cx) * r.z), world: s.map((r) => (0 - r.cx) * r.z), drawn: s.map((r) => r.px * r.z),
      cameraY: s.map((r) => r.cy * r.z), odinY: s.map((r) => (r.py - r.cy) * r.z),
    };
    const dev = (v) => {
      const rate = (v.at(-1) - v[0]) / (s.at(-1).t - s[0].t);
      let sum = 0, most = 0;
      for (let i = 1; i < v.length; i++) {
        const e = Math.abs(v[i] - v[i - 1] - rate * (s[i].t - s[i - 1].t));
        sum += e * e; most = Math.max(most, e);
      }
      return [Math.sqrt(sum / (v.length - 1)), most];
    };
    const row = { mode, frames: s.length, zoom: +z.toFixed(2) };
    for (const [k, v] of Object.entries(series)) { const [r, m] = dev(v); row[k] = `${r.toFixed(3)}/${m.toFixed(3)}`; }
    console.log(JSON.stringify(row));
    results.push(row);
    if (out) { mkdirSync(out, { recursive: true }); writeFileSync(`${out}/trace-${mode}.json`, JSON.stringify(s)); }
  }
} finally {
  await browser?.close();
  await server.close();
}
