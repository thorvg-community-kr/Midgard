// The bosses and Odin's automatic skills (`boss-raids.ts`, `odin-skills.ts`) with the scripted player of `studies/play`:
// every boss (when it set out, how long it lived, how many slams landed on Odin, his lowest health while it lived and
// the tree children lost meanwhile), the skills' casts and kills, and when Odin fell.
//   node studies/defence/run.mjs ../boss/run 5 11 42 --minutes=45 [--off] [--no-dodge] [--prefer=odinskill:spear,...] [--harden=0.1]
// `--off` plays with both experiments off (`--no-bosses`, `--no-skills` with one); the player dodges a slam aimed at Odin unless `--no-dodge`, and sends Odin
// at a boss within ten tiles between its slams unless `--no-engage`.
import { CombatCue } from '../../packages/engine/src/combat-events';
import { bossAfield, bossName, bossNumber, bossRules, isBoss } from '../../packages/engine/src/boss-raids';
import { setExperiments } from '../../packages/engine/src/experiments';
import { distance, point } from '../../packages/engine/src/geometry';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { newOdinTown, odinOf, walkOdin } from '../../packages/engine/src/odin-player';
import { actOn, performAct } from '../../packages/engine/src/odin-act';
import { perksOf } from '../../packages/engine/src/odin-perks';
import { skillCasts } from '../../packages/engine/src/odin-skills';
import { setInvasionDials } from '../../packages/engine/src/raid-progression';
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
setExperiments({ bosses: !off && !args.includes('--no-bosses'), odinSkills: !off && !args.includes('--no-skills') });
if (flag('harden') !== undefined) setInvasionDials({ harden: Number(flag('harden')) });
(globalThis as { playPrefer?: string[] }).playPrefer = flag('prefer')?.split(',') ?? [];

for (const seed of seeds) {
  const town = newOdinTown(seed), app = commands(town), play = startPlay(town, app), odin = odinOf(town)!, begun = town.time;
  const at = () => (town.time - begun) / 60;
  interface Fight { name: string; from: number; fell: number; vigor: number; slams: number; onOdin: number; low: number; lost: number; kids: number; dodged: number }
  const fights = new Map<Monster, Fight>(), rows: string[] = [], casts = new Map<string, number>(), skillKills = { n: 0 };
  let low = 1, end = '', seenEvent = -1n, seenCast = -1, lastLost = 0;
  for (let t = 1; t <= (minutes * 60) / 0.1; ++t) {
    town.advance(0.1);
    app.dispatchWork();
    play.step(0.1);
    low = Math.min(low, Math.max(0, odin.health));
    const boss = bossAfield(town);
    if (boss && !fights.has(boss))
      fights.set(boss, { name: `${bossName(town, boss)} #${bossNumber(boss) + 1}`, from: at(), fell: -1, vigor: boss.vigor, slams: 0, onOdin: 0, low: 1, lost: 0, kids: sproutCount(town), dodged: 0 });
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
      fight.lost += play.tally.lost - lastLost;
      if (m.health <= 0) fight.fell = at();
    }
    lastLost = play.tally.lost;
    if (t % 1800 === 0) {
      rows.push(`${String(Math.round(at())).padStart(3)}m Odin ${Math.round(odin.health * 100)}% (lowest ${Math.round(low * 100)}%) kids ${sproutCount(town)} L${odin.level}`);
      low = 1;
    }
    if (sagaState(town) === Saga.Fallen) {
      end = `Odin fell at ${Math.floor(at())}:${String(Math.round((at() % 1) * 60)).padStart(2, '0')}, ${town.chronicle.monstersSlain} felled`;
      break;
    }
  }
  void skillKills;
  console.log(`seed ${seed}${off ? ' (off)' : ''}: ${end || `Odin stands at ${minutes} minutes, ${town.chronicle.monstersSlain} felled`}`);
  for (const row of rows) console.log('  ' + row);
  for (const f of fights.values())
    console.log(`  ${f.name} set out ${f.from.toFixed(1)}m health ${f.vigor.toFixed(0)}: ${f.fell >= 0 ? `lived ${((f.fell - f.from) * 60).toFixed(0)} s` : 'still afield'}, ${f.slams} slams, ${f.onOdin} on Odin (${f.dodged} dodges), Odin lowest ${Math.round(f.low * 100)}%, ${f.lost} of ${f.kids} children lost`);
  const skills = perksOf(town).filter((id) => id.startsWith('odinskill:'));
  if (skills.length) console.log(`  skills ${skills.join(' ')}; casts ${[...casts].map(([k, n]) => `${k} ${n}`).join(', ')}`);
  play.finish();
}
