// Times the title's frames to the end of the GPU's work (a one-pixel read after each present forces it), so that
// what the GPU does a frame is seen and not only the calls that queue it. Run from the repository root:
//   node studies/title-still/gpu-time.mjs   (env SIZES='[[w,h,dpr],...]', LAYERS=1 to also time with each layer hidden)
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const sizes = process.env.SIZES ? JSON.parse(process.env.SIZES) : [[1920, 1080, 1], [1920, 1080, 2], [1200, 760, 1]];
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const [width, height, dpr] of sizes) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 120000 });
    const result = await page.evaluate((layers) => {
      const host = goldfantasy.host, app = goldfantasy.app;
      host.stop();
      const canvas = document.querySelector('canvas'),
        gl = canvas.getContext('webgl2') || canvas.getContext('webgl'),
        pixel = new Uint8Array(4);
      let t = performance.now() / 1000;
      const time = (n) => {
        const all = [];
        for (let i = 0; i < n; i++) {
          const a = performance.now();
          host.render((t += 1 / 60));
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
          all.push(performance.now() - a);
        }
        all.sort((x, y) => x - y);
        return { median: +all[n >> 1].toFixed(2), p95: +all[Math.floor(n * 0.95)].toFixed(2) };
      };
      time(30);
      const out = { all: time(120) };
      if (layers) {
        const r = app.preview.renderer;
        for (const name of ['ground', 'objects', 'clouds', 'darkness', 'warmth', 'lights', 'overcast', 'sunlight', 'vignette', 'groundCover', 'precipitation']) {
          const layer = r[name];
          if (!layer || !('alpha' in layer)) continue;
          const was = layer.alpha;
          const setAlpha = (v) => { layer.opacity(v); };
          // Hidden each frame (the renderer may show it again).
          const render = host.render.bind(host);
          host.render = (...a) => { setAlpha(0); r.adapter.sync(r.root); return render(...a); };
          out['without ' + name] = time(60);
          host.render = render;
          setAlpha(was);
        }
      }
      return out;
    }, !!process.env.LAYERS);
    console.log(JSON.stringify({ width, height, dpr, ...result }));
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
