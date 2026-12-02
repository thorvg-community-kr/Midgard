import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';

// Odin leads a band in a fight through real keys: rally, the band's skills, raising the fallen, a dungeon, a death.
const output = 'artifacts/regression/combat-loop';
const report = { errors: [], passed: false, shots: [] };
let server, browser, deadline;
try {
  await mkdir(output, { recursive: true });
  server = await createServer({
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [
      {
        name: 'combat-loop-validation',
        configureServer(vite) {
          vite.middlewares.use('/combat-loop-probe', (_req, res) => {
            res.setHeader('Content-Type', 'text/html');
            res.end(
              '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Combat loop validation</title></head><body style="margin:0;background:#11191c;overflow:hidden"></body></html>',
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
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/combat-loop-probe`);
  await page.evaluate(async () => {
    const [
      { initializeWebCanvas },
      { loadNativeFonts },
      { BrowserFiles },
      { createNativeServices },
      { BrowserHost },
      { defaultLaunchOptions },
      { Calling, Role },
      ,
      { sealable },
      { monsterEntrance },
      { Building },
      { Structure },
      { itemCatalog },
      { isOdin },
      { targetedDungeon },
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
      import('/packages/engine/src/odin-identity.ts'),
      import('/packages/engine/src/dungeon-siege.ts'),
      import('/packages/engine/src/odin-act.ts'),
    ]);
    (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
    const tvg = await initializeWebCanvas('gl'),
      element = document.createElement('canvas');
    element.style.cssText = 'display:block;width:1280px;height:800px';
    document.body.append(element);
    const fonts = await loadNativeFonts(tvg),
      files = await BrowserFiles.open('combat-loop-validation'),
      services = createNativeServices(tvg, fonts, files),
      app = services.createApplication({ ...defaultLaunchOptions(), world: 'Random', seed: 5 }),
      host = new BrowserHost(element, tvg, app, { autoStart: false, devicePixelRatio: false }),
      game = app.game,
      town = game.town,
      gate = town.map().dungeons().findIndex(sealable),
      site = town.map().dungeons()[gate];
    game.touchMode = false;
    site.discovered = true;
    town.open[gate] = 1;
    const camp = new Building(0, Structure.Camp, town.map().camp(), 0, 0);
    camp.village = 0;
    town.placed.push(camp);
    town.nextId = 1;
    town.foundSettlement(0);
    // Odin stays; the band is one of each fighting calling.
    town.folk = town.folk.filter(isOdin);
    const odin = town.folk[0];
    if (!odin) throw new Error('The launched game has no Odin');
    for (const calling of [Calling.Warrior, Calling.Ranger, Calling.Mage, Calling.Cleric, Calling.Bard])
      town.folk.push(town.makePerson(Role.Resident, calling, monsterEntrance(site)));
    // Equip the weapon of each calling.
    const shape = (c) => (c === Calling.Warrior ? 'sword' : c === Calling.Ranger ? 'bow' : c === Calling.Mage ? 'staff' : 'mace');
    for (const p of town.folk.slice(1)) {
      p.level = 22;
      p.food = p.rest = p.hydration = 1;
      const item = itemCatalog
        .filter((i) => i.category === 'weapon' && i.visual === shape(p.calling) && i.minimumLevel <= p.level)
        .sort((a, b) => b.attackBonus - a.attackBonus)[0];
      if (item) {
        p.inventory[0] = { item: item.id, quantity: 1 };
        p.equipment.weapon = 1;
      }
    }
    window.gate = gate;
    window.loop = {
      app,
      host,
      game,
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
      /** A screen point over the gate that the picker takes for it. */
      gateScreen() {
        const o = game.town.map().dungeons()[gate].origin;
        for (const [dx, dy] of [[1, 1], [1, 0.6], [1, 1.5], [0.6, 1], [1.4, 1], [1, 2], [0.5, 0.5], [1.5, 1.5]]) {
          const at = game.toScreen({ x: o.x + dx, y: o.y + dy });
          if (game.renderer.pick(at)?.kind === 'dungeon') return at;
        }
        return null;
      },
      member(calling) {
        return game.town.folk.find((p) => p.calling === calling);
      },
      odin,
      /** Sets Odin down; the view follows him. */
      stand(p) {
        game.town.orderStop([odin.id]);
        odin.position = game.town.grid.nearestWalkable(p);
        odin.health = 1;
        odin.downedAt = -1;
      },
      act() {
        return actInReach(game.town)?.kind ?? null;
      },
      snapshot() {
        const t = game.town;
        return {
          active: t.realmActive(),
          clock: t.clock(),
          paused: game.paused,
          status: game.status,
          band: [...t.band.members],
          sieging: t.folk.filter((p) => targetedDungeon(p) === gate).map((p) => p.id),
          party: t.folk.slice(1).map((p) => ({
            id: p.id,
            calling: p.calling,
            downed: p.downedAt >= 0,
            task: p.task,
            activity: p.activity,
            ready: p.abilityReadyAt,
            health: p.health,
            woundDays: p.woundDays,
          })),
          fallen: t.fallen.map((f) => f.name),
          memorials: game.combatHud.memorials.length,
          autoPause: game.combatHud.autoPause?.title ?? null,
          camera: { x: game.camera.x, y: game.camera.y },
          controls: game.context.controls.map((c) => ({ id: c.id, bounds: { ...c.bounds }, enabled: c.enabled })),
          banners: game.army.banners.map((b) => b.title),
          sealed: t.depth[gate] >= 3,
          skills: t.folk.slice(1).map((p) => ({ id: p.id, calling: p.calling, first: p.abilityReadyAt, second: p.abilityReadyAt2 })),
        };
      },
    };
    loop.frames(6);
    element.focus();
  });
  const snapshot = () => page.evaluate(() => loop.snapshot());
  const frames = (count, dt = 0.05) => page.evaluate(([count, dt]) => loop.frames(count, dt), [count, dt]);
  const shot = async (name) => {
    await frames(2, 0.001);
    const path = `${output}/${name}.png`;
    await page.screenshot({ path });
    report.shots.push(path);
  };
  const settle = () =>
    page.evaluate(() => {
      for (let i = 0; i < 20 && loop.game.animatingUi(); ++i) loop.frame(0.05);
    });
  const click = async (id, options = {}) => {
    const control = (await snapshot()).controls.find((c) => c.id === id);
    assert(control, `Missing ${id}`);
    assert(control.enabled, `Disabled ${id}`);
    await page.mouse.click(control.bounds.x + control.bounds.w / 2, control.bounds.y + control.bounds.h / 2, options);
    await frames(2, 0.001);
    await settle();
  };
  // Act takes the thing under the pointer first: rest the pointer on the dock so the prompt's own target is acted on.
  const park = async () => {
    const dock = (await snapshot()).controls.find((c) => c.id === 'odin/rally');
    assert(dock, 'The dock is shown');
    await page.mouse.move(dock.bounds.x + dock.bounds.w / 2, dock.bounds.y + dock.bounds.h / 2);
    await frames(2, 0.001);
  };
  const press = async (key) => {
    await page.keyboard.press(key);
    await frames(2, 0.001);
  };
  await page.evaluate(() => {
    const t = loop.game.town, site = t.world.sites[window.gate], o = site.origin;
    t.scout(o.x + 1, o.y + 2, 16);
    for (const [i, p] of t.folk.slice(1).entries()) {
      p.position = t.grid.nearestWalkable({ x: o.x + 2 + i * 0.5, y: o.y + 4 });
      t.orderStop([p.id]);
    }
    loop.stand({ x: o.x + 3, y: o.y + 5 });
    loop.game.camera.zoom = 1.5;
  });
  await frames(12);
  await settle();
  let state = await snapshot();
  assert.equal(state.party.length, 5);
  assert.deepEqual(state.band, [], 'Nobody follows before the rally');
  // F rallies the fighters in earshot: the dock counts them and offers the band's two skills.
  await park();
  await press('f');
  state = await snapshot();
  assert.equal(state.band.length, 5, 'F rallies the five fighters');
  for (const id of ['odin/skill-0', 'odin/skill-1'])
    assert(state.controls.some((c) => c.id === id && c.enabled), `The dock offers ${id}`);
  await shot('band-rallied');
  const mage = state.party.find((p) => p.calling === 4);
  await click('speed-toggle');
  await click('speed-5x');
  assert.equal(await page.evaluate(() => loop.game.gameSpeed()), 5);
  await click('speed-toggle');
  // 1 fires the band's first skills at the ground under the pointer.
  const ground = await page.evaluate(() => {
    const t = loop.game.town, p = loop.member(4).position;
    loop.game.paused = true;
    t.releaseMonster(t.grid.nearestWalkable({ x: p.x + 2, y: p.y + 1 }));
    const mark = t.beasts.at(-1);
    mark.angry = true;
    loop.trainingTarget = mark.id;
    loop.frames(2, 0.001);
    return loop.screen(mark.position);
  });
  await page.mouse.move(ground.x, ground.y);
  await frames(2, 0.001);
  await press('1');
  state = await snapshot();
  assert(state.party.find((p) => p.id === mage.id).ready > state.clock, `1 cast the Rune Burst (${state.status})`);
  await shot('skill-cast');
  assert((await snapshot()).paused, 'Firing a skill while paused keeps the game paused');
  await page.keyboard.press('Space');
  assert.equal(await page.evaluate(() => loop.game.gameSpeed()), 2, 'A fight runs at 2x at most');
  await click('speed-toggle');
  for (const speed of [3, 4, 5]) {
    const fast = (await snapshot()).controls.find(c => c.id === `speed-${speed}x`);
    assert(fast, 'The clock lists each speed during combat');
    await page.mouse.click(fast.bounds.x + fast.bounds.w / 2, fast.bounds.y + fast.bounds.h / 2);
    await frames(1, 0.001);
    assert.equal(await page.evaluate(() => loop.game.gameSpeed()), 2);
  }
  await click('speed-1x');
  await click('speed-toggle');
  // A hard blow downs the warrior: the game pauses and says so; the alert drains over them.
  await page.evaluate(() => {
    const warrior = loop.member(2), cleric = loop.member(5);
    loop.game.paused = false;
    loop.game.town.beasts = loop.game.town.beasts.filter(m => m.id !== loop.trainingTarget);

    // The cleric's Mend would get the warrior up at once; leave the rescue to the player.
    loop.game.town.setSkillAuto([cleric.id], 0, false);
    loop.game.town.strikeDown(warrior, 'Killed by the guardian');
  });
  await frames(2);
  state = await snapshot();
  assert(state.paused, 'A fall pauses the game');
  assert.match(state.autoPause, /is down$/);
  const warrior = state.party.find((p) => p.calling === 2);
  assert(warrior.downed);
  assert(state.controls.some((c) => c.id === `downed-${warrior.id}`));
  await shot('downed-auto-pause');
  // Act while paused: the fallen resident comes before everything else in reach, and someone is sent to kneel.
  await park();
  assert.equal(await page.evaluate(() => loop.act()), 'raise', 'The prompt offers to raise the fallen');
  await press('Shift');
  state = await snapshot();
  const tending = await page.evaluate(() => loop.game.town.folk.filter((p) => p.task === 30 /* Activity.Tending */).length);
  assert.equal(tending, 1, `E sends one helper to tend (${state.status})`);
  assert(state.paused, 'Acting while paused keeps the game paused');
  // Space resumes; the helper kneels and gets the warrior up.
  await page.keyboard.press('Space');
  await frames(2);
  assert(!(await snapshot()).paused, 'Space resumes');
  for (let i = 0; i < 30 && (await snapshot()).party.find((p) => p.id === warrior.id).downed; ++i) await frames(10, 0.1);
  state = await snapshot();
  const revived = state.party.find((p) => p.id === warrior.id);
  assert(!revived.downed && revived.woundDays > 0, 'The warrior is back up, wounded');
  const id = (calling) => state.party.find((p) => p.calling === calling).id,
    [rangerId, mageId] = [3, 4].map(id);
  // The dungeon: Odin stands at its mouth with the band and Act sends them all against it.
  await page.evaluate(() => {
    const t = loop.game.town, site = t.world.sites[gate];
    for (const [i, p] of t.folk.slice(1).entries()) {
      p.position = t.grid.nearestWalkable({ x: site.origin.x + 1 + i * 0.1, y: site.origin.y + 2.5 });
      p.woundDays = 0;
      p.health = 1;
    }
    loop.stand({ x: site.origin.x + 1.5, y: site.origin.y + 3.2 });
    t.beasts = t.beasts.filter((m) => m.insideLair);
    // The walk starts at the last part of a siege.
    t.sieges[gate] = { health: 36, summonAt: -1, reviveAt: -1, guardian: -1, village: t.camp().id };
  });
  await frames(12);
  await park();
  await press('f');
  assert.equal((await snapshot()).band.length, 5, 'The healed warrior answers the rally again');
  assert.equal(await page.evaluate(() => loop.act()), 'siege', 'The prompt offers the dungeon');
  await shot('dungeon-prompt');
  await press('Shift');
  state = await snapshot();
  assert.equal(state.sieging.length, 6, 'E sends Odin and the band against the dungeon');
  await page.evaluate(() => {
    const t = loop.game.town;
    for (let i = 0; i < 400 && t.sieges[gate]?.health !== 0; ++i) t.advance(0.1);
    const siege = t.sieges[gate];
    if (!siege || siege.health !== 0) throw new Error('The dungeon did not fall');
    t.time = siege.summonAt;
    t.stir(0);
    loop.stand(t.grid.nearestWalkable({ x: t.creature(siege.guardian).position.x + 2, y: t.creature(siege.guardian).position.y + 2 }));
  });
  await frames(12);
  state = await snapshot();
  assert(state.controls.some(c => c.id === 'guardian-status'), 'The battle identifies the guardian outdoors');
  await shot('guardian-status');
  // 1 and 2 with the pointer on the guardian: the ranger and the mage fire both their skills.
  await page.evaluate(() => {
    const t = loop.game.town, boss = t.creature(t.sieges[gate].guardian);
    for (const p of [loop.member(3), loop.member(4)]) {
      p.abilityReadyAt = p.abilityReadyAt2 = 0;
      p.foe = boss.id;
    }
    loop.game.paused = true;
    loop.game.combatHud.autoPause = null;
  });
  await frames(2, 0.001);
  const pack = await page.evaluate(() => loop.screen(loop.game.town.creature(loop.game.town.sieges[gate].guardian).position));
  await page.mouse.move(pack.x, pack.y);
  await frames(2, 0.001);
  await press('1');
  await press('2');
  state = await snapshot();
  for (const id of [rangerId, mageId]) {
    const skills = state.skills.find(p => p.id === id);
    assert(skills.first > state.clock && skills.second > state.clock, `Both skills fired (${state.status})`);
  }
  await shot('skills-landed');
  await page.evaluate(() => {
    const t = loop.game.town, guardian = t.sieges[gate].guardian;
    for (const m of t.monsters()) if (m.brood === guardian && m.lair === gate) m.health = 0;
    t.stir(0);
    loop.game.paused = false;
  });
  await frames(1, 0.001);
  assert((await snapshot()).sealed);
  // A death: the bard falls and bleeds out.
  await page.evaluate(() => {
    const bard = loop.member(6);
    loop.game.town.strikeDown(bard, 'Killed by the guardian');
  });
  await frames(2);
  assert((await snapshot()).paused);
  await page.keyboard.press('Space');
  await page.evaluate(() => {
    const bard = loop.member(6);
    // Let the bleed-out run its course at once (the clock is past one full bleed-out by now).
    bard.downedAt = Math.max(0, loop.game.town.clock() - loop.game.town.bleedOutTotal(bard) - 0.5);
  });
  for (let i = 0; i < 10 && !(await snapshot()).fallen.length; ++i) await frames(2, 0.1);
  state = await snapshot();
  assert.equal(state.fallen.length, 1, 'The bard died');
  assert.equal(state.memorials, 1);
  assert(state.controls.some((c) => c.id === 'memorial'));
  await page.evaluate(() => (loop.game.paused = true));
  await shot('memorial');
  // The same moment at 1024x768, with a second resident down beside the memorial.
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.evaluate(() => {
    document.querySelector('canvas').style.cssText = 'display:block;width:1024px;height:768px';
    loop.game.town.strikeDown(loop.member(3), 'Killed by monsters');
  });
  await shot('memorial-downed-1024');
  await click('memorial-close');
  state = await snapshot();
  assert.equal(state.memorials, 0);
  assert(!state.controls.some((c) => c.id === 'memorial'));
  await shot('after-farewell');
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
  else console.log('combat loop browser validation passed');
}
