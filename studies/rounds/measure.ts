// The rounds experiment (`raid-rounds.ts`) against the stream, with the scripted player of `studies/play`:
//   flow   the stream as it is (rounds off)
//   none   rounds (day and night), nobody placed; the player as he is
//   place  rounds; each day the player places every fighting kind and half the workers in a line at the field's neck
//          toward the way in, and stands there himself at night
// The player walks Odin out of a boss's slam mark, as `studies/boss/run.ts` does, unless `--no-dodge`.
// `node studies/rounds/run.mjs measure [seed ...] [--minutes=N] [--modes=flow,none,place] [--dawn=S] [--first=S] [--breather=S] [--day=S]`
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { Structure } from '../../packages/engine/src/building-catalog';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { isPlayerBuilding } from '../../packages/engine/src/faction';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { distance, point, type Point } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { inPlay, playArea } from '../../packages/engine/src/play-area';
import { setInvasionDials } from '../../packages/engine/src/raid-progression';
import { beginDay, roundOutlook } from '../../packages/engine/src/raid-rounds';
import { isSprout } from '../../packages/engine/src/sprouts';
import { isFighterType } from '../../packages/engine/src/unit-types';
import { placeUnit } from '../../packages/engine/src/night-roles';
import { shoots } from '../../packages/engine/src/town-monsters';
import { enemyAfield } from '../../packages/engine/src/town-encounters';
import { TownState } from '../../packages/engine/src/town-state';
import { CombatCue } from '../../packages/engine/src/combat-events';
import { walkOdin } from '../../packages/engine/src/odin-player';
import { commands, startPlay } from '../play/player';

const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(flag('minutes') ?? 15),
  modes = (flag('modes') ?? 'flow,none,place').split(','),
  dt = 0.1;
if (flag('breather')) setInvasionDials({ roundBreather: Number(flag('breather')) });
if (flag('day')) setInvasionDials({ roundDay: Number(flag('day')) });
const dawnSeconds = Number(flag('dawn') ?? 20), firstDawn = Number(flag('first') ?? 30);
if (flag('growth')) setInvasionDials({ roundGrowth: Number(flag('growth')) });
// `--dials=harden:0.15,size:1.2` sets any of the invasion's dials.
for (const kv of (flag('dials') ?? '').split(',').filter(Boolean)) setInvasionDials({ [kv.split(':')[0]]: Number(kv.split(':')[1]) });

interface Round { n: number; at: number; size: number; took: number; dusk: number; lost: number; odinLow: number; made: number; staked: number }
function playSeed(seed: number, mode: string) {
  // `--user` plays the set the user will play: rounds with bosses, Odin's skills, merge and random births.
  const off = Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false]));
  setExperiments(args.includes('--user')
    ? { ...off, rounds: mode !== 'flow', bosses: true, odinSkills: true, merge: true, randomBirth: true }
    : { ...off, rounds: mode !== 'flow' });
  const town = newOdinTown(seed),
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
    // He goes to the neck for the day's battle and its dusk; at dawn and at night he builds and gives life as before.
    formAt = mode === 'place' ? () => {
      const o = roundOutlook(town);
      return o && (o.phase === 'round' || o.phase === 'dusk') ? neck() : null;
    } : undefined,
    // The line at the neck: rows of eight across the way from the home to the gate, blades in front.
    placeLine = () => {
      const at = neck();
      if (!at || !gate) return;
      const h = home(), along = Math.atan2(gate.y - h.y, gate.x - h.x),
        kids = town.folk.filter((p) => isSprout(p) && p.health > 0 && !town.band.has(p.id)),
        fighters = kids.filter(isFighterType), workers = kids.filter((p) => !isFighterType(p)),
        chosen = [...fighters.sort((a, b) => Number(shoots(a)) - Number(shoots(b))), ...workers.slice(0, Math.floor(workers.length / 2))];
      chosen.forEach((p, i) => {
        const row = Math.floor(i / 8), col = (i % 8) - 3.5,
          spot = point(at.x + Math.cos(along) * -row * 0.8 + Math.cos(along + Math.PI / 2) * col * 0.75,
            at.y + Math.sin(along) * -row * 0.8 + Math.sin(along + Math.PI / 2) * col * 0.75);
        placeUnit(town, p.id, spot);
      });
    },
    play = startPlay(town, app, false, { formAt }),
    begun = town.time;
  const rounds: Round[] = [], felledAt: number[] = [], levelAt: number[] = [], kidsAt: number[] = [], levelTimes: number[] = [];
  let seenEvent = -1n;
  const living = () => town.folk.filter((p) => isSprout(p) && p.health > 0).length,
    staked = () => town.placed.filter((b) => isPlayerBuilding(b)).length + town.network.list.length;
  let kids0 = 0, sites0 = 0, restDays = 0;
  let placedFor = -1, phase = '', cur: Round | null = null, lost0 = 0, level = odin.level, fell = -1, afield = 0, samples = 0, breatherAfield = 0, breatherSamples = 0;
  const steps = Math.round((minutes * 60) / dt);
  for (let t = 1; t <= steps; ++t) {
    town.advance(dt);
    app.dispatchWork();
    play.step(dt);
    const o = roundOutlook(town), now = town.time - begun;
    for (const event of town.events) {
      if (event.serial <= seenEvent) continue;
      seenEvent = event.serial;
      if (event.cue !== CombatCue.Telegraph || args.includes('--no-dodge') || distance(odin.position, event.position) > event.radius + 0.3) continue;
      const from = town.creature(event.creature)?.position ?? event.position,
        away = Math.atan2(odin.position.y - from.y, odin.position.x - from.x);
      for (const turn of [0, 0.8, -0.8, 1.6, -1.6, Math.PI]) {
        const goal = town.grid.nearestWalkable(point(event.position.x + Math.cos(away + turn) * (event.radius + 1.2), event.position.y + Math.sin(away + turn) * (event.radius + 1.2)));
        if (distance(goal, event.position) > event.radius && walkOdin(town, goal)) break;
      }
    }
    if (odin.level !== level) { level = odin.level; levelTimes.push(now); }
    // The dawn: the player gives life and stakes (the scripted player does that whenever it can), places the line in its
    // last seconds and then begins the day (`--dawn=S`, the first dawn `--first=S`).
    if (o?.phase === 'dawn') {
      const prep = o.round === 0 ? firstDawn : dawnSeconds;
      if (mode === 'place' && o.round !== placedFor && o.since >= prep - 3) {
        placedFor = o.round;
        placeLine();
      }
      if (o.since >= prep) beginDay(town);
    }
    if (o && o.phase !== phase) {
      if (o.phase === 'dawn') [kids0, sites0] = [living(), staked()];
      if (o.phase === 'round') {
        cur = { n: o.round, at: now, size: town.chronicle.monstersSlain, took: -1, dusk: now, lost: 0, odinLow: 1, made: living() - kids0 + (play.tally.lost - lost0), staked: staked() - sites0 };
        lost0 = play.tally.lost;
        rounds.push(cur);
      } else if (o.phase === 'dusk' && cur) cur.dusk = now;
      else if (o.phase === 'rest') ++restDays;
      else if (o.phase === 'night' && cur && cur.took < 0) {
        cur.took = now - cur.at;
        cur.dusk = now - cur.dusk;
        cur.size = town.chronicle.monstersSlain - cur.size;
        cur.lost = play.tally.lost - lost0;
      }
      phase = o.phase;
    }
    if (cur && cur.took < 0) cur.odinLow = Math.min(cur.odinLow, odin.health);
    // `--trace` prints what is left on the field every five seconds after dusk: how many, where, of what rank.
    if (args.includes('--trace') && o && (o.phase === 'dusk' || o.phase === 'rest') && t % 50 === 0) {
      const left = town.beasts.filter((m) => m.raider && m.health > 0);
      console.log(`    ${o.phase} day ${o.round} +${o.since.toFixed(0)}s: ${left.length} left; ` +
        left.slice(0, 6).map((m) => `${MonsterRank[m.rank]}@${m.position.x.toFixed(0)},${m.position.y.toFixed(0)} d${distance(m.position, odin.position).toFixed(0)}${m.path.length ? 'p' : ''}${inPlay(town.world, m.position) ? '' : 'X'}`).join(' '));
    }
    if (t % 10 === 0) {
      const n = town.beasts.filter(enemyAfield).length;
      afield += n; ++samples;
      if (o?.phase === 'breather') { breatherAfield += n; ++breatherSamples; }
    }
    if (t % 600 === 0) {
      felledAt.push(town.chronicle.monstersSlain);
      levelAt.push(odin.level);
      kidsAt.push(town.folk.filter((p) => isSprout(p) && p.health > 0).length);
    }
    if (sagaState(town) === Saga.Fallen) { fell = now; break; }
  }
  play.finish();
  const gaps = levelTimes.slice(1).map((v, i) => v - levelTimes[i]).sort((a, b) => a - b),
    median = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0,
    perMinute = felledAt.map((v, i) => v - (felledAt[i - 1] ?? 0));
  return { restDays, rounds, felledAt, perMinute, levelAt, kidsAt, fell, felled: town.chronicle.monstersSlain, lost: play.tally.lost, median, afield: afield / Math.max(1, samples), breatherSamples, marks: play.marks };
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
for (const seed of seeds.length ? seeds : [5, 11])
  for (const mode of modes) {
    const started = Date.now(), r = playSeed(seed, mode);
    console.log(`seed ${seed} ${mode}: ${r.fell < 0 ? `stands at ${minutes}:00` : `Odin fell at ${mmss(r.fell)}`}, ${r.felled} felled, ${r.lost} tree children lost, level gap median ${r.median.toFixed(1)} s, afield avg ${r.afield.toFixed(0)} (${((Date.now() - started) / 1000).toFixed(0)} s)`);
    console.log(`  felled/min ${r.perMinute.join(' ')}`);
    console.log(`  level     ${r.levelAt.join(' ')}`);
    console.log(`  kids      ${r.kidsAt.join(' ')}`);
    console.log(`  marks     ${Object.entries(r.marks).filter(([k]) => !k.startsWith('chose')).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    if (r.rounds.length) {
      console.log(`  rest days ${r.restDays}`);
      console.log(`  days reached ${r.rounds.at(-1)!.n}; day@start felled day+dusk(s) dusk(s) lost OdinLow | made/staked at its dawn`);
      console.log('   ' + r.rounds.map((x) => `${x.n}@${mmss(x.at)} ${x.size} ${x.took < 0 ? 'open' : x.took.toFixed(0)}s ${x.took < 0 ? '' : x.dusk.toFixed(0) + 's'} -${x.lost} ${Math.round(x.odinLow * 100)}% | +${x.made}/${x.staked}`).join('\n   '));
    }
  }
