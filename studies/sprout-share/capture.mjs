// The share and the crowd in pictures: sixty stand-in tree children on the founding shore, led by real keys and taps.
// Run from the repository root: node studies/sprout-share/capture.mjs [desk|touch]
// Writes artifacts/refactor/sprout-share/sheet.jpg (both) or sheet-desk.jpg / sheet-touch.jpg.
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const out = resolve('artifacts/refactor/sprout-share');
await mkdir(resolve(out, 'shots'), { recursive: true });
const only = process.argv[2];
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
const shots = [];
let browser;

const install = async () => {
  const [person, geometry, catalog, player, sprouts, equipment] = await Promise.all([
    import('/packages/engine/src/person.ts'),
    import('/packages/engine/src/geometry.ts'),
    import('/packages/engine/src/building-catalog.ts'),
    import('/packages/engine/src/odin-player.ts'),
    import('/packages/engine/src/sprouts.ts'),
    import('/packages/engine/src/equipment.ts'),
  ]);
  const { Activity, Calling, Race, Role } = person,
    game = () => goldfantasy.app.gameSession.game,
    town = () => game().town,
    odin = () => town().folk[0];
  const c = (window.cap = {
    camp: null,
    stage(count) {
      const t = town(),
        camp = t.world.camp();
      c.camp = { ...camp };
      t.place(catalog.Structure.Camp, camp, 0);
      for (const b of t.placed) b.progress = 1;
      t.stock().food = 5000;
      t.stock().water = 5000;
      t.reveal(camp.x, camp.y, 40);
      t.place(catalog.Structure.Tent, { x: camp.x + 5, y: camp.y + 3 }, 0);
      // A tree child is what it holds: a felling axe, a sword, a bow or nothing.
      const kinds = ['wooden-axe', 'wooden-sword', 'short-bow', ''];
      for (let i = 0; i < count; ++i) {
        const r = 2 + 0.5 * Math.sqrt(i),
          at = t.grid.nearestWalkable({ x: camp.x + Math.cos(i * 2.4) * r, y: camp.y + 1 + Math.sin(i * 2.4) * r }),
          p = t.makePerson(Role.Resident, Calling.Settler, at, Race.TreeBorn),
          item = kinds[i % 4];
        if (item && equipment.addInventory(p, item))
          p.equipment[item === 'wooden-axe' ? 'tool1' : 'weapon'] = p.inventory.findIndex((stack) => stack?.item === item) + 1;
        t.folk.push(p);
      }
      const o = odin();
      o.position = t.grid.nearestWalkable({ x: camp.x + 3, y: camp.y + 2 });
      o.path = [];
      t.told.push('firstPeopleDeed');
      ++t.changes;
    },
    run(seconds) {
      const t = town();
      for (let left = Math.round(seconds * 10); left > 0; --left) {
        if (game().paused) game().paused = false;
        // Stand-ins are residents underneath: kept fed and rested so that only the band and the work are seen.
        if (left % 20 === 0)
          for (const p of t.folk) {
            p.food = p.hydration = p.rest = 1;
            p.stress = 0;
            if (p !== odin()) p.health = Math.max(p.health, 1);
          }
        if (left % 50 === 0) t.stock().wood = t.stock().stone = 20;
        t.advance(0.1);
        if (left % 2 === 0) goldfantasy.host.render((window.capClock += 0.001));
      }
      for (let i = 0; i < 3; ++i) goldfantasy.host.render((window.capClock += 0.001));
    },
    frames(n) {
      for (let i = 0; i < n; ++i) goldfantasy.host.render((window.capClock += 0.001));
    },
    walk(dx, dy) {
      const t = town();
      return player.walkOdin(t, t.grid.nearestWalkable({ x: c.camp.x + dx, y: c.camp.y + dy }));
    },
    zoom(z) {
      game().camera.zoom = z;
      game().renderer.invalidatePresentation?.();
    },
    control(id) {
      const k = game().context.controls.find((k) => k.enabled && k.id === id);
      return k ? { x: k.bounds.x, y: k.bounds.y, w: k.bounds.w, h: k.bounds.h } : null;
    },
    dock() {
      const r = game().dockTarget;
      return { x: r.x, y: r.y, w: r.w, h: r.h };
    },
    info() {
      const t = town(),
        names = ['with axes', 'with swords', 'with bows', 'bare-handed'],
        held = (p) => (equipment.equippedItem(p, 'tool1') ? 0 : !equipment.equippedItem(p, 'weapon') ? 3 : equipment.equippedItem(p, 'weapon').visual === 'bow' ? 2 : 1),
        follow = [0, 0, 0, 0],
        work = [0, 0, 0, 0];
      for (const p of t.folk) {
        if (!sprouts.isSprout(p)) continue;
        (t.band.has(p.id) ? follow : work)[held(p)]++;
      }
      const tell = (list) => list.map((n, i) => (n ? `${n} ${names[i]}` : '')).filter(Boolean).join(', ') || 'nobody';
      return {
        share: Math.round(t.band.share * 100),
        following: follow.reduce((a, b) => a + b, 0),
        text: `follow: ${tell(follow)}; work: ${tell(work)}`,
        posted: t.band.posted,
        zoom: game().camera.zoom,
        doing: Object.entries(t.folk.slice(1).reduce((m, p) => ((m[Activity[p.activity]] = (m[Activity[p.activity]] ?? 0) + 1), m), {})).map(([k, v]) => `${k} ${v}`).join(', '),
      };
    },
  });
};

try {
  await server.listen();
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
      const still = (n = 2) => page.evaluate((n) => cap.frames(n), n);
      const run = (s) => page.evaluate((s) => cap.run(s), s);
      const info = () => page.evaluate(() => cap.info());
      const control = (id) => page.evaluate((id) => cap.control(id), id);
      const tapAt = async (x, y) => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
      const press = async (id) => {
        const r = await control(id);
        if (!r) throw Error(`No control ${id}`);
        await tapAt(r.x + r.w / 2, r.y + r.h / 2);
        await still(2);
      };
      const key = async (k) => { await page.keyboard.press(k); await still(2); };
      const dismiss = async () => { for (let i = 0; i < 8 && (await control('guide-card/ok')); i++) await press('guide-card/ok'); };
      const fewer = () => (touch ? press('odin/share-fewer') : key('z'));
      const more = () => (touch ? press('odin/share-more') : key('x'));
      const shot = async (name, label, crop) => {
        await dismiss();
        await still(3);
        const file = `${tag}-${name}.png`,
          i = await info();
        await page.screenshot({ path: resolve(out, 'shots', file), ...(crop ? { clip: crop } : {}) });
        shots.push({ file, label: `${label}<br><i>${i.share}%, ${i.following} follow${i.posted ? ' (posted)' : ''}. ${i.text}</i>`, touch, crop: !!crop });
        console.log(tag, name, i.share, i.following, i.text, '|', i.doing, '| zoom', i.zoom);
      };
      const dockCrop = async () => {
        const r = await page.evaluate(() => cap.dock());
        const x = Math.max(0, Math.floor(r.x - 12)), y = Math.max(0, Math.floor(r.y - (touch ? 110 : 12)));
        return { x, y, width: Math.min(viewport.width - x, Math.ceil(r.w + 24 + (touch ? 60 : 0))), height: viewport.height - y };
      };

      await frames(4);
      const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
      await tapAt(start.x + start.w / 2, start.y + start.h / 2);
      await frames(8);
      await page.keyboard.press('Escape');
      await frames(28);
      await page.evaluate(install);
      await page.evaluate(() => cap.stage(60));
      if (touch) await page.evaluate(() => cap.zoom(0.7));
      await frames(3);
      await dismiss();
      if (!touch) await page.mouse.move(1100, 120);
      const usual = (await info()).zoom;

      // The share at 25, 50 and 100: who follows, who works.
      await run(1);
      await fewer();
      await run(9);
      await shot('01-share-25', 'Share 25%: fifteen of the armed follow (sword and bow of one make count alike), everyone else works');
      await shot('01-dock-25', 'The dock at 25%', await dockCrop());
      await more();
      await run(8);
      await shot('02-share-50', 'Share 50% (a game begins here): swords and bows follow, the bare-handed and the axes work');
      await shot('02-dock-50', 'The dock at 50%', await dockCrop());
      await more();
      await more();
      await run(9);
      await shot('03-share-100', `Share 100%: all sixty round Odin, no ring a unit, his gilt ring only (zoom ${usual})`);
      await shot('03-dock-100', 'The dock at 100%: More is spent', await dockCrop());
      if (!touch) {
        await page.evaluate(() => cap.zoom(0.7));
        await shot('04-crowd-phone-zoom', 'The same sixty at the phone zoom (0.7)');
        await page.evaluate((z) => cap.zoom(z), usual);
      }
      // Through the wood south-west of the camp.
      await page.evaluate(() => cap.walk(-4, 7));
      await run(3.2);
      await shot('05-wood-walking', 'Walking into the wood: the crowd trails him along the way he took');
      await run(5);
      await shot('06-wood-stopped', 'He stops among the trees: they bunch round him');
      // Out and through the pass north-east of the camp.
      await page.evaluate(() => cap.walk(9.5, -3.5));
      await run(7.5);
      await shot('07-meadow-stream', 'Across the meadow: a loose stream, never rows');
      await run(6);
      await page.evaluate(() => cap.walk(10.5, -9.5));
      await run(2.6);
      await shot('08-pass-entering', 'Into the pass: the stream narrows to the width of the ground');
      await run(2.6);
      await shot('09-pass-inside', 'In the pass');
      await run(8);
      await shot('10-pass-through', 'Through: bunched again where he stands');
      // Back to the meadow; post the line and walk away.
      await page.evaluate(() => cap.walk(6, 3));
      await run(16);
      await (touch ? press('odin/post') : key('g'));
      await run(4);
      await page.evaluate(() => cap.walk(1, 5));
      await run(5);
      await shot('11-posted', 'Posted: the standard and four rust strokes on the rim of the ground held; Odin has walked on');
      await shot('11-dock-posted', 'The dock while posted', await dockCrop());
      // Call them back, then none.
      await (touch ? press('odin/rally') : key('f'));
      await run(1.2);
      await shot('12-called', 'Call: the line breaks up and comes');
      await fewer();
      await fewer();
      await fewer();
      await fewer();
      await run(5);
      await shot('13-share-0', 'Share 0%: everyone works');
      await shot('13-dock-0', 'The dock at 0%: Fewer is spent', await dockCrop());
    } finally {
      await context.close();
    }
  }
  const cells = [];
  for (const s of shots) {
    const data = (await readFile(resolve(out, 'shots', s.file))).toString('base64');
    cells.push(`<figure class="${s.crop ? 'c' : s.touch ? 't' : 'd'}"><img src="data:image/png;base64,${data}"><figcaption>${s.file}<br>${s.label}</figcaption></figure>`);
  }
  const sheet = await browser.newPage({ viewport: { width: 2500, height: 800 } });
  await sheet.setContent(`<style>body{margin:10px;background:#222;color:#eee;font:15px sans-serif;display:flex;flex-wrap:wrap;gap:10px;align-items:flex-start}
figure{margin:0}figure.d img{width:820px;display:block}figure.t img{width:390px;display:block}figure.c img{display:block}figcaption{padding:4px 0;max-width:820px}figure.t figcaption,figure.c figcaption{max-width:390px;font-size:12px}</style>${cells.join('')}`);
  await sheet.screenshot({ path: resolve(out, only ? `sheet-${only}.jpg` : 'sheet.jpg'), type: 'jpeg', quality: 86, fullPage: true });
} finally {
  await browser?.close();
  await server.close();
}
