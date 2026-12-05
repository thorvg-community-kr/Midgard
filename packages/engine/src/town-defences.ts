import type { TownState } from './town-state';
import { StrikeKind } from './strike-kind';
import type { Monster } from './person';
import type { Building } from './town-models';
import { Structure } from './building-catalog';
import { distance, type Point } from './geometry';
import { actionTick, ledShot, shotStrikeSwitch } from './swing';
import { nearestCatchable } from './blow-area';
import { f32 as f, lround } from './numeric';
import { Boon, boon, boonRules } from './gate-boons';
import { towerVolley } from './progression-rules';
import { creaturesNear } from './nearby-units';

function nearestFoe(town: TownState, from: Building, reach: number): Monster | null {
  let mark: Monster | null = null, best = Infinity;
  for (const beast of creaturesNear(town, from.center, reach, true)) {
    if (beast.animal !== null || beast.health <= 0 || !(beast.raider || beast.angry)) continue;
    const gap = distance(beast.position, from.center);
    if (gap <= reach && gap < best) {
      mark = beast;
      best = gap;
    }
  }
  return mark;
}
/** A watchtower's arrow in flight: it lands where its mark will be and takes whoever is there (`ledShot`). */
export interface TowerShot { from: Point; to: Point; mark: number; damage: number; loosed: number; lands: number }
const towerShots = new WeakMap<TownState, TowerShot[]>();
const towerMissed = new WeakMap<TownState, { shot: TowerShot; at: number }[]>();
/** Tiles about a tower arrow's landing within which a body takes it. */
const towerCatch = 0.65;
export const towerShotsInFlight = (town: TownState): readonly TowerShot[] => towerShots.get(town) ?? [];
export const towerShotsMissed = (town: TownState): readonly { shot: TowerShot; at: number }[] => towerMissed.get(town) ?? [];
function shoot(town: TownState, from: Building, mark: Monster, damage: number, pause: number): void {
  town.engage(from);
  town.volleyAt.set(from.id, town.time + pause);
  if (shotStrikeSwitch.homing) return strikeWith(town, from.center, mark, damage);
  let list = towerShots.get(town);
  if (!list) towerShots.set(town, (list = []));
  const { to, flight } = ledShot(from.center, mark);
  list.push({ from: { ...from.center }, to, mark: mark.id, damage, loosed: town.time, lands: town.time + actionTick(flight) });
}
function strikeWith(town: TownState, from: Point, mark: Monster, damage: number): void {
  mark.health = f(mark.health - damage);
  town.blows.push({
    serial: town.nextBlow++,
    from: { ...from },
    to: { ...mark.position },
    creature: mark.id,
    damage: lround(f(damage * 10)),
    onPerson: false,
    ranged: true,
    at: town.time,
    person: -1,
    strike: StrikeKind.Single,
    primary: true,
  });
}
function landTowerShots(town: TownState): void {
  let gone = towerMissed.get(town);
  if (gone?.length) towerMissed.set(town, (gone = gone.filter((m) => town.time - m.at < 1)));
  const list = towerShots.get(town);
  if (!list?.length) return;
  const due = list.filter((shot) => town.time >= shot.lands - 1e-6);
  if (!due.length) return;
  towerShots.set(town, list.filter((shot) => town.time < shot.lands - 1e-6));
  for (const shot of due) {
    const mark = nearestCatchable(town, shot.to, towerCatch);
    if (mark) strikeWith(town, shot.from, mark, shot.damage);
    else {
      if (!gone) towerMissed.set(town, (gone = []));
      gone.push({ shot, at: town.time });
    }
  }
}
/**
 * Finished watchtowers answer a raid with arrows. Only a building raised for defence shoots (the user, 2026-11-29: "Unless
 * it is a defensive structure, do not have it attack"): the seat, bare camp or ringfort, never does.
 */
export function defendSettlement(this: TownState, _dt: number): void {
  const might = boon(this, Boon.Bulwark) ? boonRules.bulwarkVolley : 1;
  landTowerShots(this);
  for (const post of this.placed) {
    if (post.kind !== Structure.Watchtower || !post.built() || post.health <= 0 || post.faction !== this.controlFaction) continue;
    if (this.time < (this.volleyAt.get(post.id) ?? 0)) continue;
    const mark = nearestFoe(this, post, towerVolley.reach);
    if (mark) shoot(this, post, mark, f(towerVolley.damage * might), towerVolley.pause);
  }
}
