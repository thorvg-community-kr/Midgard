// All decisions end in ordinary Playwright keyboard and mouse events. The observer supplies hit targets and telemetry.
import { appendFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const labels = {
  Tent: ['Housing', 'Tent'],
  Road: ['Roads', 'Road'],
  Lumberyard: ['Materials', 'Wood'],
  Quarry: ['Materials', 'Quarry'],
  Storehouse: ['Storage', 'Store'],
  Watchtower: ['Arms & defence', 'Tower'],
  TrainingYard: ['Arms & defence', 'Yard'],
};
const priority = [
  'units:workers-fight',
  'life:more',
  'odinskill:ravens',
  'odinskill:wolves',
  'odinskill:chain',
  'set:roads',
  'set:yards',
  'set:stores',
  'set:training',
  'set:defence',
  'units:iron',
  'units:stone',
  'units:rise',
  'units:chain',
  'units:shields',
  'units:workers-fight',
  'units:healing',
  'units:born-3',
  'units:born-2',
  'units:leap',
  'rune:might',
  'units:mage',
  'units:warrior',
  'units:archer',
  'units:ward',
  'rune:healing',
  'rune:quick',
  'units:work',
];
const fightingPicks = [
  'units:workers-fight',
  'life:more',
  'units:born-3',
  'odinskill:wolves',
  'odinskill:ravens',
  'odinskill:chain',
  'units:born-2',
  'rune:might',
  'units:iron',
  'units:stone',
  'units:rise',
  'units:chain',
  'units:shields',
  'units:mage',
  'units:archer',
  'units:warrior',
  'units:reach',
  'rune:quick',
];
const cardWeight = (id) =>
  id.startsWith('aesir:')
    ? 150 + (id === 'aesir:thor' ? 5 : 0)
    : id.startsWith('aesir-up:')
      ? 140
      : priority.includes(id)
        ? 100 - priority.indexOf(id)
        : 1;
const clamps = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

export async function play(
  page,
  { fps, advance, work, seed, from, limit, rehearsal, restAtFire = false, shots },
) {
  await page.evaluate(async () => {
    const { observe } = await import('/studies/demo-video/observe.mjs');
    window.pilot = observe();
  });
  const read = (name, arg) => page.evaluate(([name, arg]) => window.pilot[name](arg), [name, arg]);
  const state = (collect = false) => read('snapshot', collect),
    ctrl = (id) => read('control', id),
    screen = (p) => read('screen', p);
  let frame = 0,
    hand = { x: 1120, y: 630 },
    rand = (seed ^ 0x71f39) >>> 0;
  const clock = () => frame / fps;
  const random = () => {
    rand = (Math.imul(rand, 1664525) + 1013904223) >>> 0;
    return rand / 4294967296;
  };
  const step = async (n) => {
    await advance(n);
    frame += n;
  };
  const wait = async (sec) => step(Math.max(1, Math.round(sec * fps)));
  const markers = [],
    samples = [],
    deaths = [],
    received = {},
    receivedByDay = {};
  const mark = (type, detail = {}) => {
    const m = { type, t: +clock().toFixed(3), ...detail };
    markers.push(m);
    shots?.mark(m);
    return m;
  };
  const action = (type, detail = {}) => mark(type, detail);
  await page.mouse.move(hand.x, hand.y);
  async function glide(p, duration) {
    if (!p) return;
    p = { x: clamps(p.x, 5, 1914), y: clamps(p.y, 5, 1074) };
    const a = hand,
      d = distance(a, p);
    const n = Math.max(1, Math.round((duration ?? 0.13 + Math.min(0.48, d / 2300) + random() * 0.09) * fps));
    const bend = Math.min(d * 0.045, 18) * (random() - 0.5) * 2;
    const stride = Math.max(1, Math.floor(fps / 30));
    for (let i = 0; i < n; ) {
      const h = Math.min(stride, n - i);
      i += h;
      const u = i / n,
        v = u * u * (3 - 2 * u),
        arc = Math.sin(Math.PI * v) * bend;
      hand = {
        x: a.x + (p.x - a.x) * v - ((p.y - a.y) * arc) / Math.max(1, d),
        y: a.y + (p.y - a.y) * v + ((p.x - a.x) * arc) / Math.max(1, d),
      };
      await page.mouse.move(hand.x, hand.y);
      await step(h);
    }
  }
  async function click(p) {
    if (!p) return false;
    await glide(p);
    await wait(0.1);
    await page.mouse.down();
    await wait(0.075);
    await page.mouse.up();
    await wait(0.13);
    return true;
  }
  const button = async (id) => click(await ctrl(id));
  async function drag(line) {
    if (!line) return false;
    const [a, b] = await Promise.all(line.map(screen));
    await glide(a);
    await wait(0.11);
    await page.mouse.down();
    await wait(0.11);
    await glide(b, 0.72 + random() * 0.17);
    await wait(0.12);
    await page.mouse.up();
    await wait(0.23);
    return true;
  }
  async function press(key, seconds = 0.13) {
    await page.keyboard.down(key);
    await wait(0.045);
    await page.keyboard.up(key);
    await wait(seconds);
  }
  async function walk(p, seconds, direct = false, give = false) {
    const keys = await read(direct ? 'directKeys' : 'keysTo', p);
    for (const k of keys) await page.keyboard.down(k);
    const until = clock() + seconds;
    if (give) while (until - clock() > 0.17) await press('Shift', 0.13);
    if (until > clock()) await wait(until - clock());
    for (const k of keys) await page.keyboard.up(k);
  }
  const closeTool = async () => {
    await page.mouse.click(hand.x, hand.y, { button: 'right' });
    await wait(0.22);
  };
  let selections = 0;
  async function cards(s) {
    if (!s.offer) return false;
    shots?.prepare(s.offer.kind, clock(), s.round?.round ?? 0);
    const available = s.offer.ids
      .map((id, i) => ({ id, i }))
      .filter((c) => s.controls.includes('perk-cards/card-' + c.i));
    if (!available.length && !s.controls.includes('perk-cards/later')) {
      await wait(0.26);
      return true;
    }
    // Give all three cards time to turn face up, then read the fully dealt hand.
    await wait(1.05 + random() * 0.35);
    s = await state();
    if (!s.offer) return true;
    const all = s.offer.ids
      .map((id, i) => ({ id, i }))
      .filter((c) => s.controls.includes('perk-cards/card-' + c.i));
    if (!all.length) {
      if (s.controls.includes('perk-cards/later')) {
        action('defer-gods', {
          day: s.round?.round ?? 0,
          wood: s.wood,
          stone: s.stone,
          offered: s.offer.ids,
        });
        await button('perk-cards/later');
      }
      return true;
    }
    const day = s.round?.round ?? from - 1;
    const score = (id) => {
      const early = day < 2 && s.offer.kind !== 'opening',
        defence = fightingPicks.indexOf(id);
      if (id === 'set:training' && s.level >= 3) return 216.5;
      if (day >= 2) {
        const powerful = [
          'units:workers-fight',
          'units:born-3',
          'odinskill:wolves',
          'odinskill:ravens',
          'life:more',
          'units:born-2',
          'rune:might',
          'units:stone',
          'units:iron',
          'units:reach',
          'rune:quick',
          'units:work',
          'units:healing',
        ];
        if (powerful.includes(id)) return 210 - powerful.indexOf(id);
      }
      return early && defence >= 0 ? 220 - defence : cardWeight(id);
    };
    const pick = all.sort((a, b) => score(b.id) - score(a.id))[0];
    const spare = all.at(-1);
    if (
      s.offer.kind === 'level' &&
      day < 4 &&
      !fightingPicks.includes(pick.id) &&
      spare &&
      (await ctrl('perk-cards/card-' + spare.i + '/swap'))
    ) {
      await button('perk-cards/card-' + spare.i + '/swap');
      action('swap', { old: spare.id });
      await wait(0.45);
      return true;
    }
    const at = await ctrl('perk-cards/card-' + pick.i);
    if (!at) return true;
    await glide({ ...at, y: at.y + 13 });
    await wait(0.36 + random() * 0.23);
    action('card', { kind: s.offer.kind, id: pick.id, offered: s.offer.ids, day: s.round?.round ?? 0 });
    if (++selections % 4 === 3) await press(String(pick.i + 1));
    else {
      await page.mouse.down();
      await wait(0.08);
      await page.mouse.up();
    }
    await wait(0.88);
    return true;
  }
  const nextBuild = new Map();
  async function build(name, s) {
    shots?.prepare(name, clock());
    nextBuild.set(name, clock() + 8);
    const existing = s.buildings.filter((b) => b.name === name).length;
    let site = name === 'Road' ? await read('road') : await read('plot', name);
    if (!site) return false;
    if (s.selected >= 0) await button('panel-close');
    if (s.tool !== name) {
      if (s.tool !== 'Select') await closeTool();
      if (s.menu < 0) await press('b', 0.22);
      const [group, tool] = labels[name];
      if (!(await ctrl('global/card-pick-' + tool))) {
        if (!(await ctrl('global/card-group-' + group))) await button('global/card-back');
        await button('global/card-group-' + group);
      }
      if (!(await button('global/card-pick-' + tool))) {
        await button('panel-close');
        return false;
      }
    }
    // The camera may have eased while the picker stood open. Project immediately before placing.
    site = name === 'Road' ? await read('road') : await read('plot', name);
    if (!site) {
      await closeTool();
      return false;
    }
    if (name === 'Road') await drag(site);
    else {
      await glide(await screen(site));
      await glide(await screen(site), 0.12);
      await page.mouse.down();
      await wait(0.07);
      await page.mouse.up();
      await wait(0.18);
    }
    const now = await state();
    if (now.tool !== 'Select') await closeTool();
    if (
      name === 'Road' ? now.roads > s.roads : now.buildings.filter((b) => b.name === name).length > existing
    ) {
      action('stake', { name, day: now.round?.round ?? 0 });
      return true;
    }
    return false;
  }
  async function inspect(b, control) {
    if (rehearsal) await page.evaluate(() => demoCapture.sync());
    const p = await read('buildingPoint', b.id);
    if (!p) return false;
    await glide(p);
    await wait(0.1);
    if (rehearsal) await page.evaluate(() => demoCapture.sync());
    const exact = await read('buildingPoint', b.id);
    if (!exact) return false;
    await page.mouse.move(exact.x, exact.y);
    await page.mouse.down();
    await wait(0.07);
    await page.mouse.up();
    await wait(0.32);
    const bought = await button(control);
    if (bought) {
      action(control, { name: b.name });
      await wait(0.45);
    }
    await button('panel-close');
    return bought;
  }
  const lined = new Set();
  let firstFormation = false,
    lastMergeButton = -90;
  async function formation(s) {
    const start = clock();
    shots?.prepare('formation', start);
    await press('f', 0.28);
    if (!(await ctrl('formation/done'))) return false;
    let drew = false;
    for (const kind of ['warrior', 'archer', 'mage']) {
      if (lined.has(kind) || !s.kinds[kind] || !(await button('formation/kind-' + kind))) continue;
      const line = await read('stroke', kind);
      const coords = await Promise.all(line.map(screen));
      if (coords.some((p) => p.x < 35 || p.x > 1885 || p.y < 95 || p.y > 946)) continue;
      await drag(line);
      lined.add(kind);
      drew = true;
    }
    if (await ctrl('formation/merge')) {
      await button('formation/merge');
      lastMergeButton = clock();
    }
    await wait(0.36);
    await button('formation/done');
    if (drew) {
      action('formation', { start, day: s.round.round, kinds: [...lined] });
      firstFormation = true;
    }
    return drew;
  }
  const workersOf = (s) => s.kinds.worker;
  const battle = (s) => s.round?.phase === 'round' || s.round?.phase === 'dusk';
  let lastSample = -99,
    lastBeat = '',
    firstChild = false,
    lastAim = -30,
    lastTown = -1,
    stalled = 0;
  let lastTraining = -60,
    lastUpgrade = -90,
    lastFormation = -30,
    lastScout = -30,
    lastZoom = -30,
    lastDodge = -3;
  let wasBoss = null,
    firstEnding = false,
    homeUpgraded = false,
    lastEnd = '',
    lastStatus = -20;
  let lastOrder = -20,
    focusUntil = 0,
    grove = null,
    choseGrove = -20;
  const built = new Set(),
    pictured = new Set(),
    saved = new Set();
  // The opening dissolve and its authored zoom are part of the game. Wait for the first shore view.
  await wait(2.4);
  while (clock() < limit) {
    const s = await state(true),
      r = s.round ?? { round: 0, phase: 'night', wait: 135 };
    const day = r.round,
      phase = r.phase,
      fight = battle(s),
      now = clock();
    shots?.watch(s, day, now);
    for (const e of s.events) {
      if (e.type === 'loss') deaths.push({ ...e, t: now, day });
      else mark(e.type, { ...e, day });
    }
    const today = (receivedByDay[day] ??= {});
    for (const [k, v] of Object.entries(s.damage)) {
      received[k] = (received[k] ?? 0) + v;
      today[k] = (today[k] ?? 0) + v;
    }
    if (s.kids > 0 && !firstChild) {
      firstChild = true;
      mark('first-life');
    }
    for (const b of s.buildings)
      if (b.built && !built.has(b.name)) {
        built.add(b.name);
        mark('built', { name: b.name, day });
      }
    if (s.boss && s.boss.id !== wasBoss?.id) mark('boss', { name: s.boss.name, day });
    if (s.boss?.visible && !wasBoss?.seen) mark('boss-in-view', { name: s.boss.name, day });
    if (!s.boss && wasBoss) mark('boss-fall', { name: wasBoss.name, day });
    wasBoss = s.boss ? { ...s.boss, seen: s.boss.visible || wasBoss?.seen } : null;
    if (s.ending >= 0 && !firstEnding) {
      firstEnding = true;
      mark('ending');
    }
    const beat = day + ' ' + phase;
    if (beat !== lastBeat) {
      mark('phase', { day, phase });
      lastBeat = beat;
    }
    const row = {
      t: +now.toFixed(2),
      sim: +s.time.toFixed(2),
      day,
      phase,
      hp: +s.hp.toFixed(3),
      kids: s.kids,
      kinds: s.kinds,
      room: s.room,
      zoom: +s.zoom.toFixed(2),
      level: s.level,
      foes: r.left,
      visible: s.visibleFoes,
      kills: s.kills,
      lost: deaths.length,
      bossHP: s.boss && Math.round(s.boss.hp),
      wood: Math.floor(s.wood),
      stone: Math.floor(s.stone),
      speed: s.speed,
      boss: s.boss?.name,
      odinInView: s.onScreen,
      position: s.odin,
      near: s.near,
      lined: [...lined],
      gods: s.gods,
      trained: s.trained.length,
      buildings: s.buildings.map((b) => (b.built ? '' : '+') + b.name),
    };
    if (now - lastSample >= 2 || samples.at(-1)?.day !== day || s.end !== 'Playing') {
      samples.push(row);
      await appendFile(join(work, 'telemetry.jsonl'), JSON.stringify(row) + '\n');
      lastSample = now;
    }
    if (now - lastStatus >= 20 || s.end !== lastEnd) {
      console.log('Play', JSON.stringify(row));
      lastStatus = now;
      lastEnd = s.end;
      if (rehearsal) {
        await writeFile(
          join(work, 'inputs.partial.json'),
          JSON.stringify(await page.evaluate(() => demoCapture.inputs)),
        );
        await writeFile(
          join(work, 'progress.json'),
          JSON.stringify({ seed, from, fps, frame, samples, markers, photographed: shots?.ranges }),
        );
      }
    }
    if (rehearsal && phase === 'round' && !saved.has(day)) {
      saved.add(day);
      const encoded = await page.evaluate(async (day) => {
        const { playerCheckpoint } = await import('/packages/engine/src/save-game.ts');
        const { checkpointText } = await import('/packages/engine/src/checkpoint-json.ts');
        return checkpointText(
          playerCheckpoint(goldfantasy.app.gameSession.game.town, { round: day, phase: 'round' }),
        );
      }, day);
      await writeFile(join(work, 'day-' + day + '.save'), encoded);
    }
    if (rehearsal && fight && s.visibleFoes > 5 && !pictured.has(day)) {
      pictured.add(day);
      await writeFile(
        join(work, 'day-' + day + '.png'),
        Buffer.from(await page.evaluate(() => demoCapture.still()), 'base64'),
      );
    }
    if (fight && s.speed !== 1) throw Error('Campaign entered combat above normal speed');
    if (s.end === 'Fallen' || s.end === 'Alone') {
      mark('loss-end', { day, end: s.end });
      break;
    }
    if (s.ending >= 19.5) {
      mark('victory', { day });
      await writeFile(
        join(work, 'victory.png'),
        Buffer.from(await page.evaluate(() => demoCapture.still(true)), 'base64'),
      );
      return {
        won: true,
        end: 'Victory',
        duration: clock(),
        markers,
        samples,
        deaths,
        received,
        receivedByDay,
        final: row,
      };
    }
    if (s.end === 'Won' || s.ending >= 0) {
      await wait(0.5);
      continue;
    }
    if (await cards(s)) continue;
    if (s.paused || s.controls.some((c) => c.startsWith('perk-cards/'))) {
      await wait(0.3);
      continue;
    }
    if (s.time === lastTown) stalled++;
    else stalled = 0;
    if (stalled > 120) throw Error('Playing clock stopped: ' + s.controls.join(','));
    lastTown = s.time;
    // Only accelerate in a quiet night. Return to normal with eight seconds still on its clock.
    if (
      s.speed === 1 &&
      phase === 'night' &&
      r.wait > 23 &&
      day > 0 &&
      s.left <= 1 &&
      s.wood < 18 &&
      s.kids >= 12
    ) {
      for (let i = 0; i < 4; i++) await press('Tab', 0.1);
      continue;
    }
    if (s.speed > 1 && phase === 'night' && (r.wait < 11 || s.left >= 3 || s.wood >= 35)) {
      await press('Tab');
      continue;
    }
    if (
      firstChild &&
      now > 17 &&
      now - lastZoom > 12 &&
      (s.zoom > 3.2 || (!s.onScreen && s.zoom > 2.2)) &&
      !s.paused
    ) {
      lastZoom = now;
      await glide({ x: 944, y: 525 });
      const notches = Math.max(
        1,
        Math.min(8, Math.ceil(Math.log(s.zoom / (s.onScreen ? 2.85 : 2.15)) / Math.log(1.12))),
      );
      for (let i = 0; i < notches; i++) {
        await page.mouse.wheel(0, 100);
        await wait(0.1);
      }
      await wait(0.28);
      continue;
    }
    const homes = s.buildings.filter((b) => ['Tent', 'Cottage', 'Townhouse', 'Manor'].includes(b.name));
    const has = (name) => s.buildings.some((b) => b.name === name),
      due = (name) => (nextBuild.get(name) ?? -1) < now;
    const imminent = phase === 'night' && r.wait < 15;
    const fire = s.buildings
      .filter((b) => b.name === 'Campfire' && b.built)
      .sort((a, b) => distance(a.at, s.odin) - distance(b.at, s.odin))[0];
    if (
      restAtFire &&
      fire &&
      ((!fight && s.hp < 0.96) || (fight && s.hp < 0.76 && s.near > 5.3 && distance(s.odin, fire.at) < 3.2))
    ) {
      if (distance(s.odin, fire.at) > 1.75) await walk(fire.at, 0.45);
      else await wait(0.42);
      continue;
    }
    if (
      !imminent &&
      (!fight ||
        (day > 1 &&
          (!restAtFire || (s.wood >= 100 && s.stone >= 40)) &&
          !s.boss?.visible &&
          s.near > 3.8 &&
          s.hp > 0.72 &&
          s.kids >= 9))
    ) {
      const yard = s.buildings.find((b) => b.built && b.name === 'TrainingYard');
      if (restAtFire && yard && now - lastTraining > 8 && s.wood >= 40 && s.stone >= 20) {
        const rows = await read('training'),
          blows = s.trained.filter((v) => v.endsWith('blow')).length,
          id = blows * 2 > s.trained.length ? 'units:health' : 'units:blow',
          next = rows.find((row) => row.id === id);
        if (next && s.wood >= next.wood && s.stone >= next.stone) {
          lastTraining = now;
          if (!(await read('buildingPoint', yard.id)) && distance(s.odin, yard.at) > 5 && !fight)
            await walk(yard.door, 0.75);
          if (await inspect(yard, 'train/' + id)) continue;
        }
      }
      let wanted = null;
      if (s.kids >= 2 && !homes.length) wanted = 'Tent';
      else if (s.kids >= 3 && homes.some((b) => b.built) && !s.roads && s.sets.includes('roads'))
        wanted = 'Road';
      else if (s.sets.includes('training') && !has('TrainingYard') && s.wood >= 22 && s.stone >= 6)
        wanted = 'TrainingYard';
      else if (
        day >= 2 &&
        s.sets.includes('yards') &&
        !has('Quarry') &&
        workersOf(s) >= 8 &&
        s.wood >= 42 &&
        s.stone < s.wood / 3
      )
        wanted = 'Quarry';
      else if (
        s.kids >= 7 &&
        s.sets.includes('yards') &&
        !has('Lumberyard') &&
        s.wood >= 20 &&
        (s.stone >= 3 || workersOf(s) >= 7)
      )
        wanted = 'Lumberyard';
      else if (s.sets.includes('defence') && !has('Watchtower') && s.wood >= 35 && s.stone >= 15)
        wanted = 'Watchtower';
      else if (
        s.sets.includes('stores') &&
        !has('Storehouse') &&
        s.wood >= 74 &&
        s.stone >= 20 &&
        s.kids - workersOf(s) >= 5
      )
        wanted = 'Storehouse';
      else if (
        s.left <= 3 &&
        s.room < 80 &&
        homes.length < 18 &&
        !homes.some((b) => !b.built) &&
        s.wood >= 18
      )
        wanted = 'Tent';
      const upgrade = homes
        .filter((b) => b.canUpgrade)
        .sort((a, b) => distance(a.at, s.odin) - distance(b.at, s.odin))[0];
      if (
        wanted &&
        !(wanted === 'Tent' && !homeUpgraded && upgrade) &&
        due(wanted) &&
        (await build(wanted, s))
      )
        continue;
      if (
        !imminent &&
        now - lastUpgrade > 16 &&
        s.kids >= 6 &&
        s.wood >= 35 &&
        s.stone >= 10 &&
        (s.left < 5 || !homeUpgraded)
      ) {
        const b = upgrade;
        if (b) {
          lastUpgrade = now;
          if (await inspect(b, 'home/upgrade')) {
            homeUpgraded = true;
            continue;
          }
        }
      }
      if (!restAtFire && yard && now - lastTraining > 10 && s.wood >= 20 && s.stone >= 10) {
        lastTraining = now;
        const blows = s.trained.filter((v) => v.endsWith('blow')).length;
        if (await inspect(yard, blows > s.trained.length / 2 ? 'train/units:health' : 'train/units:blow'))
          continue;
      }
    }
    if (s.menu >= 0 || s.selected >= 0) {
      await button('panel-close');
      await wait(0.15);
      continue;
    }
    if (s.tool !== 'Select') {
      await closeTool();
      continue;
    }
    if (fight && s.left >= 2 && s.short && s.choice === 'fighter') {
      await press('1', 0.07);
      continue;
    }
    // A telegraph is a cue to step sideways. Use the eight keyboard directions and reassess at its edge.
    if (fight && s.evade) {
      await walk(s.evade, clamps(distance(s.odin, s.evade) / 5, 0.12, 0.3), true);
      continue;
    }
    // Replace an exposed front while retreating. Fighter births still pay the live store price.
    if (
      restAtFire &&
      fight &&
      s.left >= 2 &&
      s.kids - workersOf(s) <= Math.max(2, s.room * 0.11) &&
      s.near < 4 &&
      s.hp < 0.85
    ) {
      if (!s.short && s.choice === 'worker') {
        await press('2', 0.07);
        continue;
      }
      if (s.tree && distance(s.odin, s.tree) < 2.1) {
        for (let i = 0; i < 2; i++) await press('Shift', 0.12);
        continue;
      }
      if (now - choseGrove > 1.5 || !grove) {
        grove = await read('retreatGrove');
        choseGrove = now;
      }
      if (grove && distance(s.odin, grove) > 1.2) {
        await walk(grove, 0.4);
        continue;
      }
    }
    if (
      fight &&
      s.sidestep &&
      now - lastDodge > (s.hp < 0.65 ? 0.22 : 0.44) &&
      (s.incoming || (s.hp < 0.72 && s.near < 3) || (s.hp < 0.48 && s.visibleFoes > 10))
    ) {
      const give =
        s.left >= 3 && s.tree && distance(s.odin, s.tree) < 1.8 && (!s.short || s.choice === 'worker');
      lastDodge = now;
      await walk(s.sidestep, 0.28, true, give);
      continue;
    }
    const backed =
      s.boss &&
      (s.bossSupport >= Math.min(5, Math.max(1, (s.kids - s.kinds.worker) * 0.28)) ||
        distance(s.boss.at, s.front) < 4);
    if (
      fight &&
      now - lastOrder > 3.5 &&
      s.hp > 0.65 &&
      ((s.boss?.visible && backed) || (!s.boss && phase === 'dusk'))
    ) {
      lastOrder = now;
      if (rehearsal) await page.evaluate(() => demoCapture.sync());
      const target = await read('foePoint', !!s.boss);
      if (target) {
        await glide(target.point, 0.21);
        if (rehearsal) await page.evaluate(() => demoCapture.sync());
        const exact = await read('foePoint', !!s.boss);
        if (exact) {
          await page.mouse.move(exact.point.x, exact.point.y);
          await page.mouse.down();
          await wait(0.06);
          await page.mouse.up();
          action('attack', { id: exact.id, day, boss: s.boss?.name });
          focusUntil = now + 2.4;
          await wait(0.2);
          continue;
        }
      }
    }
    if (fight && s.boss && now < focusUntil && s.hp > 0.65 && s.left < s.room * 0.6) {
      await wait(0.18);
      continue;
    }
    if (
      fight &&
      s.left >= 3 &&
      (!s.tree || (s.kids <= 3 && s.near < 2.2)) &&
      (!s.boss?.visible || s.kids < 5)
    ) {
      if (now - choseGrove > 2.2 || !grove) {
        grove = await read('retreatGrove');
        choseGrove = now;
      }
      if (grove && distance(s.odin, grove) > 1.2) {
        await walk(grove, 0.62);
        continue;
      }
    }
    const workers = s.kinds.worker,
      fighters = s.kids - workers;
    const newPen = ['warrior', 'archer', 'mage'].some((k) => s.kinds[k] > 0 && !lined.has(k));
    if (
      now - lastFormation > 6 &&
      !imminent &&
      !fight &&
      ((newPen && (fighters >= 2 || now > 35)) ||
        (!fight && firstFormation && s.left <= 1 && now - lastMergeButton > 18))
    ) {
      lastFormation = now;
      // Stand near the line before opening the free camera.
      for (let k = 0; k < 7; k++) {
        const at = (await state()).odin;
        if (distance(at, s.field) < 2) break;
        await walk(s.field, 0.48);
      }
      await formation(s);
      continue;
    }
    const canRecruit = !s.short || s.left > 1 || workers < 5 || fight;
    const reserve = !fight && day >= 2 && (s.wood < 28 || s.stone < 12) && workers < Math.ceil(s.room * 0.5);
    const targetWorkers = fight
      ? Math.max(3, Math.min(8, Math.ceil(s.room * 0.22)))
      : Math.max(5, Math.min(15, Math.ceil(s.room * 0.32)));
    const wantWorkers = workers < targetWorkers || !!s.short || reserve;
    const need = s.left > 0 && canRecruit && (!fight || s.near > 2.8 || (s.hp > 0.65 && s.near > 1.8));
    if (need && s.choice !== (wantWorkers ? 'worker' : 'fighter')) {
      await press(wantWorkers ? '1' : '2');
      continue;
    }
    if (need && s.tree) {
      if (!firstChild && now - lastAim > 3) {
        await glide(await screen(s.tree));
        lastAim = now;
      }
      const count = !firstChild ? 3 : fight && s.near < 5 ? (s.hp > 0.8 ? 2 : 1) : 4;
      for (let i = 0; i < count; i++) await press('Shift', 0.105 + random() * 0.065);
      if (!firstChild && (await read('snapshot')).kids > 0) {
        firstChild = true;
        mark('first-life');
        await wait(2.5);
      }
      continue;
    }
    if (need && !s.tree && (!fight || s.near > 10) && now - lastScout > 0.5) {
      lastScout = now;
      const at = await read('seekTree');
      if (at && (!fight || distance(at, s.field) < 9)) {
        await walk(at, 0.85);
        continue;
      }
    }
    if (restAtFire && !fight && !imminent && s.left === 0) {
      const site = s.buildings
        .filter((b) => (!b.built && b.supplied > b.progress + 0.02) || (b.built && b.health < 0.92))
        .sort((a, b) => distance(a.at, s.odin) - distance(b.at, s.odin))[0];
      if (site) {
        if (distance(s.odin, site.door) > 1.45) {
          await walk(site.door, 0.58);
          continue;
        }
        const act = await read('workAct');
        if (act?.kind === 'build' && act.id === site.id) {
          for (let i = 0; i < 4; i++) await press('Shift', 0.13);
          continue;
        }
      }
    }
    // Hold just behind the warriors, close enough to join their blows. If isolated and hurt, move back toward the fire.
    let goal = fight && s.left > 0 && s.treesBehind ? s.treesBehind : s.guard;
    if (fight && s.hp < 0.4 && s.near < 2.5) goal = s.back;
    else if (s.boss?.visible) {
      const a = s.boss.at,
        gap = Math.max(0.1, distance(a, s.front));
      goal = {
        x: s.front.x + ((s.front.x - a.x) * 1.4) / gap,
        y: s.front.y + ((s.front.y - a.y) * 1.4) / gap,
      };
    }
    if (distance(s.odin, goal) > (fight ? 1.6 : 1.9)) {
      await walk(goal, fight ? 0.28 : 0.68);
      if (fight && s.near < 3.6 && s.hp > 0.8) await wait(0.13);
      continue;
    }
    if (now - lastAim > 5 + random() * 5) {
      const focus = await screen(s.boss?.visible ? s.boss.at : goal);
      await glide({ x: focus.x + 50 + random() * 140, y: focus.y - 45 - random() * 110 });
      lastAim = now;
    }
    await wait(fight ? (s.near < 6 ? 0.17 : 0.4) : 0.9);
  }
  const s = await state();
  return {
    won: false,
    end: s.end === 'Playing' ? 'time limit' : s.end,
    duration: clock(),
    markers,
    samples,
    deaths,
    received,
    receivedByDay,
    day: s.round?.round,
  };
}
