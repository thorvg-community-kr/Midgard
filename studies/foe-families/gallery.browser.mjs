// The campaign's families drawn by the real renderer, for the gallery (`artifacts/refactor/exp-steps/gallery.html`).
//   node studies/foe-families/gallery.browser.mjs [scene...] [--out dir]
// Scenes: lineup (each new body at close and usual zoom on grass and on snow), strips (walking and striking),
// bosses (each beside Odin and a tree child), studio (flat-lit comparisons and poses), side (the three families side by side, and as a horde's pictures at the
// widest zoom), weather (each step's sky), surtr (his slam and his line of fire), won (the win and its sheet).
// Select surtr-motion, rime-surtr-motion, or giant-motion for 24 fps animation captures.
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2), outAt = args.indexOf('--out'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/exp-steps/shots'),
  only = args.filter((a, i) => !a.startsWith('--') && (outAt < 0 || i !== outAt + 1));
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const want = (name) => !only.length || only.includes(name);
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const port = server.httpServer.address().port;
  const open = async (viewport = { width: 1440, height: 900 }) => {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1 }), page = await context.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ steps: true })));
    await page.goto(`http://127.0.0.1:${port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy, undefined, { timeout: 100000 });
    await page.evaluate(() => { goldfantasy.host.stop(); window.shotClock = 0; });
    const frames = (n) => page.evaluate((n) => { const { host, app } = goldfantasy; for (let i = 0; i < n; i++) { const t = (window.shotClock += 1 / 30); if (i >= n - 2) host.render(t); else app.render(host.width, host.height, t); } }, n);
    await frames(4);
    for (let i = 0; i < 60; i++) {
      const r = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game')?.bounds);
      if (r) { await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); break; }
      await frames(10);
    }
    for (let i = 0; i < 120 && !(await page.evaluate(() => goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None')); i++) { await page.keyboard.press('Escape'); await frames(10); }
    await frames(30);
    await page.mouse.move(2, 450);
    // The world as the scene sets it: a day reached, nothing of the stream, the guide's cards off.
    await page.evaluate(async () => {
      const g = goldfantasy.app.gameSession.game, t = g.town;
      const dials = await import('/packages/engine/src/raid-progression.ts');
      dials.setInvasionDials({ stream: false });
      t.beasts = [];
      window.mod = {
        person: await import('/packages/engine/src/person.ts'),
        ranks: await import('/packages/engine/src/combat-events.ts'),
        sprouts: await import('/packages/engine/src/sprouts.ts'),
        steps: await import('/packages/engine/src/campaign-steps.ts'),
        boss: await import('/packages/engine/src/boss-raids.ts'),
        geo: await import('/packages/engine/src/geometry.ts'),
        climate: await import('/packages/engine/src/climate.ts'),
        odin: (await import('/packages/engine/src/odin-identity.ts')).odinOf(t),
        gate: await import('/packages/engine/src/gate-progression.ts'),
        num: await import('/packages/engine/src/numeric.ts'),
      };
      window.day = (n) => { t.told = t.told.filter((e) => !/^round:/.test(e)); t.told.push('round:' + n); };
      window.chapterDay = (family) => family * mod.steps.stepRules.daysPerStep + 1;
      // Tiles across (dx, to the right on screen) and down (dy) from a spot.
      window.at = (base, dx, dy) => t.grid.nearestWalkable({ x: base.x + dx / 2 + dy, y: base.y - dx / 2 + dy });
      window.foe = (rank, base, dx, dy, id) => {
        const m = new mod.person.Monster(id ?? t.nextMonster++, 0, at(base, dx, dy));
        if (id !== undefined) t.nextMonster = Math.max(t.nextMonster, id + 1);
        m.raider = true; m.rank = mod.ranks.MonsterRank[rank]; m.ready = t.time + 1e6; m.health = m.vigor = 500; m.bornAt = -1; m.prey = -1;
        t.beasts.push(m);
        return m;
      };
      window.child = (base, dx, dy, kind = 'worker') => { const p = mod.sprouts.makeSprout(t, 0, at(base, dx, dy), kind); p.path = []; p.ordered = true; return p; };
      window.hold = () => { g.paused = true; };
      window.live = (seconds, every = 1 / 30) => {
        const { host, app } = goldfantasy, until = t.time + seconds;
        g.paused = false;
        while (t.time < until - 1e-6) { const was = t.time; if (!window.mortal) mod.odin.health = Math.max(mod.odin.health, 0.9); t.advance(every); app.render(host.width, host.height, (window.shotClock += every)); if (t.time === was) break; }
        host.render((window.shotClock += every));
        g.paused = true;
      };
      // Screen point of a world point under the camera as it stands.
      window.screenOf = (p) => { const q = mod.geo.project(p.x, p.y), c = g.camera; return { x: (q.x - c.x) * c.zoom + goldfantasy.host.width / 2, y: (q.y - c.y) * c.zoom + goldfantasy.host.height / 2 }; };
      window.armsId = (family, body, arms, rank = 0) => {
        const first = (window.idBase = (window.idBase ?? 50000) + 997);
        for (let id = first; id < first + 10000; id++) {
          const look = mod.steps.lookOf(family, id, rank);
          if (look.body === body && (arms < 0 || look.arms === arms)) return id;
        }
        throw new Error(`No raider for family ${family}, body ${body}, arms ${arms} and rank ${rank}`);
      };
      window.home = { ...mod.odin.position };
      window.view = (x, y, zoom, n = 14) => {
        const p = mod.geo.project(x, y);
        for (let i = 0; i < n; ++i) { g.camera.zoom = zoom; g.zoomGoal = zoom; g.camera.x = p.x; g.camera.y = p.y; goldfantasy.host.render((window.shotClock += 0.05)); }
        // Where that point stands on the screen now, whatever the camera did with it.
        const c = g.camera;
        return { x: (p.x - c.x) * c.zoom + goldfantasy.host.width / 2, y: (p.y - c.y) * c.zoom + goldfantasy.host.height / 2 };
      };
      window.clipAt = (x, y, zoom, w, h, up = 0.6) => { const c = view(x, y, zoom); const left = Math.max(0, Math.min(goldfantasy.host.width - w, Math.round(c.x - w / 2))); return { x: left, y: Math.max(0, Math.round(c.y - h * up)), width: w, height: h }; };
      window.snow = (on) => { t.weather().settle(on ? 1 : 0); t.weather().pose(on ? mod.climate.Weather.Snow : mod.climate.Weather.Clear, on ? 0.5 : 0, 0.2); };
    });
    return { page, context, frames, errors };
  };
  const shot = (page, name, clip) => page.screenshot({ path: resolve(out, name + '.png'), clip }).then(() => console.log(name));

  const giantMotion = only.includes('giant-motion');
  if (want('studio') || giantMotion) {
    const { page, context, errors } = await open({ width: 1400, height: 1000 });
    await page.evaluate(async () => {
      const { SceneNode, ShapeNode } = await import('/packages/native-renderer/src/paint.ts');
      const { WebCanvasAdapter } = await import('/packages/native-renderer/src/webcanvas-adapter.ts');
      const { monsterKind } = await import('/packages/native-renderer/src/monster-figures.ts');
      const { monsterScale } = await import('/packages/native-renderer/src/monster-rank-look.ts');
      const { DungeonKind } = await import('/packages/engine/src/world-types.ts');
      const { bossLevel } = mod.boss, t = goldfantasy.app.gameSession.game.town;
      const { tvg } = goldfantasy.host;
      window.monsterStudio = ({ specimens, columns, step, height, zoom, background, action }) => {
        document.getElementById('monster-studio')?.remove();
        const width = step * columns, tall = height * Math.ceil(specimens.length / columns);
        const panel = document.createElement('div'), canvas = document.createElement('canvas');
        panel.id = 'monster-studio';
        panel.style.cssText = `position:fixed;z-index:99999;left:0;top:0;width:${width}px;height:${tall}px;background:${background};pointer-events:none`;
        panel.append(canvas);
        document.body.append(panel);
        const canvasView = new tvg.Canvas(canvas, { width, height: tall, enableDevicePixelRatio: false });
        const adapter = new WebCanvasAdapter(tvg), root = new SceneNode(), figures = [];
        specimens.forEach(([label, family, rank, body, arms, phase, slot], index) => {
          window.day(chapterDay(family));
          const kindRank = mod.ranks.MonsterRank[rank];
          const id = slot === undefined ? armsId(family, body, arms, kindRank) : 1000 + slot;
          const giant = slot === 1;
          const lair = giant ? DungeonKind.GiantHall : DungeonKind.Cave;
          const hall = t.world.dungeons().findIndex(site => site.kind === DungeonKind.GiantHall);
          const beast = new mod.person.Monster(id, giant ? hall : mod.gate.beyond, home);
          beast.raider = true;
          beast.rank = kindRank;
          if (slot !== undefined) beast.level = bossLevel + slot;
          const look = mod.steps.foeLook(t, beast), kind = monsterKind(lair, kindRank, look);
          const [sx, sy] = monsterScale(t, beast);
          const { skin, attack, animate } = kind.dress(id, kindRank);
          const clip = phase === 'walk' ? kind.walk : phase === 'idle' || phase === undefined ? kind.idle : attack;
          const contact = attack.markers.contact ?? attack.frames * .6;
          const frame = phase === 'walk' ? kind.walk.frames * .38 : phase === 'raise' ? attack.markers.raised ?? contact * .70
            : phase === 'contact' ? contact : phase === 'recover' ? contact + 6 : 0;
          skin.pose(kind.bank.pose(clip, frame));
          const x = (index % columns + .5) * step - (slot === 5 ? (action ? 62 : 124) : action ? 14 : 0);
          const y = (Math.floor(index / columns) + 1) * height - 29;
          const [rx, ry] = kind.shadow;
          root.add(new ShapeNode().appendCircle(x, y + 1, rx * sx * zoom, ry * sy * zoom).fill(24, 30, 26, 52));
          skin.node.transform([sx * zoom, 0, x, 0, sy * zoom, y, 0, 0, 1]);
          root.add(skin.node);
          figures.push({ kind, skin, attack, animate });
          const caption = document.createElement('div');
          caption.style.cssText = `position:absolute;left:${index % columns * step}px;top:${y + 9}px;width:${step}px;text-align:center;color:#26312c;font:13px system-ui`;
          caption.textContent = label;
          panel.append(caption);
        });
        const render = () => {
          canvasView.update().render();
          canvas.getContext('webgl2').finish();
        };
        canvasView.add(adapter.sync(root));
        render();
        window.drawMonsterStudio = (action, frame, count) => {
          for (const { kind, skin, attack, animate } of figures) {
            const clip = action === 'attack' ? attack : action === 'walk' ? kind.walk : kind.idle;
            const impact = Math.round(count * 0.64), contact = clip.markers.contact ?? clip.frames * 0.65;
            const drawing = action !== 'attack' ? frame / count * clip.frames
              : frame <= impact ? frame / impact * contact
                : contact + (frame - impact) / (count - impact) * (clip.frames - contact);
            skin.pose(kind.bank.pose(clip, drawing));
            animate?.(frame);
          }
          adapter.sync(root);
          render();
        };
      };
    });
    const raiders = [
      ['Frost unarmed', 1, 'Brute', 3, 0], ['Frost club', 1, 'Brute', 3, 5], ['Frost bow', 1, 'Spitter', 3, 4],
      ['Fire unarmed', 2, 'Brute', 3, 0], ['Fire club', 2, 'Grunt', 2, 5], ['Fire bow', 2, 'Spitter', 2, 4],
    ];
    const stage = async (name, specimens, columns, step, height, zoom, background, action = false) => {
      await page.evaluate(data => monsterStudio(data), { specimens, columns, step, height, zoom, background, action });
      await page.locator('#monster-studio').screenshot({ path: resolve(out, `studio-${name}.png`) });
      console.log('studio', name);
    };
    const bossNames = ['Fragment of Ymir', 'Rime Giant', 'Frost Giant Lord', 'Skeleton King', 'Fire Giant Captain', 'Surtr'];
    const bossAt = (slot, label = bossNames[slot], phase = 'idle') =>
      [label, Math.floor(slot / 2), 'Guardian', 0, -1, phase, slot];
    if (want('studio')) {
      await stage('frost', [
        ['Wolf', 1, 'Grunt', 1, -1],
        ['Sword', 1, 'Grunt', 2, 1], ['Axe', 1, 'Grunt', 2, 2], ['Spear and shield', 1, 'Grunt', 2, 3],
        ['Skeleton bow', 1, 'Spitter', 2, 4], ...raiders.slice(0, 3),
      ], 4, 260, 232, 4.5, '#c5d1d2');
      await stage('fire', [['Wolf', 2, 'Grunt', 1, -1], ...raiders.slice(3)], 4, 260, 232, 4.5, '#a7ad90');
      await stage('bosses', bossNames.map((_, slot) => bossAt(slot)), 3, 440, 420, 1.55, '#a7ad90');
      const poses = [['Stand', 'idle'], ['Walk', 'walk'], ['Raise', 'raise'], ['Contact', 'contact'], ['Recover', 'recover']];
      for (const [name, family, rank, body, arms] of raiders) {
        const background = family === 1 ? '#c5d1d2' : '#a7ad90';
        await stage(name.toLowerCase().replace(' ', '-'), poses.map(([label, phase]) => [label, family, rank, body, arms, phase]),
          5, 264, 232, 3.6, background, true);
      }
      await stage('frost-lord', poses.map(([label, phase]) => bossAt(2, label, phase)), 5, 264, 243, 1.38, '#c5d1d2', true);
      await stage('skeleton-king', poses.map(([label, phase]) => bossAt(3, label, phase)), 5, 264, 243, 1.38, '#c5d1d2', true);
      await stage('fire-captain', poses.map(([label, phase]) => bossAt(4, label, phase)), 5, 264, 310, 1.38, '#a7ad90', true);
      await stage('surtr', poses.map(([label, phase]) => bossAt(5, label, phase)), 5, 264, 270, .82, '#a7ad90', true);
    }
    if (giantMotion) {
      const clips = [['idle', 24], ['walk', 24], ['attack', 42]];
      const galleries = [
        ['raiders', raiders, 3.7, 280],
        ['bosses', bossNames.map((_, slot) => bossAt(slot)), 1.48, 408],
      ];
      for (const [name, specimens, zoom, height] of galleries) {
        await page.evaluate(data => monsterStudio(data), {
          specimens, columns: 3, step: 380, height, zoom, background: '#bec2a8', action: true,
        });
        const panel = page.locator('#monster-studio');
        for (const [action, count] of clips) {
          const folder = resolve(out, name, action);
          await mkdir(folder, { recursive: true });
          for (let frame = 0; frame < count; ++frame) {
            await page.evaluate(([action, frame, count]) => drawMonsterStudio(action, frame, count), [action, frame, count]);
            await panel.screenshot({ path: resolve(folder, `${String(frame).padStart(3, '0')}.png`) });
          }
          console.log(`${name} ${action} · ${count} frames at 24 fps`);
        }
      }
    }
    if (errors.length) throw new Error(errors.join('\n'));
    await context.close();
  }

  const rimeBody = only.includes('rime-surtr-motion');
  if (rimeBody || only.includes('surtr-motion')) {
    const { page, context, errors } = await open({ width: 800, height: 520 });
    const fps = 24, count = 88, folder = resolve(out, 'frames');
    await mkdir(folder, { recursive: true });
    await page.evaluate(async ({ fps, rimeBody }) => {
      const { SceneNode, ShapeNode } = await import('/packages/native-renderer/src/paint.ts');
      const { WebCanvasAdapter } = await import('/packages/native-renderer/src/webcanvas-adapter.ts');
      const { monsterKind } = await import('/packages/native-renderer/src/monster-figures.ts');
      const { bossDrawing } = await import('/packages/native-renderer/src/boss-poses.ts');
      const { patternRules } = await import('/packages/engine/src/boss-patterns.ts');
      const { DungeonKind } = await import('/packages/engine/src/world-types.ts');
      const { Family, FoeArms, FoeBody } = mod.steps, { Guardian } = mod.ranks.MonsterRank;
      const kind = rimeBody ? (await import('/studies/foe-families/rime-surtr.ts')).rimeSurtrKind()
        : monsterKind(DungeonKind.Cave, Guardian, { family: Family.Fire, body: FoeBody.Surtr, arms: FoeArms.None });
      const { skin, attack, animate } = kind.dress(0, Guardian), { tvg } = goldfantasy.host;
      const { skeleton } = skin, wrist = skeleton.bone(rimeBody ? 'hand.l' : 'weapon-grip');
      const canvas = document.createElement('canvas'), label = document.createElement('output'), panel = document.createElement('div');
      panel.id = 'surtr-motion';
      panel.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#bec2a8';
      label.style.cssText = 'position:absolute;left:28px;bottom:24px;color:#2a2d26;font:600 18px system-ui';
      panel.append(canvas, label);
      document.body.append(panel);
      const canvasView = new tvg.Canvas(canvas, { width: 800, height: 520, enableDevicePixelRatio: false });
      const adapter = new WebCanvasAdapter(tvg), root = new SceneNode(), x = 375, y = 446, zoom = rimeBody ? 4.75 : 3.8;
      root.add(new ShapeNode().appendCircle(x, y + 3, 67, 12).fill(24, 30, 26, 52));
      skin.node.transform([zoom, 0, x, 0, zoom, y, 0, 0, 1]);
      root.add(skin.node);
      canvasView.add(adapter.sync(root));
      const start = 1.25, contact = start + patternRules.sweep.windup;
      const swing = { swing: true, start, contact, heading: { x: 1, y: 0 } };
      window.drawSurtr = (time) => {
        let clip = kind.idle, frame = time * 24, phase = 'Stand';
        if (time >= 0.5 && time < start) {
          clip = kind.walk;
          frame = (time - 0.5) * 32;
          phase = 'Walk';
        } else if (time >= start && time < contact + 0.48) {
          clip = attack;
          const sample = time >= contact && time - 1 / fps < contact ? contact : time;
          frame = bossDrawing(attack, swing, sample);
          phase = time < contact ? 'Raise' : time < contact + 0.12 ? 'Contact' : 'Recover';
        }
        const pose = kind.bank.pose(clip, frame);
        skin.pose(pose);
        animate?.(Math.round(time * fps));
        adapter.sync(root);
        canvasView.update().render();
        canvas.getContext('webgl2').finish();
        label.textContent = phase;
        const [a, b, tx, c, d, ty] = pose[wrist], wx = skeleton.restX[wrist], wy = skeleton.restY[wrist];
        return [Math.round(x + zoom * (a * wx + b * wy + tx)), Math.round(y + zoom * (c * wx + d * wy + ty))];
      };
    }, { fps, rimeBody });
    const gripCenters = [];
    for (let i = 0; i < count; ++i) {
      gripCenters.push(await page.evaluate((time) => drawSurtr(time), i / fps));
      await page.locator('#surtr-motion').screenshot({ path: resolve(folder, `${String(i).padStart(3, '0')}.png`) });
    }
    await writeFile(resolve(out, 'grip-centers.json'), JSON.stringify(gripCenters));
    if (errors.length) throw new Error(errors.join('\n'));
    await context.close();
    console.log(`${rimeBody ? 'rime-surtr-motion' : 'surtr-motion'} · ${count} frames at ${fps} fps`);
  }

  if (want('lineup')) {
    const { page, context, errors } = await open();
    for (const [family, fam] of [['frost', 1], ['fire', 2]])
      for (const ground of ['grass', 'snow']) {
        await page.evaluate(({ fam, ground }) => {
          const t = goldfantasy.app.gameSession.game.town, base = home;
          t.beasts = []; t.folk = t.folk.filter((p) => p === mod.odin);
          window.day(chapterDay(fam));
          // Odin and a tree child for scale, then the wolf and the upright raiders.
          mod.odin.position = at(base, -4.2, 0); mod.odin.path = [];
          child(mod.odin.position, 0.75, 0);
          const row = { x: mod.odin.position.x, y: mod.odin.position.y };
          // Spawning these looks uses the same deterministic choice as battle.
          const upright = fam === mod.steps.Family.Frost
            ? [['Grunt', 2, 1], ['Grunt', 2, 2], ['Grunt', 2, 3], ['Spitter', 2, 4], ['Brute', 3, 0], ['Brute', 3, 5], ['Spitter', 3, 4]]
            : [['Grunt', 2, 5], ['Spitter', 2, 4], ['Brute', 3, 0]];
          [['Grunt', 1, 0], ...upright].forEach(([rank, body, arms], i) => {
            const id = armsId(fam, body, arms, mod.ranks.MonsterRank[rank]);
            foe(rank, row, 1.55 + i * 0.6, 0, id);
          });
          t.editHour(12);
          snow(ground === 'snow');
          hold();
          window.mid = at(row, 2.75, 0);
        }, { fam, ground });
        await shot(page, `lineup-${family}-${ground}-usual`, await page.evaluate(() => clipAt(mid.x, mid.y, 4.2, 860, 220)));
        await shot(page, `lineup-${family}-${ground}-close`, await page.evaluate(() => clipAt(mid.x, mid.y, 5, 1440, 380)));
      }
    if (errors.length) console.log(errors.slice(0, 5));
    await context.close();
  }

  // Walking and striking, frame by frame: each a row of crops that follows its creature (`strips/`).
  if (want('strips')) {
    const { page, context, errors } = await open();
    await mkdir(resolve(out, 'strips'), { recursive: true });
    for (const [family, fam] of [['frost', 1], ['fire', 2]]) {
      const cast = [['wolf', 'Grunt', 1, 0], ...(fam === 1
        ? [['soldier', 'Grunt', 2, 1], ['axe', 'Grunt', 2, 2], ['spear', 'Grunt', 2, 3], ['archer', 'Spitter', 2, 4],
          ['giant-club', 'Brute', 3, 5], ['giant-bow', 'Spitter', 3, 4]]
        : [['giant-club', 'Grunt', 2, 5], ['giant-bow', 'Spitter', 2, 4]]), ['giant', 'Brute', 3, 0]];
      for (const [name, rank, body, arms] of cast)
        for (const act of ['walk', 'strike']) {
          await page.evaluate(({ rank, body, arms, act, fam }) => {
            const t = goldfantasy.app.gameSession.game.town;
            t.beasts = []; t.folk = t.folk.filter((p) => p === mod.odin);
            window.day(chapterDay(fam));
            mod.odin.position = at(home, -3, 0); mod.odin.path = [];
            const prey = child(home, act === 'walk' ? 4 : 0.6, 0, 'warrior');
            prey.health = 1e4;
            const id = armsId(fam, body, arms, mod.ranks.MonsterRank[rank]);
            const m = foe(rank, home, act === 'walk' ? -0.6 : rank === 'Spitter' ? -1.8 : -0.25, act === 'walk' ? 0.3 : 0, id);
            m.ready = t.time + (act === 'walk' ? 1e6 : 0.2);
            if (act === 'walk') m.path = [at(home, 4, 0)];
            window.subject = m;
            live(0.1);
          }, { rank, body, arms, act, fam });
          for (let f = 0; f < 8; ++f) {
            const clip = await page.evaluate(() => {
              const c = view(subject.position.x, subject.position.y, 6.5, 2), s = screenOf(subject.position);
              return { x: Math.max(0, Math.round(s.x - 90)), y: Math.max(0, Math.round(s.y - 150)), width: 180, height: 180 };
            });
            await page.screenshot({ path: resolve(out, `strips/${family}-${name}-${act}-${f}.png`), clip });
            await page.evaluate((act) => { if (act === 'walk' && !subject.path.length) subject.path = [at(home, 8, 0)]; live(act === 'walk' ? 0.12 : 0.16); }, act);
          }
          console.log(`strip ${family} ${name} ${act}`);
        }
    }
    if (errors.length) console.log(errors.slice(0, 5));
    await context.close();
  }

  // Each boss beside Odin and a tree child, at the usual zoom (`bosses-`).
  if (want('bosses')) {
    const { page, context, errors } = await open();
    for (const [slot, name] of [[0, 'fragment'], [1, 'rime-giant'], [2, 'frost-lord'], [3, 'skeleton-king'], [4, 'fire-captain'], [5, 'surtr']]) {
      await page.evaluate((slot) => {
        const t = goldfantasy.app.gameSession.game.town;
        t.beasts = []; t.folk = t.folk.filter((p) => p === mod.odin);
        const { firstBossDay, secondBossDay } = mod.steps.stepRules;
        window.day(chapterDay(Math.floor(slot / 2)) - 1 + (slot % 2 ? secondBossDay : firstBossDay));
        mod.odin.position = at(home, -1.4, 0); mod.odin.path = [];
        child(home, -0.7, 0.2);
        mod.boss.sendBoss(t, mod.gate.beyond, slot);
        const b = t.beasts.find(mod.boss.isBoss);
        b.position = at(home, 1.6, 0); b.path = []; b.bornAt = -1; b.ready = t.time + 1e6;
        window.mid = at(home, 0.2, 0);
        live(0.05);
        t.editHour(12);
        snow(false);
      }, slot);
      await shot(page, `boss-${name}`, await page.evaluate(() => clipAt(mid.x, mid.y, 2.6, 760, 560, 0.85)));
    }
    if (errors.length) console.log(errors.slice(0, 5));
    await context.close();
  }

  // The three families side by side at the usual zoom, and as a horde's pictures at the widest zoom (`side-`).
  if (want('side')) {
    const { page, context, errors } = await open();
    for (const [name, many, zoom] of [['usual', 6, 4.2], ['horde', 70, 2.5]]) {
      await page.evaluate(({ many, zoom }) => {
        const t = goldfantasy.app.gameSession.game.town;
        t.beasts = []; t.folk = t.folk.filter((p) => p === mod.odin);
        mod.odin.position = at(home, -5, 0); mod.odin.path = [];
        const ranks = ['Grunt', 'Swarmer', 'Grunt', 'Spitter', 'Swarmer', 'Brute'];
        for (const band of [0, 1, 2]) {
          window.day(chapterDay(band));
          for (let i = 0; i < many; ++i) {
            const across = many > 10 ? (i % 10) * 0.5 : i * 0.75, down = many > 10 ? Math.floor(i / 10) * 0.55 : 0;
            foe(ranks[i % ranks.length], home, -2 + across + band * (many > 10 ? 5.5 : 5), down - (many > 10 ? 1.8 : 0));
          }
          // Built now, each in its day's family.
          live(0.05);
        }
        window.mid = at(home, many > 10 ? 8 : 5.5, 0);
      }, { many, zoom });
      await shot(page, `side-${name}`, await page.evaluate((zoom) => clipAt(mid.x, mid.y, zoom, 1440, zoom < 3 ? 600 : 300, 0.6), zoom));
    }
    if (errors.length) console.log(errors.slice(0, 5));
    await context.close();
  }

  // Each step's weather at the usual zoom (`weather-`): a storm of the first, the snow of the frost, Muspell's ash.
  if (want('weather')) {
    const { page, context, errors } = await open();
    for (const [family, name] of [[0, 'thought-storm'], [1, 'frost-snow'], [2, 'fire-ash']]) {
      await page.evaluate((family) => {
        const t = goldfantasy.app.gameSession.game.town;
        t.beasts = [];
        window.day(chapterDay(family));
        // A storm spell of the first step: the time of the first spell drawn as a storm.
        if (family === 0) { let k = Math.ceil(t.time / 40); while (mod.num.hash01(t.world.seed(), k, 0, 0x3ea7) < 0.84) ++k; t.time = k * 40 + 2; }
        const g = goldfantasy.app.gameSession.game;
        g.paused = false;
        for (let i = 0; i < 600; ++i) t.advance(0.1);
        window.mid = at(home, 0, 0);
        live(3);
        const r = goldfantasy.app.gameSession.game.renderer, st = r?.state ?? r?.s;
        return { step: mod.steps.shownStep(t), weather: t.climate().weather, snow: t.climate().snow, overcast: st?.overcast?.color, keys: r ? Object.keys(r).slice(0, 12) : null };
      }, family).then((v) => console.log(JSON.stringify(v)));
      await shot(page, `weather-${name}`, await page.evaluate(() => clipAt(mid.x, mid.y, 4.2, 1440, 900, 0.5)));
    }
    if (errors.length) console.log(errors.slice(0, 5));
    await context.close();
  }

  // Surtr's line of fire and his slam, then his fall and the sheet of the won run (`surtr-`, `won-`).
  if (want('surtr')) {
    const { page, context, errors } = await open();
    await page.evaluate(() => {
      const t = goldfantasy.app.gameSession.game.town;
      t.beasts = []; t.folk = t.folk.filter((p) => p === mod.odin);
      window.day(mod.steps.stepRules.lastDay);
      mod.odin.position = at(home, -1.5, 0); mod.odin.path = [];
      for (let i = 0; i < 5; ++i) child(home, -2.4 + (i % 3) * 0.5, -0.6 + Math.floor(i / 3) * 1.1, 'warrior').health = 1e3;
      mod.odin.health = 1;
      mod.boss.sendBoss(t, mod.gate.beyond, 5);
      const b = t.beasts.find(mod.boss.isBoss);
      b.position = at(home, 2.5, 0); b.path = []; b.bornAt = -1;
      window.surtr = b; window.mid = at(home, 0.5, 0);
      window.odinStays = () => { mod.odin.path = []; };
    });
    const moments = [[5.6, 'line-marked'], [1.0, 'line-lands'], [0.2, 'after-line'], [1.6, 'slam-winding'], [1.4, 'slam-lands']];
    for (const [seconds, name] of moments) {
      await page.evaluate((seconds) => { const until = goldfantasy.app.gameSession.game.town.time + seconds; while (goldfantasy.app.gameSession.game.town.time < until - 1e-6) { odinStays(); live(0.1); } }, seconds);
      await shot(page, `surtr-${name}`, await page.evaluate(() => clipAt(mid.x, mid.y, 3.6, 1100, 720, 0.6)));
    }
    console.log(await page.evaluate(async () => {
      surtr.health = 0; live(4.5);
      for (let i = 0; i < 90; ++i) goldfantasy.host.render((window.shotClock += 1 / 30));
      const g = goldfantasy.app.gameSession.game, seals = await import('/packages/engine/src/gate-seals.ts');
      return JSON.stringify({ saga: seals.sagaState(g.town), modal: g.context.inModal?.(), level: mod.odin.level, told: g.town.told.filter((e) => /saga|round|perk-/.test(e)) });
    }));
    // The sheet rises on the interface's own clock.
    await page.waitForTimeout(2600);
    await page.evaluate(() => { for (let i = 0; i < 4; ++i) goldfantasy.host.render((window.shotClock += 1 / 30)); });
    await shot(page, 'won-sheet');
    if (errors.length) console.log(errors.slice(0, 5));
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
