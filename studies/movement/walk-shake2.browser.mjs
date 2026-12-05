// How smoothly the view and Odin move on screen while he walks, in the real app, from the world transform the
// renderer actually draws with (shake, kicks and leans included), on a debug day start of either map.
//   node studies/movement/walk-shake2.browser.mjs [--map 1|2] [--day 1|4] [--mode callback|frame|drops]
//     [--zooms 2.46,4,8] [--battle] [--phone] [--only keys,pointer,click,stick,rim,tree,block]
// Prints, per condition: view speed (px/s), view jerk and Odin jerk (RMS / most of the second difference of the screen
// position, px a sixtieth), and how much of the view's motion was the renderer's own shake (most px).
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; },
  map = Number(opt('map', 1)), day = Number(opt('day', 4)), mode = opt('mode', 'frame'),
  zooms = opt('zooms', '2.46,4,8').split(',').map(Number), battle = args.includes('--battle'),
  phone = args.includes('--phone'), only = opt('only', 'keys,pointer,click,stick,rim,tree,block').split(',');
const viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  W = viewport.width, H = viewport.height;
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-walkshake'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport, hasTouch: phone, isMobile: phone, deviceScaleFactor: 1 }),
    page = await context.newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5&day=${day}&map=${map}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate((mode) => {
    goldfantasy.host.stop();
    window.mode = mode;
    window.frameNo = 1;
    let seed = 12345;
    window.late = () => (mode === 'callback' ? 0.0003 + 0.0037 * ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) : 0);
    window.frame = () => {
      if (mode === 'drops' && ++window.frameNo % 9 === 0) ++window.frameNo;
      else if (mode !== 'drops') ++window.frameNo;
      goldfantasy.host.render((window.t = window.frameNo / 60) + window.late());
    };
  }, mode);
  const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) { window.frame(); window.settle?.(); } }, n);
  const click = async (id) => {
    const r = await page.evaluate((id) => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === id)?.bounds, id);
    if (!r) return false;
    if (phone) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
    else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
    return true;
  };
  await frames(4);
  for (let i = 0; i < 60 && !(await click('new-game')); i++) await frames(10);
  for (let i = 0; i < 160 && !(await page.evaluate(() => goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None')); i++) {
    await page.keyboard.press('Escape');
    await frames(10);
  }
  await frames(30);
  if (!phone) await page.mouse.move(W - 4, H / 2);
  await page.evaluate(async ({ battle }) => {
    const mod = {
      perks: await import('/packages/engine/src/odin-perks.ts'),
      odin: await import('/packages/engine/src/odin-identity.ts'),
      rounds: await import('/packages/engine/src/raid-rounds.ts'),
      geo: await import('/packages/engine/src/geometry.ts'),
      area: await import('/packages/engine/src/play-area.ts'),
    };
    window.mod = mod;
    const g = goldfantasy.app.gameSession.game, t = g.town;
    window.settle = () => {
      const o = mod.odin.odinOf(t);
      o.health = 1;
      while (mod.perks.pendingPerks(t) && mod.perks.perkOffer(t) && mod.perks.takeOffered(t, 0));
      g.paused = false;
    };
    // Into the day's battle by ticks alone, 25 s in, so raiders are about.
    if (battle) {
      for (let i = 0; i < 60 * 400 && mod.rounds.roundOutlook(t)?.phase !== 'battle'; i++) { t.advance(1 / 60); g.dispatchWork(); window.settle(); }
      for (let i = 0; i < 60 * 25; i++) { t.advance(1 / 60); g.dispatchWork(); window.settle(); }
    }
    window.home = { ...mod.odin.odinOf(t).position };
    // What the world is drawn with this frame: its matrix, and where Odin was drawn.
    const world = g.renderer.world, transform = world.transform.bind(world);
    world.transform = (m) => { window.matrix = m; return transform(m); };
    const update = g.renderer.update.bind(g.renderer);
    g.renderer.update = (...a) => { window.drawn = { ...mod.odin.odinOf(t).position }; window.cam = { x: a[2].x, y: a[2].y, z: a[2].zoom }; return update(...a); };
    window.log = [];
    window.record = () => {
      const m = window.matrix, p = mod.geo.project(window.drawn.x, window.drawn.y),
        base = [Math.round(Math.round(g.viewWidth / 2) - Math.round(window.cam.x * window.cam.z)), 0];
      window.log.push({ t: window.t, cx: m[2], cy: m[5], z: m[0], ox: m[0] * p.x + m[2], oy: m[4] * p.y + m[5], sx: m[2] - (g.viewWidth / 2 - window.cam.x * window.cam.z), sy: m[5] - (g.viewHeight / 2 - window.cam.y * window.cam.z), pos: window.drawn, moving: mod.odin.odinOf(t).moving() });
    };
    window.measured = (n) => { for (let i = 0; i < n; i++) { window.frame(); window.settle(); window.record(); } };
  }, { battle });
  const setup = (zoom, at) => page.evaluate(({ zoom, at }) => {
    const g = goldfantasy.app.gameSession.game, t = g.town, o = mod.odin.odinOf(t);
    o.position = { ...(at ?? window.home) };
    t.orderStop([o.id]);
    o.path = [];
    g.camera.zoom = zoom;
    g.zoomGoal = -1;
    window.log = [];
  }, { zoom, at });
  const stats = () => page.evaluate(() => {
    const L = window.log.slice(30);
    const jerk = (k) => {
      let sum = 0, most = 0;
      const v = (i) => [(L[i][k + 'x'] - L[i - 1][k + 'x']) / (L[i].t - L[i - 1].t) / 60, (L[i][k + 'y'] - L[i - 1][k + 'y']) / (L[i].t - L[i - 1].t) / 60];
      for (let i = 2; i < L.length; i++) {
        const [ax, ay] = v(i - 1), [bx, by] = v(i), j = Math.hypot(bx - ax, by - ay);
        sum += j * j;
        if (j > most) { most = j; window.worst = i; }
      }
      return [Math.sqrt(sum / Math.max(1, L.length - 2)), most];
    };
    const a = L[0], b = L.at(-1), speed = Math.hypot(b.cx - a.cx, b.cy - a.cy) / (b.t - a.t);
    let shake = 0, zs = new Set();
    for (const f of L) { shake = Math.max(shake, Math.hypot(f.sx, f.sy)); zs.add(f.z.toFixed(3)); }
    const moved = Math.hypot(b.pos.x - a.pos.x, b.pos.y - a.pos.y);
    return { speed: Math.round(speed), moved: +moved.toFixed(1), view: jerk('c').map((v) => +v.toFixed(2)), odin: jerk('o').map((v) => +v.toFixed(2)), shake: +shake.toFixed(2), zooms: zs.size };
  });
  const rows = [], row = async (zoom, how) => {
    rows.push({ zoom, how, ...(await stats()) });
    if (args.includes('--trace') && how.includes(opt('trace', ''))) console.log(how, zoom, (await page.evaluate(() => window.log.slice(30).map((f, i, L) => i ? `${((f.ox - L[i - 1].ox)).toFixed(2)},${(f.oy - L[i - 1].oy).toFixed(2)} v ${(f.cx - L[i - 1].cx).toFixed(2)},${(f.cy - L[i - 1].cy).toFixed(2)} w ${(f.pos.x - L[i - 1].pos.x).toFixed(4)},${(f.pos.y - L[i - 1].pos.y).toFixed(4)} ${f.moving}` : ''))).join('\n'));
  };
  const keys = { right: ['d'], 'down-right': ['s', 'd'], down: ['s'], 'down-left': ['s', 'a'], left: ['a'], 'up-left': ['w', 'a'], up: ['w'], 'up-right': ['w', 'd'] };
  const walkKeys = async (zoom, held, name, at, n = 150) => {
    await setup(zoom, at);
    await frames(20);
    for (const k of held) await page.keyboard.down(k);
    await page.evaluate((n) => window.measured(n), n);
    for (const k of held) await page.keyboard.up(k);
    await row(zoom, name);
    await frames(10);
  };
  const cdp = phone ? await context.newCDPSession(page) : null;
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  for (const zoom of zooms) {
    if (only.includes('keys') && !phone) for (const [name, held] of Object.entries(keys)) await walkKeys(zoom, held, 'keys ' + name);
    if (only.includes('pointer') && !phone) {
      await setup(zoom);
      await frames(20);
      await page.mouse.move(W / 2 + 188, H / 2);
      await page.mouse.down();
      await page.mouse.move(W / 2 + 200, H / 2);
      for (let i = 0; i < 150; i++) {
        const a = (i / 150) * Math.PI;
        await page.mouse.move(W / 2 + 200 * Math.cos(a), H / 2 - 32 + 150 * Math.sin(a));
        await page.evaluate(() => window.measured(1));
      }
      await page.mouse.up();
      await row(zoom, 'held pointer turning');
      await setup(zoom);
      await frames(20);
      await page.mouse.move(W / 2 + 138, H / 2 + 120);
      await page.mouse.down();
      await page.mouse.move(W / 2 + 150, H / 2 + 120);
      await page.evaluate(() => window.measured(150));
      await page.mouse.up();
      await row(zoom, 'held pointer still');
      await page.mouse.move(W - 4, H / 2);
    }
    if (only.includes('click') && !phone) {
      await setup(zoom);
      await frames(20);
      await page.mouse.move(W / 2 - 300, H / 2 - 150);
      await frames(5);
      await page.mouse.click(W / 2 - 300, H / 2 - 150);
      await page.evaluate((n) => window.measured(n), 90);
      await row(zoom, 'click-walk');
      await page.mouse.move(W - 4, H / 2);
    }
    if (only.includes('stick') && phone) {
      for (const [name, dx, dy] of [['stick right', 50, 0], ['stick up', 0, -50], ['stick down-left', -35, 35]]) {
        await setup(zoom);
        await frames(20);
        const bx = W / 2 - 80, by = H / 2 + 200;
        await touch('touchStart', bx, by);
        await frames(2);
        for (let i = 1; i <= 6; i++) { await touch('touchMove', bx + (dx * i) / 6, by + (dy * i) / 6); await frames(1); }
        await page.evaluate(() => window.measured(150));
        await touch('touchEnd');
        await row(zoom, name);
        await frames(10);
      }
    }
    // Into and along the rim: from the play area's middle straight out toward its nearest rim tile, held on.
    const geo = await page.evaluate(() => {
      const t = goldfantasy.app.gameSession.game.town, a = mod.area.playArea(t.world), o = window.home;
      let rim = null, best = 1e9, tree = null, rock = null;
      for (let y = a.box.y; y < a.box.y + a.box.h; y++) for (let x = a.box.x; x < a.box.x + a.box.w; x++) {
        if (!a.inside(x, y)) continue;
        const d = Math.hypot(x - o.x, y - o.y);
        if ((!a.inside(x + 1, y) || !a.inside(x - 1, y) || !a.inside(x, y + 1) || !a.inside(x, y - 1)) && d < best && d > 4) { best = d; rim = { x: x + 0.5, y: y + 0.5 }; }
      }
      return { rim, shore: a.shore ?? null };
    });
    if (only.includes('rim') && !phone && geo.rim) {
      const from = await page.evaluate((r) => { const o = window.home, d = Math.hypot(r.x - o.x, r.y - o.y); return { x: r.x - ((r.x - o.x) / d) * 3, y: r.y - ((r.y - o.y) / d) * 3, dir: { x: (r.x - o.x) / d, y: (r.y - o.y) / d } }; }, geo.rim);
      // Keys whose screen direction is nearest the world direction to the rim.
      const s = { x: from.dir.x - from.dir.y, y: (from.dir.x + from.dir.y) / 2 }, held = [];
      if (s.x > 0.38 * Math.hypot(s.x, s.y)) held.push('d');
      if (s.x < -0.38 * Math.hypot(s.x, s.y)) held.push('a');
      if (s.y > 0.38 * Math.hypot(s.x, s.y)) held.push('s');
      if (s.y < -0.38 * Math.hypot(s.x, s.y)) held.push('w');
      await walkKeys(zoom, held, 'into the rim ' + held.join(''), { x: from.x, y: from.y }, 180);
    }
  }
  console.log(`map ${map} day ${day}${battle ? ' battle' : ''} clock ${mode} ${phone ? 'phone' : 'desk'}; px a sixtieth, RMS / most`);
  console.log('zoom  how                      speed  moved  view jerk      odin jerk      shake zooms');
  for (const r of rows) console.log(`${String(r.zoom).padEnd(5)} ${r.how.padEnd(24)} ${String(r.speed).padStart(5)} ${String(r.moved).padStart(6)}  ${r.view.join(' / ').padEnd(14)} ${r.odin.join(' / ').padEnd(14)} ${r.shake} ${r.zooms}`);
  if (errors.length) console.log(errors.slice(0, 3));
} finally {
  await browser?.close();
  await server.close();
}
