// Pictures of the packs: Odin's pack window with goods in both columns (desktop 1200x760 and touch 390x780), pieces
// drawn into his pack in flight at zoom 2.46 and 6, and a strip of a worker's carry loop between a tree and the store.
// Run from the repository root: node studies/pack/capture.browser.mjs [desk|touch]
// Writes artifacts/refactor/opus-pack/*.png.
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve('artifacts/refactor/opus-pack');
await mkdir(resolve(out, 'loop'), { recursive: true });
const only = process.argv[2];
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;

const install = async () => {
  const [geometry, catalog, sprouts, equipment, own, raids, band, ground, person] = await Promise.all([
    import('/packages/engine/src/geometry.ts'),
    import('/packages/engine/src/building-catalog.ts'),
    import('/packages/engine/src/sprouts.ts'),
    import('/packages/engine/src/equipment.ts'),
    import('/packages/engine/src/odin-on-his-own.ts'),
    import('/packages/engine/src/raid-progression.ts'),
    import('/packages/engine/src/odin-band.ts'),
    import('/packages/engine/src/ground-loads.ts'),
    import('/packages/engine/src/person.ts'),
  ]);
  const game = () => goldfantasy.app.gameSession.game,
    town = () => game().town,
    odin = () => town().folk[0];
  const c = (window.cap = {
    camp: null,
    stage() {
      raids.setInvasionDials({ stream: false });
      const t = town(),
        camp = t.world.camp();
      c.camp = { ...camp };
      t.place(catalog.Structure.Camp, camp, 0);
      for (const b of t.placed) b.progress = 1;
      t.unfounded = false;
      t.reveal(camp.x, camp.y, 40);
      for (const p of t.folk) if (p !== odin()) p.health = -1;
      t.folk = t.folk.filter((p) => p.health > 0);
      const o = odin();
      o.position = t.grid.nearestWalkable({ x: camp.x + 2.5, y: camp.y + 2 });
      o.path = [];
      band.setShare(t, 0);
      ++t.changes;
    },
    goods() {
      const t = town(),
        o = odin(),
        stock = t.stock(t.placed[0].id);
      equipment.addInventory(o, 'wood', 23);
      equipment.addInventory(o, 'stone', 9);
      equipment.addInventory(o, 'bones', 4);
      stock.wood = 30;
      stock.stone = 12;
    },
    worker() {
      const t = town(),
        p = sprouts.makeSprout(t, sprouts.TreeSpecies.GreenFir, t.grid.nearestWalkable({ x: c.camp.x + 1.5, y: c.camp.y + 1.5 }));
      return p.id;
    },
    loads() {
      const t = town(),
        o = odin();
      ground.layLoad(t, t.grid.nearestWalkable({ x: o.position.x + 2.2, y: o.position.y - 0.6 }), catalog.Product.Wood, 3);
      ground.layLoad(t, t.grid.nearestWalkable({ x: o.position.x - 1.4, y: o.position.y + 1.6 }), catalog.Product.Stone, 2);
      ground.layLoad(t, t.grid.nearestWalkable({ x: o.position.x + 0.6, y: o.position.y + 2.4 }), catalog.Product.Bones, 1);
    },
    run(seconds, dt = 0.1) {
      const t = town();
      for (let left = Math.round(seconds / dt); left > 0; --left) {
        own.noteOdinInput(t);
        t.advance(dt);
      }
      // The loop is the subject: no first-time card over it.
      if (game().guide.card) game().guide.card = null;
      c.frames(2);
    },
    frames(n) {
      for (let i = 0; i < n; ++i) goldfantasy.host.render((window.capClock += 0.001));
    },
    zoom(z) {
      game().camera.zoom = z;
      game().renderer.invalidatePresentation?.();
    },
    open(on) {
      game().packOpen = on;
      game().selected = -1;
    },
    screenOf(id) {
      const g = game(),
        p = town().person(id);
      return g.camera.toScreen(geometry.project(p.position.x, p.position.y), g.viewWidth, g.viewHeight);
    },
    describe(id) {
      const p = town().person(id);
      const what = p.activity === person.Activity.Hauling ? 'to the store' : person.Activity[p.activity].toLowerCase();
      return { activity: p.activity, carrying: p.carrying, text: `${what}, carries ${p.carrying}` };
    },
  });
};

try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const touch of [false, true]) {
    if (only && (only === 'touch') !== touch) continue;
    const viewport = touch ? { width: 390, height: 780 } : { width: 1200, height: 760 };
    const context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 });
    const page = await context.newPage(),
      tag = touch ? 'touch' : 'desk';
    page.on('pageerror', (e) => console.log(tag, 'page error', e.message));
    try {
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
      await page.evaluate(() => {
        if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
        goldfantasy.host.stop();
        window.capClock = Math.max(0, goldfantasy.app.lastFrame || 0);
      });
      const frames = (n, dt = 0.16) =>
        page.evaluate(([n, dt]) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.capClock += dt)); }, [n, dt]);
      const click = async (id, menu = false) => {
        const r = await page.evaluate(
          ({ id, menu }) => (menu ? goldfantasy.app.overlay : goldfantasy.app.gameSession.game.context).controls.find((c) => c.enabled && c.id === id)?.bounds,
          { id, menu },
        );
        if (!r) throw Error(`no ${id}`);
        if (touch) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
        else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
        await frames(2);
      };
      await frames(4);
      await click('new-game', true);
      await frames(8);
      await page.keyboard.press('Escape');
      await frames(30);
      for (let i = 0; i < 6; i++) {
        const ok = await page.evaluate(() => goldfantasy.app.gameSession.game.context.controls.some((c) => c.enabled && c.id === 'guide-card/ok'));
        if (!ok) break;
        await click('guide-card/ok');
      }
      await page.evaluate(install);
      await page.evaluate(() => cap.stage());
      await page.evaluate(() => cap.run(1));
      if (!touch) await page.mouse.move(600, 200);

      // The window, opened by its tile, with goods on both sides.
      await page.evaluate(() => cap.goods());
      await frames(2);
      await click('odin/pack');
      await frames(6, 0.05);
      await page.evaluate(() => cap.frames(3));
      await page.screenshot({ path: resolve(out, `${tag}-window.png`) });
      // A row's take and its send.
      await click('odin/pack/2/take');
      await frames(3, 0.05);
      await page.screenshot({ path: resolve(out, `${tag}-window-taken.png`) });
      await page.evaluate(() => cap.open(false));
      await frames(6, 0.05);

      if (!touch) {
        // Pieces in flight, at a crowd's zoom and close up.
        for (const zoom of [2.46, 6]) {
          await page.evaluate((z) => cap.zoom(z), zoom);
          await frames(4, 0.05);
          await page.evaluate(() => cap.loads());
          await page.evaluate(() => cap.run(0.1, 1 / 60));
          await page.evaluate(() => cap.run(0.05, 1 / 60));
          await page.screenshot({ path: resolve(out, `draw-zoom-${zoom}.png`) });
          await page.evaluate(() => cap.run(0.1, 1 / 60));
          await page.screenshot({ path: resolve(out, `draw-zoom-${zoom}-later.png`) });
          await page.evaluate(() => cap.run(1));
        }

        // A worker's loop: tree, one in hand, the store, back.
        await page.evaluate(() => cap.zoom(4.2));
        const id = await page.evaluate(() => cap.worker());
        const files = [],
          labels = [];
        let last = '';
        for (let k = 0; k < 120 && files.length < 10; ++k) {
          await page.evaluate(() => cap.run(0.5));
          const now = await page.evaluate((id) => cap.describe(id), id);
          const key = `${now.activity}:${now.carrying}`;
          if (key === last && k % 6) continue;
          last = key;
          const at = await page.evaluate((id) => cap.screenOf(id), id),
            clip = { x: Math.min(1200 - 260, Math.max(0, Math.round(at.x - 130))), y: Math.min(760 - 220, Math.max(0, Math.round(at.y - 150))), width: 260, height: 220 },
            file = resolve(out, 'loop', `${String(files.length).padStart(2, '0')}.png`);
          await page.screenshot({ path: file, clip });
          files.push(file);
          labels.push(`${(k + 1) * 0.5}s ${now.text}`);
        }
        execFileSync('python3', ['-I', '-c', `
import sys
from PIL import Image
from PIL import ImageDraw
n = (len(sys.argv) - 2) // 2
files, labels = sys.argv[1:1 + n], sys.argv[1 + n:1 + 2 * n]
images = [Image.open(f).convert('RGB') for f in files]
w, h = images[0].size
cols = 5
strip = Image.new('RGB', (w * cols, (h + 22) * ((len(images) + cols - 1) // cols)), (20, 18, 28))
draw = ImageDraw.Draw(strip)
for i, im in enumerate(images):
    x, y = (i % cols) * w, (i // cols) * (h + 22)
    strip.paste(im, (x, y))
    draw.text((x + 6, y + h + 5), labels[i], fill=(232, 222, 196))
strip.save(sys.argv[-1])
`, ...files, ...labels, resolve(out, 'carry-loop-strip.png')]);
      }
      console.log(tag, 'done');
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  await server.close();
}
