// The campaign in three steps (`campaign-steps.ts`) played by the scripted player of `studies/play` with a placed line
// (as `studies/rounds/measure.ts` places it): every fighting kind and half the workers at the field's neck each dawn.
//   node studies/foe-families/run.mjs campaign [seed ...] [--minutes=N] [--from=DAY] [--kids=N]
// `--from` jumps to that day: the day before is kept as reached, Odin is given the levels a run has by then and the
// settlement `--kids` tree children of every kind about its start, so steps 2 and 3 are reached quickly. Without it
// the run is honest from day 1. With `--user` the set the user plays is on (merge, random births, Odin's skills).
// `--save=FILE --save-after=DAY` saves the honest run once day DAY is held (at the next breather) and plays on;
// `--load=FILE` resumes from such a save (one seed), so the later steps can be iterated on a settlement that earned
// them. A save keeps what the game saves: the scripted player starts again on it, and the dials of the run are the
// ones given now. `--dials=roundHarden:0.1,...` sets any of the invasion's dials; `--families=1.35,1.1` the frost's and
// the fire's toughness; `--boss-health=3` the step bosses' share.
import { Structure } from '../../packages/engine/src/building-catalog';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { isPlayerBuilding } from '../../packages/engine/src/faction';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { point, type Point } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { playArea } from '../../packages/engine/src/play-area';
import { beginDay, roundOutlook } from '../../packages/engine/src/raid-rounds';
import { isSprout, makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { isFighterType } from '../../packages/engine/src/unit-types';
import { placeUnit } from '../../packages/engine/src/night-roles';
import { settlementMight, shoots } from '../../packages/engine/src/town-monsters';
import { gainExperience } from '../../packages/engine/src/level-up';
import { stepNames, stepOfDay } from '../../packages/engine/src/campaign-steps';
import { commands, startPlay } from '../play/player';
import { CombatCue } from '../../packages/engine/src/combat-events';
import { distance } from '../../packages/engine/src/geometry';
import { walkOdin } from '../../packages/engine/src/odin-player';
import { bossAfield, bossName } from '../../packages/engine/src/boss-raids';
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeTown, encodeTown } from '../../packages/engine/src/save-game';
import { settleFoundingLevels } from '../../packages/engine/src/level-up';
import { ensureOdin } from '../../packages/engine/src/odin-player';
import { spotVolcano } from '../../packages/engine/src/town-vision';
import { Town } from '../../packages/engine/src/town';
import { setInvasionDials, siegeRaids } from '../../packages/engine/src/raid-progression';
import { familyRules, Family, stepRules } from '../../packages/engine/src/campaign-steps';

const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(flag('minutes') ?? 90),
  from = Number(flag('from') ?? 1),
  kids = Number(flag('kids') ?? 60),
  dodge = !args.includes('--no-dodge'),
  saveTo = flag('save'),
  saveAfter = Number(flag('save-after') ?? 10),
  loadFrom = flag('load'),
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
// `--raids=flowMight:0.05` sets any number of `siegeRaids`.
for (const kv of (flag('raids') ?? '').split(',').filter(Boolean)) (siegeRaids as unknown as Record<string, number>)[kv.split(':')[0]] = Number(kv.split(':')[1]);

interface Day { n: number; at: number; size: number; took: number; lost: number; odinLow: number }
function playSeed(seed: number) {
  const off = Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false]));
  // `--arena` plays on Ymir's brow (`brow-shaping.ts`).
  setExperiments({ ...(args.includes('--user') ? { ...off, steps: true, odinSkills: true, merge: true, randomBirth: true } : { ...off, steps: true }), arena: args.includes('--arena') });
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
    formAt = () => {
      const o = roundOutlook(town);
      return o && (o.phase === 'round' || o.wait < 8) ? neck() : null;
    },
    placeLine = () => {
      const at = neck();
      if (!at || !gate) return;
      const h = home(), along = Math.atan2(gate.y - h.y, gate.x - h.x),
        all = town.folk.filter((p) => isSprout(p) && p.health > 0 && !town.band.has(p.id)),
        fighters = all.filter(isFighterType), workers = all.filter((p) => !isFighterType(p)),
        chosen = [...fighters.sort((a, b) => Number(shoots(a)) - Number(shoots(b))), ...workers.slice(0, Math.floor(workers.length / 2))];
      chosen.forEach((p, i) => {
        const row = Math.floor(i / 8), col = (i % 8) - 3.5,
          spot = point(at.x + Math.cos(along) * -row * 0.8 + Math.cos(along + Math.PI / 2) * col * 0.75,
            at.y + Math.sin(along) * -row * 0.8 + Math.sin(along + Math.PI / 2) * col * 0.75);
        placeUnit(town, p.id, spot);
      });
    };
  if (from > 1) {
    town.told.push(`round:${from - 1}`);
    // What a run brings to that day: Odin's levels and a settlement of every kind (the run's own choices are not made).
    for (let i = 0; i < from * 3; ++i) gainExperience(town, odin, odin.experienceToNextLevel());
    const camp = town.world.camp(), types = ['warrior', 'archer', 'mage', 'breaker', 'worker'] as const;
    for (let i = 0; i < kids; ++i)
      makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(camp.x + (i % 8) * 0.5 - 2, camp.y + Math.floor(i / 8) * 0.5 - 2)), types[i % types.length]);
  }
  const play = startPlay(town, app, false, { formAt }), begun = town.time;
  const days: Day[] = [];
  let saved = false;
  const bosses = new Map<number, { name: string; day: number; from: number; health: number; fell: number; slams: number; lines: number; ref: { health: number } }>();
  let placedFor = -1, phase = '', cur: Day | null = null, lost0 = 0, end = 'time', seen = -1n, dodged = 0;
  const steps = Math.round((minutes * 60) / dt);
  for (let t = 1; t <= steps; ++t) {
    town.advance(dt);
    app.dispatchWork();
    play.step(dt);
    const o = roundOutlook(town), now = town.time - begun;
    // The day waits on the player at dawn (`beginDay`): the scripted player begins it as `studies/rounds/measure.ts` does.
    if (o?.phase === 'dawn' && o.since >= (o.round === 0 ? 30 : 20)) beginDay(town);
    // The player sees a mark under Odin (a boss's slam, Surtr's line) and walks him out of it, as `studies/boss` does.
    // Each boss: when it came, its health, how long it lived, its slams and (Surtr's) lines of marks.
    const boss = bossAfield(town);
    if (boss && !bosses.has(boss.id)) bosses.set(boss.id, { name: bossName(town, boss), day: o?.round ?? 0, from: now, health: boss.vigor, fell: -1, slams: 0, lines: 0, ref: boss });
    for (const b of bosses.values()) if (b.fell < 0 && b.ref.health <= 0) b.fell = now;
    for (const event of town.events) {
      if (event.serial <= seen) continue;
      seen = event.serial;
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
    if (saveTo && !saved && o?.phase === 'breather' && o.round >= saveAfter) {
      saved = true;
      writeFileSync(saveTo, encodeTown(town));
      console.log(`  saved after day ${o.round} at ${mmss(now)}`);
    }
    if (o?.phase === 'breather' && o.round !== placedFor && o.wait < 15) {
      placedFor = o.round;
      placeLine();
    }
    if (o && o.phase !== phase) {
      if (o.phase === 'round') {
        cur = { n: o.round, at: now, size: o.left, took: -1, lost: 0, odinLow: 1 };
        lost0 = play.tally.lost;
        days.push(cur);
        if (args.includes('--live')) console.log(`  s${seed} day ${cur.n} at ${mmss(now)} size ${cur.size} kids ${town.folk.filter((p) => isSprout(p) && p.health > 0).length} L${odin.level} might ${Math.round(settlementMight(town))}`);
      } else if (cur) {
        cur.took = now - cur.at;
        cur.lost = play.tally.lost - lost0;
      }
      phase = o.phase;
    }
    if (cur && cur.took < 0) cur.odinLow = Math.min(cur.odinLow, odin.health);
    const saga = sagaState(town);
    if (saga !== Saga.Playing) {
      end = saga === Saga.Won ? `won at ${mmss(now)}` : `Odin fell at ${mmss(now)}`;
      if (cur && cur.took < 0) [cur.took, cur.lost] = [now - cur.at, play.tally.lost - lost0];
      break;
    }
  }
  play.finish();
  return { bosses: [...bosses.values()], days, end, dodged, felled: town.chronicle.monstersSlain, lost: play.tally.lost, level: odin.level, kids: town.folk.filter((p) => isSprout(p) && p.health > 0).length };
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
for (const seed of seeds.length ? seeds : [5, 11]) {
  const started = Date.now(), r = playSeed(seed), last = r.days.at(-1)?.n ?? 0;
  console.log(`seed ${seed} from day ${from}: day ${last} (${stepNames[stepOfDay(last)]}) reached, ${r.end}, ${r.felled} felled, ${r.lost} tree children lost, Odin level ${r.level}, ${r.kids} tree children standing, ${r.dodged} dodges (${((Date.now() - started) / 1000).toFixed(0)} s)`);
  for (const b of r.bosses)
    console.log(`  ${b.name} (day ${b.day}) came at ${mmss(b.from)} with ${Math.round(b.health)} health: ${b.fell >= 0 ? `lived ${Math.round(b.fell - b.from)} s` : 'still afield'}, ${b.slams} slams, ${Math.round(b.lines / 6)} lines`);
  console.log('  day@start size took lost OdinLow: ' + r.days.map((x) => `${x.n}@${mmss(x.at)} ${x.size} ${x.took < 0 ? 'open' : x.took.toFixed(0) + 's'} -${x.lost} ${Math.round(x.odinLow * 100)}%`).join(' | '));
}
