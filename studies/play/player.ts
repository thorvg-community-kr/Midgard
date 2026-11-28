// A player plays a tree-born game from a new game the way the quests lead: Odin walks to trees and gives them life,
// stakes the camp, a road, a tent, orders a tool at the workbench and weapons at the smithy, raises the share, raises a
// watchtower, takes the band to the first place and purifies it. Only what the player has: Odin's walk, Act, the build
// tools within his reach, a station's rows, the share, F and G, and his three skills. Every minute it logs the state.
// `startPlay` is the player; `play.ts` runs it headless on seeds, `screens.browser.mjs` in the real app.
import { Product, Structure, structureSpec } from '../../packages/engine/src/building-catalog';
import { Activity, type Person } from '../../packages/engine/src/person';
import { distance, point, type Point } from '../../packages/engine/src/geometry';
import { freehandRoad } from '../../packages/engine/src/road-network';
import { treePosition } from '../../packages/engine/src/world-map';
import { newOdinTown, odinOf, walkOdin } from '../../packages/engine/src/odin-player';
import { actOn, performAct } from '../../packages/engine/src/odin-act';
import { isSprout, sproutCount, sproutRoom, sproutRoomLeft, canGiveLife, sproutsByDuty } from '../../packages/engine/src/sprouts';
import { heldGear, stockRows } from '../../packages/engine/src/odin-stock';
import { bandAttack, inStakeReach, postBand, rallyBand, setShare } from '../../packages/engine/src/odin-band';
import { GoalBranch, GoalKind, scoutPoint, unsourcedMaterial, buildingUnlock, currentGoal, everyGoal } from '../../packages/engine/src/settlement-progression';
import { gateCenter, gateOrder, foundingSeat, seatFallen } from '../../packages/engine/src/gate-progression';
import { gateSealed, sealProgress } from '../../packages/engine/src/gate-seals';
import { castOdinSkill, odinSkillViews } from '../../packages/engine/src/odin-skills';
import { isPlayerBuilding } from '../../packages/engine/src/faction';
import { RaidKind } from '../../packages/engine/src/raid-progression';
import { Building } from '../../packages/engine/src/town-models';
import type { Town } from '../../packages/engine/src/town';
import { dispatchWork, queueWork, type GameCommandApp } from '../../apps/web/src/native/game-commands';

export function commands(town: Town): GameCommandApp {
  const app = { town, workQueue: [], workSerial: 0n, lastDispatch: -1, cue() {} } as unknown as GameCommandApp;
  app.dispatchWork = dispatchWork.bind(app);
  app.queueWork = queueWork.bind(app);
  return app;
}

interface Tally {
  packs: number;
  inPacks: number;
  waves: number;
  inWaves: number;
  lost: number;
  made: number;
  warnings: { at: number; text: string }[];
  waveAt: number[];
  odinDown: number;
}
interface Milestones {
  [name: string]: number;
}

export interface Play {
  /** One step of the player after one step of the clock; false once the seat has fallen. */
  step(dt: number): boolean;
  finish(): void;
  log: string[];
  marks: Milestones;
  tally: Tally;
}
/** The player of a tree-born game. `app` hands staked sites out; in the real app it is the game itself. */
export function startPlay(town: Town, app: Pick<GameCommandApp, 'queueWork' | 'dispatchWork'>, lazy = false): Play {
  const log: string[] = [];
  const odin = odinOf(town)!,
    map = town.world,
    width = map.width();
  const tally: Tally = { packs: 0, inPacks: 0, waves: 0, inWaves: 0, lost: 0, made: 0, warnings: [], waveAt: [], odinDown: 0 };
  const marks: Milestones = {},
    begun = town.time;
  const mark = (name: string) => {
    if (!(name in marks)) marks[name] = +((town.time - begun) / 60).toFixed(1);
  };
  const sendPack = town.sendPack.bind(town),
    summonRaid = town.summonRaid.bind(town);
  town.sendPack = (gate: number) => {
    const n = sendPack(gate);
    if (n) {
      ++tally.packs;
      tally.inPacks += n;
    }
    return n;
  };
  town.summonRaid = (kind?: RaidKind, warned?: readonly number[]) => {
    const before = town.beasts.length;
    summonRaid(kind, warned);
    ++tally.waves;
    tally.inWaves += town.beasts.length - before;
    tally.waveAt.push(town.time);
  };

  // --- what the player sees and does -------------------------------------------------------------------
  const quest = () => everyGoal()[currentGoal(town, GoalBranch.Core)]?.title ?? '(chain done)';
  const own = (kind: Structure, built = true) =>
    town.placed.filter((b) => b.kind === kind && isPlayerBuilding(b) && (!built || b.built()));
  const seatAt = () => foundingSeat(town)?.center ?? map.camp();
  /** The nearest tree Odin can give life, near `from`, on ground someone has seen. */
  const nearestTree = (from: Point, reach = 45): number => {
    let best = -1,
      gap = Infinity;
    for (let y = Math.max(0, Math.floor(from.y - reach)); y < Math.min(width, from.y + reach); ++y)
      for (let x = Math.max(0, Math.floor(from.x - reach)); x < Math.min(width, from.x + reach); ++x) {
        const trees = map.at(x, y).trees;
        if (!trees) continue;
        const cell = y * width + x,
          foot = treePosition(map, x, y, trees - 1);
        if (!map.revealed(foot) || town.folk.some((p) => p.tree === cell)) continue;
        const g = distance(from, foot);
        if (g < gap && town.grid.sharesLand(odin.position, town.grid.nearestWalkable(foot))) [gap, best] = [g, cell];
      }
    return best;
  };
  const busyOdin = () => !!town.giving || odin.moving() || odin.ordered || odin.downedAt >= 0;
  function* idle(seconds: number): Generator<void> {
    const until = town.time + seconds;
    while (town.time < until) yield;
  }
  function* walk(at: Point, near = 1.2, most = 90): Generator<void> {
    const goal = town.grid.nearestWalkable(at),
      until = town.time + most;
    walkOdin(town, goal);
    while (town.time < until && distance(odin.position, goal) > near) {
      if (!odin.moving() && !odin.ordered && odin.downedAt < 0) walkOdin(town, goal);
      yield;
    }
  }
  function* giveLife(from: Point): Generator<void> {
    const cell = nearestTree(from);
    if (cell < 0 || !canGiveLife(town, cell)) return;
    const act = actOn(town, 'tree', cell);
    if (!act || act.kind !== 'wake' || !performAct(town, act)) return;
    const until = town.time + 30;
    while (town.giving && town.time < until) yield;
  }
  /** The ring round the seat where a building of `kind` can stand and its door can be reached. */
  const plot = (kind: Structure, near: Point, from = 4): Point | null => {
    for (let r = from; r < 18; r += 0.5)
      for (let a = 0; a < 24; ++a) {
        const at = point(near.x + r * Math.cos((a * Math.PI) / 12 + r), near.y + r * Math.sin((a * Math.PI) / 12 + r));
        const { spot, check } = town.buildingSite(kind, at, 0);
        if (!check.ok) continue;
        const door = new Building(0, kind, spot.center, spot.angle, 0).door(),
          seat = foundingSeat(town) ?? town.camp();
        if (seat && !town.grid.path(seat.door(), door).length) continue;
        return spot.center;
      }
    return null;
  };
  function* stake(kind: Structure, near: Point, from = 4): Generator<void, Building | null> {
    if (!buildingUnlock(town, kind).available) return null;
    const at = plot(kind, near, from);
    if (!at) return null;
    if (!inStakeReach(town, at, structureSpec(kind).size)) yield* walk(at, 3);
    const { spot, check } = town.buildingSite(kind, at, 0);
    if (!check.ok || !inStakeReach(town, spot.center, structureSpec(kind).size) || !town.place(kind, spot.center, spot.angle)) return null;
    const site = town.placed.at(-1)!;
    app.queueWork(Activity.Building, site.id);
    return site;
  }
  function* road(): Generator<void, boolean> {
    const seat = foundingSeat(town);
    if (!seat) return false;
    const door = seat.door();
    for (let a = 0; a < 16; ++a) {
      const dir = point(Math.cos((a * Math.PI) / 8), Math.sin((a * Math.PI) / 8)),
        stroke = [0, 2, 4, 6, 8, 10].map((s) => point(door.x + dir.x * s, door.y + dir.y * s));
      if (!inStakeReach(town, stroke[0])) yield* walk(stroke[0], 2);
      const path = freehandRoad(stroke, 0.2);
      if (town.canBuildRoad(path).ok && town.buildRoad(path)) {
        app.queueWork(Activity.Roadwork, town.roads().roads().at(-1)!.id);
        return true;
      }
    }
    return false;
  }
  /** Orders `count` of the first rows a station offers that `want` likes, as the station's list does. */
  const order = (kind: Structure, want: (o: ReturnType<Town['stockOffers']>[number]) => boolean, count: number): number => {
    const station = own(kind)[0];
    if (!station) return 0;
    let ordered = 0;
    for (let i = 0; i < count; ++i) {
      const offer = town.stockOffers(station.id).find((o) => !o.reason && want(o));
      if (!offer || !town.orderStockCraft(station.id, offer.item.id)) break;
      ++ordered;
    }
    return ordered;
  };
  const stepTo = (share: number) => setShare(town, share);
  const warned = () => tally.warnings.some((w) => town.time - w.at < 90);
  const firstGate = () => gateOrder(town).find((g) => !gateSealed(town, g)) ?? -1;

  /** Once in a while the player looks at the stations: arms for followers who have none, tools for workers. */
  let lookedAt = 0;
  const quartermaster = () => {
    if (town.time - lookedAt < 20) return;
    lookedAt = town.time;
    const kids = town.folk.filter((p) => isSprout(p) && p.health > 0),
      making = (b: Building | undefined) => (b ? town.stockOffers(b.id).reduce((n, o) => n + o.making, 0) : 9);
    const bare = kids.filter((p) => town.band.has(p.id) && !heldGear(p).some((i) => i.category === 'weapon')).length,
      smithy = own(Structure.Weaponsmith)[0];
    if (smithy && !lazy && bare > 0 && making(smithy) < 2) {
      const offers = town.stockOffers(smithy.id).filter((o) => !o.reason),
        rows = stockRows(town),
        count = (test: (id: string) => boolean) => rows.filter((r) => test(r.item.id)).reduce((n, r) => n + r.stock + r.hands, 0),
        blades = count((id) => /sword|club|mace/.test(id)),
        shields = count((id) => /shield/.test(id)),
        bows = count((id) => /bow/.test(id)),
        best = (test: RegExp) => offers.filter((o) => test.test(o.item.id)).sort((a, b) => b.item.attackBonus - a.item.attackBonus || b.item.block - a.item.block)[0];
      // A blade for every follower first, a shield beside each, and a bow for every third.
      const pick = shields < blades ? best(/shield/) : bows * 3 < blades ? best(/bow/) : best(/sword|club|mace/);
      if (pick) town.orderStockCraft(smithy.id, pick.item.id);
    }
    const bench = own(Structure.Workbench)[0];
    if (bench && making(bench) < 1) {
      const workers = kids.filter((p) => !town.band.has(p.id)),
        bareAt = (a: Activity) => workers.filter((p) => p.activity === a && !heldGear(p).some((i) => i.category === 'tool')).length,
        offers = town.stockOffers(bench.id).filter((o) => !o.reason),
        want = bareAt(Activity.Felling) > 1 ? /axe/ : bareAt(Activity.Mining) > 0 ? /pick/ : bareAt(Activity.Building) > 1 ? /mallet|hammer/ : null,
        offer = want && offers.filter((o) => want.test(o.item.id)).at(-1);
      if (offer) town.orderStockCraft(bench.id, offer.item.id);
    }
  };
  const offersSeen = new Set<number>();
  const showOffers = () => {
    for (const kind of [Structure.Workbench, Structure.Weaponsmith])
      for (const b of own(kind))
        if (!offersSeen.has(b.id)) {
          offersSeen.add(b.id);
          log.push(`      ${Structure[kind]} offers: ${town.stockOffers(b.id).map((o) => `${o.item.id}${o.reason ? ` (${o.reason})` : ''}`).join(', ')}`);
        }
  };
  /** Between quests the player keeps the trees giving while there is room, near the seat. */
  function* keepGiving(seconds: number): Generator<void> {
    const until = town.time + seconds;
    while (town.time < until) {
      quartermaster();
      if (sproutRoomLeft(town) > 0 && !busyOdin()) yield* giveLife(foundingSeat(town) ? seatAt() : odin.position);
      yield;
    }
  }
  /** Room fills: another tent, if there is none waiting. */
  function* moreRoom(): Generator<void> {
    if (sproutRoomLeft(town) > 1 || own(Structure.Tent, false).some((b) => !b.built())) return;
    if (own(Structure.Cottage, false).some((b) => !b.built())) return;
    const kind = buildingUnlock(town, Structure.Cottage).available && own(Structure.Tent).length >= 2 ? Structure.Cottage : Structure.Tent;
    yield* stake(kind, seatAt(), 5);
  }

  /** Stakes `kind` as soon as it can be, then keeps the trees giving while `waiting` holds. */
  function* until(kind: Structure, waiting: () => boolean): Generator<void> {
    let site: Building | null = own(kind, false)[0] ?? null;
    while (waiting()) {
      if (!site || !town.placed.includes(site)) site = yield* stake(kind, seatAt(), 5);
      yield* moreRoom();
      yield* keepGiving(3);
    }
  }
  function* player(): Generator<void> {
    // The first quest: a tree is given life. Then a few more while the camp waits.
    yield* giveLife(odin.position);
    yield* giveLife(odin.position);
    yield* giveLife(odin.position);
    // The camp where the map has it.
    yield* walk(map.camp(), 2);
    const { spot } = town.buildingSite(Structure.Camp, map.camp(), 0);
    if (town.place(Structure.Camp, spot.center, spot.angle)) app.queueWork(Activity.Building, town.placed.at(-1)!.id);
    while (!foundingSeat(town)) yield* keepGiving(2);
    // The road, a tent, a workbench.
    yield* road();
    while (quest() === 'Lay a road') yield* keepGiving(3);
    yield* until(Structure.Tent, () => quest() === 'Build a tent');
    yield* until(Structure.Workbench, () => !own(Structure.Workbench).length);
    // A tool for the work that waits most: axes, then picks.
    order(Structure.Workbench, (o) => o.item.category === 'tool', 2);
    while (quest() === 'Make a tool') yield* keepGiving(3);
    yield* moreRoom();
    yield* until(Structure.Weaponsmith, () => !own(Structure.Weaponsmith).length);
    if (!lazy) {
      order(Structure.Weaponsmith, (o) => o.item.category === 'weapon' && o.item.hands !== 2 && !/bow/.test(o.item.id), 2);
      order(Structure.Weaponsmith, (o) => /shield/.test(o.item.id), 2);
    } else order(Structure.Weaponsmith, (o) => o.item.category === 'weapon', 1);
    while (quest() === 'Make a weapon') yield* keepGiving(3);
    if (!lazy) {
      stepTo(0.5);
      mark('share 50%');
    }
    // Room, weapons and the tower while the band grows to six.
    if (!lazy) yield* until(Structure.Watchtower, () => quest() === 'Build a watchtower');
    if (!lazy) {
      order(Structure.Weaponsmith, (o) => /bow/.test(o.item.id), 2);
      order(Structure.Weaponsmith, (o) => o.item.category === 'weapon' && o.item.hands !== 2, 2);
    }
    // The march: the band of six to the cave, home again when a wave is warned.
    for (;;) {
      if (seatFallen(town)) return;
      yield* moreRoom();
      if (sealProgress(town).sealed >= 1) break;
      const gate = firstGate();
      if (gate < 0) break;
      if (sproutsByDuty(town).follow < 6 || (!lazy && (warned() || town.climate().night > 0.3))) {
        // At home: keep giving, and stand by the seat when a wave is near.
        if (distance(odin.position, seatAt()) > 6) {
          rallyBand(town);
          yield* walk(seatAt(), 3);
        }
        if (sproutsByDuty(town).follow < 6 && sproutRoomLeft(town) === 0) stepTo(lazy ? 0.5 : 0.75);
        yield* keepGiving(4);
        continue;
      }
      const site = map.dungeons()[gate],
        mouth = gateCenter(site);
      mark('set out for the cave');
      rallyBand(town);
      yield* walk(point(mouth.x, mouth.y + 4), 3, 160);
      // Strike the place with the band, Odin's skills on what stands in the way.
      const until = town.time + 200;
      bandAttack(town, 'dungeon', gate);
      while (town.time < until && !gateSealed(town, gate)) {
        for (const view of odinSkillViews(town)) if (view.ready) castOdinSkill(town, view.id);
        if (!odin.ordered && odin.downedAt < 0 && town.sieges[gate]?.health !== 0) bandAttack(town, 'dungeon', gate);
        if (odin.downedAt >= 0) break;
        if (sproutsByDuty(town).follow < 3) break;
        yield* idle(1);
      }
      if (gateSealed(town, gate)) mark('first place purified');
      rallyBand(town);
      yield* walk(seatAt(), 3, 160);
    }
    // After the first place: the quests of every branch that ask for a building, the stations raised, room and
    // trees, the band at home.
    for (;;) {
      yield* moreRoom();
      for (const branch of [GoalBranch.Core, GoalBranch.Trade, GoalBranch.Arms]) {
        const goal = everyGoal()[currentGoal(town, branch)];
        if (goal?.kind === GoalKind.Building && !own(goal.building, false).some((b) => !b.built())) yield* stake(goal.building, seatAt(), 6);
      }
      for (const kind of [Structure.Weaponsmith, Structure.Workbench])
        for (const station of own(kind)) {
          const who = town.stationUpgrader(station.id);
          if (who && !town.stationUpgradeReason(who.id, station.id) && town.orderStationUpgrade(who.id, station.id)) mark(`${Structure[kind]} raised`);
        }
      yield* keepGiving(6);
    }
  }

  // --- the clock and the log --------------------------------------------------------------------------
  const short = (id: string) => id.replace(/^wooden-/, 'w.').replace(/^stone-/, 's.');
  const start = town.time;
  const line = () => {
    const kids = town.folk.filter((p) => isSprout(p) && p.health > 0),
      duty = sproutsByDuty(town),
      stock = stockRows(town)
        .map((r) => `${short(r.item.id)} ${r.stock}/${r.hands}`)
        .join(', '),
      hands = new Map<string, number>(),
      doing = new Map<string, number>();
    for (const p of kids)
      if (!town.band.has(p.id)) doing.set(Activity[p.activity], (doing.get(Activity[p.activity]) ?? 0) + 1);
    for (const p of kids) {
      const held = heldGear(p).map((i) => short(i.id)).join('+') || 'bare';
      const key = (town.band.has(p.id) ? 'F:' : 'W:') + held;
      hands.set(key, (hands.get(key) ?? 0) + 1);
    }
    const seat = foundingSeat(town),
      raiders = town.beasts.filter((m) => m.raider && m.health > 0).length,
      nearSeat = seat ? town.beasts.filter((m) => m.raider && m.health > 0 && distance(m.position, seat.center) < 16).length : 0;
    return (
      `${String(Math.round((town.time - start) / 60)).padStart(3)}m d${town.days} ${town.climate().night > 0.5 ? 'night' : 'day  '} | ` +
      `kids ${kids.length}/${sproutRoom(town)} F${duty.follow} W${duty.work} share ${Math.round(town.band.share * 100)}% | ` +
      `lost ${tally.lost} made ${tally.made} | packs ${tally.packs}(${tally.inPacks}) waves ${tally.waves}(${tally.inWaves}) raiders ${raiders} near seat ${nearSeat} | ` +
      `seat ${seat ? `${Math.round(seat.health * 100)}%` : '-'} | Odin L${odin.level} ${odin.downedAt >= 0 ? 'DOWN' : `${Math.round(odin.health * 100)}%`} | ` +
      `wood ${Math.round(town.stock().wood)} stone ${Math.round(town.stock().stone)} | ${quest()}\n` +
      `      stock: ${stock || '-'}\n      hands: ${[...hands].map(([k, n]) => `${k} ${n}`).join(', ')}\n` +
      `      work: ${[...doing].map(([k, n]) => `${k} ${n}`).join(', ')}\n` +
      `      sites: ${town.placed.filter((b) => isPlayerBuilding(b) && !b.built()).map((b) => `${Structure[b.kind]} ${b.materials.delivered.wood}/${b.materials.required.wood}w ${b.materials.delivered.stone}/${b.materials.required.stone}s`).join(', ') || '-'}`
    );
  };
  const run = player();
  let living = new Set<number>(),
    nextLog = 0,
    seatLow = 1,
    nearHigh = 0;
  let wasDown = false;
  let t = 0;
  let noticed = town.notices.length;
  const step = (dt: number): boolean => {
    ++t;
    for (const text of town.notices.slice(noticed))
      if (/tonight|wave|comes|night/i.test(text) && !/beaten|broken/i.test(text)) tally.warnings.push({ at: town.time, text });
    noticed = town.notices.length;
    if (!wasDown && odin.downedAt >= 0) ++tally.odinDown;
    wasDown = odin.downedAt >= 0;
    const now = new Set<number>();
    for (const p of town.folk) if (isSprout(p) && p.health > 0) now.add(p.id);
    for (const id of living) if (!now.has(id)) ++tally.lost;
    for (const id of now) if (!living.has(id)) ++tally.made;
    living = now;
    // Milestones.
    if (foundingSeat(town)) mark('camp');
    if (town.told.includes('stock-made-tool')) mark('first tool');
    if (town.told.includes('stock-made-weapon')) mark('first weapon');
    if (own(Structure.Watchtower).length) mark('watchtower');
    if (tally.packs) mark('first pack');
    if (tally.waves) mark('first night wave');
    if (tally.warnings.length) mark('first warning');
    if (town.told.includes('odin-band-at-cave')) mark('band at the cave');
    if (sealProgress(town).sealed) mark('first place purified');
    if (seatFallen(town)) mark('SEAT FELL');
    const seatNow = foundingSeat(town);
    if (seatNow) {
      seatLow = Math.min(seatLow, seatNow.health);
      if (t % 10 === 0) nearHigh = Math.max(nearHigh, town.beasts.filter((m) => m.raider && m.health > 0 && distance(m.position, seatNow.center) < 9).length);
    }
    showOffers();
    if (town.time >= nextLog) {
      log.push(line() + `\n      this minute: seat at least ${Math.round(seatLow * 100)}%, raiders within 9 of the seat at most ${nearHigh}`);
      seatLow = 1;
      nearHigh = 0;
      nextLog += 60;
    }
    if (seatFallen(town)) return false;
    run.next();
    return true;
  };
  const finish = () => {
  log.push(line());
  log.push(`warnings: ${tally.warnings.map((w) => `${((w.at - start) / 60).toFixed(1)}m "${w.text}"`).join('; ')}`);
  log.push(`waves left: ${tally.waveAt.map((t) => `${((t - start) / 60).toFixed(1)}m`).join(', ')}`);
  log.push(`Odin struck down ${tally.odinDown} times`);
  };
  return { step, finish, log, marks, tally };
}

