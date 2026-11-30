import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';
import { chromium } from '@playwright/test';

// Pictures of Odin's dock and prompts, his band, the defence of the shore (a group at an entry, polluted ground, the
// sheet that ends a run) and the newer buildings in Korean, to look at for English left behind and for words that do
// not fit their boxes.
const output = 'artifacts/regression/korean';
const report = { errors: [], passed: false, shots: [], untranslated: [] };
let server, browser, deadline;
try {
  await mkdir(output, { recursive: true });
  server = await createServer({
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [
      {
        name: 'korean-hud-validation',
        configureServer(vite) {
          vite.middlewares.use('/korean-probe', (_req, res) => {
            res.setHeader('Content-Type', 'text/html');
            res.end(
              '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>Korean HUD validation</title></head><body style="margin:0;background:#11191c;overflow:hidden"></body></html>',
            );
          });
        },
      },
    ],
  });
  await listenLocal(server);
  browser = await chromium.launch({
    headless: true,
    // The real GPU: SwiftShader takes most of a second per frame in a full world.
    args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  deadline = setTimeout(() => void browser.close().catch(() => {}), 560000);
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (error) => report.errors.push(error.stack ?? error.message));
  // The guide's cards are off by default; this check looks at them.
  await page.addInitScript(() => localStorage.setItem('midgard.guide', JSON.stringify({ focus: true, cards: true })));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/korean-probe`);
  await page.evaluate(async () => {
    const [
      { initializeWebCanvas },
      { loadNativeFonts, loadKoreanFont },
      { BrowserFiles },
      { createNativeServices },
      { BrowserHost },
      { defaultLaunchOptions },
      { Activity, Calling },
      ,
      { Saga, sagaState },
      { sendRanks },
      { Building },
      { Structure, Resources },
      ,
      localization,
      { freehandRoad },
      { isOdin, firstPeopleDeed },
      { actInReach },
      { makeSprout, TreeSpecies },
      { setShare },
      { playArea },
      { pollute },
      { Tool },
      { MonsterRank },
    ] = await Promise.all([
      import('/apps/web/src/native/startup-canvas.ts'),
      import('/packages/native-ui/src/index.ts'),
      import('/apps/web/src/native/browser-files.ts'),
      import('/apps/web/src/native/bootstrap.ts'),
      import('/apps/web/src/native/browser-host.ts'),
      import('/apps/web/src/native/application-contracts.ts'),
      import('/packages/engine/src/person.ts'),
      import('/packages/engine/src/geometry.ts'),
      import('/packages/engine/src/gate-seals.ts'),
      import('/packages/engine/src/town-monsters.ts'),
      import('/packages/engine/src/town-models.ts'),
      import('/packages/engine/src/building-catalog.ts'),
      import('/packages/engine/src/equipment.ts'),
      import('/packages/localization/src/index.ts'),
      import('/packages/engine/src/road-network.ts'),
      import('/packages/engine/src/odin-identity.ts'),
      import('/packages/engine/src/odin-act.ts'),
      import('/packages/engine/src/sprouts.ts'),
      import('/packages/engine/src/odin-band.ts'),
      import('/packages/engine/src/play-area.ts'),
      import('/packages/engine/src/pollution.ts'),
      import('/packages/engine/src/game-tools.ts'),
      import('/packages/engine/src/combat-events.ts'),
    ]);
    (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
    const tvg = await initializeWebCanvas('gl'),
      element = document.createElement('canvas');
    element.style.cssText = 'display:block;width:1280px;height:800px';
    document.body.append(element);
    const fonts = await loadNativeFonts(tvg);
    await loadKoreanFont(tvg, fonts);
    localization.setLocale('KR');
    const files = await BrowserFiles.open('korean-hud-validation'),
      services = createNativeServices(tvg, fonts, files),
      app = services.createApplication({ ...defaultLaunchOptions(), world: 'Random', seed: 5 }),
      host = new BrowserHost(element, tvg, app, { autoStart: false, devicePixelRatio: false }),
      game = app.game,
      town = game.town,
      origin = town.map().camp(),
      // The first way in from the land beyond: a step inside the rim, toward the camp.
      entry = (() => {
        const e = playArea(town.world).entries[0], d = Math.hypot(origin.x - e.gate.x, origin.y - e.gate.y) || 1;
        return { x: e.gate.x + ((origin.x - e.gate.x) / d) * 3, y: e.gate.y + ((origin.y - e.gate.y) / d) * 3, toward: { x: (origin.x - e.gate.x) / d, y: (origin.y - e.gate.y) / d } };
      })();
    game.touchMode = false;
    const camp = new Building(0, Structure.Tent, origin, 0, 0);
    town.placed.push(camp);
    town.nextId = 1;
    town.editHour(10);
    town.scout(origin.x, origin.y, 18);
    // Odin stays; his people are already there, so the rite of the two trees is over.
    town.folk = town.folk.filter(isOdin);
    const odin = town.folk[0];
    if (!odin) throw new Error('The launched game has no Odin');
    if (!town.told.includes(firstPeopleDeed)) town.told.push(firstPeopleDeed);
    // The party: one tree child of each fighting kind and a second warrior, born with their kinds' gear.
    for (const kind of ['warrior', 'archer', 'mage', 'breaker', 'warrior'])
      makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable({ x: origin.x + 1.5, y: origin.y + 1.5 }), kind);
    // Five workers beside them, and the buildings of the inspectors.
    while (town.population() < 11)
      makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable({ x: origin.x + 0.5, y: origin.y + 0.5 }), 'worker');
    // Nobody follows until Odin calls.
    setShare(town, 0);
    const spiral = (kind) => {
      for (let r = 2.5; r < 18; r += 0.5)
        for (let a = 0; a < 32; ++a) {
          const p = { x: origin.x + r * Math.cos((a * Math.PI) / 16), y: origin.y + r * Math.sin((a * Math.PI) / 16) };
          if (town.canPlace(kind, p, 0).ok && town.place(kind, p, 0)) return town.placed.at(-1);
        }
      return null;
    };
    for (let a = 0, road = false; a < 16 && !road; ++a) {
      const dx = Math.cos((a * Math.PI) / 8),
        dy = Math.sin((a * Math.PI) / 8);
      road = town.buildRoad(freehandRoad([0.8, 2, 3.5, 5, 6.5].map((r) => ({ x: origin.x + dx * r, y: origin.y + dy * r })), 0.2));
    }
    const placed = {};
    for (const kind of [
      Structure.Shrine,
      Structure.MarketStalls,
      Structure.MageTower,
      Structure.Runestone,
      Structure.Guild,
      Structure.Watchtower,
      Structure.TrainingYard,
    ])
      placed[kind] = spiral(kind);
    town.completeConstruction();
    town.stock(0).add(new Resources(240, 60, 40, 30, 60));
    town.stock(0).mana = 30;
    const settlers = town.folk.filter((p) => p.calling === Calling.Settler && !isOdin(p));
    for (const kind of [Structure.MarketStalls, Structure.MageTower]) if (placed[kind]) town.setWorkers(placed[kind].id, 1);
    for (const [name, calling, level, cause, place, day] of [
      ['Sigrun', Calling.Ranger, 6, 'Killed by the guardian', 'Muspelheim', 9],
      ['Ulf', Calling.Warrior, 4, 'Killed by monsters', 'Midgard', 14],
    ])
      town.fallen.push({ id: 900 + day, name, past: '', look: 0, calling, race: 0, level, days: day, kills: 3, cause, place, day, at: day * 600, position: { ...origin } });
    window.korean = {
      app,
      host,
      game,
      town,
      entry,
      placed,
      settlers,
      Activity,
      Calling,
      Saga,
      sagaState,
      Tool,
      Structure,
      pollute,
      now: 1,
      frame(dt = 0.05) {
        this.now += dt;
        app.dirty = true;
        host.render(this.now);
      },
      frames(count, dt = 0.05) {
        for (let i = 0; i < count; ++i) this.frame(dt);
      },
      screen(p) {
        return game.toScreen(p);
      },
      odin,
      /** Sets Odin down; the view follows him. */
      stand(p) {
        town.orderStop([odin.id]);
        odin.position = town.grid.nearestWalkable(p);
        odin.health = 1;
        odin.downedAt = -1;
      },
      act() {
        return actInReach(town)?.kind ?? null;
      },
      clear() {
        game.selectTool(0);
        game.selected = -1;
        game.globalCard = -1;
      },
      fighters() {
        return town.folk.filter((p) => p.calling !== Calling.Settler && p.health > 0);
      },
      member(calling) {
        return town.folk.find((p) => p.calling === calling);
      },
      /** The fighters and Odin a little inside the first entry, the land beyond clear of raiders. */
      muster() {
        const across = { x: -entry.toward.y, y: entry.toward.x };
        for (const [i, p] of this.fighters().entries())
          p.position = town.grid.nearestWalkable({ x: entry.x + across.x * (i - 2) * 0.6, y: entry.y + across.y * (i - 2) * 0.6 });
        town.scout(entry.x, entry.y, 12);
        town.beasts = town.beasts.filter((m) => !m.raider);
        this.stand({ x: entry.x + entry.toward.x * 1.2, y: entry.y + entry.toward.y * 1.2 });
        game.camera.zoom = 1.5;
      },
      /** A group of the stream at the entry, walking in on the band. */
      group(n) {
        const ranks = Array.from({ length: n }, (_, i) => (i % 4 === 3 ? MonsterRank.Brute : MonsterRank.Grunt)),
          sent = sendRanks(town, 0, ranks);
        sent.forEach((m, i) => {
          m.position = town.grid.nearestWalkable({ x: entry.x - entry.toward.x * (1.5 + (i % 3) * 0.5) + (i - n / 2) * 0.3, y: entry.y - entry.toward.y * (1.5 + (i % 3) * 0.5) });
          m.path = [];
          // Tough enough to stand through the picture.
          m.health = 40;
        });
        return sent.length;
      },
      controls() {
        return game.context.controls.map((c) => ({ id: c.id, bounds: { ...c.bounds }, enabled: c.enabled }));
      },
      untranslated() {
        return localization.untranslated();
      },
    };
    korean.frames(6);
    element.focus();
  });
  const frames = (count, dt = 0.05) => page.evaluate(([count, dt]) => korean.frames(count, dt), [count, dt]);
  const controls = () => page.evaluate(() => korean.controls());
  const settle = () =>
    page.evaluate(() => {
      for (let i = 0; i < 20 && korean.game.animatingUi(); ++i) korean.frame(0.05);
    });
  const center = async (id) => {
    const control = (await controls()).find((c) => c.id === id);
    assert(control, `Missing ${id}: ${(await controls()).map((c) => c.id).join(', ')}`);
    return { x: control.bounds.x + control.bounds.w / 2, y: control.bounds.y + control.bounds.h / 2 };
  };
  const hover = async (id) => {
    const at = await center(id);
    await page.mouse.move(at.x, at.y);
    await frames(3, 0.001);
  };
  // Act takes the thing under the pointer first: the pointer rests on the arc, where it points at nothing.
  const away = async () => {
    // A level gained on the way stops the game with its cards: the first is taken, as a player would.
    for (let i = 0; i < 60 && (await controls()).some((c) => c.id === 'perk-cards'); ++i) {
      const take = (await controls()).find((c) => c.id === 'perk-cards/card-0/take' && c.enabled);
      if (take) await page.mouse.click(take.bounds.x + take.bounds.w / 2, take.bounds.y + take.bounds.h / 2);
      // The cards are dealt on the interface's own clock, the wall clock here.
      await page.waitForTimeout(50);
      await frames(2, 0.05);
    }
    await hover((await controls()).some((c) => c.id === 'odin/build') ? 'odin/build' : 'context-dock');
  };
  const press = async (key) => {
    await page.keyboard.press(key);
    await frames(3, 0.001);
  };
  const shot = async (name) => {
    await frames(2, 0.001);
    const path = `${output}/${name}.png`;
    await page.screenshot({ path });
    report.shots.push(path);
  };

  // Odin in the settlement: the arc, then the build menu under B.
  await page.evaluate(() => {
    korean.clear();
    korean.game.paused = true;
    korean.stand({ x: korean.town.map().camp().x + 2.5, y: korean.town.map().camp().y + 2.5 });
    korean.game.camera.zoom = 1.5;
    // The arc beside Odin, as Q shows it.
    korean.game.arcOpen = true;
  });
  await frames(14);
  await settle();
  await away();
  await shot('odin-dock');
  await press('b');
  await frames(10);
  await settle();
  assert(await page.evaluate(() => korean.game.globalCard >= 0), 'B opens the build menu');
  await shot('build-menu');
  await press('b');
  // The fighters at the dungeon: the rally and its answer, the band's skills, the post.
  await page.evaluate(() => {
    korean.clear();
    korean.muster();
  });
  await frames(14);
  await settle();
  await away();
  // X twice: half of the ten follow, the five born armed first; F calls them.
  await press('x');
  await press('x');
  await press('f');
  assert.equal(await page.evaluate(() => korean.town.band.members.length), 5, 'F rallies the fighters');
  assert(await page.evaluate(() => korean.town.band.members.every((id) => korean.town.person(id).calling !== korean.Calling.Settler)), 'The armed follow first');
  await shot('rally-answer');
  await away();
  await press('g');
  assert(await page.evaluate(() => korean.town.band.posted), 'G posts the band');
  await shot('post-answer');
  await press('f');

  // A group of the stream walks in at the entry: Act sends Odin and the band against it.
  await page.evaluate(() => {
    if (!korean.group(8)) throw new Error('No group came in at the entry');
  });
  await frames(2);
  assert.equal(await page.evaluate(() => korean.act()), 'attack', 'Act attacks the group at the entry');
  await press('e');
  await page.evaluate(() => {
    korean.game.paused = false;
    for (let i = 0; i < 8; ++i) korean.town.advance(0.1);
    korean.odin.health = Math.min(korean.odin.health, 0.55);
    // The arc hidden and the view a little nearer, so the group and Odin's health are seen.
    korean.game.arcOpen = false;
    korean.game.camera.zoom = korean.game.zoomGoal = 3;
  });
  await frames(4);
  await page.mouse.move(5, 400);
  await frames(2, 0.001);
  await shot('horde-at-entry');

  // Polluted ground: nothing can be staked on it. A campfire's ghost over it says so.
  await page.evaluate(() => {
    const t = korean.town, o = korean.odin;
    t.beasts = t.beasts.filter((m) => !m.raider);
    korean.game.paused = true;
    korean.pollute(t, { x: o.position.x + 2, y: o.position.y + 1 }, 2.5);
    const check = t.canPlace(korean.Structure.Campfire, { x: o.position.x + 2, y: o.position.y + 1 }, 0);
    korean.refusal = check.reason;
    korean.game.selectTool(korean.Tool.Campfire);
  });
  {
    const at = await page.evaluate(() => korean.screen({ x: korean.odin.position.x + 2, y: korean.odin.position.y + 1 }));
    await page.mouse.move(at.x, at.y);
    await frames(4, 0.001);
  }
  assert.equal(await page.evaluate(() => korean.refusal), 'Polluted ground', 'Nothing is staked on polluted ground');
  await shot('polluted-ground');
  await page.evaluate(() => {
    korean.clear();
    korean.game.paused = false;
    korean.game.arcOpen = true;
    korean.game.camera.zoom = korean.game.zoomGoal = 1.5;
  });

  // A tree child struck down is gone at once: no fall, no raising, no memorial.
  await page.evaluate(() => {
    korean.game.paused = false;
    korean.town.strikeDown(korean.member(korean.Calling.Traveller), 'Killed by monsters');
  });
  await frames(2);
  assert(await page.evaluate(() => !korean.member(korean.Calling.Traveller)), 'A tree child struck down is gone at once');
  await page.evaluate(() => (korean.game.paused = true));
  await frames(2, 0.001);
  await shot('child-lost');

  // The same fight on a phone, in touch mode: the arc by the thumb and the large Act button.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    document.querySelector('canvas').style.cssText = 'display:block;width:390px;height:844px';
    korean.game.touchMode = true;
    korean.town.strikeDown(korean.member(korean.Calling.Ranger), 'Killed by monsters');
  });
  await frames(4);
  await settle();
  await shot('phone-combat');
  await page.evaluate(() => {
    korean.game.combatHud.memorials = [];
    korean.game.combatHud.autoPause = null;
  });
  await frames(4);
  await settle();
  assert((await controls()).some((c) => c.id === 'odin/act'), 'Touch has the large Act button');
  await shot('phone-dock');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => {
    document.querySelector('canvas').style.cssText = 'display:block;width:1280px;height:800px';
    korean.game.touchMode = false;
    korean.game.paused = false;
    korean.game.combatHud.memorials = [];
    korean.game.combatHud.autoPause = null;
  });
  await page.evaluate(() => {
    korean.town.beasts = korean.town.beasts.filter((m) => !m.raider);
    korean.clear();
    korean.game.paused = false;
  });
  await frames(4);
  // The settlement's newer buildings: Odin stands at the door of each, where its panel stays open.
  let panels = 0;
  for (const [name, kind] of [
    ['altar', 13],
    ['market', 5],
    ['mage-tower', 14],
    ['runestone', 37],
    ['watchtower', 35],
    ['training-yard', 36],
  ]) {
    // A building of the residents' days that the town can no longer place is left out.
    const standing = await page.evaluate(
      ([kind, name]) => {
        const b = korean.placed[kind];
        if (!b) return false;
        korean.clear();
        if (name === 'watchtower') korean.settlers[0].job = b.id;
        if (name === 'market') korean.settlers[3].job = b.id;
        if (name === 'mage-tower') korean.settlers[4].job = b.id;
        if (name === 'training-yard') {
          korean.settlers[1].job = korean.settlers[2].job = b.id;
          korean.settlers[2].level = 12;
          b.attendance = 0.5;
        }
        korean.stand(b.door());
        korean.game.camera.zoom = 1.6;
        korean.game.selectBuilding(b.id);
        return true;
      },
      [kind, name],
    );
    if (!standing) continue;
    ++panels;
    await frames(14);
    await settle();
    await away();
    assert.equal(await page.evaluate((kind) => korean.game.selected === korean.placed[kind].id, kind), true, `The ${name} panel stays open`);
    // A market served residents only: it stands inert, its panel without offers.
    await shot(name);
  }
  assert(panels > 0, 'At least one building panel is shown');
  // Winter outlook in autumn, short of food, on the calendar.
  await page.evaluate(() => {
    korean.clear();
    korean.town.days = 35;
    korean.town.editHour(10);
    korean.town.stock(0).food = 4;
  });
  await frames(4);
  await hover('sky-calendar');
  await shot('winter-calendar');

  // The end of a run: Odin falls, the world stands, and the sheet says how long he held, on a desk and on a phone.
  await page.evaluate(() => {
    korean.clear();
    korean.town.strikeDown(korean.odin, 'Killed by monsters');
  });
  await frames(2);
  assert(await page.evaluate(() => korean.sagaState(korean.town) === korean.Saga.Fallen), 'Odin has fallen');
  // The sheet rises on the interface's own clock, the wall clock here.
  await page.waitForTimeout(2200);
  await frames(2);
  for (const id of ['saga-again', 'saga-title']) assert((await controls()).some((c) => c.id === id && c.enabled), `The sheet offers ${id}`);
  await page.mouse.move(5, 5);
  await shot('end-sheet');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    document.querySelector('canvas').style.cssText = 'display:block;width:390px;height:844px';
    korean.game.touchMode = true;
  });
  await frames(4);
  await shot('phone-end-sheet');

  report.untranslated = await page.evaluate(() => korean.untranslated());
  assert.deepEqual(report.errors, []);
  report.passed = true;
} catch (error) {
  report.errors.push(error.stack ?? String(error));
  process.exitCode = 1;
} finally {
  clearTimeout(deadline);
  await browser?.close().catch(() => {});
  await server?.close().catch(() => {});
  await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2)).catch(() => {});
  if (!report.passed) console.error(report.errors.join('\n'));
  else console.log(`Korean HUD browser validation passed; ${report.untranslated.length} phrases shown untranslated (see ${output}/report.json)`);
}
