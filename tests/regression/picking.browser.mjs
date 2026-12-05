/** Production BrowserHost + GameApp picking, using trusted pointer input and real WebCanvas surfaces. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { BrowserCaseLifetime } from './browser-case-lifetime.mjs';

const root = resolve(import.meta.dirname, '../..');
const output = process.env.GOLDFANTASY_TEST_OUTPUT ?? resolve(root, 'artifacts/regression/picking');
const only = process.env.GOLDFANTASY_PICKING_CASE;
const combinations = [
  ['gl', 1],
  ['gl', 2],
].filter(([backend, dpr]) => !only || only === `${backend}-${dpr}`);
const report = { cases: [], errors: [], passed: false };
let browser, server, page;
const interrupt = () => {
  process.exitCode = 130;
  void browser?.close().catch(() => {});
  void server?.close().catch(() => {});
};
process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);
await mkdir(output, { recursive: true });
try {
  server = await createServer({
    root,
    base: '/',
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [
      {
        name: 'picking-regression-host',
        configureServer(vite) {
          vite.middlewares.use('/picking-host', (_request, response) => {
            response.setHeader('Content-Type', 'text/html');
            response.end(
              '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Picking validation</title><style>html,body{margin:0;overflow:hidden}#world{display:block;width:100vw!important;height:100dvh!important;touch-action:none}</style></head><body><canvas id="world" aria-label="Midgard"></canvas></body></html>',
            );
          });
        },
      },
    ],
  });
  await server.listen();
  browser = await chromium.launch({
    headless: true,
    args: [
      '--mute-audio',
      '--use-angle=gl',
      '--enable-gpu',
      '--ignore-gpu-blocklist',
      '--autoplay-policy=user-gesture-required',
    ],
  });
  for (const [backend, dpr] of combinations) {
    const name = `${backend}-${dpr}`;
    const context = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      deviceScaleFactor: dpr,
      reducedMotion: 'reduce',
    });
    await context.addInitScript(() => localStorage.setItem('midgard.motion', 'Off'));
    page = await context.newPage();
    page.on('pageerror', (error) => report.errors.push({ name, error: error.stack ?? String(error) }));
    page.on('console', (message) => {
      if (message.type() === 'error') report.errors.push({ name, error: message.text() });
    });
    const started = Date.now();
    const row = { name, checks: [], passed: false };
    report.cases.push(row);
    const lifetime = new BrowserCaseLifetime(name, context);
    let primaryError;
    try {
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/picking-host`);
      await page.evaluate(async (backend) => {
        const [
          bootstrap,
          people,
          geometry,
          { Town },
          { Traffic },
          { Building },
          { Structure },
          world,
          roads,
          trees,
          mining,
        ] = await Promise.all([
          import('/apps/web/src/native/bootstrap.ts'),
          import('/packages/engine/src/person.ts'),
          import('/packages/engine/src/geometry.ts'),
          import('/packages/engine/src/town.ts'),
          import('/packages/engine/src/traffic.ts'),
          import('/packages/engine/src/town-models.ts'),
          import('/packages/engine/src/building-catalog.ts'),
          import('/packages/engine/src/world-types.ts'),
          import('/packages/engine/src/road-network.ts'),
          import('/packages/native-renderer/src/tree-painter.ts'),
          import('/packages/engine/src/mining.ts'),
        ]);
        const runtime = await bootstrap.startNativeGame(
          document.querySelector('#world'),
          { titleScreen: false, world: 'Random', seed: 5 },
          backend,
          undefined,
          false,
        );
        const game = runtime.app.game;
        const { point, project, Camera } = geometry;
        const paint = game.context.paint.bind(game.context);
        const probe = (window.picking = {
          runtime,
          game,
          frames: 0,
          events: [],
          hudGroundPaints: [],
          ...people,
          ...geometry,
          ...world,
          ...roads,
          ...trees,
        });
        game.context.paint = (key, make) => {
          if (key.startsWith('["selection-ground",')) probe.hudGroundPaints.push(key);
          return paint(key, make);
        };
        for (const type of ['pointerdown', 'pointerup', 'pointermove'])
          document
            .querySelector('#world')
            .addEventListener(type, (event) => probe.events.push({ type, trusted: event.isTrusted }));
        probe.frame = (count = 1) => {
          for (let i = 0; i < count; ++i) {
            probe.hudGroundPaints = [];
            runtime.app.dirty = true;
            runtime.host.render(++probe.frames / 60);
          }
        };
        probe.reset = (kind) => {
          const town = new Town(5, 32);
          town.beasts = [];
          town.animals = [];
          town.placed = [];
          town.folk = [];
          town.neutralSettlements = [];
          town.world.sites = [];
          town.world.ymir = null;
          town.world.fire = null;
          for (const tile of town.world.tiles)
            Object.assign(tile, {
              terrain: world.Terrain.Grass,
              trees: 0,
              wild: 0,
              revealed: true,
              quarried: true,
            });
          const addPerson = (id, at, role = people.Role.Resident, faction = 0) => {
            const person = new people.Person(
              id,
              `Picker ${id}`,
              role,
              people.Calling.Settler,
              people.Race.Human,
              499096 + id,
              at,
            );
            person.faction = faction;
            person.autoMode = false;
            person.entrance = { ...at };
            person.threshold = { ...at };
            town.folk.push(person);
            return person;
          };
          let focus = point(16, 16),
            data = {};
          if (kind === 'people') {
            const back = addPerson(10, point(16, 16)),
              front = addPerson(11, point(16.08, 16.08));
            data = { back: back.id, front: front.id, at: front.position };
          } else if (kind === 'tree') {
            let chosen;
            for (let y = 12; y < 22 && !chosen; ++y)
              for (let x = 12; x < 22; ++x) {
                const tree = trees.treeAt(town.world, x, y, 0);
                if (tree.kind === trees.TreeKind.Fir && tree.size < 0.7) {
                  chosen = { tree, x, y };
                  break;
                }
              }
            if (!chosen) throw Error('No deterministic small fir fixture');
            const { tree, x, y } = chosen;
            town.world.at(x, y).trees = 1;
            const back = addPerson(10, point(tree.foot.x - 0.08, tree.foot.y - 0.08));
            addPerson(11, point(tree.foot.x + 2, tree.foot.y - 2));
            focus = tree.foot;
            data = { cell: y * 32 + x, x, y, tree, person: back.id };
          } else if (kind === 'rock') {
            const y = 16;
            for (let x = 11; x < 22; ++x) {
              const tile = town.world.at(x, y);
              Object.assign(tile, { terrain: world.Terrain.Rock, quarried: false });
              if (mining.deposit(town.world, x, y)) {
                focus = mining.position(x, y);
                const worker = addPerson(10, point(focus.x - 1, focus.y + 1));
                data = { cell: y * 32 + x, person: worker.id };
                break;
              }
              Object.assign(tile, { terrain: world.Terrain.Grass, quarried: true });
            }
            if (data.cell === undefined) throw Error('No mineable boulder in the fixture');
          } else if (kind === 'building') {
            const building = new Building(20, Structure.Tent, point(16, 16), 0, 0);
            town.placed.push(building);
            addPerson(10, point(15.5, 15.5));
            addPerson(11, point(18, 14));
            data = { building: building.id, person: 10 };
          } else if (kind === 'road') {
            const id = town.network.add(
              [point(13, 13), point(19, 13), point(19, 19)].map(roads.sharpAnchor),
              1,
            );
            addPerson(10, point(12, 17));
            data = { road: id, filled: point(16, 13), gap: point(16, 16) };
          } else if (kind === 'zoom') {
            addPerson(10, point(15, 15));
          }
          game.town = town;
          game.traffic = new Traffic(5);
          game.paused = true;
          game.selected = -1;
          game.objectivesCollapsed = true;
          game.dockView = 0;
          game.dockAmount = 0;
          game.globalCard = -1;
          const center = project(focus.x, focus.y);
          game.setView(new Camera(center.x, center.y, 2));
          town.scout(focus.x, focus.y, 20);
          town.changes++;
          game.renderer.invalidateMap();
          game.invalidatePresentation();
          probe.frame(1);
          if (kind === 'building') {
            const visual = game.renderer.visuals.get(data.building);
            probe.frames += Math.ceil((visual.layout.frames / visual.layout.frameRate) * 60) + 1;
            probe.frame(1);
            if (visual.frame < visual.layout.frames) throw Error('Building rise animation is not complete');
          }
          probe.data = data;
          return data;
        };
        probe.pick = (at) => game.renderer.pick(at);
        probe.ringState = (id) => {
          const renderer = game.renderer,
            ellipses = renderer.selection.children.flatMap((marker) =>
              marker.children.flatMap((shape) => shape.commands.filter((command) => command[0] === 'E')),
            ),
            a = renderer.world.matrix,
            b = renderer.selection.matrix;
          return {
            geometry: renderer.selectionGeometry({ kind: 'person', id }),
            ellipses,
            markerCount: renderer.selection.children.length,
            groundIndex: renderer.world.children.indexOf(renderer.selection),
            objectsIndex: renderer.world.children.indexOf(renderer.objects),
            rootOverlay: renderer.root.children.includes(renderer.selection),
            hudGroundPaints: [...probe.hudGroundPaints],
            composed: [
              a[0] * b[0] + a[1] * b[3],
              a[0] * b[1] + a[1] * b[4],
              a[0] * b[2] + a[1] * b[5] + a[2],
              a[3] * b[0] + a[4] * b[3],
              a[3] * b[1] + a[4] * b[4],
              a[3] * b[2] + a[4] * b[5] + a[5],
            ],
          };
        };
        probe.ringPixels = (own) => {
          const renderer = game.renderer,
            element = document.querySelector('#world'),
            ratio = runtime.host.pixelRatio,
            state = probe.ringState(own),
            ellipse = state.ellipses[0];
          if (!ellipse) throw Error('Hovered resident has no native ground ellipse');
          const [, cx, cy, rx, ry] = ellipse,
            left = Math.max(0, Math.floor((cx - rx - 4) * ratio)),
            top = Math.max(0, Math.floor((cy - ry - 4) * ratio)),
            width = Math.min(element.width - left, Math.ceil((rx * 2 + 8) * ratio)),
            height = Math.min(element.height - top, Math.ceil((ry * 2 + 8) * ratio)),
            sample = new OffscreenCanvas(width, height),
            pixels = sample.getContext('2d', { willReadFrequently: true }),
            ringAlpha = renderer.selection.alpha,
            objectsAlpha = renderer.objects.alpha;
          // Diagnostic rasters reuse the same prepared world, pose and clock.
          // They never change simulation state, parents or native ownership.
          const capture = () => {
            renderer.scene();
            runtime.host.canvas.update().render();
            pixels.clearRect(0, 0, width, height);
            pixels.drawImage(element, left, top, width, height, 0, 0, width, height);
            return pixels.getImageData(0, 0, width, height).data;
          };
          const raster = (ring, objects) => {
            renderer.selection.opacity(ring);
            renderer.objects.opacity(objects);
            return capture();
          };
          const delta = (a, b, i) =>
            Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
          let selected, plain, ringOnly, groundOnly;
          try {
            selected = raster(ringAlpha, objectsAlpha);
            plain = raster(0, objectsAlpha);
            ringOnly = raster(ringAlpha, 0);
            groundOnly = raster(0, 0);
          } finally {
            renderer.selection.opacity(ringAlpha);
            renderer.objects.opacity(objectsAlpha);
            renderer.scene();
            runtime.host.canvas.update().render();
          }
          const other = game.town.people().find((person) => person.id !== own)?.id;
          if (other === undefined) throw Error('Occlusion fixture needs an overlapping actor');
          // Intersections include antialiased boundary pixels. Only the actual
          // actor-only raster can identify pixels that are completely opaque.
          const savedAlphas = new Map(
            [...renderer.root.children, ...renderer.world.children, ...renderer.objects.children].map(
              (node) => [node, node.alpha],
            ),
          );
          const only = (children, visible) => {
            for (const child of children) child.opacity(child === visible ? savedAlphas.get(child) : 0);
          };
          let ownBody, otherBody;
          try {
            only(renderer.root.children, renderer.world);
            only(renderer.world.children, renderer.objects);
            const actor = (id) => {
              const figure = renderer.figures.get(id)?.paint;
              if (!figure || !renderer.objects.children.includes(figure))
                throw Error(`Actor ${id} has no painted figure`);
              only(renderer.objects.children, figure);
              return capture();
            };
            ownBody = actor(own);
            otherBody = actor(other);
          } finally {
            for (const [node, alpha] of savedAlphas) node.opacity(alpha);
            renderer.scene();
            runtime.host.canvas.update().render();
          }
          const metrics = {
            own,
            other,
            visible: 0,
            ownCovered: 0,
            otherCovered: 0,
            ownLeaks: 0,
            otherLeaks: 0,
            ringPixels: 0,
            ownTransparent: 0,
            otherTransparent: 0,
            geometricFalsePositives: [],
          };
          const bodyAt = (x, y, id) =>
            renderer
              .querySelection({
                x: x / ratio,
                y: y / ratio,
                w: 1 / ratio,
                h: 1 / ratio,
              })
              .some((hit) => hit.kind === 'person' && hit.id === id);
          for (let y = 0; y < height; ++y)
            for (let x = 0; x < width; ++x) {
              const index = (y * width + x) * 4;
              const ownAlpha = ownBody[index + 3],
                otherAlpha = otherBody[index + 3];
              if (!ownAlpha) metrics.ownTransparent++;
              if (!otherAlpha) metrics.otherTransparent++;
              if (delta(ringOnly, groundOnly, index) < 8) continue;
              metrics.ringPixels++;
              const changed = delta(selected, plain, index),
                px = left + x,
                py = top + y;
              const oldGeometricCoverage = (id) =>
                id !== undefined &&
                [
                  [0, 0],
                  [-1, 0],
                  [1, 0],
                  [0, -1],
                  [0, 1],
                ].every(([dx, dy]) => bodyAt(px + dx, py + dy, id));
              if (ownAlpha === 255) {
                metrics.ownCovered++;
                if (changed > 1) metrics.ownLeaks++;
              }
              if (otherAlpha === 255) {
                metrics.otherCovered++;
                if (changed > 1) metrics.otherLeaks++;
              }
              if (ownAlpha === 0 && otherAlpha === 0 && changed >= 8) metrics.visible++;
              if (changed > 1 && metrics.geometricFalsePositives.length < 8)
                for (const [id, alpha] of [
                  [own, ownAlpha],
                  [other, otherAlpha],
                ])
                  if (alpha < 255 && oldGeometricCoverage(id))
                    metrics.geometricFalsePositives.push({
                      actor: id,
                      alpha,
                      physical: { x: px, y: py },
                      logical: { x: px / ratio, y: py / ratio },
                      delta: changed,
                      selected: Array.from(selected.slice(index, index + 4)),
                      plain: Array.from(plain.slice(index, index + 4)),
                    });
            }
          return metrics;
        };
        probe.find = (ref, behind) => {
          const g = game.renderer.selectionGeometry(ref);
          if (!g) throw Error(`Missing presented geometry ${JSON.stringify(ref)}`);
          let b = g.bounds;
          if (behind) {
            const other = game.renderer.selectionGeometry(behind)?.bounds;
            if (!other) throw Error(`Missing rear geometry ${JSON.stringify(behind)}`);
            const x = Math.max(b.x, other.x),
              y = Math.max(b.y, other.y);
            b = {
              x,
              y,
              w: Math.min(b.x + b.w, other.x + other.w) - x,
              h: Math.min(b.y + b.h, other.y + other.h) - y,
            };
          }
          const center = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
          const samples = [];
          for (let y = b.y + 2; y < b.y + b.h - 1; y += 2)
            for (let x = b.x + 2; x < b.x + b.w - 1; x += 2) samples.push({ x, y });
          samples.sort(
            (a, b) => Math.hypot(a.x - center.x, a.y - center.y) - Math.hypot(b.x - center.x, b.y - center.y),
          );
          for (const { x, y } of samples) {
            if (game.context.controlAt(x, y)) continue;
            const hit = probe.pick({ x, y });
            if (hit?.kind !== ref.kind || hit.id !== ref.id) continue;
            if (
              behind &&
              ![
                [0, 0],
                [-1.5, 0],
                [1.5, 0],
                [0, -1.5],
                [0, 1.5],
              ].every(([dx, dy]) =>
                game.renderer
                  .querySelection({
                    x: x + dx,
                    y: y + dy,
                    w: 1 / runtime.host.pixelRatio,
                    h: 1 / runtime.host.pixelRatio,
                  })
                  .some((h) => h.kind === behind.kind && h.id === behind.id),
              )
            )
              continue;
            probe.lastFind = { ref, behind, at: { x, y } };
            return { x, y };
          }
          throw Error(`No visible painted point for ${JSON.stringify(ref)} in ${JSON.stringify(g)}`);
        };
        // The first fixture performs the first presentation; the discarded
        // default 176-tile world does not need its own warm-up frames.
      }, backend);
      const frame = (n = 1) => page.evaluate((n) => picking.frame(n), n);
      const reset = (kind) => page.evaluate((kind) => picking.reset(kind), kind);
      const hover = async (at) => {
        // Away and back, so a pointer already resting there still reports a move.
        await page.mouse.move(at.x - 6, at.y - 6);
        await page.mouse.move(at.x, at.y);
        await frame();
        return page.evaluate(() => picking.game.hoveredWorldTarget?.hit ?? null);
      };
      const find = (ref, behind) =>
        page.evaluate(({ ref, behind }) => picking.find(ref, behind), { ref, behind });
      const checkRing = async (person) => {
        const state = await page.evaluate((person) => picking.ringState(person), person);
        assert(state.geometry, 'The ringed actor must have current presented geometry');
        assert(
          state.groundIndex >= 0 && state.groundIndex < state.objectsIndex,
          'Native selection must be in the world before all actor artwork',
        );
        assert.equal(state.rootOverlay, false, 'No second selection scene may cover world artwork');
        assert.equal(state.markerCount, 1, 'Relocation must reuse one ground marker without a stale ring');
        assert.equal(state.ellipses.length, 2, 'One marker owns its under-stroke and colored edge');
        assert.deepEqual(
          state.hudGroundPaints,
          [],
          'The HUD must paint names, never a duplicate ground ring',
        );
        for (const ellipse of state.ellipses) {
          assert(
            Math.abs(ellipse[1] - state.geometry.foot.x) < 0.002,
            'Ring X must use this frame actor foot',
          );
          assert(
            Math.abs(ellipse[2] - state.geometry.foot.y) < 0.002,
            'Ring Y must use this frame actor foot',
          );
        }
        for (const [i, expected] of [1, 0, 0, 0, 1, 0].entries())
          assert(
            Math.abs(state.composed[i] - expected) < 0.002,
            'Ground layer must cancel camera transform exactly once',
          );
        (row.rings ??= []).push({ person, foot: state.geometry.foot, ellipse: state.ellipses[0] });
        return state.geometry.foot;
      };
      const persons = await reset('people');
      row.surface = await page.evaluate(() => ({
        renderer: picking.runtime.host.canvas.renderer,
        dpr: picking.runtime.host.pixelRatio,
        width: document.querySelector('#world').width,
        logicalWidth: document.querySelector('#world').clientWidth,
        logicalHeight: document.querySelector('#world').clientHeight,
      }));
      assert.equal(row.surface.renderer, backend);
      assert.equal(row.surface.dpr, Math.max(1, Math.min(
        1 + (dpr - 1) * 0.75,
        Math.sqrt(700_000 / (row.surface.logicalWidth * row.surface.logicalHeight)),
      )));
      assert.equal(row.surface.width, Math.round(row.surface.logicalWidth * row.surface.dpr));

      const frontPoint = await find(
        { kind: 'person', id: persons.front },
        { kind: 'person', id: persons.back },
      );
      assert.equal((await hover(frontPoint))?.id, persons.front);
      row.checks.push('front painted resident wins the pointer');
      await frame();
      await checkRing(persons.front);
      row.ringPixels = await page.evaluate((own) => picking.ringPixels(own), persons.front);
      await page.screenshot({ path: `${output}/${name}-ring-occlusion.png` });
      assert(
        row.ringPixels.ownTransparent > 0 && row.ringPixels.otherTransparent > 0,
        'Actor-only alpha oracles must preserve transparent empty pixels',
      );
      assert(row.ringPixels.ringPixels > 8, 'Actual native ground ring must rasterize');
      assert(row.ringPixels.visible > 8, 'Ground ring must remain visible outside actor artwork');
      assert(row.ringPixels.ownCovered > 0, 'The ring must cross opaque pixels of its own actor');
      assert(row.ringPixels.otherCovered > 0, 'The overlapping actor must cover part of the ring');
      assert.equal(row.ringPixels.ownLeaks, 0, 'The ring must never paint over its own opaque actor');
      assert.equal(row.ringPixels.otherLeaks, 0, 'The ring must never paint over an overlapping opaque actor');
      row.checks.push(
        'the ground ring of the hovered resident is visible outside artwork but occluded by its own and overlapping actors',
      );
      await page.evaluate(() => {
        const p = picking.game.town.person(picking.data.front);
        p.position = picking.point(20, 12);
        picking.frame();
      });
      assert.equal((await hover(frontPoint))?.id, persons.back);
      await frame();
      await checkRing(persons.back);
      row.checks.push('moving front resident exposes the rear silhouette, and the ring goes to it');

      const tree = await reset('tree');
      // A resident covered by the canopy is drawn as an outline on top and wins the pick there.
      const hiddenPoint = await find({ kind: 'person', id: tree.person });
      assert.equal((await hover(hiddenPoint))?.id, tree.person);
      row.checks.push('a resident hidden behind a tree is picked through its outline');
      const treePoint = await find({ kind: 'tree', id: tree.cell, instanceIndex: 0 });
      const treeHover = await hover(treePoint);
      assert.equal(treeHover?.kind, 'tree');
      assert.equal(treeHover.id, tree.cell);
      assert.equal(treeHover.instanceIndex, 0);
      const ground = await page.evaluate(() => {
        const { game, data, point } = picking;
        const { x, y } = data.tree.foot;
        return game.toScreen(point(x + 2, y + 1));
      });
      assert.equal(await hover(ground), null, 'Bare ground must not hit');
      row.checks.push('a small tree is hit on its painted shape, bare ground beside it is not');
      const gap = await page.evaluate(() => {
        const g = picking.game.renderer.selectionGeometry({
          kind: 'tree',
          id: picking.data.cell,
          instanceIndex: 0,
        });
        return { x: g.bounds.x + 1, y: g.bounds.y + 1 };
      });
      assert.equal(await hover(gap), null, 'Transparent canopy bounding-box corner must not hit');
      row.checks.push('transparent small-tree bounding-box corner does not hit');

      const rock = await reset('rock'), ref = { kind: 'rock', id: rock.cell };
      assert.equal((await hover(await find(ref)))?.id, rock.cell);
      const sizes = [];
      for (let stage = 0; stage <= 4; ++stage) {
        const shape = await page.evaluate(({ stage, rock }) => {
          const { game } = picking, town = game.town, tile = town.world.tiles[rock.cell];
          const readStage = () => tile.quarried ? 4 : tile.miningStage ?? 0;
          if (stage === 0 && !town.orderMine([rock.person], rock.cell)) throw Error('Mining order was refused');
          for (let i = 0; i < 800 && readStage() < stage; ++i) town.advance(1 / 60);
          if (readStage() !== stage) throw Error(`Boulder did not reach stage ${stage}`);
          picking.frame();
          const geometry = game.renderer.selectionGeometry({ kind: 'rock', id: rock.cell });
          if (!geometry) return null;
          return { width: geometry.bounds.w, height: geometry.bounds.h, ring: geometry.ellipse.rx, foot: geometry.foot };
        }, { stage, rock });
        if (stage === 4) {
          assert.equal(shape, null, 'The shattered rock must leave no outline to hit');
        } else {
          assert.ok(shape);
          if (sizes.length) {
            const before = sizes.at(-1);
            assert.ok(shape.width < before.width && shape.height < before.height && shape.ring < before.ring);
            assert.deepEqual(shape.foot, before.foot);
          }
          sizes.push(shape);
          assert.equal((await hover(await find(ref)))?.id, rock.cell);
        }
      }
      row.checks.push('mining breaks one boulder down in three steps, shrinking its painted and pickable outline');

      const building = await reset('building');
      const buildingPoint = await find(
        { kind: 'building', id: building.building },
        { kind: 'person', id: building.person },
      );
      assert.equal((await hover(buildingPoint))?.kind, 'building');
      await page.screenshot({ path: `${output}/${name}-building.png` });
      await page.evaluate(() => {
        const town = picking.game.town;
        town.placed = [];
        town.changes++;
        picking.frame();
      });
      assert.equal((await hover(buildingPoint))?.id, building.person);
      row.checks.push(
        'front building artwork wins over an overlapping resident, then removal exposes that resident',
      );

      const road = await reset('road');
      const roadPoints = await page.evaluate(() => ({
        path: picking.game.toScreen(picking.data.filled),
        gap: picking.game.toScreen(picking.data.gap),
      }));
      assert.equal(await hover(roadPoints.gap), null, 'Empty bent-road bounding-box interior must not hit');
      const roadHover = await hover(roadPoints.path);
      assert.equal(roadHover?.kind, 'road');
      assert.equal(roadHover.id, road.road);
      row.checks.push('bent road picks its painted path, never the empty enclosing box');

      await reset('zoom');
      const personPoint = await find({ kind: 'person', id: 10 });
      assert.equal((await hover(personPoint))?.id, 10);
      const zoom = await page.evaluate(() => picking.game.camera.zoom);
      await page.mouse.wheel(0, -100);
      assert.equal(
        await page.evaluate((at) => picking.pick(at), personPoint),
        null,
        'Camera changes must invalidate old native hit geometry until the next presentation',
      );
      await frame();
      assert.notEqual(await page.evaluate(() => picking.game.camera.zoom), zoom);
      const movedPoint = await find({ kind: 'person', id: 10 });
      assert.equal((await hover(movedPoint))?.id, 10);
      await frame();
      await checkRing(10);
      row.checks.push('post-present picking follows a trusted zoom');
      row.checks.push(
        'one native ground ring tracks the hovered actor foot through movement and zoom without a HUD duplicate',
      );
      assert.equal(await page.evaluate(() => picking.events.every((event) => event.trusted)), true);
      await page.evaluate(() => picking.runtime.dispose());
      row.passed = true;
      console.log(`${name}: ${row.checks.length} browser picking checks passed`);
    } catch (error) {
      primaryError = lifetime.failure(error);
      row.failure = primaryError.stack ?? String(primaryError);
      console.error(row.failure);
      row.diagnostics = await page
        .evaluate(() => ({
          lastFind: picking.lastFind,
          hit: picking.lastFind ? picking.pick(picking.lastFind.at) : null,
          hovered: picking.game.hoveredWorldTarget,
          camera: picking.game.camera,
          time: picking.game.town.clock(),
        }))
        .catch(() => null);
      await page.screenshot({ path: `${output}/${name}-failure.png` }).catch(() => {});
      console.error(
        JSON.stringify({ case: name, completedChecks: row.checks, diagnostics: row.diagnostics }),
      );
      throw primaryError;
    } finally {
      row.durationSeconds = (Date.now() - started) / 1000;
      await lifetime.finish(primaryError);
    }
  }
  assert.deepEqual(report.errors, []);
  report.passed = true;
} finally {
  process.off('SIGINT', interrupt);
  process.off('SIGTERM', interrupt);
  await browser?.close();
  await server?.close();
  await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report));
