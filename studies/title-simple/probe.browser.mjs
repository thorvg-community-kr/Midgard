// Renders the title's world from chosen views, to compose its still view. Run from the repository root:
//   VIEWS='[[name,width,height,touch,u,v,zoom],...]' node studies/title-simple/probe.browser.mjs OUT_DIR
// `u` and `v` are tiles across and down the screen from the map's starting point (`brow-shape.ts`); without them
// (null) the title's own view is kept. Prints the title's landmarks in the screen's measure.
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve(process.argv[2] ?? 'artifacts/refactor/opus-title2/probe');
const views = JSON.parse(process.env.VIEWS ?? '[["wide",1440,900,false,2,-4,0.7]]');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const groups = new Map();
  for (const v of views) groups.set(`${v[1]}x${v[2]}x${v[3]}`, [...(groups.get(`${v[1]}x${v[2]}x${v[3]}`) ?? []), v]);
  for (const list of groups.values()) {
    const [, width, height, touch] = list[0];
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 120000 });
    const marks = await page.evaluate(async () => {
      goldfantasy.host.stop();
      window.clock = Math.max(0, goldfantasy.app.lastFrame || 0) + 1;
      window.frames = (n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 60)); };
      const { browOf, browUV, crestAt } = await import('/packages/engine/src/brow-shape.ts');
      const { lakeMiddle } = await import('/packages/engine/src/brow-shaping.ts');
      const { worldTreeFoot } = await import('/packages/engine/src/world-tree-bough.ts');
      const town = goldfantasy.app.preview.state(), brow = browOf(town.world);
      window.titleCamera = goldfantasy.app.titlePlay.camera.bind(goldfantasy.app.titlePlay);
      if (!brow) return { brow: false, view: goldfantasy.app.preview.view() };
      const uv = (p) => p && browUV(brow, p.x, p.y);
      return {
        brow: true, camp: brow.camp, saddle: { u: brow.saddle, v: crestAt(brow, brow.saddle) }, lake: lakeMiddle(brow),
        tree: uv(worldTreeFoot(town.world)),
        buildings: town.buildings().map((b) => ({ kind: b.kind, ...uv(b.center) })),
        view: goldfantasy.app.preview.view(),
      };
    });
    console.log(JSON.stringify(marks));
    for (const [name, , , , u, v, zoom] of list) {
      await page.evaluate(async ([u, v, zoom]) => {
        const { browOf, browPoint } = await import('/packages/engine/src/brow-shape.ts');
        const { project, Camera } = await import('/packages/engine/src/geometry.ts');
        const town = goldfantasy.app.preview.state(), brow = browOf(town.world);
        if (u === null || !brow) goldfantasy.app.titlePlay.camera = window.titleCamera;
        else {
          const p = browPoint(brow, u, v), s = project(p.x, p.y);
          goldfantasy.app.titlePlay.camera = () => new Camera(s.x, s.y, zoom);
        }
        window.frames(150);
      }, [u, v, zoom]);
      await page.screenshot({ path: resolve(out, `${name}.png`) });
      // What a frame of this view costs: the median and the 95th of 120 renders, in ms.
      const cost = await page.evaluate(() => {
        const times = [];
        for (let i = 0; i < 120; i++) {
          const at = performance.now();
          window.frames(1);
          times.push(performance.now() - at);
        }
        times.sort((a, b) => a - b);
        return { median: +times[60].toFixed(2), p95: +times[114].toFixed(2), zoom: goldfantasy.app.preview.view().zoom };
      });
      console.log(name, JSON.stringify(cost));
    }
    if (errors.length) console.log('errors', errors);
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
