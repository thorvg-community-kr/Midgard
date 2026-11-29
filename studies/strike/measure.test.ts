// Measures the blows of Odin and the tree children before and after a blow became a swing with a contact
// (`packages/engine/src/swing.ts`): the Combat Simulator's presets and a band fight on the founding shore, each seeded
// and on fixed ticks. Runs on any copy of the game: the picture's old timing is modelled from `ready` and `swingAt` as
// `world-sprouts.ts` and `world-odin.ts` drew it, the new one from `Person.swing`.
// Run: npx vitest run --config studies/strike/vitest.config.ts   (CROWD=1 adds 160 against 250)
import { it } from 'vitest';
import { combatPresets, createCombatTown, presetSetup } from '../../apps/web/src/native/combat-simulator';
import { isOdin } from '../../packages/engine/src/odin-identity';
import { newOdinTown, odinOf, walkOdin } from '../../packages/engine/src/odin-player';
import { setShare } from '../../packages/engine/src/odin-band';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import type { UnitType } from '../../packages/engine/src/unit-types';
import { gateOrder } from '../../packages/engine/src/gate-progression';
import { sendRanks } from '../../packages/engine/src/town-monsters';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { Activity, type Person } from '../../packages/engine/src/person';
import { point } from '../../packages/engine/src/geometry';
import type { Town } from '../../packages/engine/src/town';

const strikePhase = 0.52 / 0.7;
const tick = 1 / 60;
interface Track {
  last: { x: number; y: number };
  way: { x: number; y: number } | null;
  visible: boolean;
  phase: number;
  /** Ticks the old picture showed the fight clip without a break. */
  shown: number;
}
interface Numbers {
  fightSeconds: number;
  reversals: number;
  movedInSwing: number;
  blows: number;
  noWindup: number;
  phantom: number;
  cutSwings: number;
  gapMost: number;
  gapSum: number;
  whiffs: number;
}
type Swingish = { start: number; contact: number; end: number; landed: boolean | null } | null | undefined;
const swingOf = (p: Person): Swingish => (p as unknown as { swing?: Swingish }).swing;
function observe(town: Town, seconds: number, stop: () => boolean, script?: (t: number) => void): Numbers & { seconds: number } {
  const n: Numbers = { fightSeconds: 0, reversals: 0, movedInSwing: 0, blows: 0, noWindup: 0, phantom: 0, cutSwings: 0, gapMost: 0, gapSum: 0, whiffs: 0 };
  const tracks = new Map<Person, Track>();
  let serial = town.hits().length ? town.hits()[town.hits().length - 1].serial + 1n : 0n;
  let t = 0;
  for (; t < seconds * 60; ++t) {
    script?.(t);
    town.advance(tick, tick);
    const now = town.clock(),
      struck = new Set<Person>(),
      byId = new Map(town.folk.map((p) => [p.id, p]));
    for (const hit of town.hits()) {
      if (hit.serial < serial) continue;
      serial = hit.serial + 1n;
      if (hit.onPerson || hit.primary === false || hit.attacker === undefined) continue;
      const p = byId.get(hit.attacker);
      if (!p) continue;
      struck.add(p);
      if (hit.ranged) continue;
      ++n.blows;
      const swing = swingOf(p);
      if (swing !== undefined) {
        // New: the drawn contact is the swing's own.
        const gap = swing ? Math.abs(hit.at - swing.contact) : Infinity;
        n.gapMost = Math.max(n.gapMost, gap);
        n.gapSum += Number.isFinite(gap) ? gap : 0;
        if (!swing || swing.contact - swing.start <= 0) ++n.noWindup;
      } else {
        // Old: the wind-up was drawn only if the figure stood in its fight clip for the wind-up before the blow.
        const track = tracks.get(p);
        if (!track || track.shown < Math.floor(strikePhase * 60) - 1) ++n.noWindup;
      }
    }
    for (const p of town.folk) {
      if (p.health <= 0) continue;
      let track = tracks.get(p);
      if (!track) tracks.set(p, (track = { last: { ...p.position }, way: null, visible: false, phase: 0, shown: 0 }));
      const swing = swingOf(p),
        inSwing = !!swing && now > swing.start + 1e-6 && now < swing.end - 1e-6,
        fighting = p.activity === Activity.Fighting || inSwing,
        dx = p.position.x - track.last.x,
        dy = p.position.y - track.last.y,
        moved = Math.hypot(dx, dy) > 1e-4;
      if (fighting) {
        n.fightSeconds += tick;
        if (moved) {
          if (track.way && track.way.x * dx + track.way.y * dy < 0) ++n.reversals;
          track.way = { x: dx, y: dy };
        }
        if (inSwing && moved) ++n.movedInSwing;
      } else track.way = null;
      track.last = { ...p.position };
      if (swing === undefined) {
        // The old picture: a looping clip from the last blow while fighting, standing and not yet ready.
        const visible = isOdin(p)
          ? (fighting || struck.has(p)) && p.ready > now - 0.3
          : p.activity === Activity.Fighting && !p.moving() && p.ready > now;
        const pause = p.swingAt >= 0 ? Math.max(0.2, p.ready - p.swingAt) : 1,
          elapsed = p.swingAt >= 0 ? now - p.swingAt + strikePhase * pause : now - p.ready + pause + strikePhase * pause,
          phase = (((elapsed % pause) + pause) % pause) / pause;
        if (visible && track.visible && track.phase < strikePhase && phase >= strikePhase && !struck.has(p)) ++n.phantom;
        if (!visible && track.visible && track.phase > 0.08 && track.phase < strikePhase - 0.02 && !struck.has(p)) ++n.cutSwings;
        track.shown = visible ? track.shown + 1 : 0;
        track.visible = visible;
        track.phase = phase;
      }
    }
    if (stop()) break;
  }
  const tally = (town as unknown as { swingTally?: unknown }) && tallyOf(town);
  if (tally) {
    n.whiffs = tally.whiffs;
    n.cutSwings = tally.cut;
  }
  return { ...n, seconds: t / 60 };
}
let tallyOf: (town: Town) => { whiffs: number; cut: number } | null = () => null;
const row = (name: string, r: Numbers & { seconds: number }, outcome: string) =>
  `${name.padEnd(18)} ${outcome.padEnd(44)} rev/s ${(r.reversals / Math.max(1, r.fightSeconds)).toFixed(3)} (${r.reversals} in ${r.fightSeconds.toFixed(0)} unit-s)` +
  `  moved-in-swing ${r.movedInSwing}  blows ${r.blows}  no-windup ${r.noWindup}  phantom ${r.phantom}  cut ${r.cutSwings}  whiffs ${r.whiffs}` +
  `  gap max ${Number.isFinite(r.gapMost) ? (r.gapMost * 1000).toFixed(1) : '-'} ms`;

it('measures blows', { timeout: 3_600_000 }, async () => {
  try {
    const swing = await import('../../packages/engine/src/swing');
    tallyOf = (town) => swing.swingTally(town);
  } catch {
    /* the copy from before swings */
  }
  const rows: string[] = [];
  for (const preset of combatPresets) {
    if (preset.id === 'crowd' && !process.env.CROWD) continue;
    const town = createCombatTown(presetSetup(preset.id)),
      children = () => town.folk.filter((p) => !isOdin(p) && p.health > 0).length,
      foes = () => town.monsters().filter((m) => m.health > 0 && !m.insideLair).length,
      start = children(),
      slainBefore = town.chronicle.monstersSlain;
    let t = 0;
    const r = observe(town, 180, () => ++t > (preset.id === 'nearest-place' ? 3600 : 120) && (!foes() || !children()));
    const won = !foes() ? 'children' : !children() ? 'monsters' : 'undecided';
    rows.push(row(preset.id, r, `${won} ${r.seconds.toFixed(1)}s lost ${start - children()}/${start} slain ${town.chronicle.monstersSlain - slainBefore} left ${foes()}`));
  }
  // A band fight on the founding shore: twelve fighting tree children follow Odin; the player walks him into raiders.
  for (const seed of [5, 11]) {
    const town = newOdinTown(seed),
      odin = odinOf(town)!;
    const kinds: UnitType[] = ['warrior', 'warrior', 'archer', 'breaker', 'mage', 'warrior'];
    for (let i = 0; i < 12; ++i)
      makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + (i % 4) - 1.5, odin.position.y + Math.floor(i / 4))), kinds[i % kinds.length]);
    setShare(town, 1);
    for (let i = 0; i < 120; ++i) town.advance(tick, tick);
    const gate = gateOrder(town)[0];
    const sent = [...sendRanks(town, gate, [MonsterRank.Grunt, MonsterRank.Grunt, MonsterRank.Swarmer, MonsterRank.Swarmer, MonsterRank.Brute, MonsterRank.Spitter])];
    for (const m of sent) {
      m.position = town.grid.nearestWalkable(point(odin.position.x + 6 + (m.id % 3), odin.position.y + (m.id % 4) - 1));
      m.path = [];
    }
    town.reveal(odin.position.x + 6, odin.position.y, 8);
    const start = town.folk.length - 1,
      home = { ...odin.position };
    const r = observe(
      town,
      90,
      () => sent.every((m) => m.health <= 0),
      // The player walks Odin back and forth through the fight every four seconds.
      (t) => {
        if (t % 240 === 0) walkOdin(town, town.grid.nearestWalkable(point(home.x + ((t / 240) % 2 ? 2 : 5), home.y + ((t / 240) % 3) - 1)));
      },
    );
    const lost = start - town.folk.filter((p) => !isOdin(p) && p.health > 0).length;
    rows.push(row(`band ${seed}`, r, `${sent.every((m) => m.health <= 0) ? 'children' : 'undecided'} ${r.seconds.toFixed(1)}s lost ${lost}/${start} slain ${sent.filter((m) => m.health <= 0).length}/${sent.length}`));
  }
  console.log('\n' + rows.join('\n'));
});
