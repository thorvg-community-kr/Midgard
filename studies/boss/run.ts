// The bosses and Odin's automatic skills (`boss-raids.ts`, `odin-skills.ts`) with the scripted player of `studies/play`:
// every boss (when it set out, how long it lived, how many slams landed on Odin, his lowest health while it lived and
// the tree children lost meanwhile), the skills' casts and kills, and when Odin fell.
//   node studies/defence/run.mjs ../boss/run 5 11 42 --minutes=45 [--off] [--no-dodge] [--prefer=odinskill:ravens,...] [--harden=0.1]
// `--off` plays with both experiments off (`--no-bosses`, `--no-skills` with one); the player dodges a slam aimed at Odin unless `--no-dodge`, and sends Odin
// at a boss within ten tiles between its slams unless `--no-engage`.
import { CombatCue } from '../../packages/engine/src/combat-events';
import { bossAfield, bossName, bossNumber, bossRules, isBoss } from '../../packages/engine/src/boss-raids';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { masteryRules } from '../../packages/engine/src/masteries';
import { mergeRules } from '../../packages/engine/src/sprout-merge';
import { tierRules } from '../../packages/engine/src/sprout-rules';
import { distance, point } from '../../packages/engine/src/geometry';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { newOdinTown, odinOf, walkOdin } from '../../packages/engine/src/odin-player';
import { actOn, performAct } from '../../packages/engine/src/odin-act';
import { perksOf } from '../../packages/engine/src/odin-perks';
import { skillCasts } from '../../packages/engine/src/odin-skills';
import { setInvasionDials, siegeRaids } from '../../packages/engine/src/raid-progression';
import { sproutCount } from '../../packages/engine/src/sprouts';
import type { Monster } from '../../packages/engine/src/person';
import type { CombatTown } from '../../packages/engine/src/town-monsters';
import { commands, startPlay } from '../play/player';

const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(flag('minutes') ?? 45),
  off = args.includes('--off'),
  dodge = !args.includes('--no-dodge'),
  engage = !args.includes('--no-engage');
// `--switch=merge:0,randomBirth:0` sets other experiments; `--factor=4,16` sets the merge tiers' health and blow;
// `--tier-speed=0.5` and `--tier-picks=2` their quicker and wider blows; `--no-mastery` never offers a mastery.
const switched = Object.fromEntries((flag('switch') ?? '').split(',').filter(Boolean).map((kv) => [kv.split(':')[0], kv.split(':')[1] !== '0']));
setExperiments({ ...experimentDefaults(), ...switched, bosses: !off && !args.includes('--no-bosses'), odinSkills: !off && !args.includes('--no-skills') });
if (flag('factor')) {
  const [two, three] = flag('factor')!.split(',').map(Number);
  mergeRules.health[2] = mergeRules.blow[2] = two;
  mergeRules.health[3] = mergeRules.blow[3] = three;
}
if (flag('tier-speed') !== undefined) tierRules.speed = Number(flag('tier-speed'));
if (flag('tier-picks') !== undefined) tierRules.picks = Number(flag('tier-picks'));
if (args.includes('--no-mastery')) masteryRules.after = 1e9;
if (flag('harden') !== undefined) setInvasionDials({ harden: Number(flag('harden')) });
// `--dials=size:1.3,thicken:40` sets any of the invasion's dials; `--raids=hardenFrom:6` any number of `siegeRaids`.
for (const kv of (flag('dials') ?? '').split(',').filter(Boolean)) setInvasionDials({ [kv.split(':')[0]]: Number(kv.split(':')[1]) });
for (const kv of (flag('raids') ?? '').split(',').filter(Boolean)) (siegeRaids as Record<string, number>)[kv.split(':')[0]] = Number(kv.split(':')[1]);
for (const kv of (flag('boss') ?? '').split(',').filter(Boolean)) (bossRules as Record<string, number>)[kv.split(':')[0]] = Number(kv.split(':')[1]);
(globalThis as { playPrefer?: string[] }).playPrefer = flag('prefer')?.split(',') ?? [];

for (const seed of seeds) {
  const town = newOdinTown(seed), app = commands(town), play = startPlay(town, app), odin = odinOf(town)!, begun = town.time;
  const at = () => (town.time - begun) / 60;
  interface Fight { name: string; from: number; fell: number; vigor: number; slams: number; onOdin: number; low: number; lost: number; kids: number; dodged: number; near: number }
  const fights = new Map<Monster, Fight>(), rows: string[] = [], casts = new Map<string, number>(), skillKills = { n: 0 };
  let low = 1, lowest = 1, end = '', seenEvent = -1n, seenCast = -1, lastLost = 0;
  const kidsAt: string[] = [];
  for (let t = 1; t <= (minutes * 60) / 0.1; ++t) {
    town.advance(0.1);
    app.dispatchWork();
    play.step(0.1);
    low = Math.min(low, Math.max(0, odin.health));
    lowest = Math.min(lowest, Math.max(0, odin.health));
    if (t % 6000 === 0) kidsAt.push(`${Math.round(at())}m ${sproutCount(town)}`);
    const boss = bossAfield(town);
    if (boss && !fights.has(boss))
      fights.set(boss, { name: `${bossName(town, boss)} #${bossNumber(boss) + 1}`, from: at(), fell: -1, vigor: boss.vigor, slams: 0, onOdin: 0, low: 1, lost: 0, kids: sproutCount(town), dodged: 0, near: Infinity });
    for (const event of town.events) {
      if (event.serial <= seenEvent) continue;
      seenEvent = event.serial;
      const fight = [...fights.entries()].find(([m]) => m.id === event.creature)?.[1];
      if (!fight) continue;
      if (event.cue === CombatCue.Slam) {
        ++fight.slams;
        if (distance(odin.position, event.position) <= bossRules.slamRadius) ++fight.onOdin;
      }
      // The player sees the mark under Odin and walks him out of it, away from the boss.
      if (event.cue === CombatCue.Telegraph && dodge && distance(odin.position, event.position) <= event.radius + 0.3) {
        const m = town.creature(event.creature), from = m?.position ?? event.position,
          away = Math.atan2(odin.position.y - from.y, odin.position.x - from.x);
        for (const turn of [0, 0.8, -0.8, 1.6, -1.6, Math.PI]) {
          const goal = town.grid.nearestWalkable(point(event.position.x + Math.cos(away + turn) * (event.radius + 1.2), event.position.y + Math.sin(away + turn) * (event.radius + 1.2)));
          if (distance(goal, event.position) > event.radius && walkOdin(town, goal)) {
            ++fight.dodged;
            break;
          }
        }
      }
    }
    // Between slams the player sends Odin at the boss with Act, so the band comes too.
    if (boss && engage && boss.windupUntil < 0 && odin.downedAt < 0 && distance(odin.position, boss.position) < 10 && t % 10 === 0) {
      const act = actOn(town, 'monster', boss.id);
      if (act && !(odin.ordered && odin.foe === boss.id)) performAct(town, act);
    }
    for (const cast of skillCasts(town as unknown as CombatTown)) {
      if (cast.serial <= seenCast) continue;
      seenCast = cast.serial;
      casts.set(cast.skill, (casts.get(cast.skill) ?? 0) + 1);
    }
    for (const [m, fight] of fights) {
      if (fight.fell >= 0) continue;
      fight.low = Math.min(fight.low, Math.max(0, odin.health));
      fight.near = Math.min(fight.near, distance(m.position, odin.position));
      fight.lost += play.tally.lost - lastLost;
      if (m.health <= 0) fight.fell = at();
    }
    lastLost = play.tally.lost;
    if (t % 1800 === 0) {
      rows.push(`${String(Math.round(at())).padStart(3)}m Odin ${Math.round(odin.health * 100)}% (lowest ${Math.round(low * 100)}%) kids ${sproutCount(town)} lost ${play.tally.lost} L${odin.level}`);
      low = 1;
    }
    if (sagaState(town) === Saga.Fallen) {
      end = `Odin fell at ${Math.floor(at())}:${String(Math.round((at() % 1) * 60)).padStart(2, '0')}, ${town.chronicle.monstersSlain} felled`;
      break;
    }
  }
  void skillKills;
  console.log(`seed ${seed}${off ? ' (off)' : ''}: ${end || `Odin stands at ${minutes} minutes, ${town.chronicle.monstersSlain} felled`}`);
  console.log(`  summary: Odin lowest ${Math.round(lowest * 100)}%, kids ${kidsAt.join(', ')}, lost ${play.tally.lost}`);
  if (args.includes('--rows')) for (const row of rows) console.log('  ' + row);
  for (const f of fights.values())
    console.log(`  ${f.name} set out ${f.from.toFixed(1)}m health ${f.vigor.toFixed(0)}: ${f.fell >= 0 ? `lived ${((f.fell - f.from) * 60).toFixed(0)} s` : 'still afield'}, ${f.slams} slams, ${f.onOdin} on Odin (${f.dodged} dodges), Odin lowest ${Math.round(f.low * 100)}%, came within ${f.near.toFixed(1)} tiles, ${f.lost} of ${f.kids} children lost`);
  const skills = perksOf(town).filter((id) => id.startsWith('odinskill:'));
  if (skills.length) console.log(`  skills ${skills.join(' ')}; casts ${[...casts].map(([k, n]) => `${k} ${n}`).join(', ')}`);
  play.finish();
}
