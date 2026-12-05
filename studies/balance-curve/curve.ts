// The campaign in three steps (`campaign-steps.ts`) played by the scripted player of `studies/play`, who does at each
// dawn what a player does: gives life until the room is full (the play script's own Act), stakes (its own), merges every
// four of a kind and tier by hand (`mergeByHand`), places every fighting kind and half the workers as one block at the
// foot of the saddle's descent facing the way in (`placeGroup`), and then begins the day; in the battle Odin stands just
// behind the line and walks out of every mark laid under him. `--neck` places the line where the old script did, at
// the field's neck (0.45 of the way from the home to the way in); `--no-merge` never merges.
//   node studies/foe-families/run.mjs campaign [seed ...] [--minutes=N] [--from=DAY] [--kids=N]
// `--from` jumps to that day: the day before is kept as reached, Odin is given the levels a run has by then and the
// settlement `--kids` tree children of every kind about its start, so steps 2 and 3 are reached quickly. Without it
// the run is honest from day 1. With `--user` the set the user plays is on (merge, random births, Odin's skills).
// `--save=FILE --save-after=DAY` saves the honest run once day DAY is held (at the next breather) and plays on;
// `--load=FILE` resumes from such a save (one seed), so the later steps can be iterated on a settlement that earned
// them. A save keeps what the game saves: the scripted player starts again on it, and the dials of the run are the
// ones given now. `--dials=roundHarden:0.1,...` sets any of the invasion's dials; `--families=1.35,1.1` the frost's and
// the fire's toughness; `--boss-health=3` the step bosses' share.
import { criesLetOut } from '../../packages/engine/src/giant-cry';
import { Structure, structureSpec } from '../../packages/engine/src/building-catalog';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { isPlayerBuilding } from '../../packages/engine/src/faction';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { point, type Point } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { playArea } from '../../packages/engine/src/play-area';
import { beginDay, roundOutlook, roundRules } from '../../packages/engine/src/raid-rounds';
import { isSprout, makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { clearPaint, paintCells } from '../../packages/engine/src/formation-paint';
import { mergeByHand, sproutTier } from '../../packages/engine/src/sprout-merge';
import { canGiveLife, sproutRoom, sproutRoomLeft } from '../../packages/engine/src/sprouts';
import { chooseBirth } from '../../packages/engine/src/unit-types';
import { actOn, performAct } from '../../packages/engine/src/odin-act';
import { inPlay } from '../../packages/engine/src/play-area';
import { treePosition } from '../../packages/engine/src/world-map';
import { unitTypeOf } from '../../packages/engine/src/unit-types';
import { settlementMight } from '../../packages/engine/src/town-monsters';
import { gainExperience } from '../../packages/engine/src/level-up';
import { stepNames, stepOfDay } from '../../packages/engine/src/campaign-steps';
import { commands, startPlay } from '../play/player';
import { CombatCue } from '../../packages/engine/src/combat-events';
import { distance } from '../../packages/engine/src/geometry';
import { walkOdin } from '../../packages/engine/src/odin-player';
import { bossAfield, bossName, bossRules } from '../../packages/engine/src/boss-raids';
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeTown, encodeTown } from '../../packages/engine/src/save-game';
import { settleFoundingLevels } from '../../packages/engine/src/level-up';
import { ensureOdin } from '../../packages/engine/src/odin-player';
import { spotVolcano } from '../../packages/engine/src/town-vision';
import { Town } from '../../packages/engine/src/town';
import { startAtDay } from '../../packages/engine/src/day-start';
import { refreshPerks } from '../../packages/engine/src/odin-perks';
import { earlyRaiders, setInvasionDials, siegeRaids } from '../../packages/engine/src/raid-progression';
import { familyRules, Family, stepRules } from '../../packages/engine/src/campaign-steps';
import { insideShape, liveMarks, markRules, type DangerMark } from '../../packages/engine/src/danger-marks';
import { browRules } from '../../packages/engine/src/brow-shape';
import { TreeWorkKind } from '../../packages/engine/src/person';
import { rankRules } from '../../packages/engine/src/monster-ranks';
import { foeLook, FoeBody } from '../../packages/engine/src/campaign-steps';
import { hardnessNow, pressure, pressToughness, pressBrutes } from '../../packages/engine/src/raid-progression';
import { foeSkillRules } from '../../packages/engine/src/foe-skills';
import * as stepsMod from '../../packages/engine/src/campaign-steps';
import { sproutRoom } from '../../packages/engine/src/sprouts';
import { perkRules } from '../../packages/engine/src/odin-perks';
import { sproutRules } from '../../packages/engine/src/sprout-rules';


const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(flag('minutes') ?? 90),
  from = Number(flag('from') ?? 1),
  kids = Number(flag('kids') ?? 60),
  dodge = !args.includes('--no-dodge'),
  // `--back=N`: Odin stands N tiles behind the line in the battle (1.5 by default).
  back = Number(flag('back') ?? 1.5),
  // `--all-workers` places every worker in the line, not half.
  allWorkers = args.includes('--all-workers'),
  saveTo = flag('save'),
  saveAfter = Number(flag('save-after') ?? 10),
  loadFrom = flag('load'),
  // `--worker-share=0.5`: the player keeps this share of its tree children workers (a third by default).
  workerShare = Number(flag('worker-share') ?? 1 / 3),
  dt = 0.1;
/** As the game loads a save (`loadSavedTown` in `game-application.ts`), without the app. */
function loadSaved(encoded: string): Town {
  const town = decodeTown(encoded, (map) => new Town(map, 176, true));
  spotVolcano(town, town.map().sights());
  ensureOdin(town);
  settleFoundingLevels(town);
  return town;
}
for (const kv of (flag('dials') ?? '').split(',').filter(Boolean)) setInvasionDials({ [kv.split(':')[0]]: Number(kv.split(':')[1]) });
if (flag('families')) {
  const [frost, fire] = flag('families')!.split(',').map(Number);
  familyRules[Family.Frost].health = frost;
  familyRules[Family.Fire].health = fire;
}
if (flag('boss-health')) stepRules.bossHealth = Number(flag('boss-health'));
{
  const tables: Record<string, any> = { siegeRaids, roundRules, stepRules, rankRules, earlyRaiders, bossRules, foeSkillRules, perkRules, sproutRules, familyRules };
  for (const kv of (flag('ovr') ?? '').split('/').filter(Boolean)) {
    const [path, v] = kv.split(':'), keys = path.split('.');
    if (keys[0] === 'dials') { setInvasionDials({ [keys[1]]: Number(v) }); continue; }
    if (keys[0] === 'dayLengths') { (stepsMod.dayLengths as number[])[Number(keys[1])] = Number(v); continue; }
    let o = tables[keys[0]];
    for (const k of keys.slice(1, -1)) o = o[k];
    o[keys.at(-1)!] = Number(v);
  }
}
// `--no-line` places nobody (as the study did before: it waited for a phase the days no longer have); `--no-step-out`
// leaves the tree children standing in a mark (`markRules.step`).
if (args.includes('--no-step-out')) markRules.step = false;
// `--old-dodge`: the step out as it was before 2026-12-03 (no reaction, no hold at the edge, no cut swing, a walk).
if (args.includes('--old-dodge')) Object.assign(markRules, { wary: 0, react: 0, reactMore: 0, cut: false, run: false });
// `--boss=health:450,grow:1.5` sets any number of the bosses' table (`bossRules`).
for (const kv of (flag('boss') ?? '').split(',').filter(Boolean)) (bossRules as unknown as Record<string, number>)[kv.split(':')[0]] = Number(kv.split(':')[1]);
// `--raids=flowMight:0.05` sets any number of `siegeRaids`.
for (const kv of (flag('raids') ?? '').split(',').filter(Boolean)) (siegeRaids as unknown as Record<string, number>)[kv.split(':')[0]] = Number(kv.split(':')[1]);

// `--early=first:1`, `--ranks=swarmerHealth:0.4` and `--round=fillFirst:36` set any number of `earlyRaiders`,
// `rankRules` and `roundRules`.
for (const kv of (flag('early') ?? '').split(',').filter(Boolean)) (earlyRaiders as unknown as Record<string, number>)[kv.split(':')[0]] = Number(kv.split(':')[1]);
for (const kv of (flag('ranks') ?? '').split(',').filter(Boolean)) (rankRules as unknown as Record<string, number>)[kv.split(':')[0]] = Number(kv.split(':')[1]);
for (const kv of (flag('round') ?? '').split(',').filter(Boolean)) (roundRules as unknown as Record<string, number>)[kv.split(':')[0]] = Number(kv.split(':')[1]);

// `--old-stone`: the heaps of stone as they were before 2026-12-02 (`browRules.stone`), to compare what is quarried.
if (args.includes('--old-stone')) Object.assign(browRules.stone, { lake: { du: 0.5, dv: -5, r: 3.2 }, right: { v: -9, in: 3, r: 3.2 }, left: { v: 2, in: 3, r: -9 }, cut: 0.45 });
interface Day { n: number; at: number; size: number; took: number; lost: number; odinLow: number; level: number; woodIn: number; woodOut: number; stoneIn: number; stoneOut: number }
function playSeed(seed: number) {
  // Where the line was drawn again to meet a boss that came past it (a player draws the formation where it fights).
  let chase: Point | null = null;
  const off = Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false]));
  // `--arena` plays on Ymir's brow (`brow-shaping.ts`).
  // The user's set: the campaign, merging, random births, Odin's skills, the kinds' upgrades, on Ymir's brow (`--old-map`
  // plays the old shore).
  setExperiments({ ...(args.includes('--user') ? { ...off, steps: true, odinSkills: true, merge: true, randomBirth: true, kindUpgrades: true } : { ...off, steps: true }), giantCry: !args.includes('--no-cry'), arena: !args.includes('--old-map'), sideMap: args.includes('--map=2') });
  const town: Town = loadFrom ? loadSaved(readFileSync(loadFrom, 'utf8')) : newOdinTown(seed),
    app = commands(town),
    odin = odinOf(town)!,
    area = playArea(town.world),
    gate = area.entries[area.way]?.gate,
    home = () => town.placed.find((b) => isPlayerBuilding(b) && b.built() && b.kind === Structure.Tent)?.center ?? town.world.camp(),
    neck = (): Point | null => {
      if (!gate) return null;
      const h = home(), at = point(h.x + (gate.x - h.x) * 0.45, h.y + (gate.y - h.y) * 0.45);
      return town.grid.nearestWalkable(at);
    },
    // The foot of the saddle's descent: five tiles in from the way in, toward the home.
    foot = (): Point | null => {
      if (!gate) return null;
      const h = home(), d = Math.hypot(h.x - gate.x, h.y - gate.y) || 1;
      return town.grid.nearestWalkable(point(gate.x + ((h.x - gate.x) / d) * 5, gate.y + ((h.y - gate.y) / d) * 5));
    },
    lineAt = () => chase ?? (args.includes('--neck') ? neck() : foot()),
    // In the battle Odin stands a step and a half behind the line's middle.
    formAt = () => {
      const o = roundOutlook(town), at = lineAt();
      if (!o || !at || !gate || (o.phase !== 'round' && o.phase !== 'dusk')) return null;
      const d = Math.hypot(at.x - gate.x, at.y - gate.y) || 1;
      return town.grid.nearestWalkable(point(at.x + ((at.x - gate.x) / d) * back, at.y + ((at.y - gate.y) / d) * back));
    },
    // At dawn Odin gives life to the nearest tree he can, one after another, while there is room (what a player's marks
    // on the trees make him do, `markTree` in `placement-mode.ts`).
    giveNext = (): void => {
      if (town.giving || odin.moving() || odin.ordered || sproutRoomLeft(town) <= 0) return;
      const map = town.world, from = home(), width = map.width;
      let best = -1, gap = Infinity;
      for (let y = Math.max(0, Math.floor(from.y - 30)); y < Math.min(map.height, from.y + 30); ++y)
        for (let x = Math.max(0, Math.floor(from.x - 30)); x < Math.min(width, from.x + 30); ++x) {
          const trees = map.at(x, y).trees;
          if (!trees) continue;
          const cell = y * width + x, at = treePosition(map, x, y, trees - 1), g = Math.hypot(at.x - from.x, at.y - from.y);
          if (g < gap && inPlay(map, at) && canGiveLife(town, cell)) [gap, best] = [g, cell];
        }
      const act = best >= 0 ? actOn(town, 'tree', best) : null;
      if (act?.kind === 'wake') performAct(town, act);
    },
    // Every four of a kind and tier made one, by hand, as long as fours are left.
    mergeAll = (): number => {
      if (args.includes('--no-merge')) return 0;
      let n = 0;
      for (let pass = 0; pass < 60; ++pass) {
        const groups = new Map<string, number[]>();
        for (const p of town.folk)
          if (isSprout(p) && p.health >= 0.5 && sproutTier(p) < 3) {
            const key = `${unitTypeOf(p)}:${sproutTier(p)}`;
            groups.set(key, [...(groups.get(key) ?? []), p.id]);
          }
        const four = [...groups.values()].find((ids) => ids.length >= 4);
        if (!four || mergeByHand(town, four[0], four[1]) !== 'merged') break;
        ++n;
      }
      return n;
    },
    // The formation is painted (`formation-paint.ts`): a row of eight tiles across the way for each fighting kind,
    // blades in front, bows and staffs a tile behind. Workers are never placed.
    placeLine = () => {
      const at = lineAt();
      if (!at || !gate) return;
      const h = home(), along = Math.atan2(gate.y - h.y, gate.x - h.x), width = town.world.width();
      // Warriors (maul warriors among them since the breaker was folded in) hold the whole front.
      ([['warrior', 0, 0, 16], ['archer', 1.2, -4, 8], ['mage', 1.2, 4, 8]] as const).forEach(([kind, back, side, span]) => {
        const cells: number[] = [];
        for (let i = 0; i < span; ++i)
          cells.push(Math.floor(at.y - Math.sin(along) * back + Math.sin(along + Math.PI / 2) * (side + i - span / 2)) * width +
            Math.floor(at.x - Math.cos(along) * back + Math.cos(along + Math.PI / 2) * (side + i - span / 2)));
        paintCells(town, kind, cells);
      });
    };
  // `--setup`: the debug day jump's own dawn of day `from` (`startAtDay`), and the run ends when the next day begins:
  // what Odin earned over that one day, its night included (levels, points, bosses).
  if (args.includes('--setup')) {
    startAtDay(town, from);
    // `--strip=units:,odin:`: the set-up's choices of those rows are taken back; `--add=units:health*3,...` adds some.
    const strip = (flag('strip') ?? '').split(',').filter(Boolean);
    if (strip.length) town.told = town.told.filter((e) => !strip.some((s) => e.startsWith('perk:' + s) || e.startsWith('train:' + s)));
    for (const kv of (flag('add') ?? '').split(',').filter(Boolean)) {
      const [id, n] = kv.split('*');
      for (let i = 0; i < Number(n ?? 1); ++i) town.told.push('perk:' + id);
    }
    refreshPerks(town);
    // `--extra=N`: N more tree children of every fighting kind about the start, so the day's whole horde is felled
    // and what it teaches is the day's whole worth.
    const camp = town.world.camp(), types = ['warrior', 'archer', 'mage', 'warrior'] as const, extra = Number(flag('extra') ?? 0);
    for (let i = 0; i < extra; ++i)
      makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(camp.x + (i % 10) * 0.5 - 2.5, camp.y + Math.floor(i / 10) * 0.5 - 2)), types[i % types.length]);
  } else if (from > 1) {
    town.told.push(`round:${from - 1}`);
    // What a run brings to that day: Odin's levels and a settlement of every kind (the run's own choices are not made).
    for (let i = 0; i < from * 3; ++i) gainExperience(town, odin, odin.experienceToNextLevel());
    const camp = town.world.camp(), types = ['warrior', 'archer', 'mage', 'warrior', 'worker'] as const;
    for (let i = 0; i < kids; ++i)
      makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(camp.x + (i % 8) * 0.5 - 2, camp.y + Math.floor(i / 8) * 0.5 - 2)), types[i % types.length]);
  }
  if (!args.includes('--setup') && flag('add')) {
    for (const kv of flag('add')!.split(',').filter(Boolean)) {
      const [id, n] = kv.split('*');
      for (let i = 0; i < Number(n ?? 1); ++i) town.told.push('perk:' + id);
    }
    refreshPerks(town);
  }
  const play = startPlay(town, app, false, { formAt }), begun = town.time;
  const days: Day[] = [];
  let killed = 0;
  const pending: { mark: DangerMark; first: number }[] = [], caught = { marks: 0, first: 0, last: 0 }, known = new WeakSet<DangerMark>();
  const insideMark = (m: DangerMark) => town.folk.filter((p) => isSprout(p) && p.health > 0 && !p.inside && insideShape(m.shape, p.position)).length;
  let rocksBroken = 0, seenWork = -1n;
  let saved = false, lastCount = -1, lastGrowth = 0, merged = 0;
  const sproutCount = () => town.folk.filter((p) => isSprout(p) && p.health > 0).length;
  const bosses = new Map<number, { name: string; day: number; from: number; health: number; fell: number; slams: number; lines: number; ref: { health: number } }>();
  let lastWood = town.stock().wood, lastStone = town.stock().stone;
  const firstBuilt = new Map<Structure, number>();
  let placedFor = -1, phase = '', cur: Day | null = null, lost0 = 0, end = 'time', seen = -1n, dodged = 0;
  const steps = Math.round((minutes * 60) / dt);
  const level0 = odin.level, xp0 = odin.experience;
  let bossLevels = 0, oneDay = '';
  // `--setup`: when each level came in the day's battle (its round and dusk), and the battle's numbers.
  const levelAt: number[] = [], afield: number[] = [];
  let battleFrom = -1, battleKills0 = 0, battleEnd = -1, battleKills = 0, battlePoints0 = 0, battlePoints = 0;
  // Blows a raider of each rank took from Odin's side before it fell, and how long a tree child lived once first struck.
  const rankOf = new Map<number, number>(), blowsOn = new Map<number, number>(), firstStruck = new Map<number, number>(),
    killBlows: Record<number, number[]> = {}, lifeStruck: number[] = [];
  let seenBlow = -1n;
  const RN = ['grunt', 'brute', 'stalker', 'guardian', 'swarm', 'spitter', 'den'], BN = ['thought', 'wolf', 'soldier', 'giant', 'lord', 'king', 'captain', 'surtr'];
  type DS = { set: Record<string, number>; look: Record<string, number>; afield: Record<string, number>; samples: number; hpIn: number; dealt: number; battleS: number;
    dawnKids: number; duskKids: number; room: number; levelDawn: number; levelEnd: number; odinLow: number; felled0: number; felled: number; duskAt: number; clearAt: number;
    hard: number[]; pTough: number[]; pBrute: number[]; press: number[]; lostTo: Record<string, number>; rangedHits: number; meleeHitsSpitter: number; spitDist: number[] };
  const DSm = new Map<number, DS>(), track = new Map<number, { rank: string; day: number; born: number; hp: number; dead: number }>(), lives: Record<string, number[]> = {};
  const dsOf = (d: number): DS => { let x = DSm.get(d); if (!x) DSm.set(d, x = { set: {}, look: {}, afield: {}, samples: 0, hpIn: 0, dealt: 0, battleS: 0, dawnKids: -1, duskKids: -1, room: 0, levelDawn: 0, levelEnd: 0, odinLow: 1, felled0: town.chronicle.monstersSlain, felled: 0, duskAt: -1, clearAt: -1, hard: [], pTough: [], pBrute: [], press: [], lostTo: {}, rangedHits: 0, meleeHitsSpitter: 0, spitDist: [] }); return x; };
  let seenHit2 = -1n, prevPhase2 = '';
  const points = () => odin.experienceForLevels(level0, odin.level - level0) + odin.experience;
  for (let t = 1; t <= steps; ++t) {
    if (args.includes('--setup') && (roundOutlook(town)?.round ?? 0) > from) {
      oneDay = `day ${from}: L${level0} -> L${odin.level} (+${odin.level - level0}, ${bossLevels} from bosses), ${Math.round(odin.experienceForLevels(level0, odin.level - level0) + odin.experience - xp0)} points`;
      break;
    }
    // A worker while workers are fewer than their share, else a fighter (what the player's toggle does).
    if (t % 10 === 0) {
      const kids = town.folk.filter((p) => isSprout(p) && p.health > 0),
        workers = kids.filter((p) => unitTypeOf(p) === 'worker').length;
      chooseBirth(town, workers < Math.max(3, kids.length * workerShare) || town.stock().wood < 12 ? 'worker' : 'fighter');
    }
    // Honest runs: `--strip=` takes back every choice of those rows as it is made (the level is spent on nothing), and
    // `--add=` gives some at the start (below).
    if (!args.includes('--setup') && flag('strip') && t % 10 === 0) {
      const strip = flag('strip')!.split(',').filter(Boolean), hit = (e: string) => strip.some((x) => e.startsWith('perk:' + x) || e.startsWith('train:' + x));
      if (town.told.some(hit)) {
        town.told = town.told.map((e) => (hit(e) ? 'perk:spent' : e));
        refreshPerks(town);
      }
    }
    town.advance(dt);
    app.dispatchWork();
    play.step(dt);
    const o = roundOutlook(town), now = town.time - begun;
    if (o && o.round >= 1) {
      const day = o.round, D = dsOf(day), kidsNow = town.folk.filter((p) => isSprout(p) && p.health > 0).length;
      if (o.phase === 'round' && D.dawnKids < 0) { D.dawnKids = kidsNow; D.levelDawn = odin.level; D.felled0 = town.chronicle.monstersSlain; }
      if (o.phase !== prevPhase2) {
        if (o.phase === 'dusk' || (prevPhase2 === 'round' && o.phase !== 'round')) { if (D.duskAt < 0) { D.duskAt = town.time; D.duskKids = kidsNow; } }
        if ((o.phase === 'night' || o.phase === 'dawn') && (prevPhase2 === 'dusk' || prevPhase2 === 'round')) { D.clearAt = town.time; D.levelEnd = odin.level; D.felled = town.chronicle.monstersSlain - D.felled0; D.room = sproutRoom(town); }
        prevPhase2 = o.phase;
      }
      const fighting = o.phase === 'round' || o.phase === 'dusk';
      if (fighting) { D.odinLow = Math.min(D.odinLow, odin.health); D.battleS += dt; }
      for (const m of town.beasts) {
        if (!m.raider) continue;
        let tr = track.get(m.id);
        if (!tr) {
          const boss = m.rank === 3, look = foeLook(town, m), key = boss ? 'boss' : RN[m.rank];
          tr = { rank: key, day, born: town.time, hp: m.health, dead: -1 }; track.set(m.id, tr);
          D.set[key] = (D.set[key] ?? 0) + 1;
          if (!boss) { const lk = (m.rank === 5 ? 'archer-' : '') + BN[look.body]; D.look[lk] = (D.look[lk] ?? 0) + 1; }
          D.hpIn += m.health; D.hard.push(hardnessNow(town)); D.pTough.push(pressToughness(town)); D.pBrute.push(pressBrutes(town)); D.press.push(pressure(town));
        }
        if (m.health < tr.hp) { D.dealt += tr.hp - m.health; }
        tr.hp = m.health;
        if (m.health <= 0 && tr.dead < 0) { tr.dead = town.time; (lives[tr.rank] ??= []).push(town.time - tr.born); }
      }
      for (const [id, tr] of track) if (tr.dead < 0 && !town.beasts.some((m) => m.id === id)) { if (tr.hp > 0) { tr.dead = town.time; } }
      if (fighting && Math.round(town.time / dt) % 10 === 0) {
        ++D.samples;
        for (const m of town.beasts) if (m.raider && m.health > 0) { const k = m.rank === 3 ? 'boss' : RN[m.rank]; D.afield[k] = (D.afield[k] ?? 0) + 1; }
      }
      for (const h of town.blows) {
        if (h.serial <= seenHit2) continue;
        seenHit2 = h.serial;
        if (!h.onPerson || h.damage <= 0) continue;
        let best: any = null, g = 1.4;
        for (const m of town.beasts) if (m.raider) { const d = distance(m.position, h.from); if (d < g) [g, best] = [d, m]; }
        const k = best ? (best.rank === 3 ? 'boss' : RN[best.rank]) : 'other';
        D.lostTo[k] = (D.lostTo[k] ?? 0) + h.damage;
        if (best?.rank === 5) { if (h.ranged) { ++D.rangedHits; D.spitDist.push(distance(h.from, h.to)); } else ++D.meleeHitsSpitter; }
      }
    }
    if (args.includes('--one') && o) { if (o.phase === 'round') (globalThis as any).__fought = true; else if ((globalThis as any).__fought && (o.phase === 'night' || o.phase === 'dawn')) break; }
    for (const w of town.timberEvents) if (w.serial > seenWork) { seenWork = w.serial; if (w.kind === TreeWorkKind.Shatter) ++rocksBroken; }
    // The day waits on the player at dawn (`beginDay`): the scripted player begins it as `studies/rounds/measure.ts` does.
    // Dawn (and a rest day): give life until the room is full or nothing more is given for a while (the play script's
    // own Act), merge, place, then begin the day.
    if (o && (o.phase === 'dawn' || o.phase === 'rest')) {
      giveNext();
      if (sproutCount() !== lastCount) [lastCount, lastGrowth] = [sproutCount(), o.since];
      const ready = o.since >= 10 && (sproutRoomLeft(town) === 0 || o.since - lastGrowth >= 8);
      if (o.phase === 'dawn' && (ready || o.since >= 90)) {
        merged += mergeAll();
        if (!args.includes('--no-line')) placeLine();
        beginDay(town);
      }
    }
    // The dawn no longer stands (it begins the day by itself), so the line is painted at the first battle and every
    // four of a kind are merged as each day begins.
    if (o && o.phase === 'round' && placedFor !== o.round) {
      merged += mergeAll();
      if (placedFor < 0 && !args.includes('--no-line')) placeLine();
      placedFor = o.round;
    }
    // The player sees a mark under Odin (a boss's slam, Surtr's line) and walks him out of it, as `studies/boss` does.
    // Each boss: when it came, its health, how long it lived, its slams and (Surtr's) lines of marks.
    const boss = bossAfield(town);
    if (boss && !bosses.has(boss.id)) {
      // The way it came by: the entry whose mouth is nearest where it set out.
      const way = area.entries.reduce((k, e, i) => (distance(e.mouth, boss.position) < distance(area.entries[k].mouth, boss.position) ? i : k), 0);
      bosses.set(boss.id, { name: `${bossName(town, boss)}${way === area.way ? '' : ' (by another way)'}`, day: o?.round ?? 0, from: now, health: boss.vigor, fell: -1, slams: 0, lines: 0, ref: boss });
    }
    for (const b of bosses.values()) if (b.fell < 0 && b.ref.health <= 0) b.fell = now;
    // A boss come more than eight tiles past the line: the line is drawn again round it every five seconds, and back at
    // its foot once it falls (`--no-chase` leaves it).
    if (!args.includes('--no-chase') && placedFor >= 0 && t % 50 === 0) {
      const at = boss && inPlay(town.world, boss.position) ? boss.position : null,
        redraw = at ? distance(at, chase ?? foot() ?? at) > 8 : !!chase;
      if (redraw) {
        chase = at ? town.grid.nearestWalkable(at) : null;
        clearPaint(town);
        placeLine();
      }
    }
    for (const m of town.beasts) if (m.raider && !rankOf.has(m.id)) rankOf.set(m.id, m.rank);
    for (const h of town.blows) {
      if (h.serial <= seenBlow) continue;
      seenBlow = h.serial;
      if (!h.onPerson && (h.creature ?? -1) >= 0 && h.damage > 0) blowsOn.set(h.creature!, (blowsOn.get(h.creature!) ?? 0) + 1);
      if (h.onPerson && h.damage > 0 && h.person >= 0 && h.person !== odin.id && !firstStruck.has(h.person)) firstStruck.set(h.person, town.time);
    }
    for (const event of town.events) {
      if (event.serial <= seen) continue;
      if (event.cue === CombatCue.Kill && rankOf.has(event.creature)) (killBlows[rankOf.get(event.creature)!] ??= []).push(blowsOn.get(event.creature) ?? 0);
      if (event.cue === CombatCue.SproutLost && firstStruck.has(event.person)) lifeStruck.push(town.time - firstStruck.get(event.person)!);
      seen = event.serial;
      if ((event.cue === CombatCue.Telegraph || event.cue === CombatCue.Slam) && bossAfield(town)) { const k = (event as any).text ?? (event.cue === CombatCue.Telegraph ? 'boss:slam' : ''); if (k && event.cue === CombatCue.Telegraph) ((globalThis as any).__pat ??= {})[k] = (((globalThis as any).__pat ??= {})[k] ?? 0) + 1; }
      // Struck down (merged ones are not: `play.tally.lost` counts those too).
      if (event.cue === CombatCue.SproutLost) ++killed;
      if (event.cue === CombatCue.Kill && bosses.has(event.creature)) ++bossLevels;
      if (event.cue === CombatCue.LevelUp && (o?.phase === 'round' || o?.phase === 'dusk')) levelAt.push(town.time);
      const b = boss && bosses.get(boss.id);
      if (b && event.cue === CombatCue.Slam && event.creature === boss.id) ++b.slams;
      // Surtr's line is six marks laid at once, each its own telegraph with no creature.
      if (b && event.cue === CombatCue.Telegraph && event.creature === -1) ++b.lines;
      if (!dodge || event.cue !== CombatCue.Telegraph || distance(odin.position, event.position) > event.radius + 0.3) continue;
      const from = town.creature(event.creature)?.position ?? event.position,
        away = Math.atan2(odin.position.y - from.y, odin.position.x - from.x);
      for (const turn of [Math.PI / 2, -Math.PI / 2, 0, 0.8, -0.8, Math.PI]) {
        const goal = town.grid.nearestWalkable(point(event.position.x + Math.cos(away + turn) * (event.radius + 1.2), event.position.y + Math.sin(away + turn) * (event.radius + 1.2)));
        if (distance(goal, event.position) > event.radius && walkOdin(town, goal)) {
          ++dodged;
          break;
        }
      }
    }
    // Every mark that fills (its own shape, `danger-marks.ts`): the tree children inside it when it is laid, and when it
    // strikes. Burning ground that lingers is left out.
    for (const m of liveMarks(town, town.time))
      if (!known.has(m)) {
        known.add(m);
        if (m.until - m.at < 3) pending.push({ mark: m, first: insideMark(m) });
      }
    for (let i = pending.length - 1; i >= 0; --i)
      if (town.time + dt > pending[i].mark.until) {
        const m = pending.splice(i, 1)[0];
        if (m.first) [caught.marks, caught.first, caught.last] = [caught.marks + 1, caught.first + m.first, caught.last + insideMark(m.mark)];
      }
    if (saveTo && !saved && o?.phase === 'dawn' && o.round >= saveAfter) {
      saved = true;
      writeFileSync(saveTo, encodeTown(town));
      console.log(`  saved after day ${o.round} at ${mmss(now)}`);
    }
    if (o && o.phase !== phase) {
      if (o.phase === 'round') {
        if (cur && cur.took < 0) [cur.took, cur.lost, cur.level] = [now - cur.at, killed - lost0, odin.level];
        cur = { n: o.round, at: now, size: o.left, took: -1, lost: 0, odinLow: 1, level: 0, woodIn: 0, woodOut: 0, stoneIn: 0, stoneOut: 0 };
        lost0 = killed;
        days.push(cur);
        if (args.includes('--live')) console.log(`  s${seed} day ${cur.n} at ${mmss(now)} size ${cur.size} kids ${town.folk.filter((p) => isSprout(p) && p.health > 0).length} L${odin.level} might ${Math.round(settlementMight(town))} rocks broken ${rocksBroken} stone ${Math.round(town.stock().stone)} wood ${Math.round(town.stock().wood)} room ${sproutRoom(town)}`);
      } else if (cur && cur.took < 0 && (o.phase === 'dawn' || o.phase === 'rest' || o.phase === 'night')) {
        // A day is counted from its battle to the next dawn: its dusk and night fight with it.
        cur.took = now - cur.at;
        cur.lost = killed - lost0;
        cur.level = odin.level;
      }
      phase = o.phase;
    }
    if (cur && cur.took < 0) cur.odinLow = Math.min(cur.odinLow, odin.health);
    // What came into the stores and went out of them, day by day (its night with it), and when each kind of building
    // first stood.
    {
      const stock = town.stock(), dw = stock.wood - lastWood, ds = stock.stone - lastStone;
      if (cur) {
        if (dw > 0) cur.woodIn += dw; else cur.woodOut -= dw;
        if (ds > 0) cur.stoneIn += ds; else cur.stoneOut -= ds;
      }
      [lastWood, lastStone] = [stock.wood, stock.stone];
      for (const b of town.placed)
        if (isPlayerBuilding(b) && b.built() && !firstBuilt.has(b.kind)) firstBuilt.set(b.kind, now);
    }
    if (o && (o.phase === 'round' || o.phase === 'dusk')) {
      if (battleFrom < 0) [battleFrom, battleKills0, battlePoints0] = [town.time, town.chronicle.monstersSlain, points()];
      [battleEnd, battleKills, battlePoints] = [town.time, town.chronicle.monstersSlain, points()];
      if (t % 10 === 0) afield.push(town.beasts.filter((m) => m.raider && m.health > 0).length);
      if (args.includes('--trace') && t % 100 === 0) {
        const kinds: Record<string, number> = {};
        for (const p of town.folk) if (isSprout(p) && p.health > 0) kinds[unitTypeOf(p)] = (kinds[unitTypeOf(p)] ?? 0) + 1;
        const live = town.beasts.filter((m) => m.raider && m.health > 0), near = live.filter((m) => inPlay(town.world, m.position)).length;
        const bb = bossAfield(town), la = lineAt();
        if (bb && la) console.log(`   boss hp ${Math.round(bb.health)} ${Math.round(distance(bb.position, la))} tiles from the line, ${Math.round(distance(bb.position, odin.position))} from Odin, ${town.folk.filter((p) => isSprout(p) && p.health > 0 && distance(p.position, bb.position) < 3).length} children within 3`);
        console.log(`   ${o.phase} ${Math.round(town.time - battleFrom)}s afield ${live.length} (in play ${near}) hp ${live[0]?.health.toFixed(2)} felled ${town.chronicle.monstersSlain - battleKills0} kids ${JSON.stringify(kinds)} L${odin.level} Odin ${Math.round(odin.health * 100)}%`);
      }
    }
    const saga = sagaState(town);
    if (saga !== Saga.Playing) {
      end = saga === Saga.Won ? `won at ${mmss(now)}` : saga === Saga.Alone ? `Odin left alone at ${mmss(now)}` : `Odin fell at ${mmss(now)}`;
      if (cur && cur.took < 0) [cur.took, cur.lost, cur.level] = [now - cur.at, killed - lost0, odin.level];
      break;
    }
  }
  if (args.includes('--setup') && !oneDay)
    oneDay = `day ${from}: L${level0} -> L${odin.level} (+${odin.level - level0}, ${bossLevels} from bosses), ${Math.round(odin.experienceForLevels(level0, odin.level - level0) + odin.experience - xp0)} points, not finished (${end})`;
  play.finish();
  const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : '-'), mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const rep: any[] = [];
  for (const [day, D] of [...DSm].sort((a, b) => a[0] - b[0])) {
    const tot = Object.values(D.set).reduce((a, b) => a + b, 0), afTot = Object.values(D.afield).reduce((a, b) => a + b, 0);
    const lost = days.find((x) => x.n === day)?.lost ?? -1;
    rep.push({ day, setOut: D.set, look: D.look, spitShareSet: f1((D.set.spitter ?? 0) / Math.max(1, tot - (D.set.boss ?? 0))), spitShareAfield: f1((D.afield.spitter ?? 0) / Math.max(1, afTot - (D.afield.boss ?? 0))),
      afieldMean: f1(afTot / Math.max(1, D.samples)), dawnKids: D.dawnKids, duskKids: D.duskKids, lost, room: D.room, levelDawn: D.levelDawn, levelEnd: D.levelEnd, odinLow: f1(D.odinLow), felled: D.felled,
      clearAfterDusk: D.clearAt > 0 && D.duskAt > 0 ? Math.round(D.clearAt - D.duskAt) : -1, battleS: Math.round(D.battleS), hpIn: Math.round(D.hpIn), dealtPerS: f1(D.dealt / Math.max(1, D.battleS)), hpInPerS: f1(D.hpIn / Math.max(1, D.battleS)),
      hard: f1(mean(D.hard)), pTough: f1(mean(D.pTough)), pBrute: f1(mean(D.pBrute)), press: Math.round(mean(D.press)), lostTo: D.lostTo, spitRangedHits: D.rangedHits, spitMeleeHits: D.meleeHitsSpitter, spitShotDist: f1(mean(D.spitDist)) });
  }
  const lifeMed = Object.fromEntries(Object.entries(lives).map(([k, xs]) => [k, f1([...xs].sort((a, b) => a - b)[xs.length >> 1])]));
  if (flag('json')) writeFileSync(flag('json')!, JSON.stringify({ seed, rep, lifeMed }, null, 1));
  if (oneDay) {
    const gaps = levelAt.slice(1).map((at, i) => at - levelAt[i]).sort((a, b) => a - b),
      battle = battleEnd - battleFrom, kpm = ((battleKills - battleKills0) / Math.max(1, battle)) * 60,
      mean = afield.reduce((a, b) => a + b, 0) / Math.max(1, afield.length);
    oneDay += `; battle ${Math.round(battle)} s, ${Math.round(kpm)} felled/min, ${Math.round(((battlePoints - battlePoints0) / Math.max(1, battle)) * 60)} points/min, ${levelAt.length} levels in it, gap median ${gaps.length ? gaps[gaps.length >> 1].toFixed(1) : '-'} s` +
      ` (${levelAt.length ? Math.round(battle / levelAt.length) : '-'} s a level); afield mean ${Math.round(mean)} max ${Math.max(0, ...afield)}; kids at end ${sproutCount()}, lost ${killed}, Odin low ${Math.round(Math.min(...days.map((d) => d.odinLow), 1) * 100)}%`;
  }
  const med = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[xs.length >> 1] : NaN);
  if (oneDay) oneDay += `; blows/kill ` + Object.entries(killBlows).map(([r, xs]) => `${['grunt', 'brute', 'stalker', 'guardian', 'swarm', 'spitter', 'den'][Number(r)]} ${med(xs)} (n${xs.length})`).join(' ') +
    `; child lives ${med(lifeStruck).toFixed(1)} s after first struck (n${lifeStruck.length})`;
  if (oneDay) console.log(`  s${seed} ${oneDay}`);
  console.log('  boss patterns: ' + JSON.stringify((globalThis as any).__pat ?? {}) + ' cries ' + criesLetOut(town));
  return { firstBuilt, caught, merged, bosses: [...bosses.values()], days, end, dodged, felled: town.chronicle.monstersSlain, lost: killed, cries: criesLetOut(town), level: odin.level, kids: town.folk.filter((p) => isSprout(p) && p.health > 0).length };
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
for (const seed of seeds.length ? seeds : [5, 11]) {
  const started = Date.now(), r = playSeed(seed), last = r.days.at(-1)?.n ?? 0;
  console.log(`seed ${seed} from day ${from}: day ${last} (${stepNames[stepOfDay(last)]}) reached, ${r.end}, ${r.felled} felled, ${r.lost} tree children lost, Odin level ${r.level}, ${r.kids} tree children standing, ${r.merged} merges, ${r.dodged} dodges, ${r.cries} cries (${((Date.now() - started) / 1000).toFixed(0)} s)`);
  if (r.caught.marks) console.log(`  marks over tree children: ${r.caught.marks}, ${r.caught.first} inside as they were laid, ${r.caught.last} still inside as they struck`);
  for (const b of r.bosses)
    console.log(`  ${b.name} (day ${b.day}) came at ${mmss(b.from)} with ${Math.round(b.health)} health: ${b.fell >= 0 ? `lived ${Math.round(b.fell - b.from)} s` : 'still afield'}, ${b.slams} slams, ${Math.round(b.lines / 6)} lines`);
  console.log('  first built: ' + [...r.firstBuilt].sort((a, b) => a[1] - b[1]).map(([k, at]) => `${structureSpec(k).name} ${mmss(at)}`).join(', '));
  console.log('  wood in/out, stone in/out a day: ' + r.days.map((x) => `${x.n}: ${Math.round(x.woodIn)}/${Math.round(x.woodOut)} ${Math.round(x.stoneIn)}/${Math.round(x.stoneOut)}`).join(' | '));
  console.log('  day@start size took lost OdinLow: ' + r.days.map((x) => `${x.n}@${mmss(x.at)} ${x.size} ${x.took < 0 ? 'open' : x.took.toFixed(0) + 's'} -${x.lost} ${Math.round(x.odinLow * 100)}% L${x.level}`).join(' | '));
}
