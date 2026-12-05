// The campaign in three steps, on by default behind the switch `steps` (`experiments.ts`; it needs the bosses, which it
// turns on with it; off, the days go on without end). The user wrote on 2026-12-01, "I would like there to be 3 kinds of enemy. The
// bone-based ones, as now, are the first step. Bosses come at rounds 5 and 10. The next step is snowy-mountain based,
// ice based / death based (skeletons or frost-giant kinds ...). The next step would be good as fire / Ragnarök based.",
// "And when the last one is beaten [an ending plays] ... the end has a Ragnarök-based boss come out, and 'the age of
// humans has begun'.", "And at the ice step make it snow. / Yes [ash and embers in the fire step]. And in step 1 rain
// and lightning come now and then. / I like it hard."
//
// Then, on 2026-12-02: "And let's make the rounds 9. Round 1 → basic; round 2 → mid-boss; round 3 → boss; round 4 →
// frost/skeletal basic; round 5 → mid-boss; round 6 → boss; ... like this, so that it matches 9, the special number in
// Norse mythology." and "Just have the boss alone come out." So nine days in three steps of three (`raid-rounds.ts`):
// Ymir's thought, then the frost family of the mountains, then the fire family of Muspell; a step's plain day, its
// mid-boss's day, its boss's day, each boss alone (`bossesOfDay`); Surtr on day 9, whose fall wins the run (`Saga.Won`)
// while the rest crumble in the ending. What a day's horde is made of is derived from the day reached (`round:<n>` of `town.told`) and
// each raider's id and rank, a boss's from its number: nothing new is saved. Chill and burn on the struck are kept in
// memory only, as the weather is.
import { noteBossDay } from './aesir';
import { spendHornGuard } from './aesir-guard';
import { CombatCue, MonsterRank } from './combat-events';
import { experiment } from './experiments';
import { bossNumber, isBoss } from './boss-raids';
import { beginBossMotion } from './boss-motion';
import { wreckIn, wreckRules } from './boss-wreck';
import { round } from './danger-marks';
import { hash01, f32 as f, clamp } from './numeric';
import { odinOf } from './odin-identity';
import { Weather } from './climate';
import { dayWeather } from './day-weather';
import { invasionDials } from './raid-progression';
import { dayPhase, roundReached } from './battle-state';
import { sagaWon } from './gate-seals';
import type { Monster, Person } from './person';
import type { TownState } from './town-state';

export enum Family {
  /** Ymir's thought, the bone-based family of the first step. */
  Thought,
  Frost,
  Fire,
}
export enum FoeBody {
  /** Drawn as its lair's kind of Ymir's thought. */
  Thought,
  Wolf,
  /** The upright one of a family: the skeleton soldier of the frost or an armed giant of Muspell. */
  Soldier,
  Giant,
  /** The bosses of the two new steps. */
  Lord,
  King,
  Captain,
  Surtr,
}
export enum FoeArms {
  None,
  Sword,
  Axe,
  /** A spear, with a shield in the other hand on a skeleton. */
  Spear,
  Bow,
  Club,
}
export interface FoeLook {
  readonly family: Family;
  readonly body: FoeBody;
  readonly arms: FoeArms;
}
/** The campaign's own numbers; the difficulty of each step is a row of the Invasion settings (`stepHarden`). */
export const stepRules = {
  /** Three days a step (the user, 2026-12-02: "let's make the rounds 9"). */
  daysPerStep: 3,
  steps: 3,
  /** The day of the last boss: Surtr. */
  lastDay: 9,
  /** The days of a step that bring its bosses, each alone: its mid-boss on the one, its boss on the other (`bossesOfDay`). */
  firstBossDay: 2,
  secondBossDay: 3,
  /** Of the plain fighters and of the swarm, the share that are wolves; the rest stand upright. A stalker is a wolf, a
   * brute a giant, a spitter an archer. Some frost archers are giants. */
  wolves: { plain: 0.35, swarm: 0.6 },
  /** A wolf runs this much faster than its family's upright ones. */
  wolfPace: 1.2,
  /** Seconds of one spell of a step's weather, and how long snow takes to lie and to go. */
  spell: 40,
  snowLies: 50,
  /** A boss of the frost or the fire stands this much longer than the slot's own health, before its step's hardening;
   * without it Surtr fell in sixteen seconds to a settlement that had held twenty days. */
  bossHealth: 5.5,
  /** Each boss's own share on top, by slot, so every one lives to show all its patterns: the captain and Surtr fell too soon. */
  bossOwn: [1, 1, 1, 1, 1.2, 1.3] as readonly number[],
  /** Every boss of the campaign, the first step's too, stands this much longer than the stream's boss of its slot: a
   * line that merged and stood together felled the fragment of Ymir in twelve to seventeen seconds, before its first
   * slam, and Surtr in under twenty (the user, 2026-12-01: "I like it hard."). `bossHealth` is on top for the frost and
   * the fire. */
  bossFirst: 3.75,
};
/** What sets each family apart, on top of the days that grow harder: the frost is slow and tough and its blows chill
 * (the struck walks at `chill` of its pace for `chillSeconds`); the fire is quick and its blows burn (the struck loses
 * `burn` of the blow again over `burnSeconds`). */
export const familyRules = {
  [Family.Thought]: { health: 1, pace: 1, chill: 1, chillSeconds: 0, burn: 0, burnSeconds: 0 },
  [Family.Frost]: { health: 1.7, pace: 0.85, chill: 0.55, chillSeconds: 1.2, burn: 0, burnSeconds: 0 },
  [Family.Fire]: { health: 1.1, pace: 1.2, chill: 1, chillSeconds: 0, burn: 0.5, burnSeconds: 2 },
};
export const stepsOn = (): boolean => experiment('steps');
/**
 * Seconds each day's battle lasts, from "Begin the day" to dusk (the user, 2026-12-02: "Now each round's time can
 * differ."): a step's first day shortest and its boss's day the longest, the first step short so the first battle comes
 * and goes quickly, each step longer than the last. Days past nine (the days without end) grow by five seconds a day to
 * three minutes. The Invasion row "Day length" multiplies it (`dayScale`).
 */
export const dayLengths: readonly number[] = [60, 80, 90, 90, 100, 110, 110, 120, 130];
export const dayLength = (day: number): number =>
  day <= dayLengths.length ? dayLengths[Math.max(1, day) - 1] : Math.min(180, dayLengths.at(-1)! + 5 * (day - dayLengths.length));
/** The step a day belongs to: 0 for days 1 to 3, 1 for 4 to 6, 2 from 7. */
export const stepOfDay = (day: number): number =>
  clamp(Math.floor((Math.max(1, day) - 1) / stepRules.daysPerStep), 0, stepRules.steps - 1);
/** The family of the day reached, in a game of the campaign; the thought otherwise. */
export const dayFamily = (town: TownState): Family => (stepsOn() ? (stepOfDay(roundReached(town)) as Family) : Family.Thought);
/** The family a raider belongs to: a boss's by its number (two to a step), any other by the day it came on. */
export function familyOf(town: TownState, beast: Monster): Family {
  if (!stepsOn() || !beast.raider) return Family.Thought;
  if (isBoss(beast)) return clamp(Math.floor(bossNumber(beast) / 2), 0, stepRules.steps - 1) as Family;
  return dayFamily(town);
}
/** The body and arms of a raider of `family`, by its id and rank (the same for the engine and the picture). */
export function lookOf(family: Family, id: number, rank: MonsterRank, boss = -1): FoeLook {
  if (family === Family.Thought) return { family, body: FoeBody.Thought, arms: FoeArms.None };
  if (boss >= 0) {
    const body = family === Family.Frost ? (boss % 2 ? FoeBody.King : FoeBody.Lord) : boss % 2 ? FoeBody.Surtr : FoeBody.Captain;
    return { family, body, arms: FoeArms.None };
  }
  const roll = hash01(id, rank, 0x57e95);
  if (rank === MonsterRank.Brute) return { family, body: FoeBody.Giant, arms: roll < 0.5 ? FoeArms.Club : FoeArms.None };
  if (rank === MonsterRank.Spitter) {
    return { family, body: family === Family.Frost && roll < 1 / 3 ? FoeBody.Giant : FoeBody.Soldier, arms: FoeArms.Bow };
  }
  const wolves = rank === MonsterRank.Stalker ? 1 : rank === MonsterRank.Swarmer ? stepRules.wolves.swarm : stepRules.wolves.plain;
  if (roll < wolves) return { family, body: FoeBody.Wolf, arms: FoeArms.None };
  const gear = hash01(id, 0x5a1d, 0),
    arms = family === Family.Frost ? [FoeArms.Sword, FoeArms.Axe, FoeArms.Spear][Math.floor(gear * 3)]
      : gear < 0.5 ? FoeArms.Club : FoeArms.None;
  return { family, body: FoeBody.Soldier, arms };
}
const foeLooks = new WeakMap<Monster, { id: number; rank: MonsterRank; boss: number; look: FoeLook }>();
/** Body and arms are shared by the monster's movement, combat and rig until its defining fields change. */
export function foeLook(town: TownState, beast: Monster, family = familyOf(town, beast)): FoeLook {
  const { id, rank } = beast, boss = isBoss(beast) ? bossNumber(beast) : -1;
  const cached = foeLooks.get(beast);
  if (cached && cached.look.family === family && cached.id === id && cached.rank === rank && cached.boss === boss) return cached.look;
  const look = lookOf(family, id, rank, boss);
  foeLooks.set(beast, { id, rank, boss, look });
  return look;
}
/** True for a raider of a new family that shoots arrows in place of spitting rime. */
export const shootsArrows = (town: TownState, beast: Monster): boolean =>
  beast.rank === MonsterRank.Spitter && familyOf(town, beast) !== Family.Thought;

/** A raider of the campaign set out: its family's toughness and the step's own hardening (`stepHarden`). */
export function dressForStep(town: TownState, beast: Monster): void {
  const family = familyOf(town, beast);
  if (family === Family.Thought) return;
  const hard = stepToughness(town, beast),
    bite = (1 + invasionDials().stepHarden) ** family;
  beast.health = f(beast.health * hard);
  beast.vigor = f(beast.vigor * hard);
  beast.strength = f(beast.strength * bite);
}
/** How much tougher a raider of the campaign is for its family and its step (`dressForStep`); what it teaches when
 * felled is taken from its health without it, as without the days' hardening (`hardnessNow`). */
export function stepToughness(town: TownState, beast: Monster): number {
  const family = familyOf(town, beast);
  return family === Family.Thought ? 1 : familyRules[family].health * (1 + invasionDials().stepHarden) ** family;
}
/** The share of its pace a raider walks at: its family's, a wolf's quicker. */
export function familyPace(town: TownState, beast: Monster): number {
  const family = familyOf(town, beast);
  if (family === Family.Thought) return 1;
  return familyRules[family].pace * (foeLook(town, beast, family).body === FoeBody.Wolf ? stepRules.wolfPace : 1);
}

interface Struck {
  chilledUntil: number;
  burnUntil: number;
  /** Health a second the burn takes, before the struck one's vitality. */
  burn: number;
}
const struck = new WeakMap<Person, Struck>();
const struckOf = (p: Person): Struck => {
  let s = struck.get(p);
  if (!s) struck.set(p, (s = { chilledUntil: -1, burnUntil: -1, burn: 0 }));
  return s;
};
/** A raider's blow has landed on `prey` for `bite` (before vitality): a frost blow chills, a fire blow burns. */
export function strikeWithFamily(town: TownState, beast: Monster, prey: Person, bite: number): void {
  const family = familyOf(town, beast);
  if (family === Family.Thought || bite <= 0) return;
  const rules = familyRules[family], s = struckOf(prey);
  if (rules.chillSeconds > 0) s.chilledUntil = Math.max(s.chilledUntil, town.time + rules.chillSeconds);
  if (rules.burnSeconds > 0) {
    // A fresh burn takes the place of a weaker one; burns do not pile up.
    const rate = (bite * rules.burn) / rules.burnSeconds;
    if (town.time >= s.burnUntil || rate >= s.burn) s.burn = rate;
    s.burnUntil = town.time + rules.burnSeconds;
  }
}
/** The share of its pace someone of Odin's walks at: less for a moment after a frost blow. */
export const chilledPace = (town: TownState, p: Person): number => {
  const s = struck.get(p);
  return s && s.chilledUntil > town.time ? familyRules[Family.Frost].chill : 1;
};
/** True while `p` burns, or is chilled, for the picture. */
export const burning = (town: TownState, p: Person): boolean => (struck.get(p)?.burnUntil ?? -1) > town.time;
export const chilled = (town: TownState, p: Person): boolean => (struck.get(p)?.chilledUntil ?? -1) > town.time;
interface BurnTown extends TownState {
  strikeDown(p: Person, cause: string, notice?: string): void;
}
/** One tick of the burns: each burning one of Odin's loses a little health; struck down by it, it falls as to a blow. */
export function stepBurns(town: BurnTown, dt: number): void {
  if (!stepsOn()) return;
  for (const p of town.folk) {
    const s = struck.get(p);
    if (!s || s.burnUntil <= town.time - dt || p.health <= 0 || p.downedAt >= 0) continue;
    const span = Math.min(dt, s.burnUntil - (town.time - dt));
    p.health = f(p.health - (s.burn * Math.max(0, span)) / Math.max(1e-6, p.vitalityMultiplier()));
    if (p.health <= 0) town.strikeDown(p, 'Burned', p.name + ' burned');
  }
}

/** A boss of the campaign: its name, what is told as it comes and as it falls. The first two keep their own. */
const bossWords: readonly (readonly [string, string, string] | null)[] = [
  null,
  null,
  ['Frost giant lord', 'The frost giant lord comes.', 'The frost giant lord has fallen. Odin grows stronger.'],
  ['Skeleton king', 'The skeleton king comes.', 'The skeleton king has fallen. Odin grows stronger.'],
  ['Fire giant captain', 'The fire giant captain comes.', 'The fire giant captain has fallen. Odin grows stronger.'],
  ['Surtr', 'Surtr comes, his sword aflame.', 'Surtr has fallen.'],
];
/** The share of its slot's health a boss of the campaign has: the frost's and the fire's are tougher. */
export function stepBossHealth(slot: number): number {
  if (!stepsOn()) return 1;
  if (slot < 2) return stepRules.bossFirst;
  const family = Math.min(stepRules.steps - 1, Math.floor(slot / 2)) as Family;
  return stepRules.bossHealth * familyRules[family].health * (1 + invasionDials().stepHarden) ** family * (stepRules.bossOwn[slot] ?? 1);
}
/** The words of boss number `n` in the campaign: [name, comes, falls], or undefined for the first step's own. */
export const stepBossWords = (n: number): readonly [string, string, string] | undefined =>
  stepsOn() ? (bossWords[n] ?? undefined) : undefined;
/** The number of the last boss: Surtr, a step's second boss of the last step. */
export const lastBoss = stepRules.steps * 2 - 1;
/** A boss of a day: its number (`bossNumber`). */
export interface DayBoss {
  slot: number;
}
/** The boss day `day` brings: in the campaign a step's mid-boss on its second day and its boss on its third, each alone;
 * in plain rounds one every fifth day. */
export function bossesOfDay(day: number): DayBoss[] {
  if (day < 1) return [];
  if (!stepsOn()) return day % 5 === 0 ? [{ slot: day / 5 - 1 }] : [];
  const step = stepOfDay(day), k = ((day - 1) % stepRules.daysPerStep) + 1;
  if (day > stepRules.lastDay) return [];
  if (k === stepRules.firstBossDay) return [{ slot: 2 * step }];
  if (k === stepRules.secondBossDay) return [{ slot: 2 * step + 1 }];
  return [];
}
export const isSurtr = (beast: Monster): boolean => stepsOn() && isBoss(beast) && bossNumber(beast) >= lastBoss;
/** A boss has fallen: Surtr's fall wins the run (`Saga.Won`), kept as one entry of `town.told`. */
export function bossFelled(town: TownState, beast: Monster): void {
  // Its day is told: the Æsir answer the step's boss (`aesir.ts`).
  noteBossDay(town);
  if (!isSurtr(beast) || town.told.includes(sagaWon)) return;
  const odin = odinOf(town);
  if (!odin || odin.downedAt >= 0) return;
  // The war is over: no group sets out any more. What is left of the day crumbles in the ending (`epilogue.ts`).
  town.told.push(sagaWon);
  town.peace = true;
  wonAt.set(town, town.time);
}
/** When the run was won in this session; a won run loaded has no such moment. */
const wonAt = new WeakMap<TownState, number>();
/** Seconds the world goes on after Surtr's fall, so his body breaks and the field settles, before the ending plays. */
export const settleAfterWin = 4;
/** True once a won run's ending is due: its settling seconds are over, or it was loaded won. */
export const endingDue = (town: TownState): boolean =>
  !!town.told?.includes(sagaWon) && town.time - (wonAt.get(town) ?? -Infinity) >= settleAfterWin;
/** The game clock when the run was won: the time held stops there, not when the ending begins. */
export const wonTime = (town: TownState): number => wonAt.get(town) ?? town.time;

/** A step's weather, posed on the sky each tick as the title poses its own (`Sky.pose`): spells drawn from the seed. */
interface Spell {
  weather: Weather;
  intensity: number;
  wind: number;
}
const spellsOf: readonly ((roll: number, swell: number) => Spell)[] = [
  // The first step: fair spells, and now and then rain or a thunderstorm.
  (roll, swell) =>
    roll < 0.35 ? { weather: Weather.Clear, intensity: 0, wind: 0.15 + 0.2 * swell }
      : roll < 0.6 ? { weather: Weather.Cloudy, intensity: 0, wind: 0.3 + 0.2 * swell }
        : roll < 0.84 ? { weather: Weather.Rain, intensity: 0.35 + 0.45 * swell, wind: 0.35 + 0.3 * swell }
          : { weather: Weather.Storm, intensity: 0.75 + 0.25 * swell, wind: 0.55 + 0.35 * swell },
  // The frost: it snows, lighter and heavier.
  (_roll, swell) => ({ weather: Weather.Snow, intensity: 0.35 + 0.5 * swell, wind: 0.2 + 0.35 * swell }),
  // Muspell's fire: no rain under the ashen sky; ash and embers drift on the wind (the renderer's).
  (_roll, swell) => ({ weather: Weather.Cloudy, intensity: 0, wind: 0.3 + 0.3 * swell }),
];
const cover = new WeakMap<TownState, { snow: number; at: number }>();
/** True while a step's weather leads the sky: the campaign, in a game of Odin's, until the war is over. */
export const stepWeatherOn = (town: TownState): boolean =>
  // Not once the war is over (`town.peace`): the ending clears the sky its own way.
  stepsOn() && !town.titleShowcase && !town.combatField && !town.peace && !!odinOf(town);
/** Poses the step's weather on the sky; call each tick after the sky has advanced. */
/** The step whose sky stands: in the night the day to come's, so the frost's snow lies before its first battle. */
const skyStep = (town: TownState): number => stepOfDay(roundReached(town) + (dayPhase(town) === 'night' ? 1 : 0));
export function poseStepWeather(town: TownState): void {
  if (!stepWeatherOn(town)) return;
  const step = skyStep(town),
    spell = Math.floor(town.time / stepRules.spell),
    roll = hash01(town.world.seed(), spell, step, 0x3ea7),
    swell = hash01(town.world.seed(), spell, 0x3ea8),
    // While the first step's boss calls the storm (`boss-storm.ts`) the sky is a thunderstorm; no rule reads it.
    now = step === 0 && dayPhase(town) !== 'night' && town.beasts.some((m) => m.health > 0 && isBoss(m)) ? { weather: Weather.Storm, intensity: 0.8, wind: 0.6 } : (dayWeather(town, swell) ?? spellsOf[step](roll, swell)),
    sky = town.weather();
  sky.pose(now.weather, now.intensity, now.wind);
  // Snow lies over the step of the frost and goes again after it.
  const lying = cover.get(town) ?? { snow: town.climate().snow, at: town.time },
    dt = Math.max(0, town.time - lying.at);
  lying.snow = clamp(lying.snow + (step === 1 ? 1 : -1) * dt / stepRules.snowLies, 0, 1);
  lying.at = town.time;
  cover.set(town, lying);
  sky.settle(lying.snow);
}
/** The step whose sky is shown, for the picture: the ash of Muspell dims and reddens it. -1 outside the campaign. */
export const shownStep = (town: TownState): number => (stepWeatherOn(town) ? skyStep(town) : -1);
/** How the tally names the step: plain words. */
export const stepNames = ["Ymir's remnant", 'Frost', 'Fire'] as const;
/** Each body's size among tree children, as the first family's kinds have theirs (`thoughtSize`): a wolf as the rime
 * hound, an upright one as the rime dead, a giant as the wide giant; a boss keeps the guardian's full size. */
const bodySize: Readonly<Record<FoeBody, number>> = {
  [FoeBody.Thought]: 0,
  [FoeBody.Wolf]: 0.72,
  [FoeBody.Soldier]: 0.7,
  [FoeBody.Giant]: 0.6,
  [FoeBody.Lord]: 1,
  [FoeBody.King]: 1,
  [FoeBody.Captain]: 1,
  [FoeBody.Surtr]: 1,
};
/** The size of a raider of the campaign's new families among tree children; undefined for the thought. */
export function campaignSize(town: TownState, beast: Monster): number | undefined {
  const family = familyOf(town, beast);
  if (family === Family.Thought) return undefined;
  return bodySize[foeLook(town, beast, family).body];
}

/** Surtr's second pattern: a line of fire laid along the ground from him toward Odin, marked as it fills and then
 * burning everyone of Odin's still on it. He keeps walking while it fills: it is stepped out of. */
export const surtrLineRules = {
  /** Seconds before the first line and between lines, how long a line fills, and how far off Odin must stand. */
  first: 6,
  every: 12,
  windup: 1.4,
  reach: 7,
  /** The line's marks: how many, how far apart (tiles) and their radius. */
  marks: 6,
  spacing: 1.15,
  radius: 0.75,
  /** What it takes of Odin's health and of a tree child's (before its vitality); it also burns (`familyRules`). */
  odinShare: 0.16,
  childShare: 0.15,
};
interface LineState {
  at: number;
  lands: number;
  marks: { x: number; y: number }[];
}
const lines = new WeakMap<Monster, LineState>();
interface LineTown extends TownState {
  strikeDown(p: Person, cause: string, notice?: string): void;
}
export function surtrLine(town: LineTown, beast: Monster): void {
  let line = lines.get(beast);
  if (!line) lines.set(beast, (line = { at: town.time + surtrLineRules.first, lands: -1, marks: [] }));
  const rules = surtrLineRules;
  if (line.lands >= 0) {
    if (town.time < line.lands) return;
    for (const mark of line.marks) {
      for (const p of town.folk) {
        if (p.inside || p.health <= 0 || p.downedAt >= 0 || p.faction !== town.controlFaction) continue;
        if (Math.hypot(p.position.x - mark.x, p.position.y - mark.y) > rules.radius) continue;
        const ward = spendHornGuard(p, town.time),
          share = ward * (p === odinOf(town) ? rules.odinShare : rules.childShare / Math.max(1, p.vitalityMultiplier()));
        town.engage(p);
        p.health = f(p.health - share);
        strikeWithFamily(town, beast, p, share);
        if (p.health <= 0) town.strikeDown(p, 'Burned by Surtr', p.name + ' was burned by Surtr');
      }
      town.emit(CombatCue.Slam, mark, { creature: -1, radius: rules.radius });
    }
    // The line burns through what stands on it (`boss-wreck.ts`): the nearest to him first.
    let wrecked = 0;
    for (const mark of line.marks) wrecked += wreckIn(town, round(mark, rules.radius), beast.position, wreckRules.line - wrecked, true);
    line.lands = -1;
    line.marks = [];
    line.at = town.time + rules.every;
    return;
  }
  const odin = odinOf(town);
  if (town.time < line.at || beast.windupUntil >= 0 || !odin || odin.health <= 0 || odin.downedAt >= 0) return;
  const dx = odin.position.x - beast.position.x, dy = odin.position.y - beast.position.y, gap = Math.hypot(dx, dy);
  if (gap > rules.reach || gap < 0.5) return;
  // From his feet through where Odin stands and on past him.
  for (let i = 1; i <= rules.marks; ++i) {
    const at = town.grid.nearestWalkable({ x: beast.position.x + (dx / gap) * rules.spacing * i, y: beast.position.y + (dy / gap) * rules.spacing * i });
    line.marks.push({ x: at.x, y: at.y });
    town.emit(CombatCue.Telegraph, at, { creature: -1, radius: rules.radius, duration: rules.windup });
  }
  line.lands = town.time + rules.windup;
  beginBossMotion(beast, true, town.time, line.lands, odin.position);
}
