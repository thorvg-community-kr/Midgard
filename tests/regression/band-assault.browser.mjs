// The assault on the first dungeon, led as Odin through real keys, clicks and taps, on desktop and on the phone.
// Run from the repository root: node tests/regression/band-assault.browser.mjs [desk|touch]
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const out = resolve('artifacts/regression/band-assault');
const sheets = resolve('artifacts/refactor/controls');
await mkdir(out, { recursive: true });
await mkdir(sheets, { recursive: true });
const only = process.argv[2];
const verbose = process.argv.includes('--log');
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
const shots = [];
let browser;

// Everything the walk asks of the page: staging by script, reading the state, stepping time. Orders never come from here.
const install = async () => {
  const [person, geometry, gates, monsters, equipment, act, band, siege, skills, ranks, rankRules] = await Promise.all([
    import('/packages/engine/src/person.ts'),
    import('/packages/engine/src/geometry.ts'),
    import('/packages/engine/src/gate-progression.ts'),
    import('/packages/engine/src/town-monsters.ts'),
    import('/packages/engine/src/equipment.ts'),
    import('/packages/engine/src/odin-act.ts'),
    import('/packages/engine/src/odin-band.ts'),
    import('/packages/engine/src/dungeon-siege.ts'),
    import('/apps/web/src/native/odin-controls.ts'),
    import('/packages/engine/src/combat-events.ts'),
    import('/packages/engine/src/monster-ranks.ts'),
  ]);
  const { Activity, Calling, Role } = person,
    { distance, project } = geometry;
  const game = () => goldfantasy.app.gameSession.game,
    town = () => game().town,
    odin = () => town().folk[0];
  /** The point `tiles` along a route. */
  const along = (way, tiles) => {
    let left = tiles;
    for (let i = 1; i < way.length; ++i) {
      const leg = distance(way[i], way[i - 1]);
      if (leg >= left) {
        const k = left / (leg || 1);
        return { x: way[i - 1].x + (way[i].x - way[i - 1].x) * k, y: way[i - 1].y + (way[i].y - way[i - 1].y) * k };
      }
      left -= leg;
    }
    return { ...way[way.length - 1] };
  };
  const w = (window.walk = {
    gate: -1,
    mouth: null,
    pass: null,
    cover: null,
    /** A band of twelve at the pass before the first dungeon, of mixed callings, with the levels and gear it asks. */
    stage() {
      const t = town(),
        gate = gates.gateOrder(t)[0],
        site = t.world.dungeons()[gate],
        mouth = t.grid.nearestWalkable(monsters.monsterEntrance(site)),
        way = t.grid.path(odin().position, mouth);
      if (!way.length) throw Error('No way to the first dungeon');
      // The pass: on the way in, far enough that the mouth's own defenders do not stir.
      const back = (tiles) => t.grid.nearestWalkable(along([...way].reverse(), tiles));
      Object.assign(w, { gate, mouth, pass: back(17), cover: back(11) });
      site.discovered = true;
      t.reveal(mouth.x, mouth.y, 9);
      for (const at of way) t.reveal(at.x, at.y, 5);
      // This walk plays a game with residents: the mark the first people leave tells it from a tree-born game.
      if (!t.told.includes('odin-first-people')) t.told.push('odin-first-people');
      const o = odin();
      o.position = { ...w.pass };
      o.path = [];
      const shape = (c) =>
        c === Calling.Warrior ? 'sword' : c === Calling.Ranger ? 'bow' : c === Calling.Mage ? 'staff' : 'mace';
      const party = [
        Calling.Warrior, Calling.Warrior, Calling.Warrior, Calling.Warrior, Calling.Ranger, Calling.Ranger,
        Calling.Ranger, Calling.Mage, Calling.Mage, Calling.Cleric, Calling.Cleric, Calling.Bard,
      ];
      party.forEach((calling, i) => {
        const at = t.grid.nearestWalkable({ x: w.pass.x + 2 + (i % 4) * 0.9, y: w.pass.y + 1.5 + Math.floor(i / 4) * 0.9 });
        const p = t.makePerson(Role.Resident, calling, at);
        p.level = Number(new URLSearchParams(location.search).get('level') ?? 10);
        p.food = p.rest = p.hydration = 1;
        p.stress = 0;
        const gear = equipment.itemCatalog.filter((it) => it.tier === 2 && it.minimumLevel <= p.level),
          weapon = gear.find((it) => it.category === 'weapon' && it.visual === shape(calling)),
          shield = weapon?.hands === 1 && gear.find(equipment.isShield),
          armor = gear.find((it) => it.category === 'armor' && it.slots.includes('body'));
        for (const [slot, item] of [['weapon', weapon], ['offhand', shield], ['body', armor]]) {
          if (!item) continue;
          const index = p.inventory.findIndex((s) => !s);
          p.inventory[index] = { item: item.id, quantity: 1 };
          p.equipment[slot] = index + 1;
        }
        t.folk.push(p);
      });
      ++t.changes;
      return { gate, mouth, pass: w.pass, cover: w.cover, way: way.length };
    },
    /** Simulated seconds; the view is drawn every few steps so that held input and the camera keep up. */
    run(seconds, until) {
      const t = town();
      let left = Math.round(seconds * 10);
      // The game's own pause stops the walk as it stops the game: the player has to answer it.
      for (; left > 0 && !game().paused; --left) {
        t.advance(0.1);
        if (left % 3 === 0) goldfantasy.host.render((window.walkClock += 0.001));
        if (until && until(t)) break;
      }
      for (let i = 0; i < 3; ++i) goldfantasy.host.render((window.walkClock += 0.001));
      return game().paused ? left / 10 : 0;
    },
    runUntil(seconds, name) {
      const tests = {
        stopped: () => !odin().moving(),
        breached: (t) => t.sieges[w.gate]?.health === 0,
        horde: (t) => (t.sieges[w.gate]?.guardian ?? -1) >= 0,
        purified: (t) => !t.sieges[w.gate],
        fallen: (t) => t.downedResidents().length > 0,
        raised: (t) => !t.downedResidents().length,
        answered: (t) => !t.band.called.length,
      };
      const left = w.run(seconds, tests[name]);
      return { done: tests[name](town()), left };
    },
    frames(n) {
      for (let i = 0; i < n; ++i) goldfantasy.host.render((window.walkClock += 0.001));
    },
    screen(world) {
      const g = game();
      return g.camera.toScreen(project(world.x, world.y), g.viewWidth, g.viewHeight);
    },
    /** A bare spot of ground on the way to `goal`, a few tiles ahead, on screen and clear of the interface. */
    step(goal, ahead) {
      const g = game(),
        t = town(),
        way = t.grid.path(odin().position, goal);
      const at = along([odin().position, ...way], ahead);
      for (const [dx, dy] of [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4], [0.7, 0.7], [-0.7, -0.7]]) {
        const world = { x: at.x + dx, y: at.y + dy },
          s = w.screen(world);
        if (!t.grid.walkable(world) || s.x < 8 || s.y < 8 || s.x > g.viewWidth - 8 || s.y > g.viewHeight - 8) continue;
        if (g.context.controlAt(s.x, s.y)) continue;
        const hit = g.renderer.pick(s);
        if (hit && ['person', 'building', 'animal', 'monster', 'tree', 'rock', 'dungeon', 'road'].includes(hit.kind)) continue;
        return s;
      }
      return null;
    },
    /** A point on screen that picks this very thing. */
    pickPoint(kind, id) {
      const g = game(),
        t = town(),
        world = kind === 'dungeon' ? monsters.monsterEntrance(t.world.dungeons()[id]) : (t.person(id) ?? t.creature(id)).position,
        base = w.screen(world);
      for (let dy = 6; dy >= -110; dy -= 4)
        for (const dx of [0, -6, 6, -12, 12, -20, 20, -30, 30, -42, 42]) {
          const at = { x: base.x + dx, y: base.y + dy };
          if (at.x < 4 || at.y < 4 || at.x > g.viewWidth - 4 || at.y > g.viewHeight - 4 || g.context.controlAt(at.x, at.y)) continue;
          const hit = g.renderer.pick(at);
          if (hit?.kind === kind && hit.id === id) return at;
        }
      return null;
    },
    control(id) {
      const c = game().context.controls.find((c) => c.enabled && c.id === id);
      return c ? { x: c.bounds.x, y: c.bounds.y, w: c.bounds.w, h: c.bounds.h } : null;
    },
    fell(id) {
      town().strikeDown(town().person(id), 'Struck down');
    },
    /** The clerics have just spent their mending, so a fall is not undone at once. */
    spendMending() {
      const t = town();
      for (const p of t.folk) if (p.calling === Calling.Cleric) p.abilityReadyAt = p.abilityReadyAt2 = t.time + 90;
    },
    /** The swarm the later dungeons send: more of the horde's own swarmers at the mouth. */
    swell(count) {
      const t = town(),
        siege = t.sieges[w.gate],
        like = t.beasts.find((b) => b.health > 0 && b.brood === siege.guardian && b.rank === ranks.MonsterRank.Swarmer);
      for (let i = 0; i < count; ++i) {
        const angle = i * 2.39996,
          slot = { x: w.mouth.x + Math.cos(angle) * (0.7 + (i % 5) * 0.35), y: w.mouth.y + Math.sin(angle) * (0.7 + (i % 5) * 0.35) },
          m = new person.Monster(t.nextMonster++, w.gate, t.grid.walkable(slot) ? slot : { ...w.mouth });
        Object.assign(m, { brood: siege.guardian, home: { ...w.mouth }, bornAt: t.time, angry: true });
        Object.assign(m, { level: like.level, health: like.vigor || like.health, strength: like.strength });
        t.beasts.push(rankRules.rankMonster(m, ranks.MonsterRank.Swarmer, false));
      }
      return t.beasts.filter((b) => b.health > 0 && b.brood === siege.guardian).length;
    },
    /** A lone monster that wanders past the band, away from the mouth. */
    stray() {
      const t = town(),
        o = odin().position,
        k = 3.5 / distance(o, w.mouth),
        at = t.grid.nearestWalkable({ x: o.x - (w.mouth.x - o.x) * k, y: o.y - (w.mouth.y - o.y) * k }),
        m = new person.Monster(t.nextMonster++, w.gate, at);
      m.health = m.vigor = 60;
      m.ready = t.clock() + 1000;
      t.reveal(at.x, at.y, 4);
      t.beasts.push(m);
      return m.id;
    },
    weaken(id) {
      const p = town().person(id);
      p.health = Math.min(p.health, 0.02);
    },
    /** Stands one of the line a little way off from Odin, the way it already stands from him. */
    apart(id, tiles) {
      const p = town().person(id),
        o = odin(),
        gap = distance(p.position, o.position) || 1,
        at = { x: o.position.x + ((p.position.x - o.position.x) / gap) * tiles, y: o.position.y + ((p.position.y - o.position.y) / gap) * tiles };
      p.position = town().grid.nearestWalkable(at);
      p.path = [];
    },
    state() {
      const g = game(),
        t = town(),
        o = odin(),
        shown = skills.shownAct(g),
        ring = skills.actRecipient(g),
        status = siege.dungeonStatus(t, w.gate);
      return {
        time: Math.round(t.time * 10) / 10,
        odin: { at: { ...o.position }, health: Math.round(o.health * 100), down: o.downedAt >= 0, task: o.task, site: o.taskSite },
        toMouth: Math.round(distance(o.position, w.mouth) * 10) / 10,
        band: [...t.band.members],
        posted: t.band.posted,
        act: shown ? { kind: shown.kind, id: shown.id, word: shown.word } : null,
        ring,
        reach: (() => {
          const a = act.actInReach(t);
          return a ? { kind: a.kind, id: a.id } : null;
        })(),
        folk: t.folk.slice(1).map((p) => ({
          id: p.id,
          name: p.name,
          calling: Calling[p.calling],
          alive: p.health > -0.5 && p.activity !== Activity.Leaving,
          down: p.downedAt >= 0,
          health: Math.round(p.health * 100),
          activity: Activity[p.activity],
          task: Activity[p.task],
          site: p.taskSite,
          ordered: p.ordered,
          holding: p.holding,
          gap: Math.round(distance(p.position, o.position) * 10) / 10,
          focus: siege.targetedDungeon(p),
          mood: [p.stressRecovery, p.recoveringHealth, p.recoveringRest, Math.round(p.stress * 100), p.autoMode, Math.round(p.rest * 100)].join('/'),
        })),
        siege: { ...status },
        beasts: t.beasts.filter((b) => b.health > 0 && !b.insideLair).length,
        near: t.beasts.filter((b) => b.health > 0 && !b.insideLair && distance(b.position, o.position) < 10).length,
        fallen: t.fallen.map((f) => f.name + ': ' + f.cause),
        controls: g.context.controls.filter((c) => c.enabled).map((c) => c.id),
        view: { w: g.viewWidth, h: g.viewHeight, zoom: g.camera.zoom },
        odinScreen: w.screen(o.position),
      };
    },
    leash: band.bandRules.leash,
  });
};

try {
  await server.listen();
  browser = await chromium.launch({
    headless: true,
    args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  for (const touch of [false, true]) {
    if (only && only !== '--log' && (only === 'touch') !== touch) continue;
    const viewport = touch ? { width: 390, height: 780 } : { width: 1200, height: 760 };
    const context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const cdp = await context.newCDPSession(page);
    const tag = touch ? 'touch' : 'desk';
    const log = (...a) => verbose && console.log(tag, ...a);
    try {
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5&level=${process.env.LEVEL ?? 10}`, {
        waitUntil: 'domcontentloaded',
      });
      await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, {
        timeout: 100000,
      });
      await page.evaluate(() => {
        if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
        goldfantasy.host.stop();
        window.walkClock = Math.max(0, goldfantasy.app.lastFrame || 0);
      });
      // Frames of the interface: these also move the game on, a sixth of a second each at most.
      const frames = (n, dt = 0.16) =>
        page.evaluate(
          ([n, dt]) => {
            for (let i = 0; i < n; i++) goldfantasy.host.render((window.walkClock += dt));
          },
          [n, dt],
        );
      const still = (n = 2) => page.evaluate((n) => walk.frames(n), n);
      const state = () => page.evaluate(() => walk.state());
      const paused = () => page.evaluate(() => goldfantasy.app.gameSession.game.paused);
      /** What a player does when the game stops itself: has the fallen one raised, else goes on. */
      const answer = async () => {
        if (await control('auto-pause-look')) await press('auto-pause-look');
        else if (touch) await press('auto-pause-resume');
        else await key('Space');
        assert.equal(await paused(), false, 'The game goes on');
      };
      const run = async (seconds, answering = true) => {
        for (let left = seconds; left > 0; ) {
          left = await page.evaluate((s) => walk.run(s), left);
          if (left > 0 && !answering) return;
          if (left > 0) await answer();
        }
      };
      const runUntil = async (seconds, name, answering = true) => {
        for (let left = seconds; ; ) {
          const r = await page.evaluate(([s, name]) => walk.runUntil(s, name), [left, name]);
          if (r.done || r.left <= 0 || !answering) return r.done;
          await answer();
          left = r.left;
        }
      };
      const control = (id) => page.evaluate((id) => walk.control(id), id);
      const finger = (type, x, y) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: type === 'touchEnd' ? [] : [{ x: Math.round(x), y: Math.round(y), id: 1 }],
        });
      const tapAt = async (x, y) => {
        if (touch) await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
      };
      const press = async (id) => {
        const r = await control(id);
        assert.ok(r, `Enabled ${id}`);
        await tapAt(r.x + r.w / 2, r.y + r.h / 2);
        await still(2);
      };
      const key = async (k) => {
        await page.keyboard.press(k);
        await still(2);
      };
      const dismiss = async () => {
        for (let i = 0; i < 6 && (await control('guide-card/ok')); i++) await press('guide-card/ok');
      };
      const shot = async (name, label) => {
        await still(2);
        const file = `${tag}-${name}.png`;
        await page.screenshot({ path: resolve(out, file) });
        shots.push({ file, label, touch });
      };
      const rally = () => (touch ? press('odin/rally') : key('f'));
      const post = () => (touch ? press('odin/post') : key('g'));
      const act = () => (touch ? press('odin/act') : key('e'));
      /** Odin walks by clicks or taps on bare ground, a few tiles at a time, until he is within `within` of the goal. */
      const walkTo = async (goal, within = 1.2, limit = 40) => {
        for (let i = 0; i < limit; ++i) {
          const s = await state();
          if (Math.hypot(s.odin.at.x - goal.x, s.odin.at.y - goal.y) <= within) return true;
          const at = await page.evaluate(([goal, ahead]) => walk.step(goal, ahead), [goal, touch ? 3 : 5]);
          if (!at) {
            await run(0.5);
            continue;
          }
          await tapAt(at.x, at.y);
          await runUntil(4, 'stopped');
        }
        return false;
      };
      const standing = (s) => s.folk.filter((p) => p.alive && !p.down);

      await frames(4);
      const start = await page.evaluate(() => {
        const c = goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game');
        return c.bounds;
      });
      await tapAt(start.x + start.w / 2, start.y + start.h / 2);
      await frames(8);
      await page.keyboard.press('Escape');
      await frames(28);
      await page.evaluate(install);
      const staged = await page.evaluate(() => walk.stage());
      const walkLeash = await page.evaluate(() => walk.leash);
      log('staged', JSON.stringify(staged));
      await frames(3);
      await dismiss();
      if (!touch) await page.mouse.move(900, 180);

      // 1. Rally at the pass.
      await shot('01-pass', 'At the pass: Odin, twelve fighters at their own work, the dock');
      await rally();
      let s = await state();
      assert.equal(s.band.length, 12, 'Every fighter in earshot answers the rally');
      assert.equal(s.posted, false);
      await run(2);
      await shot('02-rally', 'Rally at the pass: twelve follow, a ring under each');

      // 2. March to the mouth and post there.
      await walkTo(staged.mouth, 5);
      await run(2);
      await dismiss();
      s = await state();
      log('at mouth', s.toMouth, 'near', s.near, JSON.stringify(s.act), JSON.stringify(s.siege));
      assert.ok(standing(s).every((p) => p.gap <= 9.5), 'The band has kept up with Odin: ' + JSON.stringify(standing(s).map((p) => p.gap)));
      await shot('03-march', 'The band has followed to the mouth');
      await post();
      s = await state();
      assert.equal(s.posted, true, 'Post holds the band');
      await run(5);
      s = await state();
      assert.ok(standing(s).every((p) => p.holding), 'Every fighter holds: ' + JSON.stringify(standing(s).filter((p) => !p.holding)));
      assert.ok(standing(s).every((p) => p.gap <= 5), 'The line stands round the standard: ' + standing(s).map((p) => p.gap));
      await shot('04-post', 'Posted at the mouth: the standard, rust rings, Post lit with the count');

      // 3. Focus the mouth, although a monster wanders nearer than it.
      await rally();
      const stray = await page.evaluate(() => walk.stray());
      await still(3);
      s = await state();
      assert.deepEqual([s.act?.kind, s.act?.id, s.ring?.kind], ['attack', stray, 'monster'], 'Untold, Act is for the monster that is near');
      await shot('05-prompt', 'A monster wanders past: untold, the prompt and the ring are on it');
      if (touch) {
        // Held and slid toward the mouth, the Act button turns to it; let go, and it is done.
        const b = await control('odin/act'),
          from = { x: b.x + b.w / 2, y: b.y + b.h / 2 },
          way = await page.evaluate(() => {
            const o = walk.screen(walk.state().odin.at),
              m = walk.screen(walk.mouth),
              d = Math.hypot(m.x - o.x, m.y - o.y);
            return { x: (m.x - o.x) / d, y: (m.y - o.y) / d };
          });
        await finger('touchStart', from.x, from.y);
        await still(2);
        for (const far of [30, 60, 80]) {
          await finger('touchMove', from.x + way.x * far, from.y + way.y * far);
          await still(2);
        }
        s = await state();
        assert.deepEqual([s.act?.kind, s.ring?.kind], ['siege', 'dungeon'], 'Slid toward the mouth, Act is turned to it');
        await shot('05b-slide', 'Act held and slid toward the mouth: the mark above the thumb, the ring on the mouth');
        await finger('touchEnd');
        await still(2);
      } else {
        const at = await page.evaluate((gate) => walk.pickPoint('dungeon', gate), staged.gate);
        assert.ok(at, 'The mouth can be pointed at');
        await page.mouse.move(at.x, at.y);
        await still(3);
        s = await state();
        assert.deepEqual([s.act?.kind, s.ring?.kind], ['siege', 'dungeon'], 'Pointed at, the mouth takes the prompt and the ring');
        await shot('05b-point', 'The pointer on the mouth: the prompt and the ring turn to it');
        await key('e');
        await page.mouse.move(900, 180);
      }
      s = await state();
      assert.ok(s.folk.every((p) => p.focus === staged.gate) && s.odin.site === -staged.gate - 2, 'Odin and all twelve focus the mouth');
      log('after act', JSON.stringify(s.odin), s.folk.map((p) => p.focus).join(','));
      await run(4);
      await shot('06-focus', 'Act on the mouth: Odin and the band strike it together');

      // 4. The collapse and the horde.
      const breached = await runUntil(180, 'breached');
      s = await state();
      log('breached', breached, s.time, JSON.stringify(s.siege), 'down', s.folk.filter((p) => p.down).length);
      await shot('07-collapse', 'The mouth collapses');
      await runUntil(10, 'horde');
      const horde = await page.evaluate(() => walk.swell(80));
      await run(1.5);
      s = await state();
      log('horde', horde, JSON.stringify(s.siege), 'beasts', s.beasts);
      await dismiss();
      await shot('08-horde', 'The guardian and its horde');
      await run(6);
      await shot('09-melee', 'In the horde');
      s = await state();
      log('melee beasts', s.beasts, s.near, s.folk.map((p) => `${p.calling[0]}${p.health}${p.down ? 'D' : ''}`).join(' '), 'odin', s.odin.health);


      // 5. Rally out through the gap, in the middle of the fight.
      await rally();
      await walkTo(staged.cover, 1.5);
      const t0 = (await state()).time;
      const answered = await runUntil(12, 'answered');
      s = await state();
      log('gathered in', Math.round((s.time - t0) * 10) / 10, JSON.stringify(s.folk.filter((p) => p.gap > 4.5)), 'near', s.near);
      assert.ok(standing(s).length === 12 && answered && standing(s).every((p) => p.gap <= walkLeash + 1), 'The rally brought everyone out: ' + standing(s).map((p) => p.gap));
      log('out', s.folk.map((p) => `${p.calling[0]}${p.gap}${p.down ? 'D' : ''}:${p.activity}`).join(' '), 'near', s.near);
      await shot('10-rally-out', 'Rally in the fight: everyone breaks off and comes out through the gap');

      // 6. Post behind cover.
      await post();
      s = await state();
      log('posted', s.posted, s.folk.filter((p) => p.holding).length);
      // The one farthest from Odin: beside him he would kneel himself, and this step is about the band's raiser.
      const victim = [...standing(s)].sort((a, b) => b.gap - a.gap)[0];
      // Beside Odin he would kneel himself: this step is about the band's raiser, so the one who falls stands apart.
      await page.evaluate((id) => (walk.apart(id, 3.4), walk.spendMending(), walk.weaken(id)), victim.id);
      let fell = await runUntil(25, 'fallen', false);
      if (!fell) {
        log('nobody fell by a blow: staged');
        await page.evaluate((id) => (walk.apart(id, 3.4), walk.fell(id)), victim.id);
        await still(2);
      }
      s = await state();
      log('fallen', s.folk.filter((p) => p.down).map((p) => p.name + p.gap).join(), JSON.stringify(s.act), JSON.stringify(s.ring), 'near', s.near);
      const lying = s.folk.find((p) => p.down);
      assert.ok(lying, 'A fighter has fallen');
      assert.deepEqual([s.act?.kind, s.act?.id, s.ring?.kind, s.ring?.id], ['raise', lying.id, 'person', lying.id], 'The prompt and the ring are on the fallen one');
      await shot('11-fallen', 'Behind cover a fighter falls: the prompt says Raise and the fallen one is ringed');

      // 7. One follower raises the fallen; the rest guard. The game has stopped itself to say who fell.
      assert.equal(await paused(), true, 'The game stops when someone falls');
      assert.ok(await control('auto-pause-look'), 'The alert offers to raise them');
      if (touch) await press('auto-pause-look');
      else {
        await key('Space');
        await act();
      }
      assert.equal(await paused(), false);
      await run(0.5);
      s = await state();
      const kneeling = s.folk.filter((p) => p.task === 'Tending');
      assert.equal(kneeling.length, 1, 'One fighter goes to the fallen one');
      assert.equal(s.odin.task, 0, 'Odin stays where he is');
      const line = standing(s).filter((p) => p.task !== 'Tending');
      assert.ok(line.length === 10 && line.every((p) => p.gap <= 5.5), 'The rest keep to the line: ' + line.map((p) => p.gap));
      log('raising', s.folk.filter((p) => p.task === 'Tending').map((p) => p.name).join(), 'odin task', s.odin.task, 'holding', s.folk.filter((p) => p.holding).length);
      await run(2);
      await shot('12-raise', 'Act: the nearest fighter kneels by the fallen one while the line holds');
      const raised = await runUntil(30, 'raised');
      await run(1);
      s = await state();
      assert.ok(raised && s.folk.find((p) => p.id === lying.id).alive && !s.folk.find((p) => p.id === lying.id).down, 'The fallen one stands again');
      assert.equal(s.band.length, 12, 'They are still of the band');
      assert.ok(s.folk.every((p) => p.holding), 'The whole line holds again: ' + s.folk.filter((p) => !p.holding).map((p) => p.name + ' ' + p.activity));
      log('raised', raised, s.folk.filter((p) => p.down).length, 'band', s.band.length, 'holding', s.folk.filter((p) => p.holding).length, s.fallen);
      await shot('13-raised', 'The fallen one stands again and is back in the line');

      // 8. Withdraw.
      await rally();
      await walkTo(staged.pass, 1.5);
      await run(3);
      // The guardian follows to the pass until its dungeon rises again or it is killed there. Whoever falls
      // meanwhile is raised: the alert's Raise is pressed as it comes.
      await runUntil(120, 'purified');
      await runUntil(40, 'raised');
      log('ended', JSON.stringify((await state()).siege));
      await run(2);
      s = await state();
      assert.deepEqual(s.fallen, [], 'Nobody died');
      assert.equal(s.band.length, 12);
      assert.ok(s.folk.every((p) => p.alive && !p.down && p.gap <= walkLeash + 2), 'Everyone came home with Odin: ' + s.folk.map((p) => `${p.gap} ${p.activity}`));
      log('sleeper', JSON.stringify(s.folk.filter((p) => p.activity === 'Sleeping')));
      log('home', s.band.length, s.folk.map((p) => `${p.calling[0]}${p.gap}:${p.activity}`).join(' '), s.fallen);
      await shot('14-withdraw', 'Withdrawn to the pass: nobody was left behind');
      assert.deepEqual(errors, []);
      console.log(`${tag} assault walked`);
    } finally {
      await context.close();
    }
  }
  const cells = [];
  for (const s of shots) {
    const data = (await readFile(resolve(out, s.file))).toString('base64');
    cells.push(`<figure class="${s.touch ? 't' : 'd'}"><img src="data:image/png;base64,${data}"><figcaption>${s.file}<br>${s.label}</figcaption></figure>`);
  }
  const sheet = await browser.newPage({ viewport: { width: 2440, height: 800 } });
  await sheet.setContent(`<style>body{margin:10px;background:#222;color:#eee;font:15px sans-serif;display:flex;flex-wrap:wrap;gap:10px}
figure{margin:0}figure.d img{width:800px;display:block}figure.t img{width:300px;display:block}figcaption{padding:4px 0;max-width:800px}figure.t figcaption{max-width:300px;font-size:12px}</style>${cells.join('')}`);
  const name = only && only !== '--log' ? `assault-sheet-${only}.jpg` : 'assault-sheet.jpg';
  await sheet.screenshot({ path: resolve(sheets, name), type: 'jpeg', quality: 84, fullPage: true });
} finally {
  await browser?.close();
  await server.close();
}
