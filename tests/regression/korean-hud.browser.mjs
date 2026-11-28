import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';

// Pictures of Odin's dock and prompts, his band, an outdoor assault and the newer buildings in Korean, to look at
// for English left behind and for words that do not fit their boxes.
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
  await server.listen();
  browser = await chromium.launch({
    headless: true,
    // The real GPU: SwiftShader takes most of a second per frame in a full world.
    args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  deadline = setTimeout(() => void browser.close().catch(() => {}), 560000);
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (error) => report.errors.push(error.stack ?? error.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/korean-probe`);
  await page.evaluate(async () => {
    const [
      { initializeWebCanvas },
      { loadNativeFonts, loadKoreanFont },
      { BrowserFiles },
      { createNativeServices },
      { BrowserHost },
      { defaultLaunchOptions },
      { Activity, Calling, Role },
      ,
      { sealable, sealFloors },
      { monsterEntrance },
      { Building },
      { Structure, Resources },
      { itemCatalog },
      localization,
      { freehandRoad },
      { isOdin, firstPeopleDeed },
      { actInReach },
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
      sites = town.map().dungeons(),
      gate = sites.findIndex(sealable),
      site = sites[gate],
      origin = town.map().camp();
    game.touchMode = false;
    site.discovered = true;
    const camp = new Building(0, Structure.Camp, origin, 0, 0);
    camp.village = 0;
    town.placed.push(camp);
    town.nextId = 1;
    town.foundSettlement(0);
    town.editHour(10);
    town.scout(origin.x, origin.y, 18);
    // Odin stays; his people are already there, so the rite of the two trees is over.
    town.folk = town.folk.filter(isOdin);
    const odin = town.folk[0];
    if (!odin) throw new Error('The launched game has no Odin');
    if (!town.told.includes(firstPeopleDeed)) town.told.push(firstPeopleDeed);
    // The party: one of each fighting calling, armed, at a level that has both skills.
    const shape = (c) => (c === Calling.Warrior ? 'sword' : c === Calling.Ranger ? 'bow' : c === Calling.Mage ? 'staff' : 'mace');
    for (const calling of [Calling.Warrior, Calling.Ranger, Calling.Mage, Calling.Cleric, Calling.Bard]) {
      const p = town.makePerson(Role.Resident, calling, { x: origin.x + 1.5, y: origin.y + 1.5 });
      p.home = p.village = 0;
      p.level = 8;
      p.food = p.rest = p.hydration = 1;
      const item = itemCatalog
        .filter((i) => i.category === 'weapon' && i.visual === shape(p.calling) && i.minimumLevel <= p.level)
        .sort((a, b) => b.attackBonus - a.attackBonus)[0];
      if (item) {
        p.inventory[0] = { item: item.id, quantity: 1 };
        p.equipment.weapon = 1;
      }
      town.folk.push(p);
    }
    // Settlers for the buildings, and the buildings of the inspectors.
    while (town.population() < 16) {
      const p = town.makePerson(Role.Resident, Calling.Settler, { x: origin.x + 0.5, y: origin.y + 0.5 });
      p.home = p.village = 0;
      town.folk.push(p);
    }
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
      gate,
      placed,
      settlers,
      Activity,
      Calling,
      sealFloors,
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
        game.drawerPinned = false;
        game.rosterOpen = false;
      },
      fighters() {
        return town.folk.filter((p) => p.calling !== Calling.Settler && p.health > 0);
      },
      member(calling) {
        return town.folk.find((p) => p.calling === calling);
      },
      muster() {
        const entry = monsterEntrance(site);
        for (const [i, p] of this.fighters().entries()) {
          p.position = town.grid.nearestWalkable({ x: entry.x + (i - 2) * 0.6, y: entry.y + 2 });
        }
        town.scout(entry.x, entry.y, 12);
        town.beasts = town.beasts.filter((m) => m.insideLair);
        this.stand({ x: entry.x, y: entry.y + 2.8 });
        game.camera.zoom = 1.5;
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
  // Act takes the thing under the pointer first: the pointer rests on the dock, where it points at nothing.
  const away = async () =>
    hover((await controls()).some((c) => c.id === 'odin/rally') ? 'odin/rally' : 'context-dock');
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

  // Odin in the settlement: the dock, the quest, then the build menu under B.
  await page.evaluate(() => {
    korean.clear();
    korean.game.paused = true;
    korean.stand({ x: korean.town.map().camp().x + 2.5, y: korean.town.map().camp().y + 2.5 });
    korean.game.camera.zoom = 1.5;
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
  // Beside a resident the prompt says Meet, and Act opens their unit window.
  await page.evaluate(() => {
    korean.clear();
    const t = korean.town, camp = t.map().camp(), p = korean.settlers[0];
    // Clear of every building, so the resident is the nearest thing to act on.
    for (let r = 5; r < 16; r += 0.5) {
      const at = t.grid.nearestWalkable({ x: camp.x - r, y: camp.y + r * 0.6 });
      if (t.placed.every((b) => Math.hypot(b.center.x - at.x, b.center.y - at.y) > 5)) {
        korean.stand(at);
        break;
      }
    }
    p.position = korean.town.grid.nearestWalkable({ x: korean.odin.position.x + 0.6, y: korean.odin.position.y + 0.3 });
  });
  await frames(6);
  await away();
  assert.equal(await page.evaluate(() => korean.act()), 'meet');
  await shot('prompt-meet');
  await press('e');
  await frames(8);
  await settle();
  assert(await page.evaluate(() => korean.game.rosterOpen), 'Act on a resident opens the unit window');
  await shot('unit-window');

  // The fighters at the dungeon: the rally and its answer, the band's skills, the post.
  await page.evaluate(() => {
    korean.clear();
    korean.muster();
  });
  await frames(14);
  await settle();
  await away();
  await press('f');
  assert.equal(await page.evaluate(() => korean.town.band.members.length), 5, 'F rallies the fighters');
  await shot('rally-answer');
  await hover('odin/skill-0');
  await shot('band-skill-hover');
  await away();
  await press('g');
  assert(await page.evaluate(() => korean.town.band.posted), 'G posts the band');
  await shot('post-answer');
  await press('f');
  assert.equal(await page.evaluate(() => korean.act()), 'siege');

  // The breach and its defenders on the main map: Act sends Odin and the band against the dungeon.
  await page.evaluate(() => {
    const t = korean.town;
    // Stage the last stretch of the assault to capture the localized breach and guardian notices.
    t.sieges[korean.gate] = { health: 36, summonAt: -1, reviveAt: -1, guardian: -1, village: t.camp().id };
  });
  await press('e');
  await page.evaluate(() => {
    const t = korean.town, gate = korean.gate;
    korean.game.paused = false;
    for (let i = 0; i < 400 && t.sieges[gate]?.health !== 0; ++i) t.advance(0.1);
    if (!t.sieges[gate] || t.sieges[gate].health > 0) throw new Error('Dungeon still standing');
  });
  await frames(2, 0.001);
  await shot('summoning-circle');
  await page.evaluate(() => {
    const t = korean.town; t.time = t.sieges[korean.gate].summonAt; t.stir(0);
  });
  // The guardian rouses, pauses the game and warns before its slam.
  await page.evaluate(() => {
    const t = korean.town,
      g = t.creature(t.sieges[korean.gate].guardian),
      p = korean.member(korean.Calling.Warrior).position;
    g.position = { x: p.x + 1.6, y: p.y + 0.6 };
    g.home = { ...g.position };
    g.path = [];
    g.angry = true;
    korean.stand({ x: p.x - 1, y: p.y + 1 });
  });
  await frames(2);
  await shot('guardian-auto-pause');
  await page.keyboard.press('Space');
  await page.evaluate(() => {
    const t = korean.town,
      g = t.creature(t.sieges[korean.gate].guardian);
    g.health = g.vigor * 0.42;
    g.windupUntil = t.clock() + 1.6;
    korean.game.paused = true;
  });
  await frames(2, 0.001);
  await shot('guardian-status');

  // A resident goes down: the auto-pause banner, the Raise prompt and the downed card with its tooltip.
  await page.evaluate(() => {
    const t = korean.town,
      g = t.creature(t.sieges[korean.gate].guardian);
    g.windupUntil = -1;
    korean.game.paused = false;
    korean.game.combatHud.autoPause = null;
    for (const p of korean.fighters()) t.setSkillAuto([p.id], 0, false);
    t.strikeDown(korean.member(korean.Calling.Bard), 'Killed by the guardian');
  });
  await frames(2);
  const bard = await page.evaluate(() => korean.member(korean.Calling.Bard).id);
  await shot('downed-auto-pause');
  await hover(`downed-${bard}`);
  await shot('downed-card-tooltip');
  await away();

  // The bard bleeds out: the memorial.
  await page.evaluate(() => {
    const t = korean.town,
      b = korean.member(korean.Calling.Bard);
    korean.game.paused = false;
    korean.game.combatHud.autoPause = null;
    b.downedAt = Math.max(0, t.clock() - t.bleedOutTotal(b) - 0.5);
  });
  for (let i = 0; i < 10 && !(await page.evaluate(() => korean.town.fallen.length > 2)); ++i) await frames(2, 0.1);
  await page.evaluate(() => (korean.game.paused = true));
  await frames(2, 0.001);
  await shot('memorial');

  // The same fight on a phone, in touch mode: the dock by the thumb and the large Act button.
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
  // The final defender falls. The settlement remains on the same map.
  await page.evaluate(() => {
    const t = korean.town, gate = korean.gate;
    for (const m of t.monsters()) if (m.lair === gate && m.brood === t.sieges[gate].guardian) m.health = 0;
    t.stir(0);
    for (const p of t.folk) if (p.downedAt >= 0) t.revive(p);
    korean.clear();
    korean.game.paused = false;
  });
  await frames(4);
  // The settlement's newer buildings: Odin stands at the door of each, where its panel stays open.
  for (const [name, kind] of [
    ['altar', 13],
    ['market', 5],
    ['mage-tower', 14],
    ['runestone', 37],
    ['watchtower', 35],
    ['training-yard', 36],
  ]) {
    await page.evaluate(
      ([kind, name]) => {
        const b = korean.placed[kind];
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
      },
      [kind, name],
    );
    await frames(14);
    await settle();
    await away();
    assert.equal(await page.evaluate((kind) => korean.game.selected === korean.placed[kind].id, kind), true, `The ${name} panel stays open`);
    if (name === 'market') {
      const buy = (await controls()).find((c) => c.id.startsWith('market-buy-'));
      assert(buy, 'market offers are listed');
      await shot(name);
      await page.mouse.move(buy.bounds.x + buy.bounds.w / 2, buy.bounds.y + buy.bounds.h / 2);
      await frames(3, 0.001);
      await shot('market-hover');
      continue;
    }
    await shot(name);
  }
  // Boons: half the gates sealed and the boons beside the gates counter.
  await page.evaluate(() => {
    const t = korean.town;
    korean.clear();
    t.depth = t.map().dungeons().map((site, i) => (i % 2 === 0 ? korean.sealFloors : 0));
  });
  await frames(10);
  await hover('quest-boons');
  await shot('boons');
  await away();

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
