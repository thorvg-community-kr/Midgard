/**
 * Shipping browser regression: as Odin, the first camp, real road gestures, and the residents' own work through
 * completion. Nobody is chosen or ordered: a staked site is taken by the residents themselves.
 * Run: npm run test:roads   (one case: node tests/regression/road-quadrants.browser.mjs --case=NE)
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
const root = resolve(import.meta.dirname, '../..');
const label = process.argv.find((arg) => arg.startsWith('--label='))?.slice(8) ?? 'current';
const only = process.argv.find((arg) => arg.startsWith('--case='))?.slice(7);
assert.match(label, /^[a-z0-9_-]+$/i);
const output = resolve(root, 'artifacts/regression/road-quadrants', label);
await mkdir(output, { recursive: true });
const report = { startedAt: new Date().toISOString(), errors: [], cases: [] };
const saveReport = () =>
  writeFile(
    resolve(output, 'report.json'),
    JSON.stringify(report, (_key, value) => (typeof value === 'bigint' ? value.toString() : value), 2),
  );
let server, browser, context, page;
const interrupt = () => {
  process.exitCode = 130;
  void browser?.close().catch(() => {});
  void server?.close().catch(() => {});
};
process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);
try {
  server = await createServer({
    root,
    base: '/',
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  });
  await server.listen();
  const address = server.httpServer.address();
  assert(address && typeof address !== 'string');
  browser = await chromium.launch({
    headless: true,
    args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  page = await context.newPage();
  page.on('pageerror', (error) => report.errors.push(error.stack ?? error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') report.errors.push(message.text());
  });
  await page.goto(`http://127.0.0.1:${address.port}/?test&renderer=gl&seed=5`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000,
  });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), {}, { timeout: 240000 });
  await page.evaluate(async () => {
    if (!window.goldfantasy)
      throw Error(document.querySelector('#startup-error')?.textContent ?? 'Runtime unavailable');
    window.goldfantasy.host.stop();
    window.goldfantasy.host.render(window.goldfantasy.host.renderedAt);
    // Guide cards are covered by guide.browser.mjs; here they would sit under the gestures.
    (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
    window.roadEngine = {
      ...(await import('/packages/engine/src/index.ts')),
      ...(await import('/packages/engine/src/game-tools.ts')),
      ...(await import('/packages/engine/src/odin-player.ts')),
      ...(await import('/packages/engine/src/odin-identity.ts')),
      ...(await import('/packages/engine/src/odin-band.ts')),
    };
    window.roadEvents = [];
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'])
      document
        .querySelector('#world')
        .addEventListener(type, (event) =>
          window.roadEvents.push({ type, trusted: event.isTrusted, x: event.clientX, y: event.clientY }),
        );
  });
  const frames = async (count = 1, dt = 0.1) =>
    page.evaluate(
      ({ n, dt }) => {
        for (let i = 0; i < n; ++i) window.goldfantasy.host.render(window.goldfantasy.host.renderedAt + dt);
      },
      { n: count, dt },
    );
  const shown = (id) =>
    page.evaluate(
      (id) => window.goldfantasy.app.gameSession.game.context.controls.some((c) => c.id === id && c.enabled),
      id,
    );
  const control = async (id, title = false) => {
    const at = await page.evaluate(
      ({ id, title }) => {
        const app = window.goldfantasy.app,
          context = title ? app.overlay : app.gameSession.game.context;
        const c = context.controls.find((c) => c.id === id && c.enabled);
        if (!c)
          throw Error(
            `Missing enabled UI control ${id}; shown: ${context.controls.map((k) => k.id).join(', ')}; dock ${app.gameSession.game.dockView}`,
          );
        return { x: c.bounds.x + c.bounds.w / 2, y: c.bounds.y + c.bounds.h / 2 };
      },
      { id, title },
    );
    await page.mouse.click(at.x, at.y);
    await frames(2);
  };
  /** The dock and the build menu move in wall time, even while the game is paused. */
  const settled = async (ready) => {
    for (let i = 0; i < 100; ++i) {
      await page.evaluate(() => window.goldfantasy.host.render(window.goldfantasy.host.renderedAt));
      if (await ready()) return true;
      await page.waitForTimeout(50);
    }
    return false;
  };
  const menuIds = () =>
    page.evaluate(() =>
      window.goldfantasy.app.gameSession.game.context.controls
        .filter((c) => c.enabled && c.id.startsWith('global/card-'))
        .map((c) => c.id),
    );
  /** Takes a tool in hand the way the player does: B opens the build menu, then its group and its card. */
  const pickTool = async (name) => {
    const pick = 'global/card-pick-' + name;
    if (!(await page.evaluate(() => window.goldfantasy.app.gameSession.game.globalCard >= 0)))
      await page.keyboard.press('b');
    assert(await settled(async () => (await menuIds()).length > 0), 'B opens the build menu');
    if (!(await shown(pick))) {
      const groups = (await menuIds()).filter((id) => id.startsWith('global/card-group-'));
      for (const group of groups) {
        await settled(() => shown(group));
        await control(group);
        if (await settled(() => shown(pick))) break;
        await control('global/card-back');
      }
    }
    assert(await shown(pick), `The build menu offers ${name}; shown: ${(await menuIds()).join(', ')}`);
    await control(pick);
    await frames(2);
  };
  await control('new-game', true);
  await page.evaluate(() => window.goldfantasy.app.command('scene.skip-saga'));
  await frames(30);
  report.initial = await page.evaluate(async () => {
    const E = window.roadEngine,
      game = window.goldfantasy.app.gameSession.game,
      town = game.state(),
      map = town.map();
    if (window.goldfantasy.app.current !== 'Game' || town.camp())
      throw Error('Expected a fresh game before its first camp');
    if (town.people().length !== 1 || !E.odinOf(town)) throw Error('A new game begins with Odin alone');
    // The rite of the two trees is walked by odin-walk.browser.mjs; here the two simply stand beside him.
    if (!E.createFirstPeople(town)) throw Error('The first two could not be given life');
    game.setSpeed(5);
    window.roadTerrain = map.tiles.map((tile) => tile.terrain);
    return {
      seed: map.seed(),
      width: map.width(),
      height: map.height(),
      people: town.people().map((p) => ({ id: p.id, name: p.name, autoMode: p.autoMode })),
      start: map.camp(),
    };
  });
  assert.equal(report.initial.seed, 5);
  assert.equal(report.initial.width, 176);
  await frames(4);
  await pickTool('Camp');
  /** In the page: is this screen point on the map, clear of every control? */
  const clearOfHud = `(game, p) => p.x > 20 && p.x < 1260 && p.y > 80 && p.y < 700 &&
    !game.context.controls.some((c) => c.bounds.contains(p.x, p.y))`;
  // The first camp brings one shovel, for whoever stands nearest its site. It is staked a few steps from Odin,
  // where that is a resident: the roads below are laid by the residents, not by Odin's own Act.
  const campScreen = await page.evaluate((clearOfHud) => {
    const E = window.roadEngine,
      game = window.goldfantasy.app.gameSession.game,
      town = game.state(),
      odin = E.odinOf(town).position,
      clear = eval(clearOfHud),
      size = E.structureSpec(E.Structure.Camp).size;
    if (game.tool !== E.Tool.Camp) throw Error('The build menu did not put the camp in hand');
    const gap = (p, at) => Math.hypot(p.position.x - at.x, p.position.y - at.y);
    for (const radius of [3.5, 4.5, 5.5])
      for (let turn = 0; turn < 16; ++turn) {
        const cursor = E.point(
            odin.x + Math.cos((turn * Math.PI) / 8) * radius,
            odin.y + Math.sin((turn * Math.PI) / 8) * radius,
          ),
          { spot, check } = town.buildingSite(E.Structure.Camp, cursor, game.freeAngle),
          nearest = [...town.people()].sort((a, b) => gap(a, spot.center) - gap(b, spot.center))[0];
        if (check.ok && E.inStakeReach(town, spot.center, size) && !E.isOdin(nearest) && clear(game, game.toScreen(cursor)))
          return game.toScreen(cursor);
      }
    throw Error('No camp site within the reach of Odin with a resident nearest to it');
  }, clearOfHud);
  await page.mouse.move(campScreen.x, campScreen.y);
  await frames(2);
  await page.mouse.click(campScreen.x, campScreen.y);
  await frames(2);
  assert(
    await page.evaluate(() => !!window.goldfantasy.app.gameSession.game.state().camp()),
    'A click within the reach of Odin stakes the first camp',
  );
  await page.evaluate(() => {
    const E = window.roadEngine,
      town = window.goldfantasy.app.gameSession.game.state();
    if (!town.people().some((p) => !E.isOdin(p) && E.roadShovel(p))) throw Error('No resident carries the shovel of the camp');
    // Odin waits at the door of his camp: every road below begins within his reach.
    if (!E.walkOdin(town, town.grid.nearestWalkable(town.camp().door()))) throw Error('Odin cannot walk to the camp');
  });
  let campReady = false;
  const campTrace = [];
  for (let i = 0; i < 192 && !campReady; i += 8) {
    await frames(8, 0.25);
    const status = await page.evaluate(() => {
      const town = window.goldfantasy.app.gameSession.game.state(),
        camp = town.camp();
      return {
        clock: town.clock(),
        progress: camp?.progress ?? null,
        people: town.people().map((p) => ({
          id: p.id,
          name: p.name,
          activity: window.roadEngine.Activity[p.activity],
          task: window.roadEngine.Activity[p.task],
          taskSite: p.taskSite,
          ordered: p.ordered,
          autoMode: p.autoMode,
          carrying: p.carrying,
          position: p.position,
        })),
      };
    });
    campTrace.push(status);
    campReady = status.progress === 1;
    console.log('Camp construction', JSON.stringify(status));
  }
  report.camp = { naturalCompletion: campReady, trace: campTrace };
  assert(campReady, 'The residents did not finish the first camp by themselves within 240 simulation seconds');
  assert(
    campTrace.every((status) => status.people.every((p) => p.name !== 'Odin' || ['Idle', 'Moving'].includes(p.task))),
    'Odin takes no work he was not given',
  );
  await frames(4);
  // Keep a real automatic-work state at the moment of the new player request.
  // Otherwise the UI preparation itself can finish a harvest and hide admission bugs.
  let gathering = false;
  for (let i = 0; i < 60 && !gathering; ++i) {
    gathering = await page.evaluate(() => {
      const E = window.roadEngine,
        town = window.goldfantasy.app.gameSession.game.state();
      return town
        .people()
        .filter((p) => !E.isOdin(p))
        .every((p) => p.autoMode && !p.ordered && p.task !== E.Activity.Idle && p.taskSite >= 0);
    });
    if (!gathering) await frames(2);
  }
  assert(gathering, 'The residents did not naturally begin routine automatic work');
  report.baselineCamp = await page.evaluate(() => {
    const E = window.roadEngine,
      game = window.goldfantasy.app.gameSession.game,
      town = game.state();
    if (town.map().tiles.some((tile, i) => tile.terrain !== window.roadTerrain[i]))
      throw Error('Camp fixture changed map terrain');
    // Food/water remove unrelated starvation from this navigation/dispatch regression.
    // No terrain, roads, construction progress or worker task is altered.
    town.reward(new E.Resources(0, 0, 0, 100, 0, 100));
    for (const p of town.people()) {
      if (!E.isOdin(p)) p.autoMode = true;
      p.food = p.rest = p.health = 1;
    }
    const saved = E.encodeTown(town);
    window.goldfantasy.files.stage('/tests/first-camp.goldfantasy', saved);
    return {
      clock: town.clock(),
      camp: town.camp().center,
      odin: { ...E.odinOf(town).position },
      terrainUnchanged: true,
      roads: town.roads().roads().length,
      people: town.people().map((p) => ({
        id: p.id,
        name: p.name,
        activity: E.Activity[p.activity],
        task: E.Activity[p.task],
        taskSite: p.taskSite,
        ordered: p.ordered,
        autoMode: p.autoMode,
      })),
    };
  });
  console.log('First camp completed naturally', JSON.stringify(report.baselineCamp));
  /** Back to the saved first camp, paused, with the road tool taken from the build menu. */
  const restart = async () => {
    await page.evaluate(() => {
      const runtime = window.goldfantasy,
        game = runtime.app.gameSession.game;
      if (!runtime.app.command('session.load', '/tests/first-camp.goldfantasy'))
        throw Error('Cannot reset first-camp save');
      game.workQueue = [];
      game.objectivesCollapsed = false;
      game.setSpeed(5);
      if (!game.paused) game.togglePause();
      game.camera.zoom = 1.2;
      game.renderer.invalidateMap();
    });
    await frames(3);
  };
  const roadInHand = async () => {
    await pickTool('Road');
    if (await page.evaluate(() => !window.goldfantasy.app.gameSession.game.objectivesCollapsed))
      await control('objectives-toggle');
    await frames(2);
  };
  /** One real, trusted, completed drag over the given world points. */
  const stroke = async (path) => {
    const points = await page.evaluate((path) => {
      const game = window.goldfantasy.app.gameSession.game;
      if (game.tool !== window.roadEngine.Tool.Road) throw Error('Expected the real Road tool');
      const points = path.map((p) => game.toScreen(p));
      for (const p of points)
        if (game.context.controls.some((c) => c.bounds.contains(p.x, p.y))) throw Error('Road gesture overlaps UI');
      window.roadEvents.length = 0;
      return points;
    }, path);
    await page.mouse.move(points[0].x, points[0].y);
    await page.mouse.down();
    for (const p of points.slice(1)) await page.mouse.move(p.x, p.y, { steps: 12 });
    await page.mouse.up();
    const events = await page.evaluate(() => window.roadEvents);
    assert(
      events.every((e) => e.trusted) &&
        events.filter((e) => e.type === 'pointerup').length === 1 &&
        !events.some((e) => e.type === 'pointercancel'),
      'Road gesture was not one trusted completed stroke',
    );
    return events;
  };
  if (!only || only === 'reach') {
    const result = { name: 'reach', failures: [] };
    try {
      await restart();
      // Odin stands far from his camp: a road out of it would begin beyond his reach.
      await page.evaluate(() => {
        const E = window.roadEngine,
          town = window.goldfantasy.app.gameSession.game.state(),
          c = town.camp().center;
        for (let turn = 0; turn < 16; ++turn) {
          const at = town.grid.nearestWalkable(
            E.point(c.x + Math.cos((turn * Math.PI) / 8) * 10, c.y + Math.sin((turn * Math.PI) / 8) * 10),
          );
          if (Math.hypot(at.x - c.x, at.y - c.y) < 9.5) continue;
          E.odinOf(town).position = at;
          return;
        }
        throw Error('Nowhere to stand ten tiles from the camp');
      });
      await frames(40);
      await roadInHand();
      const far = await page.evaluate((clearOfHud) => {
        const E = window.roadEngine,
          game = window.goldfantasy.app.gameSession.game,
          town = game.state(),
          c = town.camp().center,
          clear = eval(clearOfHud);
        for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]])
          for (const reach of [5, 4, 3, 2.2]) {
            const path = [1.2, reach].map((r) => E.sharpAnchor(E.point(c.x + dx * r, c.y + dy * r)));
            if (
              town.canBuildRoad(path).ok &&
              !E.inStakeReach(town, path[0].point) &&
              path.every((a) => clear(game, game.toScreen(a.point)))
            )
              return path.map((a) => a.point);
          }
        throw Error('No road the town would accept beyond the reach of Odin');
      }, clearOfHud);
      result.pointer = await stroke(far);
      await frames(2);
      const after = await page.evaluate(() => {
        const game = window.goldfantasy.app.gameSession.game;
        return { roads: game.state().roads().roads().length, drawing: !!game.roadPress };
      });
      if (after.roads !== 0 || after.drawing)
        result.failures.push('A road was begun beyond the reach of Odin: ' + JSON.stringify(after));
      await page.screenshot({ path: resolve(output, 'reach.png') });
    } catch (error) {
      result.failures.push(error.stack ?? String(error));
    }
    result.passed = result.failures.length === 0;
    report.cases.push(result);
    console.log(`reach: ${result.passed ? 'PASS' : 'FAIL'} ${result.failures.join('; ')}`);
    await saveReport();
  }
  const quadrants = [
    { name: 'NE', direction: [0, -1] },
    { name: 'SE', direction: [1, 0] },
    { name: 'SW', direction: [0, 1] },
    { name: 'NW', direction: [-1, 0] },
  ];
  for (const quadrant of quadrants) {
    const name = quadrant.name;
    if (only && only !== name) continue;
    const result = { name, snapshots: [], failures: [] };
    try {
      await restart();
      await roadInHand();
      result.fixture = await page.evaluate(
        ({ quadrant, clearOfHud }) => {
          const E = window.roadEngine,
            game = window.goldfantasy.app.gameSession.game,
            town = game.state(),
            c = town.camp().center,
            clear = eval(clearOfHud);
          const at = (r) => E.point(c.x + quadrant.direction[0] * r, c.y + quadrant.direction[1] * r);
          if (!E.inStakeReach(town, at(1.2))) throw Error('Odin is not beside the camp he staked');
          let path;
          for (const reach of [5, 4, 3, 2.2]) {
            const candidate = [E.sharpAnchor(at(1.2)), E.sharpAnchor(at(reach))];
            if (
              town.canBuildRoad(candidate).ok &&
              candidate.every((a) => clear(game, game.toScreen(a.point))) &&
              E.flatten(candidate, 0.05).every(
                (p) => !E.isWater(town.map().terrainAt(p)) && !E.impassable(town.map().terrainAt(p)),
              )
            ) {
              path = candidate;
              break;
            }
          }
          if (!path) throw Error(`No valid dry road in actual ${quadrant.name} camp quadrant`);
          return {
            worldPath: path.map((p) => p.point),
            allowed: town.canBuildRoad(path),
            camp: c,
            odin: { ...E.odinOf(town).position },
            autoModes: town.people().map((p) => p.autoMode),
            clock: town.clock(),
          };
        },
        { quadrant, clearOfHud },
      );
      await page.evaluate(() => {
        const game = window.goldfantasy.app.gameSession.game;
        if (game.paused) game.togglePause();
      });
      result.pointer = await stroke(result.fixture.worldPath);
      const snapshot = async () =>
        page.evaluate(() => {
          const E = window.roadEngine,
            game = window.goldfantasy.app.gameSession.game,
            town = game.state(),
            road = town.roads().roads().at(-1),
            front = road?.workPoint();
          return {
            clock: town.clock(),
            status: game.status,
            roadCount: town.roads().roads().length,
            road: road
              ? {
                  id: road.id,
                  built: road.built,
                  path: road.path.map((a) => a.point),
                  constructionStart: road.constructionStart,
                  parent: road.parent,
                  front,
                  frontWalkable: town.walking().walkable(front),
                  required: road.materials.required,
                  delivered: road.materials.delivered,
                }
              : null,
            queue: game.workQueue.map((w) => ({ ...w })),
            people: town.people().map((p) => ({
              id: p.id,
              odin: E.isOdin(p),
              activity: E.Activity[p.activity],
              task: E.Activity[p.task],
              taskSite: p.taskSite,
              target: p.target,
              ordered: p.ordered,
              autoMode: p.autoMode,
              position: { ...p.position },
              next: p.path[0] ?? null,
              pathLength: p.path.length,
              carrying: p.carrying,
              rest: p.rest,
              health: p.health,
            })),
          };
        });
      result.snapshots.push(await snapshot());
      const initial = result.snapshots[0];
      const assigned = (value) =>
        value.road && value.people.some((p) => !p.odin && p.task === 'Roadwork' && p.taskSite === value.road.id);
      let firstAssigned = assigned(initial) ? initial.clock : null;
      let firstProgress = initial.road?.built > 0 ? initial.clock : null;
      for (let frame = 0; frame < 240; frame += 2) {
        await frames(2, frame < 8 ? 0.1 : 0.25);
        const value = await snapshot();
        result.snapshots.push(value);
        if (firstAssigned === null && assigned(value)) firstAssigned = value.clock;
        if (firstProgress === null && value.road?.built > 0) firstProgress = value.clock;
        if (value.road?.built === 1 || value.clock - result.snapshots[0].clock >= 120) break;
      }
      const first = result.snapshots[0],
        last = result.snapshots.at(-1);
      result.firstAssignedSeconds = firstAssigned === null ? null : firstAssigned - first.clock;
      result.firstProgressSeconds = firstProgress === null ? null : firstProgress - first.clock;
      result.completedSeconds = last.road?.built === 1 ? last.clock - first.clock : null;
      if (first.roadCount !== 1) result.failures.push('Gesture did not create exactly one road');
      if (!first.queue.some((work) => work.target === first.road?.id))
        result.failures.push('The staked road did not enter the queue the residents work from');
      if (result.snapshots.some((value) => value.people.some((p) => p.odin && p.task !== 'Idle')))
        result.failures.push('Odin was given the road work');
      if (result.firstAssignedSeconds === null || result.firstAssignedSeconds > 2)
        result.failures.push('No resident took the road within 2 simulation seconds');
      if (result.firstProgressSeconds === null || result.firstProgressSeconds > 20)
        result.failures.push('No construction progress within 20 simulation seconds');
      if (last.road?.built !== 1)
        result.failures.push('Road did not fully complete within 120 simulation seconds');
      await page.screenshot({ path: resolve(output, `${name}.png`) });
    } catch (error) {
      result.failures.push(error.stack ?? String(error));
    }
    result.passed = result.failures.length === 0;
    report.cases.push(result);
    console.log(
      `${name}: ${result.passed ? 'PASS' : 'FAIL'} assigned=${result.firstAssignedSeconds}s progress=${result.firstProgressSeconds}s complete=${result.completedSeconds}s ${result.failures.join('; ')}`,
    );
    await saveReport();
  }
  // A connected request must finish its unfinished prerequisite, survive a new
  // building request, and then finish itself. Retaining taskSite alone is
  // insufficient: a worker can remain assigned while execution stops forever.
  if (!only || only === 'connected') {
    const name = 'connected';
    const result = { name, snapshots: [], failures: [] };
    try {
      await restart();
      await page.evaluate(() => {
        const game = window.goldfantasy.app.gameSession.game,
          E = window.roadEngine,
          town = game.state();
        // This case tests work continuity, not gathering.
        // Supply exactly the missing Workbench cost to the camp; workers must still
        // fetch and deliver it normally after the real road gestures.
        const stockBefore = { ...town.stock() },
          benchCost = E.structureSpec(E.Structure.Workbench).cost;
        const stockAdded = new E.Resources();
        for (const resource of E.resourceKeys)
          stockAdded[resource] = Math.max(0, benchCost[resource] - stockBefore[resource]);
        town.reward(stockAdded);
        const fixtureStock = { before: stockBefore, added: { ...stockAdded }, after: { ...town.stock() } };
        const snapshot = () => ({
          clock: town.clock(),
          status: game.status,
          paused: game.paused,
          queue: game.workQueue.map((work) => ({ ...work, name: E.Activity[work.activity] })),
          stock: { ...town.stock() },
          raids: town.raids(),
          hits: town.hits().map((hit) => ({ at: hit.at, onPerson: hit.onPerson, person: hit.person })),
          monsters: town.monsters().map((m) => ({ id: m.id, position: { ...m.position } })),
          roads: town
            .roads()
            .roads()
            .filter((road) => road.id !== trace.street)
            .map((road) => {
              const front = road.workPoint();
              return {
                id: road.id,
                built: road.built,
                parent: road.parent,
                parentAt: road.parentAt,
                constructionStart: road.constructionStart,
                path: road.path.map((a) => ({ ...a.point })),
                front,
                frontWalkable: town.walking().walkable(front),
                required: { ...road.materials.required },
                delivered: { ...road.materials.delivered },
              };
            }),
          buildings: town.buildings().map((b) => ({
            id: b.id,
            kind: E.Structure[b.kind],
            progress: b.progress,
            center: { ...b.center },
            door: b.door(),
            required: { ...b.materials.required },
            delivered: { ...b.materials.delivered },
          })),
          people: town.people().map((p) => ({
            id: p.id,
            odin: E.isOdin(p),
            activity: E.Activity[p.activity],
            task: E.Activity[p.task],
            taskSite: p.taskSite,
            target: p.target,
            ordered: p.ordered,
            autoMode: p.autoMode,
            position: { ...p.position },
            goal: { ...p.goal },
            path: p.path.map((at) => ({ ...at })),
            carrying: p.carrying,
            carriedProduct: E.Product[p.carriedProduct],
            supplyTarget: p.supplyTarget,
            supplyRoad: p.supplyRoad,
            tree: p.tree,
            food: p.food,
            hydration: p.hydration,
            rest: p.rest,
            health: p.health,
            stress: p.stress,
            recoveringRest: p.recoveringRest,
            recoveringHealth: p.recoveringHealth,
            stressRecovery: p.stressRecovery,
            foe: p.foe,
            attackPerson: p.attackPerson,
            inside: p.inside,
            doorway: p.doorway,
            until: p.until,
            scheduleAt: p.scheduleAt,
          })),
        });
        const trace = { events: [], snapshot, previous: '', stage: 'parent', fixtureStock };
        const record = (source) => {
          // Observe every engine tick and dispatch, including transitions
          // that occur between two browser frames. These wrappers never issue orders.
          const signature = JSON.stringify({
            queue: game.workQueue.map((work) => [work.activity, work.target, String(work.serial)]),
            people: town
              .people()
              .map((p) => [
                p.id,
                p.activity,
                p.task,
                p.taskSite,
                p.target,
                p.ordered,
                p.autoMode,
                p.supplyTarget,
                p.supplyRoad,
                p.tree,
                p.carrying,
                p.carriedProduct,
                p.inside,
                p.doorway === 0 ? 0 : p.doorway === 1 ? 1 : 0.5,
                p.recoveringRest,
                p.recoveringHealth,
                p.stressRecovery,
                p.path.length > 0,
              ]),
          });
          if (signature !== trace.previous) {
            trace.previous = signature;
            trace.events.push({ source, stage: trace.stage, ...snapshot() });
          }
        };
        const tick = town.tick,
          dispatch = game.dispatchWork;
        town.tick = function (dt) {
          const value = tick.call(this, dt);
          record('tick');
          return value;
        };
        game.dispatchWork = function (...args) {
          const value = dispatch.apply(this, args);
          record('dispatch');
          return value;
        };
        window.roadTrace = trace;
        window.stopRoadTrace = () => {
          town.tick = tick;
          game.dispatchWork = dispatch;
        };
        record('fixture');
      });
      await frames(2);
      await roadInHand();
      result.fixture = await page.evaluate((clearOfHud) => {
        const E = window.roadEngine,
          game = window.goldfantasy.app.gameSession.game,
          town = game.state(),
          c = town.camp().center,
          clear = eval(clearOfHud);
        const dry = (path) =>
          E.flatten(path, 0.05).every(
            (at) => !E.isWater(town.map().terrainAt(at)) && !E.impassable(town.map().terrainAt(at)),
          );
        const drawable = (path) => path.every((a) => clear(game, game.toScreen(a.point)));
        for (const [dx, dy] of [
          [0, -1],
          [-1, 0],
          [0, 1],
          [1, 0],
        ])
          for (const reach of [5, 4, 3]) {
            const parent = [
              E.sharpAnchor(E.point(c.x + dx * 1.2, c.y + dy * 1.2)),
              E.sharpAnchor(E.point(c.x + dx * reach, c.y + dy * reach)),
            ];
            const from = parent[1].point;
            // The child's first stake is the parent's far end: it too must be within the reach of Odin.
            if (!E.inStakeReach(town, parent[0].point) || !E.inStakeReach(town, from)) continue;
            const children = [
              [dx, dy],
              [-dy, dx],
              [dy, -dx],
            ]
              .map(([x, y]) => [E.sharpAnchor(from), E.sharpAnchor(E.point(from.x + x * 2.5, from.y + y * 2.5))])
              .filter((path) => dry(path) && drawable(path));
            if (!town.canBuildRoad(parent).ok || !dry(parent) || !drawable(parent) || !children.length) continue;
            return {
              camp: c,
              odin: { ...E.odinOf(town).position },
              parent: parent.map((a) => a.point),
              children: children.map((path) => path.map((a) => a.point)),
              terrainUnchanged: true,
              stock: window.roadTrace.fixtureStock,
            };
          }
        throw Error('No dry connected-road fixture on the actual seed-5 world');
      }, clearOfHud);
      result.parentPointer = await stroke(result.fixture.parent);
      const snapshot = () => page.evaluate(() => window.roadTrace.snapshot());
      result.snapshots.push(await snapshot());
      assert.equal(result.snapshots[0].roads.length, 1, 'Parent road gesture was not accepted');
      const parentId = result.snapshots[0].roads[0].id;
      await page.evaluate(() => window.goldfantasy.app.gameSession.game.togglePause());
      for (let elapsed = 0; elapsed < 20; elapsed += 0.5) {
        await frames(1, 0.1);
        const current = await snapshot();
        result.snapshots.push(current);
        if (current.roads[0].built > 0) break;
      }
      const partial = result.snapshots.at(-1);
      assert(
        partial.roads[0].built > 0 && partial.roads[0].built < 1,
        'Parent must make real progress and still be unfinished before connecting the child',
      );
      await page.evaluate(() => {
        window.goldfantasy.app.gameSession.game.togglePause();
        window.roadTrace.stage = 'child';
      });
      result.fixture.child = await page.evaluate((children) => {
        const E = window.roadEngine,
          town = window.goldfantasy.app.gameSession.game.state();
        const path = children.find((candidate) => town.canBuildRoad(candidate.map(E.sharpAnchor)).ok);
        if (!path) throw Error('No accepted child route adjoining the unfinished parent');
        return path;
      }, result.fixture.children);
      await roadInHand();
      result.childPointer = await stroke(result.fixture.child);
      const connected = await snapshot();
      result.snapshots.push(connected);
      assert.equal(connected.roads.length, 2, 'Child road gesture was not accepted');
      const child = connected.roads[1];
      assert.equal(child.parent, parentId, 'The child must depend on the unfinished parent');
      assert(connected.roads[0].built < 1 && child.built === 0, 'Both roads must still be unfinished');
      assert(
        connected.queue.some((work) => work.name === 'Roadwork' && work.target === child.id),
        'The child road must enter the queue the residents work from',
      );

      // Stake a building while both roads are active.
      // Only the UI is paused; no worker's order, needs, materials or position is changed.
      await page.evaluate((parent) => {
        const E = window.roadEngine,
          game = window.goldfantasy.app.gameSession.game,
          town = game.state(),
          c = town.camp().center;
        // The workbench comes into the build menu when the first road is finished (the second founding quest).
        // This case asks for it while both drawn roads are still open, so a finished stub of road on the far
        // side of the camp stands in for that quest; the snapshots leave it out.
        const end = parent[parent.length - 1],
          away = E.normalized(E.sub(c, end)),
          id = town.roads().add([1.6, 3.6].map((r) => E.sharpAnchor(E.add(c, E.scale(away, r)))), 1);
        town.roads().road(id).village = town.camp().id;
        window.roadTrace.street = id;
        window.roadTrace.stage = 'global-building';
      }, result.fixture.parent);
      await frames(2);
      await pickTool('Workbench');
      result.fixture.building = await page.evaluate((clearOfHud) => {
        const E = window.roadEngine,
          game = window.goldfantasy.app.gameSession.game,
          town = game.state(),
          c = town.camp().center,
          clear = eval(clearOfHud),
          size = E.structureSpec(E.Structure.Workbench).size;
        if (game.tool !== E.Tool.Workbench) throw Error('The build menu did not put the workbench in hand');
        for (const radius of [2.5, 3, 4, 5, 6])
          for (let turn = 0; turn < 16; ++turn) {
            const cursor = E.point(
                c.x + Math.cos((turn * Math.PI) / 8) * radius,
                c.y + Math.sin((turn * Math.PI) / 8) * radius,
              ),
              spot = town.fit(E.Structure.Workbench, cursor, 0),
              screen = game.toScreen(cursor);
            if (
              town.canPlace(E.Structure.Workbench, spot.center, spot.angle).ok &&
              E.inStakeReach(town, spot.center, size) &&
              clear(game, screen)
            )
              return { cursor, center: spot.center, angle: spot.angle, screen };
          }
        throw Error('No legal Workbench placement within the reach of Odin on the unchanged first-camp terrain');
      }, clearOfHud);
      await page.mouse.move(result.fixture.building.screen.x, result.fixture.building.screen.y);
      await frames(2);
      await page.mouse.click(result.fixture.building.screen.x, result.fixture.building.screen.y);
      await frames();
      const queued = await snapshot();
      result.snapshots.push(queued);
      const bench = queued.buildings.find((b) => b.kind === 'Workbench');
      assert(bench && bench.progress < 1, 'The click did not stake an unfinished Workbench');
      assert(
        queued.queue.some((work) => work.name === 'Building' && work.target === bench.id),
        'The staked building must enter the queue the residents work from',
      );
      assert(
        queued.roads.every((road) => road.built < 1),
        'UI setup unexpectedly advanced construction',
      );
      await page.evaluate(() => {
        window.roadTrace.stage = 'completion';
        window.goldfantasy.app.gameSession.game.togglePause();
      });
      const complete = (state) =>
        state.roads.length === 2 &&
        state.roads.every((road) => road.built === 1) &&
        state.buildings.some((b) => b.id === bench.id && b.progress === 1);
      // Keep the original 120-second per-site ceiling: two roads and one building.
      // All time advances through BrowserHost -> GameApp -> Town, with no forced work.
      for (let elapsed = 0; elapsed < 360; ++elapsed) {
        await frames(1, 0.2);
        const current = await snapshot();
        result.snapshots.push(current);
        if (complete(current) || current.clock - queued.clock >= 360) break;
      }
      const last = result.snapshots.at(-1);
      result.completedSeconds = complete(last) ? last.clock - queued.clock : null;
      result.siteCompletionSeconds = Object.fromEntries([
        ...[parentId, child.id].map((id) => {
          const finished = result.snapshots.find((state) =>
            state.roads.some((road) => road.id === id && road.built === 1),
          );
          return [`road-${id}`, finished ? finished.clock - queued.clock : null];
        }),
        [
          `bench-${bench.id}`,
          result.snapshots.find((state) => state.buildings.some((b) => b.id === bench.id && b.progress === 1))
            ?.clock - queued.clock,
        ],
      ]);
      assert.equal(
        last.roads.find((road) => road.id === parentId)?.built,
        1,
        'Accepted prerequisite road failed to complete after another construction request',
      );
      assert.equal(
        last.roads.find((road) => road.id === child.id)?.built,
        1,
        'Accepted connected road failed to complete after its prerequisite',
      );
      assert.equal(
        last.buildings.find((b) => b.id === bench.id)?.progress,
        1,
        'Queued building failed to resume after the connected roads',
      );
      assert(
        result.snapshots.every((state) => state.people.every((p) => !p.odin || p.task === 'Idle')),
        'Odin was given work he did not ask for',
      );
      const roadsFinishedAt = result.snapshots.find(
        (state) => state.roads.length === 2 && state.roads.every((road) => road.built === 1),
      ).clock;
      // Distant raids and later encounters during the additional Workbench job do
      // not invalidate an already finished, uninterrupted road transaction.
      assert(
        result.snapshots
          .filter((state) => state.clock <= roadsFinishedAt)
          .every((state) => !state.hits.some((hit) => hit.onPerson)),
        'An enemy attacked a worker during this non-combat construction regression',
      );
      assert(
        await page.evaluate(
          (roadsFinishedAt) =>
            window.roadTrace.events
              .filter((state) => state.clock <= roadsFinishedAt)
              .every((state) =>
                state.people.every(
                  (p) => p.activity !== 'Fighting' && p.foe < 0 && p.attackPerson < 0 && p.health === 1,
                ),
              ),
          roadsFinishedAt,
        ),
        'Combat or injury interrupted a worker during this construction regression',
      );
      assert(
        await page.evaluate(() =>
          window.goldfantasy.app.gameSession.game
            .state()
            .map()
            .tiles.every((tile, i) => tile.terrain === window.roadTerrain[i]),
        ),
        'Fixture changed the original terrain',
      );
      await page.screenshot({ path: resolve(output, `${name}.png`) });
    } catch (error) {
      result.failures.push(error.stack ?? String(error));
    } finally {
      result.transitions = await page
        .evaluate(() => {
          const events = window.roadTrace?.events ?? [];
          window.stopRoadTrace?.();
          window.stopRoadTrace = null;
          window.roadTrace = null;
          return events;
        })
        .catch(() => []);
    }
    result.passed = result.failures.length === 0;
    report.cases.push(result);
    console.log(
      `${name}: ${result.passed ? 'PASS' : 'FAIL'} complete=${result.completedSeconds}s ${result.failures.join('; ')}`,
    );
    await saveReport();
  }
  report.passed = report.cases.length > 0 && !report.errors.length && report.cases.every((c) => c.passed);
  if (!report.passed) process.exitCode = 1;
} catch (error) {
  report.errors.push(error.stack ?? String(error));
  report.passed = false;
  console.error(error);
  process.exitCode = 1;
} finally {
  await page?.evaluate(() => window.goldfantasy?.dispose()).catch(() => {});
  await context?.close();
  await browser?.close();
  await server?.close();
  process.removeListener('SIGINT', interrupt);
  process.removeListener('SIGTERM', interrupt);
  await saveReport();
  if (report.errors.length) console.error(report.errors.join('\n'));
  console.log(resolve(output, 'report.json'), report.passed ? 'passed' : 'FAILED');
}
