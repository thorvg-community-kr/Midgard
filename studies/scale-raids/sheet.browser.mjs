// The contact sheet of the raids that never stop: a pack by day, the dusk warning, the night wave at the seat,
// the seat damaged and a place pouring out its horde, with stand-ins for the tree children; and the frame time of
// the renderer with 250 monsters on screen.
// Run from the repository root: node studies/scale-raids/sheet.browser.mjs
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const out = resolve('artifacts/refactor/sprout-raids');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
const shots = [];
let browser;

const install = async () => {
  const [person, geometry, gates, monsters, models, catalog, siege, raids, ranks] = await Promise.all([
    import('/packages/engine/src/person.ts'),
    import('/packages/engine/src/geometry.ts'),
    import('/packages/engine/src/gate-progression.ts'),
    import('/packages/engine/src/town-monsters.ts'),
    import('/packages/engine/src/town-models.ts'),
    import('/packages/engine/src/building-catalog.ts'),
    import('/packages/engine/src/dungeon-siege.ts'),
    import('/packages/engine/src/raid-progression.ts'),
    import('/packages/engine/src/combat-events.ts'),
  ]);
  const { Calling, Race, Role } = person,
    { distance } = geometry,
    { Structure } = catalog;
  const game = () => goldfantasy.app.gameSession.game,
    town = () => game().town,
    odin = () => town().folk[0];
  const sprout = (p) => p.race === Race.TreeBorn;
  const spiral = (centre, i, count, radius) => {
    const r = radius * Math.sqrt((i + 1) / count);
    return town().grid.nearestWalkable({ x: centre.x + Math.cos(i * 2.39996) * r, y: centre.y + Math.sin(i * 2.39996) * r });
  };
  const s = (window.siege = {
    camp: null,
    gate: -1,
    /** A finished camp on the shore; stand-ins strike and withstand a third of a resident. */
    found() {
      const t = town(),
        at = t.grid.nearestWalkable({ x: t.world.camp().x + 3, y: t.world.camp().y }),
        camp = new models.Building(t.nextId++, Structure.Camp, at, 0, 0);
      camp.village = 0;
      t.placed.push(camp);
      t.foundSettlement(camp.id);
      Object.assign(t.stock(camp.id), new catalog.Resources(400, 200, 200, 200, 0, 200, 50, 50));
      const blow = t.blowStrength.bind(t),
        power = t.power.bind(t);
      t.blowStrength = (p) => blow(p) * (sprout(p) ? 1 / 3 : 1);
      t.power = (p) => power(p) * (sprout(p) ? 1 / 3 : 1);
      ++t.changes;
      s.camp = camp;
      s.gate = gates.gateOrder(t)[0];
      t.world.dungeons()[s.gate].discovered = true;
      t.told.push('packs', 'gate', 'thought', 'monster', 'raid', 'wave');
      return { camp: at, gate: s.gate, besieged: raids.besieged(t) };
    },
    units(count, centre, radius) {
      const t = town(),
        kinds = [Calling.Warrior, Calling.Warrior, Calling.Ranger, Calling.Settler];
      for (let i = 0; i < count; ++i) {
        const p = t.makePerson(Role.Resident, kinds[i % kinds.length], spiral(centre, i, count, radius), Race.TreeBorn);
        p.autoMode = false;
        p.health = 1 / 3;
        p.village = 0;
        t.folk.push(p);
      }
      ++t.changes;
    },
    tower(index) {
      const t = town(),
        a = 0.8 + index * (Math.PI / 2),
        at = t.grid.nearestWalkable({ x: s.camp.center.x + Math.cos(a) * 4.5, y: s.camp.center.y + Math.sin(a) * 4.5 }),
        tower = new models.Building(t.nextId++, Structure.Watchtower, at, 0, 0);
      tower.village = 0;
      t.placed.push(tower);
      ++t.changes;
    },
    keep() {
      const t = town();
      for (const p of t.folk) {
        if (!sprout(p)) continue;
        p.food = p.rest = p.hydration = 1;
        p.stress = 0;
        p.level = 1;
        p.experience = 0;
        if (p.health > 1 / 3) p.health = 1 / 3;
      }
      // A tree child that is struck down is gone.
      t.folk = t.folk.filter((p) => !sprout(p) || (p.health > 0 && p.downedAt < 0));
      odin().health = 1;
      game().paused = false;
    },
    run(seconds, until) {
      const t = town();
      for (let left = Math.round(seconds * 10); left > 0; --left) {
        s.keep();
        t.advance(0.1);
        if (left % 3 === 0) goldfantasy.host.render((window.walkClock += 0.001));
        if (until && until(t)) break;
      }
      s.frames(3);
    },
    frames(n) {
      for (let i = 0; i < n; ++i) goldfantasy.host.render((window.walkClock += 0.001));
    },
    /** Odin is the view: he stands where the picture is taken. */
    look(at, zoom) {
      const o = odin();
      o.position = town().grid.nearestWalkable(at);
      o.path = [];
      const g = game();
      s.usual ??= g.camera.zoom;
      g.camera.zoom = s.usual * zoom;
      for (let i = 0; i < 40; ++i) goldfantasy.host.render((window.walkClock += 0.05));
    },
    raiders: () => town().beasts.filter((m) => m.raider && m.health > 0),
    nearest(list, at) {
      return list.reduce((best, m) => (!best || distance(m.position, at) < distance(best.position, at) ? m : best), null);
    },
    hour(h, day) {
      const t = town();
      if (day !== undefined) t.days = day;
      t.editHour(h);
    },
    pack() {
      return town().sendPack(s.gate);
    },
    packNear(within, atLeast = 1) {
      return s.raiders().filter((m) => distance(m.position, s.camp.center) < within).length >= atLeast;
    },
    midPack() {
      const lead = s.nearest(s.raiders(), s.camp.center);
      return { x: lead.position.x * 0.75 + s.camp.center.x * 0.25, y: lead.position.y * 0.75 + s.camp.center.y * 0.25 };
    },
    warned: () => town().raidWarnedDay === town().days,
    waveOut: () => town().raidedDay === town().days,
    mouth() {
      const t = town();
      return t.grid.nearestWalkable(monsters.monsterEntrance(t.world.dungeons()[s.gate]));
    },
    assault() {
      const t = town();
      return t.orderAttackDungeon(t.folk.filter(sprout).map((p) => p.id), s.gate);
    },
    status: () => ({ ...siege.dungeonStatus(town(), s.gate), challenge: siege.dungeonChallenge(town(), s.gate) }),
    count() {
      const t = town();
      return {
        units: t.folk.filter(sprout).length,
        raiders: s.raiders().length,
        monsters: t.beasts.filter((m) => m.health > 0 && !m.insideLair).length,
        brutes: t.beasts.filter((m) => m.health > 0 && m.rank === ranks.MonsterRank.Brute).length,
        seat: Math.round(s.camp.health * 100),
        day: t.days,
        hour: Math.round(t.dayFraction() * 240) / 10,
        speed: game().speedLimit(),
      };
    },
    clear() {
      const t = town();
      t.beasts = t.beasts.filter((m) => !m.raider && m.lair !== s.gate);
      t.folk = t.folk.filter((p) => !sprout(p));
      ++t.changes;
    },
    /** Milliseconds a drawn frame takes, the game standing still. */
    frameTime(n, paused) {
      game().paused = paused;
      const gl = document.querySelector('canvas').getContext('webgl2') ?? document.querySelector('canvas').getContext('webgl');
      s.frames(10);
      const from = performance.now();
      for (let i = 0; i < n; ++i) goldfantasy.host.render((window.walkClock += 0.016));
      gl?.finish();
      game().paused = false;
      return (performance.now() - from) / n;
    },
    /** Raiders already at the walls of the seat, with nobody to stop them. */
    atWalls(count) {
      const t = town();
      t.folk = t.folk.filter((p) => !sprout(p));
      for (let i = 0; i < count; ++i) {
        const a = (i / count) * Math.PI * 2,
          m = new person.Monster(t.nextMonster++, s.gate, t.grid.nearestWalkable({ x: s.camp.center.x + Math.cos(a) * 1.7, y: s.camp.center.y + Math.sin(a) * 1.7 }));
        m.raider = true;
        m.home = { ...m.position };
        m.prey = s.camp.id;
        m.health = 400;
        m.strength = 0.06;
        rankRulesMonster(m, i % 7 === 0 ? ranks.MonsterRank.Brute : ranks.MonsterRank.Swarmer);
        t.beasts.push(m);
      }
      ++t.changes;
    },
    /** `count` raiders round the seat, to count the cost of drawing them. */
    crowd(count) {
      const t = town();
      for (let i = 0; i < count; ++i) {
        const m = new person.Monster(t.nextMonster++, s.gate, spiral(s.camp.center, i, count, 9));
        m.raider = true;
        m.home = { ...m.position };
        m.prey = s.camp.id;
        m.health = 3;
        m.strength = 0.1;
        m.ready = t.time + 1e6;
        rankRulesMonster(m, i % 12 === 0 ? ranks.MonsterRank.Brute : ranks.MonsterRank.Swarmer);
        t.beasts.push(m);
      }
      ++t.changes;
    },
  });
  const { rankMonster: rankRulesMonster } = await import('/packages/engine/src/monster-ranks.ts');
};

try {
  await server.listen();
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: 1200, height: 760 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('page error', e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate(() => {
    if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
    goldfantasy.host.stop();
    window.walkClock = Math.max(0, goldfantasy.app.lastFrame || 0);
  });
  const frames = (n, dt = 0.16) =>
    page.evaluate(([n, dt]) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.walkClock += dt)); }, [n, dt]);
  const control = (id) => page.evaluate((id) => {
    const c = goldfantasy.app.gameSession.game.context.controls.find((c) => c.enabled && c.id === id);
    return c ? { x: c.bounds.x, y: c.bounds.y, w: c.bounds.w, h: c.bounds.h } : null;
  }, id);
  const dismiss = async () => {
    for (let i = 0; i < 8; i++) {
      const r = (await control('guide-card/ok')) ?? (await control('auto-pause-resume'));
      if (!r) return;
      await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
      await page.evaluate(() => siege.frames(2));
    }
  };
  const shot = async (name, label) => {
    await dismiss();
    await page.mouse.move(1100, 120);
    await page.evaluate(() => siege.frames(3));
    const file = `${name}.png`;
    await page.screenshot({ path: resolve(out, file) });
    const count = await page.evaluate(() => siege.count());
    console.log(name, JSON.stringify(count));
    shots.push({ file, label: `${label} (${count.units} units, ${count.monsters} monsters, seat ${count.seat}%)` });
  };
  await frames(4);
  const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
  await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
  await frames(8);
  await page.keyboard.press('Escape');
  await frames(28);
  await page.evaluate(install);
  console.log('zoom', await page.evaluate(() => goldfantasy.app.gameSession.game.camera.zoom));
  console.log('founded', JSON.stringify(await page.evaluate(() => siege.found())));
  await dismiss();

  // 1. A pack by day, crossing the meadow toward the camp.
  await page.evaluate(() => {
    siege.units(12, siege.camp.center, 3.5);
    siege.hour(9, 7);
    siege.pack();
    siege.run(60, () => siege.packNear(17));
    siege.look(siege.midPack(), 1.2);
  });
  await shot('1-pack', 'A pack crosses the meadow by day, unannounced');

  // 2. The warning at dusk.
  await page.evaluate(() => {
    siege.clear();
    siege.units(10, siege.camp.center, 3);
    siege.tower(0);
    siege.tower(1);
    siege.hour(13, 16);
    siege.look(siege.camp.center, 1.3);
    siege.run(260, () => siege.warned());
    siege.run(1.5);
  });
  await shot('2-dusk', 'Dusk: the night wave is warned in plain words');

  // 3. The night wave at the seat, towers shooting.
  await page.evaluate(() => {
    siege.run(200, () => siege.waveOut());
    siege.run(200, () => siege.packNear(8, 6));
    siege.run(1);
    siege.look(siege.camp.center, 1.6);
  });
  await shot('3-wave', 'The night wave at the seat: towers and the camp shoot');

  // 4. The seat damaged.
  await page.evaluate(() => {
    siege.camp.health = 0.3;
    ++goldfantasy.app.gameSession.game.town.changes;
    siege.hour(10);
    siege.atWalls(14);
    siege.run(5);
    siege.look(siege.camp.center, 2.2);
  });
  await shot('4-seat', 'The seat damaged, raiders at its walls');

  // 5. A place pours out its horde at sixty stand-ins.
  await page.evaluate(() => {
    siege.clear();
    siege.camp.health = 1;
    siege.hour(10, 11);
    const mouth = siege.mouth();
    siege.units(60, { x: mouth.x, y: mouth.y + 3 }, 3.5);
    siege.look({ x: mouth.x, y: mouth.y + 2 }, 1.4);
    siege.assault();
    siege.run(240, () => siege.status().health <= siege.status().maxHealth * 0.24);
    siege.run(3);
    siege.look({ x: mouth.x, y: mouth.y + 2 }, 1.4);
  });
  console.log('siege', JSON.stringify(await page.evaluate(() => siege.status())));
  await shot('5-horde', 'A place pours out its waves at sixty stand-ins');
  await page.evaluate(() => {
    siege.run(240, () => siege.status().phase === 'defending');
    siege.run(4);
    const mouth = siege.mouth();
    siege.look({ x: mouth.x, y: mouth.y + 2 }, 1.4);
  });
  console.log('siege', JSON.stringify(await page.evaluate(() => siege.status())));
  await shot('6-guardian', 'The collapse: the guardian and its horde');

  // The renderer with 250 monsters on screen.
  const cost = await page.evaluate(() => {
    siege.clear();
    siege.hour(12, 12);
    siege.look(siege.camp.center, 1);
    const empty = siege.frameTime(120, true);
    siege.crowd(250);
    siege.frames(3);
    const monsters = siege.frameTime(120, true);
    siege.units(100, siege.camp.center, 4);
    siege.frames(3);
    const crowded = siege.frameTime(120, true), live = siege.frameTime(60, false);
    return { empty, monsters, crowded, live };
  });
  console.log('frame ms', JSON.stringify(cost));
  await shot('7-crowd', `A frame drawn: ${cost.empty.toFixed(1)} ms empty, ${cost.monsters.toFixed(1)} ms with 250 monsters, ${cost.crowded.toFixed(1)} ms with 100 stand-in residents too`);

  const sheet = await browser.newPage({ viewport: { width: 2440, height: 800 } });
  await sheet.setContent(`<style>body{margin:10px;background:#222;color:#eee;font:15px sans-serif;display:flex;flex-wrap:wrap;gap:10px}
    figure{margin:0;width:800px}img{width:800px;display:block}figcaption{padding:4px 2px}</style>
    ${(await Promise.all(shots.map(async (s) => `<figure><img src="data:image/png;base64,${(await readFile(resolve(out, s.file))).toString('base64')}"><figcaption>${s.label}</figcaption></figure>`))).join('')}`);
  await sheet.waitForLoadState('networkidle');
  await sheet.screenshot({ path: resolve(out, 'sheet.jpg'), type: 'jpeg', quality: 86, fullPage: true });
  console.log('sheet', resolve(out, 'sheet.jpg'));
} finally {
  await browser?.close();
  await server.close();
}
