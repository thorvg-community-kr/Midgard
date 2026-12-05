import { stepFoeSkill } from './foe-skills';
import { beginFoeBlow, landFoeShots, looseFoeShot, stepFoeBlow } from './foe-strikes';
import { advanceSieges, guardianSlam } from './dungeon-siege';
import { nativeRandomRadial } from './native-random-order';
// Translated from Town::stir in src/game/town_monsters.cpp.
import { TownState } from './town-state';
import { type Monster, type Person } from './person';
import { Resources, isSeat } from './building-catalog';
import type { Building } from './town-models';
import type { CampEconomy } from './camp-economy';
import { point, add, sub, scale, distance, rotated, type Point } from './geometry';
import { f32 as f, hash01, lround } from './numeric';
import { lairBreed, placeFlow, strikeBuilding, type Breed, type CombatTown } from './town-monsters';
import { noteBreach, wallBetween, wallInWay } from './wall-breach';
import { chillPace } from './masteries';
import { cryBite, cryPace, cryQuick, stepCry } from './giant-cry';
import { familyPace, stepBurns } from './campaign-steps';
import { bossStep, isBoss } from './boss-raids';
import { settleBurningTrees } from './boss-wreck';
import { stepRounds } from './raid-rounds';
import { heldFast } from './odin-skill-rows';
import { besieged, gameMinutes, groupGap, invasionDials, siegeRaids } from './raid-progression';
import { CombatCue, MonsterRank, combatRules } from './combat-events';
import { rushPace } from './raider-rush';
import { beyond, gateActive, gateOrder, raidableBuilding, updateGateOpenings } from './gate-progression';
import { belongsToFaction } from './faction';
import { boundForOdin, buildingBound, losePrey, planRaiderApproach, pursueResident, queuedStep, raidPackPaces, separateMonsters } from './monster-navigation';
import { MeleeFront, meleeTarget, withinWallReach } from './monster-engagement';
import { commonNotice, hordeTarget, monsterNotice, noticeRules } from './fight-reach';
import { inside, peopleNear, unitsMoved } from './nearby-units';
import { choosePrey, raidRewardHealth, rankPace, rankRules } from './monster-ranks';
import { withinSight } from './play-area';
export interface EncounterTown extends TownState {
  stirWildlife(dt: number): void;
  camp(): Building | null;
  dayFraction(): number;
  sendPack(gate: number, gap?: number, least?: number): number;
  power(p: Person): number;
  raiding(): boolean;
  hurtGuest(person: Person, killed: boolean): void;
  wreck(beast: Monster, dt: number): void;
  settlementAt(at: Point): number;
  credit(gain: Resources, id: number): void;
  changeRenown(village: number, amount: number): void;
  rewardExperience(p: Person, points: number): void;
  economy(id: number): CampEconomy;
  defendSettlement(dt: number): void;
  tallyKill(beast: Monster): void;
  strikeDown(p: Person, cause: string, notice?: string): void;
  settlementOf(p: Person | Building): number;
  raze(id: number): void;
}
/** When each place's next group sets out; not saved, so a load sends the next groups at once. */
const nextGroup = new WeakMap<TownState, Map<number, number>>();
/** Since when no enemy has been afield; not saved. */
const quietSince = new WeakMap<TownState, number>();
/** An enemy on its way or fighting: a raider, or one of a place's horde roused by an attack on it. */
export const enemyAfield = (m: Monster): boolean => m.health > 0 && (m.raider || m.angry);
/** Besieged, the day's battle sends the horde (`raid-rounds.ts`). */
function sendStream(town: EncounterTown): void {
  if (town.combatField || town.peace) return;
  updateGateOpenings(town);
  if (town.titleShowcase) return;
  if (!invasionDials().stream) {
    nextGroup.delete(town);
    quietSince.delete(town);
    return;
  }
  // The days of battle: they begin when the player is ready, not with the first tree child (`raid-rounds.ts`). The
  // unending stream's own clock, its elite groups, bosses on the clock and the last stand went with the constant flow.
  stepRounds(town as unknown as CombatTown, beyond);
}
function sendGroup(town: EncounterTown, gate: number, due: Map<number, number>, needed: boolean): number {
  const uneven = hash01(town.world.seed(), town.raidCount, gate, 413),
    gap = groupGap(town.days, uneven, gameMinutes(town)),
    sent = town.sendPack(gate, gap, needed ? 1 : 0);
  due.set(gate, town.time + gap);
  return sent;
}
/** The debug mode's "Send a group now": the first open place's next group sets out at once, grace or not. Returns how many. */
export function sendGroupNow(town: EncounterTown): number {
  if (!besieged(town)) return 0;
  updateGateOpenings(town);
  const gate = gateOrder(town).find((place) => gateActive(town, place));
  if (gate === undefined) return 0;
  let due = nextGroup.get(town);
  if (!due) nextGroup.set(town, (due = new Map()));
  return sendGroup(town, gate, due, true);
}
/** What the debug readout tells of the stream: enemies afield, the next group's size and wait, the stream's minutes. */
export interface StreamOutlook {
  afield: number;
  /** Raiders a minute out of every open place together. */
  flow: number;
  /** Seconds until the next group sets out; undefined while the stream is off or nothing is open. */
  wait: number | undefined;
  minutes: number;
}
export function streamOutlook(town: EncounterTown): StreamOutlook {
  const afield = town.beasts.reduce((count, m) => count + Number(enemyAfield(m)), 0),
    dials = invasionDials(),
    since = quietSince.get(town),
    quietLeft = !afield && since !== undefined ? dials.quiet - (town.time - since) : Infinity,
    open = besieged(town) ? gateOrder(town).filter((gate) => gateActive(town, gate)) : [],
    due = nextGroup.get(town),
    next = open.length ? Math.min(...open.map((gate) => due?.get(gate) ?? town.time)) : undefined,
    left = Math.min(quietLeft, next === undefined ? 0 : next - town.time);
  return {
    afield,
    flow: Math.round(open.reduce((sum, gate) => sum + placeFlow(town, gate), 0)),
    wait: open.length && dials.stream ? Math.max(0, left) : undefined,
    minutes: gameMinutes(town),
  };
}
/** Whom each spitter spits at: it keeps one mark while that one is in scent, so it never swaps from tick to tick. */
const spitMarks = new WeakMap<Monster, Person>();
/** Whom a spitter means to spit at next, for the picture of its shot in flight. */
export const spitMarkOf = (beast: Monster): Person | undefined => spitMarks.get(beast);
/**
 * A spitter fights from range on the open map as it does beyond a gate: it spits from up to `spitReach`, backs off
 * from whoever comes nearer than `spitShy` and closes in only when its mark is out of reach. Between the two it
 * stands, so it never dithers on the edge of either. False when it cannot reach its mark at all.
 */
function spit(town: EncounterTown, beast: Monster, candidates: readonly Person[], breed: Breed, step: number, power: number): boolean {
  const kept = spitMarks.get(beast),
    mark = kept && candidates.includes(kept) ? kept : choosePrey(beast, candidates);
  if (!mark) {
    spitMarks.delete(beast);
    return false;
  }
  spitMarks.set(beast, mark);
  const gap = distance(beast.position, mark.position),
    inSight = withinSight(town, beast.position),
    away = gap > 0.01 ? scale(sub(beast.position, mark.position), 1 / gap) : rotated(point(1, 0), beast.id * 2.39996);
  if (gap < rankRules.spitShy) {
    const back = add(beast.position, scale(away, step));
    beast.path = [];
    if (town.grid.walkable(back) && town.grid.clear(beast.position, back, Infinity, true)) beast.position = back;
  } else if (gap > rankRules.spitReach * 0.9 || !inSight) {
    // From the land beyond it comes in before it spits: nobody is struck by what cannot be struck back.
    if (!pursueResident(town, beast, mark, inSight ? add(mark.position, scale(away, rankRules.spitReach * 0.75)) : mark.position, step)) return false;
  } else if (beast.path.length) beast.path = [];
  if (inSight && gap <= rankRules.spitReach && town.time >= beast.ready && town.grid.clear(beast.position, mark.position, Infinity)) {
    looseFoeShot(town, beast, mark, breed, power);
  }
  return true;
}
/** Raiders whose way a wall stands across tear at it, once they are against it (`wall-breach.ts`). */
function tearAtWalls(town: EncounterTown): void {
  for (const beast of town.beasts) {
    if (!beast.raider || beast.health <= 0 || town.time < beast.ready) continue;
    const wall = wallInWay(town, beast);
    if (!wall || !withinWallReach(wall.footprint(), beast.position)) continue;
    noteBreach(town, beast, wall);
    strikeBuilding(town, beast, wall);
  }
}
export function stir(this: EncounterTown, dt: number): void {
  this.blows = this.blows.filter((h) => !(this.time - h.at > 2));
  this.events = this.events.filter((event) => {
    const lifetime = event.cue === CombatCue.Telegraph ? Math.max(combatRules.eventSeconds, event.duration) : combatRules.eventSeconds;
    return this.time - event.at <= lifetime;
  });
  this.stirWildlife(dt);
  const siege = besieged(this);
  if (siege) sendStream(this);
  stepBurns(this, dt);
  settleBurningTrees(this as never);
  landFoeShots(this as never);
  const raidOn = this.raiding();
  this.defendSettlement(dt);
  const raiderBite = siege ? siegeRaids.raiderBite : 1;
  const front = new MeleeFront(this), packPaces = raidOn || siege ? raidPackPaces(this) : undefined;
  for (const beast of this.beasts) {
    if (beast.health <= 0) continue;
    // Old saves and newly finished buildings can leave a creature on an impassable tile.
    if (!this.grid.walkable(beast.position)) beast.position = this.grid.nearestWalkable(beast.position);
    // Held (a merged maul warrior's blow, `kind-skills.ts`): it neither walks nor bites until it is let go.
    if (heldFast(beast, this.time)) continue;
    // A giant rearing for its war cry stands (`giant-cry.ts`).
    if (stepCry(this, beast)) continue;
    // A melee blow winding up: it stands to its contact.
    if (stepFoeBlow(this as never, beast)) continue;
    const breed = lairBreed(this.world, beast), pace = rankPace(beast) * chillPace(this, beast) * familyPace(this, beast) * cryPace(this, beast);
    // A monster notices whom it can reach (`fight-reach.ts`); a raider of the stream takes up any of Odin's people
    // within the common range, and keeps the one it is on a little farther.
    // One bound for a building turns only on whoever comes within its bite, so it reaches the wall and tears at it; so
    // does an elite bound for Odin, so it reaches him.
    const scent = beast.raider && !buildingBound(beast) && !boundForOdin(beast) ? commonNotice() + (meleeTarget(beast) ? noticeRules.hold : 0) : monsterNotice(beast);
    const prey = (p: Person): boolean =>
      !p.inside && p.health > 0 && p.downedAt < 0 && (!beast.raider || belongsToFaction(p));
    // A monster already at someone's throat keeps them: it need not look round at everyone else.
    const held = beast.rank === MonsterRank.Guardian ? undefined : front.contact(beast);
    const candidates = held && prey(held) && inside(held.position, beast.position, scent) ? [held]
      : peopleNear(this, beast.position, scent, prey, true);
    // The guardian can strike the ground from behind its own front rank.
    if (beast.rank === MonsterRank.Guardian &&
      (isBoss(beast) ? bossStep(this as unknown as Parameters<typeof bossStep>[0], beast) : guardianSlam(this, beast, choosePrey(beast, candidates) ?? undefined))) continue;
    if (stepFoeSkill(this, beast, candidates, breed, raiderBite * cryBite(this, beast))) continue;
    const run = rushPace(beast, this.time, candidates), stepToFight = f(f(breed.speed * f(0.8) * pace * run) * f(dt));
    if (beast.rank === MonsterRank.Spitter) {
      front.release(beast);
      if (spit(this, beast, candidates, breed, stepToFight, (beast.raider ? raiderBite : 1) * cryBite(this, beast))) continue;
    }
    let claim = front.pick(beast, candidates);
    while (claim) {
      const goal = front.goal(claim);
      if (front.inPlace(beast, claim, goal) && !(this.grid.tolls && wallBetween(this, beast.position, claim.person.position))) {
        this.engage(claim.person);
        beast.prey = -1;
        if (beast.path.length) beast.path = [];
        if (this.time >= beast.ready) {
          beginFoeBlow(this, beast, claim.person, breed, (beast.raider ? raiderBite : 1) * cryBite(this, beast));
          // Heartened by a cry, its next blow comes sooner.
          const quick = cryQuick(this, beast);
          if (quick > 1) beast.ready = this.time + (beast.ready - this.time) / quick;
        }
        break;
      }
      if (pursueResident(this, beast, claim.person, goal, stepToFight)) break;
      front.unreachable(beast, claim.person);
      claim = front.pick(beast, candidates);
    }
    if (claim) continue;
    losePrey(beast);
    // A place's roused horde has a goal, not a scent: it goes for the attackers at its own mouth (`hordeTarget`).
    const attacker = hordeTarget(this, beast);
    if (attacker && pursueResident(this, beast, attacker, attacker.position, stepToFight)) continue;
    // Dungeon defenders hold outside a full front until a place opens. Raiders have a settlement to reach.
    if (candidates.length && !beast.raider) continue;
    beast.angry = false;
    if (beast.raider) {
      planRaiderApproach(this, beast);
    } else if (!beast.path.length && this.roll() < dt * 0.3) {
      const at = this.grid.nearestWalkable(add(beast.home, nativeRandomRadial(() => this.roll(), 1.5, 4, 6.2832)));
      beast.path = this.grid.clear(beast.position, at, Infinity, true) ? [at] : this.grid.path(beast.position, at, true).slice(1);
    }
    this.wreck(beast, dt);
    let step = queuedStep(this, beast, f((beast.raider ? f(breed.speed * f(0.8) * pace * run * (packPaces?.get(beast) ?? 1)) : f(0.5)) * f(dt)));
    while (step > 0 && beast.path.length) {
      const gap = distance(beast.position, beast.path[0]),
        next =
          gap <= step
            ? { ...beast.path[0] }
            : add(beast.position, scale(sub(beast.path[0], beast.position), f(step / gap)));
      if (!this.grid.clear(beast.position, next, Infinity, true)) {
        // A wall across its way: it stands there and tears it down (`wall-breach.ts`).
        if (beast.raider && this.grid.tollAlong(beast.position, next) >= 0) break;
        // A leg can pass the coarse check and still clip the corner of a blocked cell. Refused outright, the
        // same step is planned again for ever and the raid never ends: the raider slides along the corner.
        const along = point(next.x, beast.position.y),
          aside = point(beast.position.x, next.y),
          wider = Math.abs(next.x - beast.position.x) >= Math.abs(next.y - beast.position.y),
          slide = !beast.raider
            ? undefined
            : (wider ? [along, aside] : [aside, along]).find(
                (to) => distance(to, beast.position) > f(1e-4) && this.grid.clear(beast.position, to, Infinity, true),
              );
        if (slide) beast.position = slide;
        else beast.path = [];
        break;
      }
      beast.position = next;
      if (gap <= step) {
        beast.path.shift();
        step = f(step - gap);
      } else step = 0;
    }
  }
  if (this.grid.tolls) tearAtWalls(this);
  separateMonsters(this, dt);
  unitsMoved(this);
  let fellAtBuilding = false;
  for (const beast of this.beasts) {
    if (beast.health > 0) continue;
    fellAtBuilding ||= beast.raider && this.placed.some(b => raidableBuilding(this, b) &&
      distance(beast.position, b.center) <= siegeRaids.alarmReach);
    this.tallyKill(beast);
    const bounty = beast.raider && beast.vigor > 0 ? Math.max(1, lround(raidRewardHealth(beast) * 0.5)) :
        lround(f(lairBreed(this.world, beast).health * (beast.raider ? f(0.5) : f(0.4)))),
      village = this.settlementAt(beast.position);
    this.credit(new Resources(bounty), village);
    this.economy(village).today.bounty += bounty;
    this.raidBounty += beast.raider ? bounty : 0;
    if (beast.raider) ++this.raidKills;
    else if (beast.brood < 0) this.notify('A monster is slain (+' + bounty + ' gold)');
  }
  this.beasts = this.beasts.filter((m) => m.health > 0);
  // The last raider at a building is down: a raid is beaten off, counted unannounced (the Arms quest asks for one).
  if ((raidOn || fellAtBuilding) && !this.raiding()) {
    ++this.chronicle.raidsRepelled;
    this.raidKills = this.raidBounty = 0;
  }
  advanceSieges(this);
}
