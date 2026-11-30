// The band's stand at a way into the play area, led as Odin with tree children through real keys, clicks and taps, on
// desktop and on the phone. It was the assault on the first dungeon; no hostile place stands any more (the user,
// 2026-11-30: "Remove the dungeons too."), so the band's call, post, focus, call out of a fight and withdrawal are
// walked against the horde that comes in from the land beyond.
// Run from the repository root: node tests/regression/band-assault.browser.mjs [desk|touch]
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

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
  const [person, geometry, gates, monsters, sprouts, act, band, area, skills, ranks, rankRules, raids] = await Promise.all([
    import('/packages/engine/src/person.ts'),
    import('/packages/engine/src/geometry.ts'),
    import('/packages/engine/src/gate-progression.ts'),
    import('/packages/engine/src/town-monsters.ts'),
    import('/packages/engine/src/sprouts.ts'),
    import('/packages/engine/src/odin-act.ts'),
    import('/packages/engine/src/odin-band.ts'),
    import('/packages/engine/src/play-area.ts'),
    import('/apps/web/src/native/odin-controls.ts'),
    import('/packages/engine/src/combat-events.ts'),
    import('/packages/engine/src/monster-ranks.ts'),
    import('/packages/engine/src/raid-progression.ts'),
  ]);
  const { Activity, Calling } = person,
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
    entry: null,
    mouth: null,
    pass: null,
    cover: null,
    /** Tree children at work inside the south way in, of the fighting kinds, born with their gear. */
    stage() {
      const t = town(),
        ways = area.playArea(t.world).entries,
        entry = ways[1] ?? ways[0],
        // The rim: the last ground of the play area before the way in.
        rim = t.grid.nearestWalkable(entry.gate),
        way = t.grid.path(odin().position, rim);
      if (!way.length) throw Error('No way to the way in');
      // The front, where the band is posted, a few steps inside the rim; cover and the pass farther in.
      const back = (tiles) => t.grid.nearestWalkable(along([...way].reverse(), tiles));
      Object.assign(w, { entry, mouth: back(2.5), pass: back(10), cover: back(6.5) });
      const o = odin();
      o.position = { ...w.pass };
      o.path = [];
      // Forty, of the fighting kinds.
      const kinds = ['warrior', 'warrior', 'archer', 'mage', 'breaker'],
        party = Array.from({ length: 40 }, (_, i) => kinds[i % kinds.length]);
      party.forEach((type, i) => {
        const at = t.grid.nearestWalkable({ x: w.pass.x + 2 + (i % 8) * 0.6, y: w.pass.y + 1.5 + Math.floor(i / 8) * 0.6 });
        sprouts.makeSprout(t, sprouts.TreeSpecies.GreenFir, at, type);
      });
      // The share a game begins with takes none of twelve: they all work until the player calls them.
      band.setShare(t, 0);
      // This walk stages its own groups: the stream is turned off, as the player's settings can.
      raids.setInvasionDials({ stream: false });
      t.beasts = t.beasts.filter((b) => !b.raider);
      ++t.changes;
      return { mouth: w.mouth, pass: w.pass, cover: w.cover, way: way.length, party: party.length };
    },
    /** Simulated seconds; the view is drawn every few steps so that held input and the camera keep up. */
    run(seconds, until) {
      const t = town();
      let left = Math.round(seconds * 10);
      // The game's own pause stops the walk as it stops the game: the player has to answer it.
      for (; left > 0 && !game().paused; --left) {
        window.holdOdin?.(t);
        t.advance(0.1);
        // Advance the live scene and its pause checks between observations. Submit the final frame to WebGL.
        if (left % 3 === 0) goldfantasy.app.render(game().viewWidth, game().viewHeight, (window.walkClock += 0.001));
        if (until && until(t)) break;
      }
      w.frames(3);
      return game().paused ? left / 10 : 0;
    },
    /**
     * The walk runs the world in steps of a tenth of a second and draws it at a thousandth: the view, which follows
     * Odin by the time of the frames, is set where a second of real frames would have brought it.
     */
    settleView() {
      const g = game(),
        at = project(odin().position.x, odin().position.y);
      g.camera.x = at.x;
      g.camera.y = at.y - 32;
      g.renderer.invalidatePresentation();
      goldfantasy.host.render((window.walkClock += 0.001));
    },
    runUntil(seconds, name) {
      const tests = {
        stopped: () => !odin().moving(),
        met: (t) => t.beasts.some((b) => b.health > 0 && b.raider && distance(b.position, odin().position) < 6),
        beaten: (t) => !t.beasts.some((b) => b.health > 0 && b.raider),
        answered: (t) => !t.band.called.length,
        posted: (t) => t.band.members.length > 0 && t.band.members.every(id => t.person(id)?.holding),
      };
      const left = w.run(seconds, tests[name]);
      return { done: tests[name](town()), left };
    },
    frames(n) {
      window.holdOdin?.(town());
      for (let i = 1; i < n; ++i)
        goldfantasy.app.render(game().viewWidth, game().viewHeight, (window.walkClock += 0.001));
      goldfantasy.host.render((window.walkClock += 0.001));
      w.settleView();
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
        world = (kind === 'monster' ? t.creature(id) : (t.person(id) ?? t.creature(id))).position,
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
    /** A group of the stream by the engine's own muster, set down at the way in so that the walk does not wait for it. */
    group(count) {
      const t = town(),
        open = t.home.open ?? t.grid,
        order = Array.from({ length: count }, (_, i) => (i % 8 === 7 ? ranks.MonsterRank.Brute : i % 4 ? ranks.MonsterRank.Swarmer : ranks.MonsterRank.Grunt)),
        sent = monsters.sendRanks(t, gates.beyond, order);
      sent.forEach((m, i) => {
        const angle = i * 2.39996;
        m.position = open.nearestWalkable({ x: w.entry.gate.x + Math.cos(angle) * (0.5 + (i % 6) * 0.4), y: w.entry.gate.y + Math.sin(angle) * (0.5 + (i % 6) * 0.4) });
        m.path = [];
      });
      return sent.length;
    },
    /**
     * A big one that stands by the band, farther from Odin than the stray, and does not strike: what Act is turned to.
     * It is set on exposed ground in view, where it can be seen and pointed at.
     */
    mark() {
      const g = game(),
        t = town(),
        o = odin().position,
        m = new person.Monster(t.nextMonster++, 0, { ...o });
      const spots = Array.from({ length: 12 }, (_, i) => ({ x: o.x + Math.cos((i * Math.PI) / 6) * 4.4, y: o.y + Math.sin((i * Math.PI) / 6) * 4.4 }))
        .map((at) => t.grid.nearestWalkable(at))
        .filter((at) => Math.abs(distance(at, o) - 4.4) < 0.4)
        .map((at) => ({ at, screen: w.screen(at) }))
        .filter(({ screen }) => screen.x > 40 && screen.x < g.viewWidth - 40 && screen.y > 90 && screen.y < g.viewHeight - 60
          && !g.context.controlAt(screen.x, screen.y - 12) && !g.renderer.pick({ x: screen.x, y: screen.y - 12 }))
        .sort((a, b) => Math.hypot(a.screen.x - g.viewWidth / 2, a.screen.y - g.viewHeight / 2) - Math.hypot(b.screen.x - g.viewWidth / 2, b.screen.y - g.viewHeight / 2));
      if (!spots.length) throw Error('The big one needs exposed ground in view');
      m.position = spots[0].at;
      m.home = { ...m.position };
      m.ready = t.clock() + 1000;
      t.beasts.push(rankRules.rankMonster(m, ranks.MonsterRank.Brute, false));
      m.health = m.vigor = 400;
      w.marked = m.id;
      return m.id;
    },
    /** A lone monster that wanders past the band, away from the mouth. */
    stray() {
      const t = town(),
        o = odin().position,
        k = 3.5 / distance(o, w.mouth),
        at = t.grid.nearestWalkable({ x: o.x - (w.mouth.x - o.x) * k, y: o.y - (w.mouth.y - o.y) * k }),
        m = new person.Monster(t.nextMonster++, 0, at);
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
        // The monster a unit was told to strike, or -1.
        focusOf = (p) => (p.ordered && p.task === Activity.Fighting && p.attackPerson < 0 ? p.taskSite : -1);
      return {
        time: Math.round(t.time * 10) / 10,
        odin: { at: { ...o.position }, health: Math.round(o.health * 100), down: o.downedAt >= 0, task: o.task, site: o.taskSite, focus: focusOf(o) },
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
          focus: focusOf(p),
          mood: [p.stressRecovery, p.recoveringHealth, p.recoveringRest, Math.round(p.stress * 100), p.autoMode, Math.round(p.rest * 100)].join('/'),
        })),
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
  await listenLocal(server);
  browser = await chromium.launch({
    headless: true,
    args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  for (const touch of [false, true]) {
    if (only && only !== '--log' && (only === 'touch') !== touch) continue;
    const viewport = touch ? { width: 390, height: 780 } : { width: 1200, height: 760 };
    const context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 });
    // This test pins the game's own rules: the experiments (`experiments.ts`) are off.
    await context.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ merge: false, randomBirth: false, mashing: false })));
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const cdp = await context.newCDPSession(page);
    const tag = touch ? 'touch' : 'desk';
    const log = (...a) => verbose && console.log(tag, ...a);
    try {
      // The guide's cards are off by default; this check looks at them.
      await page.addInitScript(() => localStorage.setItem('midgard.guide', JSON.stringify({ focus: true, cards: true })));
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
      // The player keeps a hand on Odin throughout: he never acts on his own here (that is `odin-act-band.test.ts`'s).
      await page.evaluate(() => {
        window.holdOdin = (t) => {
          if (!t?.behaviour || Object.getOwnPropertyDescriptor(t.behaviour, 'playedAt')?.get) return;
          Object.defineProperty(t.behaviour, 'playedAt', { get: () => t.time, set() {} });
        };
      });
      // Frames of the interface: these also move the game on, a sixth of a second each at most.
      const frames = (n, dt = 0.16) =>
        page.evaluate(
          ([n, dt]) => {
            const held = goldfantasy.app.gameSession?.game?.town;
            if (held) window.holdOdin?.(held);
            const {host, app} = goldfantasy;
            for (let i = 1; i < n; ++i) app.render(host.width, host.height, (window.walkClock += dt));
            host.render((window.walkClock += dt));
          },
          [n, dt],
        );
      const still = (n = 2) => page.evaluate((n) => walk.frames(n), n);
      const state = () => page.evaluate(() => walk.state());
      const paused = () => page.evaluate(() => goldfantasy.app.gameSession.game.paused);
      /** What a player does when the game stops itself: has the fallen one raised, else goes on. */
      const choosing = () => page.evaluate(async () => {
        const { pendingPerks } = await import('/packages/engine/src/odin-perks.ts');
        return pendingPerks(goldfantasy.app.gameSession.game.town) > 0;
      });
      /** A level gained stops the game with its cards; they are dealt and fade on the interface's wall clock. */
      const choose = async () => {
        for (let i = 0; i < 60 && !(await control('perk-cards/card-0/take')); i++) {
          await page.waitForTimeout(50);
          await still(1);
        }
        await press('perk-cards/card-0/take');
        for (let i = 0; i < 60 && (await paused()); i++) {
          await page.waitForTimeout(50);
          await still(1);
        }
      };
      const answer = async () => {
        // Several levels at once deal their cards one choice after another, and the cards are dealt over a few frames
        // before they can be taken. A level can come while another pause already holds the game: the cards close
        // back to that pause, which then still asks to go on. A building set taken puts its building in hand
        // (`openBuildOnSet`); this walk builds nothing, so it is put down, as a player would, and Act's prompt comes back.
        const inHand = () => page.evaluate(() => goldfantasy.app.gameSession.game.tool !== 0);
        for (let i = 0; i < 80; i++) {
          if (await control('perk-cards/card-0/take')) await choose();
          else if ((await control('perk-cards')) || (await choosing())) {
            await page.waitForTimeout(50);
            await still(1);
          } else if (await inHand()) {
            if (await control('placement-cancel')) await press('placement-cancel');
            else await still(1);
          } else if (await paused()) {
            if (await control('auto-pause-look')) await press('auto-pause-look');
            else if (touch && (await control('auto-pause-resume'))) await press('auto-pause-resume');
            else if (!touch) await key('Space');
            else await still(1);
          } else break;
        }
        assert.equal(await paused(), false, 'The game goes on');
      };
      const run = async (seconds, answering = true) => {
        for (let left = seconds; left > 0; ) {
          left = await page.evaluate((s) => walk.run(s), left);
          if (await paused()) {
            if (!answering) return;
            await answer();
          }
        }
      };
      const runUntil = async (seconds, name, answering = true) => {
        for (let left = seconds; ; ) {
          const r = await page.evaluate(([s, name]) => walk.runUntil(s, name), [left, name]);
          if (answering && await paused()) await answer();
          if (r.done || r.left <= 0 || !answering) return r.done;
          left = r.left;
        }
      };
      const control = (id) => page.evaluate((id) => walk.control(id), id);
      // The joystick's thumb, while it is held.
      let thumb = null;
      const finger = async (type, x, y) => {
        // Already lifted to tap a card.
        if (type === 'touchEnd' && !thumb) return;
        thumb = type === 'touchEnd' ? null : { x: Math.round(x), y: Math.round(y), id: 1 };
        return cdp.send('Input.dispatchTouchEvent', { type, touchPoints: thumb ? [thumb] : [] });
      };
      const tapAt = async (x, y) => {
        if (!touch) return page.mouse.click(x, y);
        // A level's cards can come in the middle of a joystick push: the thumb is lifted from the stick to tap, since a
        // synthetic tap beside a held touch point loses that point's own release.
        if (thumb) await finger('touchEnd');
        await page.touchscreen.tap(x, y);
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
        // Drawing the last frame can open the level choice after the allotted simulation time.
        if (await paused() && await choosing()) await answer();
        const file = `${tag}-${name}.png`;
        await page.screenshot({ path: resolve(out, file) });
        shots.push({ file, label, touch });
      };
      // F calls the band and G posts it, keys on either device: there are no Call and Post buttons.
      const rally = () => key('f');
      /** Called twice quickly, every tree child follows. */
      // The two calls go in before any frame is drawn, so they fall within the call window (`odinRules.callAll`, real
      // seconds) however slowly a loaded machine draws.
      const callAll = async () => {
        if (touch) {
          // On touch the share's slider at its far end: every tree child follows.
          const r = await control('odin/share');
          assert.ok(r, 'Enabled odin/share');
          await tapAt(r.x + r.w - 8, r.y + r.h / 2);
        } else {
          await page.keyboard.press('f');
          await page.keyboard.press('f');
        }
        await still(2);
      };
      const post = () => key('g');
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
          if (touch) {
            // On touch Odin walks only by the joystick: a thumb set down on bare ground, pushed the way he goes.
            const from = await page.evaluate(() => walk.screen(walk.state().odin.at)),
              d = Math.hypot(at.x - from.x, at.y - from.y) || 1;
            await finger('touchStart', at.x, at.y);
            await finger('touchMove', at.x + ((at.x - from.x) / d) * 60, at.y + ((at.y - from.y) / d) * 60);
            // Held past the second a walk away takes before the band leaves its ground and comes (`bandRules.leave`).
            await run(1.4);
            await finger('touchEnd');
            await run(0.2);
          } else {
            await tapAt(at.x, at.y);
            await runUntil(4, 'stopped');
          }
        }
        return false;
      };
      const standing = (s) => s.folk.filter((p) => p.alive && !p.down);

      await frames(4);
      // First-time cards are the guide's own study; here they would only shift the fight's clock by their count.
      await page.evaluate(async () => (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false));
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
      // The arc beside Odin, for the pictures: on touch by a long press on Odin; with a keyboard shown as Q shows it,
      // without spending the frames a key press waits, so the fight plays as it always has.
      if (touch) {
        const at = await page.evaluate(() => walk.screen(walk.state().odin.at));
        await finger('touchStart', at.x, at.y - 16);
        // The interface's clock is the wall clock here: the finger is held still for over half a second of it, while
        // the world barely moves on.
        for (let i = 0; i < 8; i++) {
          await page.waitForTimeout(100);
          await still(1);
        }
        await finger('touchEnd');
        await still(2);
        assert.ok(await page.evaluate(() => goldfantasy.app.gameSession.game.arcOpen), 'A long press on Odin shows his buttons');
      } else await page.evaluate(() => (goldfantasy.app.gameSession.game.arcOpen = true));

      // 1. Call them all at the pass.
      await shot('01-pass', 'At the pass: Odin, his tree children at their own work, the arc');
      await callAll();
      let s = await state();
      assert.equal(s.band.length, staged.party, 'Called twice, every tree child follows');
      assert.equal(s.posted, false);
      await run(2);
      await shot('02-rally', 'Called at the pass: all of them follow');

      // 2. March to the mouth and post there.
      await walkTo(staged.mouth, 5);
      await run(2);
      await dismiss();
      s = await state();
      log('at the front', s.toMouth, 'near', s.near, JSON.stringify(s.act));
      assert.ok(standing(s).every((p) => p.gap <= 9.5), 'The band has kept up with Odin: ' + JSON.stringify(standing(s).map((p) => p.gap)));
      await shot('03-march', 'The band has followed to the front, inside the way in');
      await post();
      s = await state();
      assert.equal(s.posted, true, 'Post holds the band');
      await run(5);
      s = await state();
      assert.ok(standing(s).every((p) => p.holding), 'Every fighter holds: ' + JSON.stringify(standing(s).filter((p) => !p.holding)));
      assert.ok(standing(s).every((p) => p.gap <= 5), 'The line stands round the standard: ' + standing(s).map((p) => p.gap));
      await shot('04-post', 'Posted at the front: the standard, rust rings, Post lit with the count');

      // 3. Focus a big one at the front, although a monster wanders nearer than it.
      await rally();
      const stray = await page.evaluate(() => walk.stray());
      await still(3);
      s = await state();
      assert.deepEqual([s.act?.kind, s.act?.id, s.ring?.kind], ['attack', stray, 'monster'], 'Untold, Act is for the monster that is near');
      await shot('05-prompt', 'A monster wanders past: untold, the prompt and the ring are on it');
      const marked = await page.evaluate(() => walk.mark());
      // A moment of the world, so that it is drawn and can be pointed at.
      await run(0.2);
      await still(3);
      s = await state();
      assert.deepEqual([s.act?.kind, s.act?.id], ['attack', stray], 'The nearer monster keeps the prompt');
      if (touch) {
        // Held and slid toward the big one, the Act button turns to it; let go, and it is done.
        const b = await control('odin/act'),
          from = { x: b.x + b.w / 2, y: b.y + b.h / 2 },
          way = await page.evaluate(() => {
            const o = walk.screen(walk.state().odin.at),
              m = walk.screen(goldfantasy.app.gameSession.game.town.creature(walk.marked).position),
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
        assert.deepEqual([s.act?.kind, s.act?.id, s.ring?.kind], ['attack', marked, 'monster'], 'Slid toward the big one, Act is turned to it');
        await shot('05b-slide', 'Act held and slid toward the big one: the mark above the thumb, the ring on it');
        await finger('touchEnd');
        await still(2);
      } else {
        const at = await page.evaluate((id) => walk.pickPoint('monster', id), marked);
        assert.ok(at, 'The big one can be pointed at');
        await page.mouse.move(at.x, at.y);
        await still(3);
        s = await state();
        assert.deepEqual([s.act?.kind, s.act?.id, s.ring?.kind], ['attack', marked, 'monster'], 'Pointed at, the big one takes the prompt and the ring');
        await shot('05b-point', 'The pointer on the big one: the prompt and the ring turn to it');
        await key('e');
        await page.mouse.move(900, 180);
      }
      s = await state();
      assert.ok(standing(s).every((p) => p.focus === marked) && s.odin.focus === marked, 'Odin and all who follow focus it: ' + s.odin.focus + ' ' + standing(s).map((p) => p.focus));
      log('after act', JSON.stringify(s.odin), s.folk.map((p) => p.focus).join(','));
      await run(4);
      await shot('06-focus', 'Act on the big one: Odin and the band strike it together');

      // 4. The horde walks in by the way in.
      const came = await page.evaluate(() => walk.group(64));
      const met = await runUntil(40, 'met');
      s = await state();
      log('group', came, 'met', met, s.time, 'standing', standing(s).length);
      assert.ok(met, 'The group came in by the way in to where the band stands');
      await dismiss();
      await shot('08-horde', 'The horde walks in by the way in');
      await run(4);
      await page.evaluate(() => walk.group(64));
      await run(3);
      await shot('09-melee', 'In the horde');
      s = await state();
      log('melee beasts', s.beasts, s.near, s.folk.map((p) => `${p.calling[0]}${p.health}${p.down ? 'D' : ''}`).join(' '), 'odin', s.odin.health);
      assert.ok(s.near > 0, 'The fight is on when the band is called out');


      // 5. Call them out through the gap, in the middle of the fight.
      await rally();
      await walkTo(staged.cover, 1.5);
      const t0 = (await state()).time;
      const answered = await runUntil(12, 'answered');
      s = await state();
      log('gathered in', Math.round((s.time - t0) * 10) / 10, JSON.stringify(s.folk.filter((p) => p.gap > 4.5)), 'near', s.near);
      assert.ok(standing(s).length > 0 && answered && standing(s).every((p) => p.gap <= walkLeash + 1), 'The call brought everyone out: ' + standing(s).map((p) => p.gap));
      await shot('10-rally-out', 'Called in the fight: everyone breaks off and comes out through the gap');

      // 6. Post behind cover; a tree child struck down there is gone at once: no fall, no pause, nothing to raise.
      await post();
      await runUntil(15, 'posted');
      s = await state();
      assert.ok(standing(s).every((p) => p.holding), 'The line holds: ' + JSON.stringify(standing(s).filter((p) => !p.holding).map((p) => p.activity)));
      const before = standing(s).length,
        victim = [...standing(s)].sort((a, b) => b.gap - a.gap)[0];
      await page.evaluate((id) => walk.fell(id), victim.id);
      await still(2);
      s = await state();
      assert.equal(await paused(), false, 'Nothing stops the game when a tree child is lost');
      assert.ok(!s.folk.some((p) => p.down), 'Nobody lies fallen');
      assert.equal(standing(s).filter((p) => p.id !== victim.id).length, before - 1, 'The rest stand');
      await shot('11-lost', 'Behind cover a tree child is lost: it is gone at once and the line holds');

      // 7. Withdraw.
      await rally();
      await walkTo(staged.pass, 1.5);
      await run(3);
      const beaten = await runUntil(90, 'beaten');
      log('beaten', beaten, (await state()).beasts);
      await run(2);
      s = await state();
      assert.deepEqual(s.fallen, [], 'Nobody is remembered: tree children leave no record');
      assert.ok(standing(s).every((p) => p.gap <= walkLeash + 2), 'Everyone left came home with Odin: ' + standing(s).map((p) => `${p.gap} ${p.activity}`));
      log('home', s.band.length, standing(s).map((p) => `${p.calling[0]}${p.gap}:${p.activity}`).join(' '));
      await shot('14-withdraw', 'Withdrawn to the pass with those still standing');
      assert.deepEqual(errors, []);
      console.log(`${tag} stand at the way in walked`);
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
