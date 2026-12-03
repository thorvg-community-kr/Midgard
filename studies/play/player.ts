// A player plays a tree-born game from a new game the way the quests lead: Odin walks to trees and gives them life,
// builds a tent, fire, road, yard and store, takes each level's choice, raises the share, digs stone and raises
// watchtowers, and holds the shore: hurt, he goes to the fire and mends. Only what the player has: Odin's walk, Act,
// the build tools within his reach, the share and F. Every minute it logs the state.
// `startPlay` is the player; `play.ts` runs it headless on seeds, `screens.browser.mjs` in the real app.
import { Product, Structure, structureSpec } from '../../packages/engine/src/building-catalog';
import { Activity, type Person } from '../../packages/engine/src/person';
import { distance, point, type Point } from '../../packages/engine/src/geometry';
import { freehandRoad } from '../../packages/engine/src/road-network';
import { treePosition } from '../../packages/engine/src/world-map';
import { newOdinTown, odinOf, walkOdin } from '../../packages/engine/src/odin-player';
import { actOn, performAct } from '../../packages/engine/src/odin-act';
import { isSprout, sproutCount, sproutRoom, sproutRoomLeft, canGiveLife, sproutsByDuty } from '../../packages/engine/src/sprouts';
import { heldGear } from '../../packages/engine/src/sprout-gear';
import { openTypes, pendingPerks, perkOffer, takeOffered } from '../../packages/engine/src/odin-perks';
import { aesirLacks, deferAesir } from '../../packages/engine/src/aesir';
import { affordable, train, trainingCost, trainingOpen, trainingRows } from '../../packages/engine/src/training-ground';
import { rallyBand, setShare } from '../../packages/engine/src/odin-band';
import { GoalBranch, GoalKind, scoutPoint, unsourcedMaterial, buildingUnlock, currentGoal, everyGoal } from '../../packages/engine/src/settlement-progression';
import { isPlayerBuilding } from '../../packages/engine/src/faction';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { settlementMight } from '../../packages/engine/src/town-monsters';
import { enemyAfield } from '../../packages/engine/src/town-encounters';
import { inPlay } from '../../packages/engine/src/play-area';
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
  /** The groups of the stream that set out this minute: their sizes, and their mix as grunt/swarm/brute/spitter. */
  groups: string[];
  /** The home's lowest health over the whole game, in percent. */
  homeLowest: number;
  /** Times Odin stood trapped in a finished building and the study set him free. */
  trapped: number;
}
interface Milestones {
  [name: string]: number;
}

export interface Play {
  /** One step of the player after one step of the clock; advance the study's player. */
  step(dt: number): boolean;
  finish(): void;
  log: string[];
  marks: Milestones;
  tally: Tally;
  quiet: { longest: number; longestAt: number; total: number; over30: number };
}
/** The player of a tree-born game. `app` hands staked sites out; in the real app it is the game itself. */
/** What a study adds to the player: choices it takes first, and a step of its own in the defence's loop. */
export interface PlayExtra {
  prefer?: readonly string[];
  defence?: () => Generator<void>;
  /** When it answers a spot, where the player stands to hold the day (`studies/rounds`): he goes there instead of
   * keeping to the home. */
  formAt?: () => Point | null;
}
export function startPlay(town: Town, app: Pick<GameCommandApp, 'queueWork' | 'dispatchWork'>, lazy = false, extra: PlayExtra = {}): Play {
  const log: string[] = [];
  const odin = odinOf(town)!,
    map = town.world,
    width = map.width();
  const tally: Tally = { packs: 0, inPacks: 0, waves: 0, inWaves: 0, lost: 0, made: 0, warnings: [], waveAt: [], odinDown: 0, groups: [], homeLowest: 100, trapped: 0 };
  const marks: Milestones = {},
    begun = town.time;
  const mark = (name: string) => {
    if (!(name in marks)) marks[name] = +((town.time - begun) / 60).toFixed(1);
  };
  const sendPack = town.sendPack.bind(town);
  town.sendPack = (gate: number, gap?: number, least?: number) => {
    const before = town.beasts.length,
      n = sendPack(gate, gap, least);
    if (n) {
      ++tally.packs;
      tally.inPacks += n;
      const ranks = town.beasts.slice(before).map((m) => m.rank),
        of = (rank: MonsterRank) => ranks.filter((r) => r === rank).length;
      tally.groups.push(`${n}${n > 1 || of(MonsterRank.Grunt) !== 1 ? `[${of(MonsterRank.Grunt)}g${of(MonsterRank.Swarmer)}s${of(MonsterRank.Brute)}b${of(MonsterRank.Spitter)}r]` : ''}`);
    }
    return n;
  };
  // --- what the player sees and does -------------------------------------------------------------------
  const quest = () => everyGoal()[currentGoal(town, GoalBranch.Core)]?.title ?? '(chain done)';
  const own = (kind: Structure, built = true) =>
    town.placed.filter((b) => b.kind === kind && isPlayerBuilding(b) && (!built || b.built()));
  const home = () => town.placed.find(b => isPlayerBuilding(b) && b.built() && [Structure.Tent, Structure.Cottage, Structure.Townhouse, Structure.Manor].includes(b.kind));
  const homeAt = () => home()?.center ?? map.camp();
  /** The nearest tree Odin can give life now, near `from`, on ground someone has seen. */
  const nearestTree = (from: Point, reach = 45): number => {
    let best = -1,
      gap = Infinity;
    for (let y = Math.max(0, Math.floor(from.y - reach)); y < Math.min(width, from.y + reach); ++y)
      for (let x = Math.max(0, Math.floor(from.x - reach)); x < Math.min(width, from.x + reach); ++x) {
        const trees = map.at(x, y).trees;
        if (!trees) continue;
        const cell = y * width + x,
          foot = treePosition(map, x, y, trees - 1);
        // A tree beyond the rim gives nothing: the next one that can is taken.
        if (!map.revealed(foot) || town.folk.some((p) => p.tree === cell) || !canGiveLife(town, cell) || !inPlay(map, foot)) continue;
        const g = distance(from, foot);
        if (g < gap && town.grid.sharesLand(odin.position, town.grid.nearestWalkable(foot))) [gap, best] = [g, cell];
      }
    return best;
  };
  // What Odin took up on his own does not keep the player waiting: Act or a walk takes him off it at once.
  const busyOdin = () => !!town.giving || odin.moving() || odin.ordered || odin.downedAt >= 0;
  function* idle(seconds: number): Generator<void> {
    const until = town.time + seconds;
    while (town.time < until) yield;
  }
  function* walk(at: Point, near = 1.2, most = 90): Generator<void> {
    const goal = town.grid.nearestWalkable(at),
      until = town.time + most;
    // A spot he cannot walk to is given up at once: sent again every tick, he would stand there taking no act of his own.
    if (!walkOdin(town, goal)) return;
    while (town.time < until && distance(odin.position, goal) > near) {
      if (!odin.moving() && !odin.ordered && odin.downedAt < 0 && !walkOdin(town, goal)) return;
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
  /** The ring round the home where a building of `kind` can stand and its door can be reached. */
  const plot = (kind: Structure, near: Point, from = 4): Point | null => {
    for (let r = from; r < 18; r += 0.5)
      for (let a = 0; a < 24; ++a) {
        const at = point(near.x + r * Math.cos((a * Math.PI) / 12 + r), near.y + r * Math.sin((a * Math.PI) / 12 + r));
        const { spot, check } = town.buildingSite(kind, at, 0);
        if (!check.ok) continue;
        const shape = new Building(0, kind, spot.center, spot.angle, 0),
          door = shape.door(),
          base = home();
        // Never over where Odin stands: a building raised round him leaves him on ground nobody can walk.
        if (shape.footprint().contains(odin.position, 1)) continue;
        if (base && !town.grid.path(base.door(), door).length) continue;
        return spot.center;
      }
    return null;
  };
  function* stake(kind: Structure, near: Point, from = 4): Generator<void, Building | null> {
    if (!buildingUnlock(town, kind).available) return null;
    const at = plot(kind, near, from);
    if (!at) return null;
    const { spot, check } = town.buildingSite(kind, at, 0);
    if (new Building(0, kind, spot.center, spot.angle, 0).footprint().contains(odin.position, 1)) return null;
    if (!check.ok || !town.place(kind, spot.center, spot.angle)) return null;
    const site = town.placed.at(-1)!;
    app.queueWork(Activity.Building, site.id);
    return site;
  }
  function* road(): Generator<void, boolean> {
    const base = home();
    if (!base) return false;
    const door = base.door();
    for (let a = 0; a < 16; ++a) {
      const dir = point(Math.cos((a * Math.PI) / 8), Math.sin((a * Math.PI) / 8)),
        stroke = [0, 2, 4, 6, 8, 10].map((s) => point(door.x + dir.x * s, door.y + dir.y * s));
      const path = freehandRoad(stroke, 0.2);
      if (town.canBuildRoad(path).ok && town.buildRoad(path)) {
        app.queueWork(Activity.Roadwork, town.roads().roads().at(-1)!.id);
        return true;
      }
    }
    return false;
  }
  const stepTo = (share: number) => setShare(town, share);
  /** A choice waiting is taken at once: Homes first, then warriors, more from each tree, archers, defences. */
  const choose = () => {
    while (pendingPerks(town)) {
      const offer = perkOffer(town)!;
      // An offer of the Æsir (`aesir.ts`): the god named by `AESIR` (or `none` to pass them by), else the first the
      // stores can pay; with none payable it is put by.
      if (offer.kind === 'aesir') {
        const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}, want = env.AESIR;
        // `AESIR_FREE`: the price is paid into the stores first, so a god's worth is measured apart from the economy.
        if (env.AESIR_FREE && want !== 'none') {
          const card = offer.cards.find((c) => want && c.id.includes(want)) ?? offer.cards[0], stock = town.stock();
          stock.wood += card.cost!.wood;
          stock.stone += card.cost!.stone;
        }
        const payable = offer.cards.map((card, i) => [card, i] as const).filter(([card]) => !aesirLacks(town, card.cost!)),
          named = payable.find(([card]) => want && card.id.includes(want)),
          pick = want === 'none' ? undefined : (named ?? payable[0]);
        if (!pick) {
          deferAesir(town);
          return;
        }
        if (!takeOffered(town, pick[1])) return;
        mark('chose ' + pick[0].id);
        continue;
      }
      const cards = offer.cards.map((card) => card.id),
        // A study may also put cards first through `globalThis.playPrefer`, as the boss study does with Odin's skills.
        // Only workers are open at the start: the first fighting kind offered is taken before anything else.
        first = openTypes(town).length <= 1 ? ['type:warrior', 'type:archer', 'type:mage'] : [],
        pick = [...first, ...(extra.prefer ?? []), ...((globalThis as { playPrefer?: string[] }).playPrefer ?? []), 'set:yards', 'set:homes', 'set:training', 'type:warrior', 'life:more', 'type:archer', 'set:defence'].map((id) => cards.indexOf(id)).find((i) => i >= 0) ?? 0;
      if (!takeOffered(town, pick)) return;
      mark('chose ' + cards[pick]);
    }
  };

  /** Between quests the player keeps the trees giving while there is room, near the home. */
  function* keepGiving(seconds: number): Generator<void> {
    const until = town.time + seconds;
    while (town.time < until) {
      if (sproutRoomLeft(town) > 0 && !busyOdin()) yield* giveLife(home() ? homeAt() : odin.position);
      yield;
    }
  }
  /** Room fills: another tent, if there is none waiting. */
  function* moreRoom(): Generator<void> {
    // A player stakes homes ahead of the room they need: two tents may rise at once, the next staked with eight places left.
    if (sproutRoomLeft(town) > 8 || own(Structure.Tent, false).filter((b) => !b.built()).length >= 2) return;
    if (own(Structure.Cottage, false).some((b) => !b.built())) return;
    yield* stake(Structure.Tent, homeAt(), 5);
  }

  /** Stakes `kind` as soon as it can be, then keeps the trees giving while `waiting` holds. */
  function* until(kind: Structure, waiting: () => boolean): Generator<void> {
    let site: Building | null = own(kind, false)[0] ?? null;
    while (waiting()) {
      if (extra.defence && odin.health >= 0.5) yield* extra.defence();
      if (!site || !town.placed.includes(site)) site = yield* stake(kind, homeAt(), 5);
      yield* moreRoom();
      yield* keepGiving(3);
    }
  }
  function* player(): Generator<void> {
    yield* until(Structure.Tent, () => !home());
    yield* until(Structure.Campfire, () => !own(Structure.Campfire).length);
    yield* road();
    // A stroke refused is tried again, and room keeps growing meanwhile.
    while (!town.network.list.some(r => r.built >= 1)) {
      if (!town.network.list.length) yield* road();
      yield* moreRoom();
      yield* keepGiving(3);
    }
    yield* until(Structure.Lumberyard, () => !own(Structure.Lumberyard).length);
    yield* until(Structure.Storehouse, () => !own(Structure.Storehouse).length);
    yield* moreRoom();
    if (!lazy) {
      stepTo(0.5);
      mark('share 50%');
    }
    // The defence: room, a quarry for stone and towers, the trees kept giving, and Odin kept alive. There is nowhere
    // to march: the horde comes to the shore. Hurt, he goes to the fire and mends before he comes back.
    for (;;) {
      // Fallen, he does nothing more: without this the retreat below never yields once he lies struck down.
      if (odin.downedAt >= 0) {
        yield;
        continue;
      }
      if (extra.defence && odin.health >= 0.5) yield* extra.defence();
      if (odin.health < 0.5 && own(Structure.Campfire).length) {
        const fire = own(Structure.Campfire)[0];
        mark('first retreat to the fire');
        if (!town.band.posted) rallyBand(town);
        yield* walk(fire.center, 1.5, 40);
        const until = town.time + 30;
        while (town.time < until && odin.health < 0.9 && odin.downedAt < 0) yield;
        continue;
      }
      const neck = extra.formAt?.();
      if (neck) {
        if (distance(odin.position, neck) > 2) yield* walk(neck, 1.5, 40);
        else yield* idle(1);
        continue;
      }
      yield* moreRoom();
      if (!lazy) {
        // Stone first, then a tower for every twenty tree children, while there is stone for it.
        if (!own(Structure.Quarry, false).length) yield* stake(Structure.Quarry, homeAt(), 5);
        const towers = own(Structure.Watchtower, false).length;
        if (towers < 1 + Math.floor(sproutCount(town) / 20) && town.stock().stone >= 8 && town.stock().wood >= 18)
          yield* stake(Structure.Watchtower, homeAt(), 4);
        // The training ground, where the tree children grow stronger (the user, 2026-12-02), and its upgrades bought
        // with what the stores hold: health and blows for all first, then each open kind's strength, then the gear,
        // then the areas and masteries, the cheapest first.
        if (!own(Structure.TrainingYard, false).length) yield* stake(Structure.TrainingYard, homeAt(), 6);
        for (let bought = 0; bought < 3 && trainingOpen(town); ++bought) {
          const rows = trainingRows(town).filter((row) => affordable(town, row)),
            rank = (id: string) => (id === 'units:health' || id === 'units:blow' ? 0 : /^units:(warrior|archer|mage)$/.test(id) ? 1 : id === 'units:stone' || id === 'units:iron' ? 2 : 3),
            next = rows.sort((a, b) => rank(a.id) - rank(b.id) || trainingCost(town, a).wood - trainingCost(town, b).wood)[0];
          if (!next || !train(town, next.id)) break;
          mark('trained ' + next.id);
        }
      }
      for (const branch of [GoalBranch.Core, GoalBranch.Trade, GoalBranch.Arms]) {
        const goal = everyGoal()[currentGoal(town, branch)];
        if (goal?.kind === GoalKind.Building && !own(goal.building, false).some((b) => !b.built())) yield* stake(goal.building, homeAt(), 6);
      }
      if (distance(odin.position, homeAt()) > 8) {
        if (!town.band.posted) rallyBand(town);
        yield* walk(homeAt(), 3, 60);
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
      hands = new Map<string, number>(),
      doing = new Map<string, number>();
    for (const p of kids)
      if (!town.band.has(p.id)) doing.set(Activity[p.activity], (doing.get(Activity[p.activity]) ?? 0) + 1);
    for (const p of kids) {
      const held = heldGear(p).map((i) => short(i.id)).join('+') || 'bare';
      const key = (town.band.has(p.id) ? 'F:' : 'W:') + held;
      hands.set(key, (hands.get(key) ?? 0) + 1);
    }
    const base = home(),
      raiders = town.beasts.filter((m) => m.raider && m.health > 0).length,
      nearHome = base ? town.beasts.filter((m) => m.raider && m.health > 0 && distance(m.position, base.center) < 16).length : 0;
    return (
      `${String(Math.round((town.time - start) / 60)).padStart(3)}m d${town.days} ${town.climate().night > 0.5 ? 'night' : 'day  '} | ` +
      `kids ${kids.length}/${sproutRoom(town)} F${duty.follow} W${duty.work} share ${Math.round(town.band.share * 100)}% | ` +
      `lost ${tally.lost} made ${tally.made} | packs ${tally.packs}(${tally.inPacks}) waves ${tally.waves}(${tally.inWaves}) raiders ${raiders} near home ${nearHome} | ` +
      `home ${base ? `${Math.round(base.health * 100)}%` : '-'} | Odin L${odin.level} ${odin.downedAt >= 0 ? 'DOWN' : `${Math.round(odin.health * 100)}%`} | ` +
      `wood ${Math.round(town.stock().wood)} stone ${Math.round(town.stock().stone)} | ${quest()}\n` +
      `      hands: ${[...hands].map(([k, n]) => `${k} ${n}`).join(', ')}\n` +
      `      work: ${[...doing].map(([k, n]) => `${k} ${n}`).join(', ')}\n` +
      `      sites: ${town.placed.filter((b) => isPlayerBuilding(b) && !b.built()).map((b) => `${Structure[b.kind]} ${b.materials.delivered.wood}/${b.materials.required.wood}w ${b.materials.delivered.stone}/${b.materials.required.stone}s`).join(', ') || '-'}`
    );
  };
  const run = player();
  let living = new Set<number>(),
    nextLog = 0,
    homeLow = 1,
    nearHigh = 0;
  let wasDown = false,
    trappedSince = -1;
  let t = 0;
  // Quiet spells: stretches with no enemy on its way or fighting (`enemyAfield`), from a minute into the game (play3).
  const quiet = { since: -1, longest: 0, longestAt: 0, total: 0, over30: 0 };
  const quietEnd = () => {
    if (quiet.since < 0) return;
    const spell = town.time - quiet.since;
    quiet.total += spell;
    if (spell > 30) ++quiet.over30;
    if (spell > quiet.longest) [quiet.longest, quiet.longestAt] = [spell, (quiet.since - start) / 60];
    quiet.since = -1;
  };
  let noticed = town.notices.length;
  const step = (dt: number): boolean => {
    ++t;
    choose();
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
    if (home()) mark('tent');
    if (own(Structure.Campfire).length) mark('campfire');
    if (town.network.list.some((r) => r.built >= 1)) mark('road');
    if (own(Structure.Lumberyard).length) mark('lumberyard');
    if (own(Structure.Quarry).length) mark('quarry');
    if (own(Structure.Storehouse).length) mark('storehouse');
    if (own(Structure.Watchtower).length) mark('watchtower');
    if (tally.packs) mark('first pack');
    if (tally.waves) mark('first night wave');
    if (tally.warnings.length) mark('first warning');
    if (living.size) mark('first tree child');
    const out = town.beasts.some(enemyAfield);
    if (out) mark('first raider');
    if (town.time - start >= 60) {
      if (out) quietEnd();
      else if (quiet.since < 0) quiet.since = town.time;
    }
    const homeNow = home();
    if (homeNow) {
      homeLow = Math.min(homeLow, homeNow.health);
      tally.homeLowest = Math.min(tally.homeLowest, Math.round(homeNow.health * 100));
      if (t % 10 === 0) nearHigh = Math.max(nearHigh, town.beasts.filter((m) => m.raider && m.health > 0 && distance(m.position, homeNow.center) < 9).length);
    }
    if (town.time >= nextLog) {
      log.push(line() + `\n      this minute: home at least ${Math.round(homeLow * 100)}%, raiders within 9 of the home at most ${nearHigh}, might ${Math.round(settlementMight(town))}; groups ${tally.groups.join(' ') || '-'}`);
      tally.groups = [];
      homeLow = 1;
      nearHigh = 0;
      nextLog += 60;
    }
    // A building finished round Odin while he built it leaves him on ground nobody can walk, and nothing in the game
    // frees him (a quarry on seed 42 at 5:40): the study sets him on the nearest open ground and counts it.
    // So does a ring of buildings staked round the spot where he stands (seed 42 at 6:20): asked every five seconds.
    const base = t % 50 ? null : home(),
      penned = !!base && distance(odin.position, base.door()) > 1.5 && !town.grid.path(odin.position, base.door()).length;
    if (!odin.inside && odin.downedAt < 0 && (penned || !town.grid.walkable(odin.position))) {
      if (trappedSince < 0) trappedSince = town.time;
      else if (penned || town.time - trappedSince > 1) {
        odin.position = town.grid.nearestWalkable(penned ? base!.door() : odin.position);
        odin.path = [];
        ++tally.trapped;
        trappedSince = -1;
      }
    } else trappedSince = -1;
    run.next();
    return true;
  };
  const finish = () => {
  quietEnd();
  log.push(line());
  log.push(`quiet from minute 1: longest ${quiet.longest.toFixed(0)} s at ${quiet.longestAt.toFixed(1)}m, total ${quiet.total.toFixed(0)} s, spells over 30 s ${quiet.over30}`);
  log.push(`warnings: ${tally.warnings.map((w) => `${((w.at - start) / 60).toFixed(1)}m "${w.text}"`).join('; ')}`);
  log.push(`waves left: ${tally.waveAt.map((t) => `${((t - start) / 60).toFixed(1)}m`).join(', ')}`);
  log.push(`Odin struck down ${tally.odinDown} times`);
  };
  return { step, finish, log, marks, tally, quiet };
}

