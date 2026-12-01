/**
 * Every window of a game in every state, on a desktop (1440x900, mouse) and on a phone held upright (390x844) and
 * sideways (844x390, touch), English and Korean: the arc or drawer, the build menu, the inventory, each building's
 * window (arc hidden and shown), and the tool in hand with its ghost near the foot and near the top. Writes PNGs and a
 * table of the windows' rects to artifacts/refactor/opus-ui/<phase>/ (phase: before or after).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';
import { chromium } from '@playwright/test';

const root = resolve(import.meta.dirname, '../..');
const phase = process.argv[2] ?? 'after';
const output = resolve(root, 'artifacts/refactor/opus-ui', phase);
await mkdir(output, { recursive: true });
const rows = [];
/** Optional: only this viewport and locale, as `1440x900-en`. */
const only = process.argv[3];
let server, browser;

async function stage(page, locale, touch) {
  await page.evaluate(async ([locale, touch]) => {
    (await import('/packages/localization/src/index.ts')).storeLocale(locale);
    (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
    const [{ startNativeGame }, { Tool }, { Camera, project }, { ensureOdin }, { makeSprout, treeSpecies, firstSproutDeed }, { setInvasionDials }, { setExperiments }, { Structure, Resources }] =
      await Promise.all([
        import('/apps/web/src/native/bootstrap.ts'),
        import('/packages/engine/src/game-tools.ts'),
        import('/packages/engine/src/geometry.ts'),
        import('/packages/engine/src/odin-player.ts'),
        import('/packages/engine/src/sprouts.ts'),
        import('/packages/engine/src/raid-progression.ts'),
        import('/packages/engine/src/experiments.ts'),
        import('/packages/engine/src/building-catalog.ts'),
      ]);
    setExperiments({ bosses: false, odinSkills: false, mashing: false, rounds: false, randomBirth: false, merge: false });
    setInvasionDials({ stream: false });
    const runtime = await startNativeGame(document.querySelector('#world'), { titleScreen: false, world: 'Random', seed: 5 }, 'gl', undefined, false);
    const game = runtime.app.game,
      town = game.town,
      odin = ensureOdin(town),
      map = town.map(),
      start = map.camp();
    game.touchMode = touch;
    odin.position = town.grid.nearestWalkable(start);
    for (let i = 0; i < 6; i++)
      makeSprout(town, treeSpecies(map, Math.floor(start.x), Math.floor(start.y), 0), town.grid.nearestWalkable({ x: start.x + 2 + i * 0.6, y: start.y + 2 }));
    town.told.push(firstSproutDeed);
    town.editHour(11);
    Object.defineProperty(town.behaviour, 'playedAt', { get: () => town.time, set() {} });
    const spiral = (kind, from = 2.5) => {
      for (let r = from; r < 18; r += 0.5)
        for (let a = 0; a < 32; ++a) {
          const p = { x: start.x + r * Math.cos((a * Math.PI) / 16), y: start.y + r * Math.sin((a * Math.PI) / 16) };
          if (town.canPlace(kind, p, 0).ok && town.place(kind, p, 0)) return town.placed.at(-1);
        }
      return null;
    };
    const placed = {};
    for (const [name, kind] of [
      ['tent', Structure.Tent],
      ['campfire', Structure.Campfire],
      ['store', Structure.Storehouse],
      ['lumberyard', Structure.Lumberyard],
      ['watchtower', Structure.Watchtower],
      ['sawmill', Structure.Sawmill],
    ])
      placed[name] = spiral(kind);
    town.completeConstruction();
    // The levels the founding buildings gave are chosen, so no card stops the game.
    const { pendingPerks, takeOffered } = await import('/packages/engine/src/odin-perks.ts');
    for (let i = 0; i < 40 && pendingPerks(town) > 0; ++i) takeOffered(town, 0);
    if (placed.watchtower) placed.watchtower.health = 0.6;
    placed.site = spiral(Structure.Tent, 6);
    town.stock(0).add(new Resources(0, 40, 12));
    game.paused = true;
    const at = project(odin.position.x, odin.position.y);
    game.setView(new Camera(at.x, at.y, 1.6));
    window.probe = { runtime, game, town, odin, Tool, placed, frame: 0 };
    runtime.app.services.frameTime = () => window.probe.frame / 60;
  }, [locale, touch]);
}
const frames = (page, count = 2) =>
  page.evaluate((count) => {
    for (let i = 0; i < count; i++) {
      window.probe.runtime.app.dirty = true;
      const { app, host } = window.probe.runtime,
        seconds = ++window.probe.frame / 60;
      if (i >= count - 2) host.render(seconds);
      else app.render(host.width, host.height, seconds);
    }
  }, count);

try {
  server = await createServer({
    root,
    base: '/',
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [
      {
        name: 'ui-windows-probe',
        configureServer(vite) {
          vite.middlewares.use('/ui-windows-probe', (_req, res) => {
            res.setHeader('Content-Type', 'text/html');
            res.end(
              '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><link rel="stylesheet" href="/apps/web/src/native/native.css"><canvas id="world"></canvas>',
            );
          });
        },
      },
    ],
  });
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const url = `http://127.0.0.1:${server.httpServer.address().port}/ui-windows-probe`;
  for (const [width, height, touch] of [[1440, 900, false], [390, 844, true], [844, 390, true]])
    for (const locale of ['EN', 'KR']) {
      if (only && only !== `${width}x${height}-${locale.toLowerCase()}`) continue;
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1 });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto(url);
      await stage(page, locale, touch);
      await frames(page, 20);
      const tag = `${width}x${height}-${locale.toLowerCase()}`;
      const set = (state) =>
        page.evaluate(async (state) => {
          const { game, town, odin, placed, Tool } = window.probe;
          game.selectTool(Tool.Select);
          game.selected = -1;
          game.globalCard = -1;
          game.inventoryOpen = false;
          game.touchPlacement = null;
          game.arcOpen = state.arc;
          const stand = (b) => {
            town.orderStop([odin.id]);
            odin.position = town.grid.nearestWalkable(b ? b.door() : town.map().camp());
          };
          stand(state.building === 'far' ? null : placed[state.building] ?? null);
          if (state.building === 'far') {
            const tent = placed.tent, d = { x: odin.position.x - tent.center.x, y: odin.position.y - tent.center.y };
            odin.position = town.grid.nearestWalkable({ x: tent.center.x + 12, y: tent.center.y - 4 });
            void d;
          }
          if (state.window === 'build') game.globalCard = 0;
          if (state.window === 'inventory') game.inventoryOpen = true;
          if (state.building) game.selectBuilding(state.building === 'far' ? placed.tent.id : placed[state.building].id);
          if (state.tool) {
            // The view on Odin first: on touch it stops following him while a building is in hand.
            const { project } = await import('/packages/engine/src/geometry.ts');
            const at = project(odin.position.x, odin.position.y);
            game.camera.x = at.x;
            game.camera.y = at.y - 32;
            game.selectTool(Tool.Tent);
          }
        }, state);
      const rects = () =>
        page.evaluate(async () => {
          const g = window.probe.game,
            strip = await import('/apps/web/src/native/tool-strip.ts').catch(() => null),
            ghostBox = strip ? strip.ghostRect(g) : null,
            pick = (re) => g.context.controls.filter((c) => re.test(c.id)).map((c) => ({ id: c.id, ...c.bounds }));
          return {
            windows: pick(/^(context-dock|build-window|inventory|window\/.*|tool-strip|panel-close)$/),
            odin: pick(/^odin\//),
            ghost: g.tool !== 0 ? { ...(g.touchPlacement ?? g.cursor) } : null,
            ghostBox: ghostBox ? { ...ghostBox } : null,
            mouse: { ...g.mouse },
            selected: g.selected,
          };
        });
      const shot = async (name, state, note, prepare, settle = 40) => {
        await set(state);
        if (prepare) await prepare();
        await frames(page, settle);
        const file = `${tag}-${name}.png`;
        await page.screenshot({ path: `${output}/${file}` });
        rows.push({ file, width, height, locale, touch, name, note, ...(await rects()) });
      };
      const away = async () => {
        if (!touch) await page.mouse.move(6, Math.round(height * 0.45));
      };
      await away();
      // A phone is played upright: held sideways the game shows only the card that asks to turn it.
      if (touch && width > height) {
        await shot('00-turn-upright', { arc: true }, 'Held sideways: the card asks for the phone upright, the game still behind it');
        await shot('00-turn-upright-window', { arc: false, building: 'tent' }, 'Held sideways with the tent pressed: still only the card');
        if (errors.length) rows.push({ file: '', width, height, locale, name: 'errors', note: errors.join('\n') });
        await context.close();
        continue;
      }
      await shot('01-arc', { arc: true }, touch ? 'The drawer open' : 'The arc shown (Q)');
      await shot('02-build', { arc: true, window: 'build' }, 'The build menu');
      await shot('03-inventory', { arc: false, window: 'inventory' }, 'The inventory');
      for (const [name, building, note] of [
        ['tent', 'tent', 'A finished tent'],
        ['campfire', 'campfire', 'A campfire'],
        ['store', 'store', 'A storehouse'],
        ['lumberyard', 'lumberyard', 'A lumberyard'],
        ['watchtower', 'watchtower', 'A watchtower, damaged'],
        ['sawmill', 'sawmill', 'A sawmill'],
        ['site', 'site', 'A tent being built'],
      ]) {
        await shot(`04-${name}-arc-hidden`, { arc: false, building }, `${note}; arc hidden`);
        if (name === 'tent') {
          await shot(`04-${name}-arc-shown`, { arc: true, building }, `${note}; arc shown`);
          // Five frames after the press, to see where the window comes from.
          await set({ arc: true });
          await frames(page, 20);
          await shot(`04-${name}-opening`, { arc: true, building }, `${note}; five frames after the press, arc shown`, undefined, 5);
        }
      }
      await shot('05-tent-far', { arc: false, building: 'far' }, 'The tent pressed with Odin twelve tiles off');
      // The tool in hand with its ghost near the foot of the screen, then near its top.
      for (const [name, y] of [['06-tool-foot', height - 70], ['07-tool-top', Math.round(height * 0.3)]])
        await shot(name, { arc: false, tool: true }, `Tent in hand, ghost at y=${y}`, async () => {
          if (touch)
            await page.evaluate(async (y) => {
              const { unproject } = await import('/packages/engine/src/geometry.ts');
              const g = window.probe.game, p = g.camera.toWorld({ x: g.viewWidth / 2, y }, g.viewWidth, g.viewHeight);
              g.touchPlacement = unproject(p.x, p.y);
              g.cursor = { ...g.touchPlacement };
            }, y);
          else await page.mouse.move(Math.round(width / 2), y);
          await frames(page, 4);
        });
      if (errors.length) rows.push({ file: '', width, height, locale, name: 'errors', note: errors.join('\n') });
      await context.close();
    }
  await writeFile(`${output}/rows${only ? '-' + only : ''}.json`, JSON.stringify(rows, null, 1));
  console.log(`${rows.length} captures in ${output}`);
} finally {
  await browser?.close();
  await server?.close();
}
