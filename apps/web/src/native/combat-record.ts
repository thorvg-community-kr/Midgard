// What a simulated fight came to: who won, how long it took, the losses on each side, and what each make of gear did.
// It only reads what the engine already tells (blows, kill events, who is still standing); it decides nothing.
import { CombatCue, MonsterRank } from '../../../../packages/engine/src/combat-events';
import { dungeonStatus } from '../../../../packages/engine/src/dungeon-siege';
import { seatFallen } from '../../../../packages/engine/src/gate-progression';
import { heldInHand } from '../../../../packages/engine/src/sprout-gear';
import { isOdin } from '../../../../packages/engine/src/odin-identity';
import { isSprout } from '../../../../packages/engine/src/sprouts';
import { distance } from '../../../../packages/engine/src/geometry';
import { thoughtName } from '../../../../packages/engine/src/thought-names';
import type { Person } from '../../../../packages/engine/src/person';
import type { Town } from '../../../../packages/engine/src/town';
import type { CombatSetting } from './combat-simulator';

export enum Outcome {
  Fighting,
  Won,
  Lost,
  /** Nobody has struck for `stillSeconds`: what is left cannot or will not meet. */
  Still,
}
/** Seconds without a blow before the fight is called off. */
export const stillSeconds = 30;
/** One row of the tree children's side: everyone who fought with one make of one thing, or bare-handed. */
export interface GearRow {
  key: string;
  name: string;
  units: number;
  lost: number;
  blows: number;
  damage: number;
  kills: number;
}
/** One row of the monsters' side: a rank. */
export interface FoeRow {
  name: string;
  count: number;
  lost: number;
  blows: number;
  /** Of those blows, turned aside by a shield. */
  turned: number;
}
const odinKey = 'odin',
  towerKey = 'tower',
  handsKey = 'hands';
const keyOf = (p: Person): string => (isOdin(p) ? odinKey : (heldInHand(p)?.id ?? handsKey));
const nameOf = (p: Person): string => (isOdin(p) ? 'Odin' : (heldInHand(p)?.name ?? 'Bare hands'));

export class CombatRecord {
  constructor(readonly setting: CombatSetting) {}
  outcome = Outcome.Fighting;
  /** Why it ended, in the player's words. */
  reason = '';
  private startedAt = -1;
  private endedAt = -1;
  private lastBlow = -1n;
  private lastEvent = -1n;
  private readonly gear = new Map<number, { key: string; name: string; alive: boolean }>();
  private readonly rows = new Map<string, GearRow>();
  private readonly foes = new Map<number, { rank: MonsterRank; name: string; alive: boolean; slain: boolean }>();
  private readonly foeRows = new Map<string, FoeRow>();
  private structureBlows = 0;
  private placeDefended = false;
  private struckAt = -1;

  /** Seconds of the fight on the game's clock. */
  seconds(town: Town): number {
    return this.startedAt < 0 ? 0 : (this.endedAt >= 0 ? this.endedAt : town.time) - this.startedAt;
  }
  /** Reads what happened since the last look. Call after every stretch of ticks. */
  observe(town: Town): void {
    if (this.startedAt < 0) this.startedAt = town.time;
    const row = (key: string, name: string): GearRow => {
      let r = this.rows.get(key);
      if (!r) this.rows.set(key, (r = { key, name, units: 0, lost: 0, blows: 0, damage: 0, kills: 0 }));
      return r;
    };
    const foeRow = (name: string): FoeRow => {
      let r = this.foeRows.get(name);
      if (!r) this.foeRows.set(name, (r = { name, count: 0, lost: 0, blows: 0, turned: 0 }));
      return r;
    };
    // Who stands with what: a unit is told by what it held last.
    const living = new Set<number>();
    for (const p of town.folk) {
      if ((!isSprout(p) && !isOdin(p)) || p.health <= 0) continue;
      living.add(p.id);
      const key = keyOf(p),
        was = this.gear.get(p.id);
      if (was?.key === key) continue;
      if (was) --row(was.key, was.name).units;
      ++row(key, nameOf(p)).units;
      this.gear.set(p.id, { key, name: nameOf(p), alive: true });
    }
    if (this.setting === 'seat') row(towerKey, 'Watchtower');
    for (const [id, held] of this.gear) {
      if (!held.alive || living.has(id) || held.key === odinKey) continue;
      held.alive = false;
      ++row(held.key, held.name).lost;
    }
    const sites = town.world.dungeons();
    for (const m of town.beasts) {
      if (m.animal !== null || m.health <= 0 || this.foes.has(m.id)) continue;
      const name = thoughtName(sites, m);
      this.foes.set(m.id, { rank: m.rank, name, alive: true, slain: false });
      ++foeRow(name).count;
    }
    for (const hit of town.blows) {
      if (hit.serial <= this.lastBlow) continue;
      this.lastBlow = hit.serial;
      this.struckAt = hit.at;
      if (hit.onPerson) {
        // A bite tells only where it came from: it is the monster that swung at that moment, nearest that spot.
        let biter: (typeof town.beasts)[number] | null = null;
        for (const m of town.beasts)
          if (m.swingAt === hit.at && (!biter || distance(m.position, hit.from) < distance(biter.position, hit.from))) biter = m;
        const foe = biter && this.foes.get(biter.id);
        if (!foe) continue;
        const r = foeRow(foe.name);
        ++r.blows;
        if (hit.blocked) ++r.turned;
        continue;
      }
      if ((hit.creature ?? -1) < 0) {
        ++this.structureBlows;
        continue;
      }
      const by = hit.attacker ?? -1,
        held = by >= 0 ? this.gear.get(by) : null,
        r = held ? row(held.key, held.name) : by < 0 ? row(towerKey, 'Watchtower') : null;
      if (!r) continue;
      ++r.blows;
      r.damage += hit.damage / 10;
    }
    for (const event of town.combatEvents()) {
      if (event.serial <= this.lastEvent) continue;
      this.lastEvent = event.serial;
      if (event.cue !== CombatCue.Kill) continue;
      const foe = this.foes.get(event.creature);
      // A creature at the end of its strength is counted out a tick before its fall is told.
      if (!foe || foe.slain) continue;
      foe.slain = true;
      const held = event.person >= 0 ? this.gear.get(event.person) : null;
      (held ? row(held.key, held.name) : row(towerKey, 'Watchtower')).kills++;
    }
    const standing = new Set(town.beasts.filter((m) => m.health > 0).map((m) => m.id)),
      // A place that rises again takes its horde back in: they are not lost.
      risen = this.setting === 'place' && this.placeDefended && dungeonStatus(town, 0).phase === 'standing';
    for (const [id, foe] of this.foes) {
      if (risen) break;
      if (!foe.alive || standing.has(id)) continue;
      foe.alive = false;
      ++foeRow(foe.name).lost;
    }
    if (this.outcome === Outcome.Fighting) this.decide(town);
  }
  private decide(town: Town): void {
    const children = [...this.gear.values()].some((g) => g.alive && g.key !== odinKey),
      // A creature is gone once its fall has been told: the same tick takes it off the field.
      monsters = town.beasts.some((m) => m.animal === null),
      place = this.setting === 'place' ? dungeonStatus(town, 0).phase : null;
    if (place === 'defending') this.placeDefended = true;
    let outcome = Outcome.Fighting;
    if (!children) [outcome, this.reason] = [Outcome.Lost, 'Every tree child has fallen.'];
    else if (seatFallen(town)) [outcome, this.reason] = [Outcome.Lost, 'The seat has fallen.'];
    else if (place === 'sealed') [outcome, this.reason] = [Outcome.Won, 'The place is purified.'];
    else if (this.placeDefended && place === 'standing') [outcome, this.reason] = [Outcome.Lost, 'The place has risen again.'];
    else if (!place && !monsters && this.foes.size) [outcome, this.reason] = [Outcome.Won, 'Every monster has fallen.'];
    else if (town.time - Math.max(this.struckAt, this.startedAt) > stillSeconds)
      [outcome, this.reason] = [Outcome.Still, `No blow has landed for ${stillSeconds} seconds.`];
    if (outcome === Outcome.Fighting) return;
    this.outcome = outcome;
    this.endedAt = town.time;
  }
  /** The tree children's side, the commonest gear first; Odin and the watchtower last. */
  gearRows(): GearRow[] {
    const last = (r: GearRow) => (r.key === odinKey ? 2 : r.key === towerKey ? 1 : 0);
    return [...this.rows.values()]
      .filter((r) => r.units || r.lost || r.blows || r.key === towerKey)
      .sort((a, b) => last(a) - last(b) || b.units + b.lost - (a.units + a.lost) || a.name.localeCompare(b.name));
  }
  foeRowsList(): FoeRow[] {
    return [...this.foeRows.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }
  /** Tree children standing and fielded; monsters standing and fielded. */
  sides(): { children: number; childrenFielded: number; foes: number; foesFielded: number } {
    const kids = [...this.gear.values()].filter((g) => g.key !== odinKey),
      foes = [...this.foes.values()];
    return {
      children: kids.filter((g) => g.alive).length,
      childrenFielded: kids.length,
      foes: foes.filter((f) => f.alive).length,
      foesFielded: foes.length,
    };
  }
  blowsOnStructure(): number {
    return this.structureBlows;
  }
}
