// Whether raiders wreck Odin's buildings, with the scripted player of `studies/play` building a settlement: groups by
// what they set out for (Odin's people, a building, the World Tree's shore), raiders that stood within a wall's reach of
// one of his buildings, blows that took health off a building (or progress off a site), buildings damaged and fallen,
// and tree children at minutes 5 and 10.
// `node studies/defence/run.mjs wrecking [seed ...] [--minutes=N]` (add `--tree=<checkout>` for another engine).
import { Structure } from '../../packages/engine/src/building-catalog';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { withinWallReach } from '../../packages/engine/src/monster-engagement';
import { raidAim } from '../../packages/engine/src/monster-navigation';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { isSprout } from '../../packages/engine/src/sprouts';
import { commands, startPlay } from '../play/player';

const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(flag('minutes') ?? 10),
  dt = 0.1;

function playSeed(seed: number) {
  const town = newOdinTown(seed), app = commands(town), play = startPlay(town, app);
  const seen = new Set<number>(), reached = new Set<number>(), groups = { person: 0, building: 0, shore: 0, none: 0 };
  const was = new Map<number, { health: number; progress: number; kind: Structure; built: boolean }>();
  const damaged = new Set<number>(), fallen: string[] = [], kids: number[] = [];
  let blows = 0, siteBlows = 0, mended = 0, harm = 0, lowest = 1;
  const steps = Math.round((minutes * 60) / dt);
  for (let t = 1; t <= steps; ++t) {
    town.advance(dt);
    app.dispatchWork();
    play.step(dt);
    const fresh = new Map<string, number>();
    for (const m of town.beasts) {
      if (!m.raider || m.health <= 0) continue;
      if (!seen.has(m.id)) {
        seen.add(m.id);
        const aim = raidAim(m), kind = !aim ? 'none' : 'person' in aim ? 'person' : 'building' in aim ? 'building' : 'shore';
        fresh.set(`${m.lair}:${kind}`, 1);
      }
      if (!reached.has(m.id) && town.placed.some((b) => b.faction === town.controlFaction && b.health > 0 && withinWallReach(b.footprint(), m.position))) reached.add(m.id);
    }
    for (const key of fresh.keys()) ++groups[key.split(':')[1] as keyof typeof groups];
    const now = new Set<number>();
    for (const b of town.placed) {
      if (b.faction !== town.controlFaction) continue;
      now.add(b.id);
      const before = was.get(b.id), built = b.built();
      if (before) {
        if (before.built && built && b.health < before.health - 1e-9) { ++blows; damaged.add(b.id); harm += before.health - Math.max(0, b.health); lowest = Math.min(lowest, Math.max(0, b.health)); }
        else if (before.built && built && b.health > before.health + 1e-9) ++mended;
        else if (!before.built && !built && b.progress < before.progress - 1e-9) ++siteBlows;
      }
      was.set(b.id, { health: b.health, progress: b.progress, kind: b.kind, built });
    }
    for (const [id, b] of was) if (!now.has(id)) { if (b.built) fallen.push(Structure[b.kind]); was.delete(id); }
    if (t % 3000 === 0) kids.push(town.folk.filter((p) => isSprout(p) && p.health > 0).length);
    if (sagaState(town) === Saga.Fallen) break;
  }
  play.finish();
  const standing = town.placed.filter((b) => b.faction === town.controlFaction && b.built()).length;
  return { seed, groups, raiders: seen.size, reached: reached.size, blows, siteBlows, damaged: damaged.size, harm, lowest, mended, fallen, standing, kids, odinFell: sagaState(town) === Saga.Fallen };
}

for (const seed of seeds.length ? seeds : [5, 11, 42]) {
  const r = playSeed(seed);
  console.log(`seed ${r.seed}: groups person ${r.groups.person} building ${r.groups.building} shore ${r.groups.shore} none ${r.groups.none}; ` +
    `raiders ${r.raiders}, reached a building ${r.reached}; blows on buildings ${r.blows} (on sites ${r.siteBlows}), mended ticks ${r.mended}; ` +
    `damaged ${r.damaged} (health taken ${r.harm.toFixed(2)}, lowest ${r.lowest.toFixed(2)}), fallen ${r.fallen.length} [${r.fallen.join(' ')}], standing ${r.standing}; kids at 5/10 min ${r.kids.join('/')}${r.odinFell ? '; Odin fell' : ''}`);
}
