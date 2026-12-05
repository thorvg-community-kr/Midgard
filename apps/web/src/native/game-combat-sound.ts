// What a fight sounds like: every blow as it sounded on 2026-11-27 (the user preferred those to the hit matrix that
// replaced them), thinned so a crowd stays legible while no blow goes unheard. The horde is heard only in its blows
// and the bosses (the user, 2026-12-02: "Let's just take out the monster sounds. It would be good to have only the
// boss sounds. Let's just put in only striking / being struck / attacking and the like."): a monster's blow on one of
// Odin's or on a wall, rime spat, and a boss's arrival, slam and fall, Surtr's his own. No bed and no voice. A monster's
// end is heard as it breaks (the user, 2026-12-03, removing the rule that it was heard only through its blow).
import type { Person, Hit } from '../../../../packages/engine/src/person';
import {
  CombatCue,
  MonsterRank,
  type CombatEvent,
} from '../../../../packages/engine/src/combat-events';
import { StrikeKind } from '../../../../packages/engine/src/strike-kind';
import { combatItem } from '../../../../packages/engine/src/equipment';
import { isOdin } from '../../../../packages/engine/src/odin-identity';
import { isSprout } from '../../../../packages/engine/src/sprouts';
import { varietyOf } from '../../../../packages/engine/src/kind-varieties';
import type { Point } from '../../../../packages/engine/src/geometry';
import { f32 } from '../../../../packages/engine/src/numeric';
import type { Town } from '../../../../packages/engine/src/town';
import { skillCasts, type SkillCast } from '../../../../packages/engine/src/odin-skills';
import type { CombatTown } from '../../../../packages/engine/src/town-monsters';
import { isBoss } from '../../../../packages/engine/src/boss-raids';
import { Family, dayFamily, familyOf } from '../../../../packages/engine/src/campaign-steps';
import { Cue, Sound } from '../../../../packages/native-audio/src';
import { skaldBeat } from '../../../../packages/native-audio/src/sound-synthesis';
import { hash01 } from '../../../../packages/engine/src/numeric';
import { heavyBlow, killingBlow } from '../../../../packages/native-renderer/src/kill-fling';

/** Tuning for how much of a crowd is heard. */
export const combatSoundRules = {
  /** Cues voiced in one frame, the most telling first. */
  blowsPerFrame: 4,
  /** Seconds before the same cue is voiced again; blows inside it are folded into the next one. */
  blowGap: 0.06,
  /** A folded blow is forgotten after this long without a voice to carry it. */
  foldKeep: 0.3,
  /** What each folded blow adds to the one that is heard: level, and weight as a lower pitch. */
  foldGain: 0.09,
  foldWeight: 0.012,
  /** Blows that still add something; past this a flurry is as full as it gets. */
  foldMost: 5,
  /** Level of a blow, as before the audio refactor: one level for every weapon. */
  blowGain: 0.6,
  /** A tree child's blow against a grown fighter's: smaller and a little higher, so sixty are not sixty warriors. */
  sproutLevel: 0.58,
  sproutPitch: 1.18,
  /** A maul warrior's maul is the heaviest of the small blows. */
  sproutBreakerLevel: 0.7,
  sproutBreakerPitch: 1.04,
  /** A monster's blow on a tree child: small. */
  sproutStruckLevel: 0.58,
  /** A monster's blow on one of Odin's or on a wall, and rime spat, against a blow of his side. */
  biteLevel: 1,
  wallLevel: 0.9,
  spitLevel: 0.9,
  /** A boss coming into view, its slam and its fall. */
  bossArriveLevel: 0.95,
  slamLevel: 0.9,
  /** Every blow and pattern of a boss in view is heard at least this loud (the user, 2026-12-02: "when the giants
   * attack / use skills, make sound effects play... Right now it seems they only play on their entrance"). */
  bossFloor: 0.3,
  /** A boss's own bite: heavier than the horde's, and never more than one in this many seconds. */
  bossBiteLevel: 1,
  bossBitePitch: 0.7,
  bossBiteGap: 0.3,
  /** A pattern's strikes landing within this many seconds of each other are one sound (a rolling shockwave, a rain of
   * fire, a volley of boulders). */
  patternGap: 0.7,
  /** A boss's wind-up or throw: the air of a swing, low. */
  windupLevel: 1,
  windupPitch: 0.55,
  /** A giant's war cry: louder than the fight, heard wherever it is in view, a brute's a little higher than a boss's. */
  cryLevel: 1,
  cryFloor: 0.55,
  cryPitch: 1.06,
  bossCryPitch: 0.88,
  cryGap: 1,
  /** Its roar into its second phase is its arrival's growl. */
  roarPitch: 0.9,
  /** A boss within this many tiles of where a blow comes from struck it. */
  bossReach: 0.6,
  /** Each blow's pitch is off by up to this share, either way, so a crowd's repeats never sound alike. */
  pitchSpread: 0.08,
  /** A blow that fells is heard fuller and lower; a heavy one (`kill-fling.ts`) also lands with a low crush under it,
   * never more often than `killGap` seconds, so a crowd's kills are busy, not loud. */
  killGain: 1.3,
  killPitch: 0.9,
  heavyKillLevel: 0.5,
  heavyKillPitch: 0.72,
  killGap: 0.09,
  /** A monster breaking in view (`Cue.Shatter`): one voice in `deathGap` seconds at most, the deaths between folded in
   * as a little more level, up to `deathFoldMost`; its pitch off by up to `deathSpread` either way, a brute's lower and
   * a swarmer's higher. */
  deathLevel: 0.75,
  deathGap: 0.07,
  deathFoldGain: 0.06,
  deathFoldMost: 5,
  deathSpread: 0.1,
  deathPitch: {
    [MonsterRank.Brute]: 0.82,
    [MonsterRank.Swarmer]: 1.12,
  } as Partial<Record<MonsterRank, number>>,
};
/** A skald's instruments (the user, 2026-12-05: "Heal → lyre. Attack → ? Buff → drum sound. In general it mainly uses
 * the drum and the lyre... The skald has to be rousing"): its song's heartening is a frame-drum pattern started on the
 * next beat, the lyre answering it a bar and a half later, the drum's soft pulse every two beats while the song lasts;
 * its attack is a goat-horn blast on the next eighth, at the first shot of an engagement and every fourth after. All in
 * D at 126 beats a minute (`skaldBeat`), on the frame clock: sound only. */
export const skaldSoundRules = {
  drumLevel: 0.55,
  pulseLevel: 0.5,
  lyreLevel: 0.6,
  hornLevel: 0.45,
  /** The lyre answers after the pattern's twelve sixteenths. */
  answer: 3 * skaldBeat,
  /** Beats between the song's pulses. */
  pulseEvery: 2,
  /** A skald's shots, the first after this many quiet seconds and then every `hornEvery`, call the horn. */
  engage: 4,
  hornEvery: 4,
  /** The horn of any skald at most once in this many seconds. */
  hornGap: 2,
  /** Keys by the skald, all in D: the lyre and horn in D, or a fifth under in A. */
  keys: [1, 0.749] as const,
};
/** Seconds from `now` to the next multiple of `step` on the same clock. */
const toGrid = (now: number, step: number): number => Math.max(0, Math.ceil(now / step - 1e-6) * step - now);
const skaldKey = (id: number): number => skaldSoundRules.keys[Math.abs(id) % skaldSoundRules.keys.length];
/** A pitch a little off 1 for a blow, from its serial. */
const spread = (serial: bigint, salt: number): number =>
  1 + combatSoundRules.pitchSpread * (2 * hash01(Number(serial % 1000003n), salt, 0x5eed) - 1);
const strikeCues: Partial<Record<StrikeKind, Cue>> = {
  [StrikeKind.Crush]: Cue.Crush,
  [StrikeKind.Splash]: Cue.Splash,
  [StrikeKind.Chain]: Cue.Splash,
};
/** Sound bookkeeping, owned by the combat HUD state and reset whenever its town is replaced. */
export class CombatSoundState {
  town: object | null = null;
  heardBlow = 0n;
  quietUntil = new Map<string, number>();
  /** When each hit cue was last voiced, and the blows since then that wait to be folded into its next voice. */
  voicedAt = new Map<Cue, number>();
  folded = new Map<Cue, { count: number; at: number }>();
  /** Tree children seen this frame and the last: a blow that lands as one is lost is still a small one. */
  small = new Set<number>();
  lastSmall = new Set<number>();
  /** Ranks of the monsters listed this frame and the last, so a death can be told after the body is gone. */
  ranks = new Map<number, MonsterRank>();
  lastRanks = new Map<number, MonsterRank>();
  /** Deaths in view not yet voiced, carried into the next one. */
  deathsWaiting = 0;
  /** Bosses already heard coming, and whether each is of the fire (Surtr's own sounds), kept for its fall. */
  bossesHeard = new Set<number>();
  bossFire = new Map<number, boolean>();
  /** Where each living boss stands this frame, so its bites are told from the horde's. */
  bossAt: Point[] = [];
  /** Skalds' shots since their engagement began, and when each last shot; songs sung by each. */
  skaldShots = new Map<number, { count: number; at: number }>();
  skaldSongs = new Map<number, number>();
  /** Instruments due later on the frame clock (the lyre answering a pattern), and the song's pulse. */
  skaldLater: { at: number; cue: Cue; position: Point; gain: number; pitch: number; variant: number }[] = [];
  songUntil = -1;
  nextPulse = -1;
  songAt: Point = { x: 0, y: 0 };
}
export interface CombatSoundApp {
  town: Town;
  cues: Sound[];
  camera: { zoom: number };
  renderer: { visible(at: Point): boolean };
  combatHud: { sound: CombatSoundState };
  spatial(cue: Cue, at: Point): Sound;
}

/** A skald's instrument, `delay` seconds from now. */
function skaldSound(app: CombatSoundApp, cue: Cue, at: Point, gain: number, pitch: number, variant: number, delay: number): void {
  const s = app.spatial(cue, at);
  s.gain = f32(Math.min(1, s.gain * gain));
  s.pitch = pitch;
  s.variant = variant;
  s.delay = delay;
  push(app, s);
}
/** A skald sang in view: its drum pattern on the next beat, the lyre's answer queued, the pulse kept while it lasts. */
function skaldSong(app: CombatSoundApp, e: CombatEvent, now: number): void {
  const state = app.combatHud.sound,
    rules = skaldSoundRules,
    id = e.person ?? 0,
    sung = state.skaldSongs.get(id) ?? 0,
    delay = toGrid(now, skaldBeat),
    start = now + delay;
  state.skaldSongs.set(id, sung + 1);
  skaldSound(app, Cue.SkaldDrum, e.position, rules.drumLevel, 1, Math.floor(hash01(id, sung, 0x5ca1d) * 3), delay);
  state.skaldLater.push({ at: start + rules.answer, cue: Cue.Lyre, position: e.position, gain: rules.lyreLevel, pitch: skaldKey(id), variant: -1 });
  state.songAt = e.position;
  state.songUntil = Math.max(state.songUntil, start + (e.duration ?? 0));
  state.nextPulse = Math.max(state.nextPulse, start + rules.answer + rules.pulseEvery * skaldBeat);
}
/** Sends what of the skalds' instruments has come due: the lyre's answers and the song's pulse. */
function skaldFrame(app: CombatSoundApp, now: number): void {
  const state = app.combatHud.sound,
    rules = skaldSoundRules;
  state.skaldLater = state.skaldLater.filter((l) => {
    // Sent within a frame or two of its time, delayed onto it exactly.
    if (l.at > now + 0.05) return true;
    if (now - l.at < 0.25) skaldSound(app, l.cue, l.position, l.gain, l.pitch, l.variant, Math.max(0, l.at - now));
    return false;
  });
  if (state.nextPulse > 0 && now >= state.nextPulse) {
    if (state.nextPulse < state.songUntil && now - state.nextPulse < 0.25)
      skaldSound(app, Cue.SkaldDrum, state.songAt, rules.pulseLevel, 1, 3, toGrid(now, skaldBeat));
    state.nextPulse = state.nextPulse < state.songUntil ? state.nextPulse + rules.pulseEvery * skaldBeat : -1;
  }
}
/** A skald's shot landed: the first of an engagement and every `hornEvery` after call its horn on the next eighth. */
function skaldShot(app: CombatSoundApp, by: Person, hit: Hit, now: number): void {
  const state = app.combatHud.sound,
    rules = skaldSoundRules,
    was = state.skaldShots.get(by.id),
    count = was && now - was.at < rules.engage ? was.count + 1 : 0;
  state.skaldShots.set(by.id, { count, at: now });
  if (count % rules.hornEvery !== 0 || quiet(state, 'skald-horn', rules.hornGap, now)) return;
  skaldSound(app, Cue.SkaldHorn, hit.from, rules.hornLevel, skaldKey(by.id), -1, toGrid(now, skaldBeat / 2));
}
function push(app: CombatSoundApp, s: Sound): boolean {
  if (!(s.gain > f32(0.03)) || app.cues.length >= 32) return false;
  app.cues.push(s);
  return true;
}
function sound(app: CombatSoundApp, cue: Cue, at: Point, gain: number, pitch = 1, floor = 0, variant = -1, boss = false): boolean {
  const s = app.spatial(cue, at);
  s.gain = f32(Math.min(1, Math.max(floor, s.gain * gain)));
  s.pitch = pitch;
  s.variant = variant;
  s.boss = boss;
  return push(app, s);
}
/** A boss's blow or pattern in view: never quieter than `bossFloor`, with its own room in the mixer. */
function bossSound(app: CombatSoundApp, cue: Cue, at: Point, gain: number, pitch = 1, variant = -1): boolean {
  if (!app.renderer.visible(at)) return false;
  return sound(app, cue, at, gain, pitch, combatSoundRules.bossFloor, variant, true);
}
/** True when a blow on one of Odin's came from where a boss stands: its bite or its pattern's strike. */
const fromBoss = (state: CombatSoundState, hit: Hit): boolean =>
  hit.onPerson &&
  hit.person >= 0 &&
  state.bossAt.some((at) => Math.hypot(at.x - hit.from.x, at.y - hit.from.y) <= combatSoundRules.bossReach);
/** The family the horde's sounds take their takes from: the day's, in the campaign (`Family` is the group's index). */
const familyNow = (town: Town): Family => dayFamily(town);
/** True when a slam is Surtr's fire: its boss's family, else a boss afield of the fire (Surtr's line of marks has no
 * creature), else the day's. */
function fiery(app: CombatSoundApp, creature: number): boolean {
  const known = app.combatHud.sound.bossFire;
  if (known.has(creature)) return known.get(creature)!;
  const afield = app.town.monsters().find((m) => m.health > 0 && isBoss(m));
  return afield ? familyOf(app.town, afield) === Family.Fire : familyNow(app.town) === Family.Fire;
}
function quiet(state: CombatSoundState, key: string, seconds: number, now: number): boolean {
  const until = state.quietUntil.get(key) ?? -1;
  if (now < until) return true;
  state.quietUntil.set(key, now + seconds);
  return false;
}
/** How telling a blow is: Odin's first, then crits, then the rest by weight. */
function blowWeight(app: CombatSoundApp, hit: Hit): number {
  const by = hit.onPerson ? null : app.town.person(hit.attacker ?? hit.person);
  return (
    // Odin first and full; a tree child's small blow ranks with the crowd.
    (isOdin(by) ? 2000 : 0) +
    (hit.crit ? 500 : 0) +
    (hit.onPerson ? 100 : 0) +
    Math.min(99, hit.damage)
  );
}
const smallOne = (state: CombatSoundState, town: Town | undefined, id: number): boolean =>
  isSprout(town?.person(id)) || state.small.has(id) || state.lastSmall.has(id);
const strikerOf = (town: Town, hit: Hit): Person | null =>
  hit.onPerson ? null : (town.person(hit.attacker ?? hit.person) ?? null);
/** A monster's blow bites one of Odin's, or knocks on a wall; a spitter's rime splats and an archer's arrow is an arrow.
 * A mace crushes, a staff's bolt splashes, a lightning mage's strike thunders, a shot is an arrow and any other blow
 * clashes. */
export function blowCue(town: Town, hit: Hit): Cue {
  if (hit.onPerson && hit.person < 0) return Cue.WallHit;
  if (hit.onPerson && hit.ranged) return familyNow(town) === Family.Thought ? Cue.Spit : Cue.Arrow;
  if (hit.onPerson) return Cue.Bite;
  // A lightning mage's strike and its leaps are thunder, as Odin's chain lightning is (`kind-varieties.ts`).
  const by = strikerOf(town, hit);
  if (by && isSprout(by) && varietyOf(town, by) === 'lightning') return Cue.ThunderCrack;
  return strikeCues[hit.strike ?? StrikeKind.Single] ?? (hit.ranged ? Cue.Arrow : Cue.Clash);
}
/** How a small blow sits beside a grown one: level and pitch, for a tree child striking and for one struck. */
function smallBlow(town: Town, state: CombatSoundState, hit: Hit): { level: number; pitch: number } {
  const rules = combatSoundRules,
    by = strikerOf(town, hit);
  if (by && isSprout(by))
    // A two-handed maul in small hands is still the heaviest of their blows.
    return !hit.ranged && combatItem(by)?.hands === 2
      ? { level: rules.sproutBreakerLevel, pitch: rules.sproutBreakerPitch }
      : { level: rules.sproutLevel, pitch: rules.sproutPitch };
  return hit.onPerson && smallOne(state, town, hit.person)
    ? { level: rules.sproutStruckLevel, pitch: rules.sproutPitch }
    : { level: 1, pitch: 1 };
}
/** Every blow in view is heard: one voice a cue at a time, and the blows it cannot voice add to the one it does. */
function blowSounds(app: CombatSoundApp, now: number, felled: readonly CombatEvent[] = []): void {
  const state = app.combatHud.sound,
    rules = combatSoundRules,
    groups = new Map<Cue, Hit[]>();
  const fresh: Hit[] = [];
  for (const hit of app.town.hits()) {
    if (hit.serial < state.heardBlow) continue;
    state.heardBlow = hit.serial + 1n;
    // A blow whose area caught several is heard once, at its first.
    if (hit.primary !== false && app.renderer.visible(hit.to)) {
      fresh.push(hit);
      const by = hit.ranged ? strikerOf(app.town, hit) : null;
      if (by && isSprout(by) && varietyOf(app.town, by) === 'skald') skaldShot(app, by, hit, now);
    }
  }
  // The blows that felled, and the heaviest of them, which lands with a crush under it.
  const fells = new Set<Hit>();
  let heaviest: Hit | undefined;
  for (const e of felled) {
    const hit = killingBlow(app.town, e);
    if (!hit) continue;
    fells.add(hit);
    if (!heaviest && heavyBlow(app.town, hit)) heaviest = hit;
  }
  if (heaviest && !quiet(state, 'kill', rules.killGap, now))
    sound(app, Cue.Crush, heaviest.to, rules.heavyKillLevel, rules.heavyKillPitch * spread(heaviest.serial, 7));
  fresh.sort((a, b) => blowWeight(app, b) - blowWeight(app, a) + (fells.has(b) ? 50 : 0) - (fells.has(a) ? 50 : 0));
  for (const hit of fresh) {
    // A boss's bite is its own, heavy and low, outside the horde's share; a pattern's strike was heard as the pattern.
    if (fromBoss(state, hit)) {
      if (!quiet(state, 'boss-bite', rules.bossBiteGap, now))
        bossSound(app, Cue.Bite, hit.to, rules.bossBiteLevel, rules.bossBitePitch, familyNow(app.town));
      continue;
    }
    const cue = blowCue(app.town, hit);
    groups.set(cue, [...(groups.get(cue) ?? []), hit]);
  }
  let voiced = 0;
  for (const [cue, hits] of groups) {
    const waiting = state.folded.get(cue),
      kept = waiting && now - waiting.at <= rules.foldKeep ? waiting.count : 0,
      fold = (count: number) => state.folded.set(cue, { count, at: now });
    if (voiced >= rules.blowsPerFrame || now - (state.voicedAt.get(cue) ?? -1) < rules.blowGap) {
      fold(kept + hits.length);
      continue;
    }
    const lead = hits[0],
      more = Math.min(rules.foldMost, kept + hits.length - 1),
      small = smallBlow(app.town, state, lead),
      fell = fells.has(lead),
      pitch = (1 - rules.foldWeight * more) * small.pitch * spread(lead.serial, cue) * (fell ? rules.killPitch : 1),
      gain = rules.blowGain * (1 + rules.foldGain * more) * small.level * hordeLevel(cue) * (fell ? rules.killGain : 1);
    if (!sound(app, cue, lead.to, gain, pitch, 0, cue === Cue.Bite ? familyNow(app.town) : -1)) {
      fold(kept + hits.length);
      continue;
    }
    ++voiced;
    state.voicedAt.set(cue, now);
    state.folded.delete(cue);
  }
}
const hordeLevel = (cue: Cue): number =>
  cue === Cue.Bite
    ? combatSoundRules.biteLevel
    : cue === Cue.WallHit
      ? combatSoundRules.wallLevel
      : cue === Cue.Spit
        ? combatSoundRules.spitLevel
        : 1;
/** A monster has fallen in view: a boss's fall is heard as its slam, any other breaks in its family's takes, the
 * crowd's deaths rationed to one voice in `deathGap`. An animal (no rank seen) is not heard. */
function monsterDeath(app: CombatSoundApp, e: CombatEvent, now: number): void {
  const state = app.combatHud.sound,
    rules = combatSoundRules,
    rank = state.ranks.get(e.creature) ?? state.lastRanks.get(e.creature);
  if (rank === undefined || !app.renderer.visible(e.position)) return;
  if (rank === MonsterRank.Guardian) {
    const fire = state.bossFire.get(e.creature) ?? familyNow(app.town) === Family.Fire;
    sound(app, Cue.BossSlam, e.position, rules.slamLevel, 0.8, 0, fire ? 1 : 0);
    return;
  }
  const lastAt = (state.quietUntil.get('death') ?? -Infinity) - rules.deathGap;
  if (quiet(state, 'death', rules.deathGap, now)) {
    ++state.deathsWaiting;
    return;
  }
  // Deaths left waiting through a lull are forgotten, as folded blows are.
  const more = now - lastAt <= rules.foldKeep ? Math.min(rules.deathFoldMost, state.deathsWaiting) : 0,
    pitch = (rules.deathPitch[rank] ?? 1) * (1 + rules.deathSpread * (2 * hash01(e.creature, 0xdea7, 0x5eed) - 1));
  state.deathsWaiting = 0;
  sound(app, Cue.Shatter, e.position, rules.deathLevel * (1 + rules.deathFoldGain * more), pitch, 0, familyNow(app.town));
}
/** Notes every monster's rank and every tree child, and hears a boss come into view: its heavy steps and a growl, once. */
function remember(app: CombatSoundApp): void {
  const state = app.combatHud.sound,
    town = app.town,
    ranks = new Map<number, MonsterRank>();
  state.bossAt = [];
  state.lastSmall = state.small;
  state.small = new Set();
  for (const p of town.people()) if (isSprout(p)) state.small.add(p.id);
  for (const m of town.monsters()) {
    ranks.set(m.id, m.rank);
    if (!isBoss(m) || m.health <= 0) continue;
    state.bossAt.push(m.position);
    const fire = familyOf(town, m) === Family.Fire;
    state.bossFire.set(m.id, fire);
    if (!state.bossesHeard.has(m.id) && app.spatial(Cue.BossArrive, m.position).gain > f32(0.05)) {
      state.bossesHeard.add(m.id);
      sound(app, Cue.BossArrive, m.position, combatSoundRules.bossArriveLevel, 1, 0.25, fire ? 1 : 0);
    }
  }
  state.lastRanks = state.ranks;
  state.ranks = ranks;
}
/** Hears this frame's blows and combat events once each and keeps the pack bed's level. `events` are the events
 * new this frame, none during the title autoplay. */
export function combatSounds(app: CombatSoundApp, events: readonly CombatEvent[], now: number): void {
  const state = app.combatHud.sound,
    town = app.town;
  if (state.town !== town) {
    state.town = town;
    state.heardBlow = 0n;
    for (const hit of town.hits()) if (hit.serial >= state.heardBlow) state.heardBlow = hit.serial + 1n;
    state.quietUntil.clear();
    state.voicedAt.clear();
    state.folded.clear();
    state.ranks.clear();
    state.lastRanks.clear();
    state.bossesHeard.clear();
    state.bossFire.clear();
    state.deathsWaiting = 0;
    state.skaldShots.clear();
    state.skaldSongs.clear();
    state.skaldLater = [];
    state.songUntil = state.nextPulse = -1;
  }
  remember(app);
  let heard = 0;
  const felled: CombatEvent[] = [];
  for (const e of events) {
    const seen = app.renderer.visible(e.position);
    switch (e.cue) {
      // A crit rings out over its blow, and a shield's turn is heard as the shield.
      case CombatCue.Crit:
        if (seen && heard < 4 && !quiet(state, 'crit', 0.12, now)) {
          ++heard;
          sound(app, Cue.Clash, e.position, 0.85, 0.8);
        }
        break;
      case CombatCue.Block:
        if (seen && heard < 4 && !quiet(state, 'block', 0.12, now)) {
          ++heard;
          sound(app, Cue.Parry, e.position, 0.75);
        }
        break;
      case CombatCue.Telegraph: {
        // A giant rears for its war cry in silence; the cry itself is its own bellow, its family's, never two within a
        // second (`giant-cry.ts`).
        if (e.text === 'cry:rear') break;
        // A common raider's skill winds up in a low, short swing, never more than four times a second (`foe-skills.ts`).
        if (e.text.startsWith('foe:')) {
          if (seen && !quiet(state, 'foe-windup', 0.25, now)) sound(app, Cue.Swing, e.position, 0.35, 1.25);
          break;
        }
        if (e.text === 'cry' || e.text === 'cry:boss') {
          if (!quiet(state, 'giant-cry', combatSoundRules.cryGap, now) && app.renderer.visible(e.position)) {
            const fire = app.town.creature(e.creature);
            sound(app, Cue.GiantCry, e.position, combatSoundRules.cryLevel, e.text === 'cry' ? combatSoundRules.cryPitch : combatSoundRules.bossCryPitch,
              combatSoundRules.cryFloor, fire && familyOf(app.town, fire) === Family.Fire ? 1 : 0);
          }
          break;
        }
        // A boss's turn into its second phase roars as it came.
        if (e.text === 'boss:roar') {
          bossSound(app, Cue.BossArrive, e.position, combatSoundRules.bossArriveLevel, combatSoundRules.roarPitch, fiery(app, e.creature) ? 1 : 0);
          break;
        }
        // A wind-up or a throw: its marks laid together (a pattern's, Surtr's line) are one swing.
        const heard = heardPattern(app.town);
        if (heard.telegraph === e.at) break;
        heard.telegraph = e.at;
        bossSound(app, Cue.Swing, e.position, combatSoundRules.windupLevel, combatSoundRules.windupPitch);
        break;
      }
      // A boss's slam, one of its patterns' strikes, Surtr's line burning or a swarm called up lands: a pattern's
      // strikes landing together or rolling one after another are heard once.
      case CombatCue.Slam: {
        const fire = fiery(app, e.creature) ? 1 : 0,
          pattern = e.text.startsWith('boss:') ? e.text.slice(5) : e.creature >= 0 ? 'slam' : 'line';
        if (quiet(state, `boss:${pattern}`, combatSoundRules.patternGap, now)) break;
        // Its strike covers the bites it lands with.
        state.quietUntil.set('boss-bite', now + combatSoundRules.bossBiteGap);
        const [cue, gain, pitch] = patternCue[pattern] ?? [Cue.BossSlam, 1, 1];
        if (cue === Cue.BossSlam) bossSound(app, cue, e.position, combatSoundRules.slamLevel * gain, pitch, fire);
        else bossSound(app, cue, e.position, gain, pitch);
        break;
      }
      // A level gained says nothing aloud: its notice and the growth cue tell it.
      case CombatCue.Kill:
        monsterDeath(app, e, now);
        if (seen) felled.push(e);
        break;
      // A healer's mend is a soft rise of living wood, at most twice a second; a skald's song is its drum and lyre.
      case CombatCue.SproutHeal:
        if (seen && !quiet(state, 'mend', 0.5, now)) sound(app, Cue.LifeRise, e.position, 0.3, 1.5);
        break;
      case CombatCue.SkaldSong:
        if (seen && !quiet(state, 'song', 0.5, now)) skaldSong(app, e, now);
        break;
      case CombatCue.DenDestroyed:
        sound(app, Cue.DenFall, e.position, 1, 1, seen ? 0.4 : 0);
        break;
    }
  }
  // After the events, so a pattern's strike covers the bites it lands with.
  blowSounds(app, now, felled);
  skaldFrame(app, now);
  skillSounds(app);
}
/** What of a boss's pattern was last heard, so marks and strikes laid together sound once. */
const patternHeard = new WeakMap<object, { telegraph: number }>();
const heardPattern = (town: object) => {
  let heard = patternHeard.get(town);
  if (!heard) patternHeard.set(town, (heard = { telegraph: -1 }));
  return heard;
};
/** The sound of each pattern's strike, from the bosses' own (`boss-patterns.ts`): the heavy blows slam, what is thrown
 * or falls crushes, the shards whistle, a breath splashes. */
const patternCue: Record<string, [Cue, number, number]> = {
  slam: [Cue.BossSlam, 1, 1], line: [Cue.BossSlam, 0.85, 1.05], graves: [Cue.Crush, 0.8, 0.6], pull: [Cue.Crush, 0.8, 0.7],
  hammer: [Cue.BossSlam, 1, 0.75], shockwave: [Cue.BossSlam, 0.8, 1], charge: [Cue.BossSlam, 1, 0.95], lunge: [Cue.BossSlam, 0.8, 1.15], axe: [Cue.BossSlam, 0.9, 0.9],
  sweep: [Cue.BossSlam, 1, 0.8], eruption: [Cue.BossSlam, 1, 0.6], treeswing: [Cue.Crush, 1, 0.8], treebreak: [Cue.Crush, 1, 0.7],
  treethrow: [Cue.Crush, 1, 0.75], throw: [Cue.Crush, 1, 0.7], boulder: [Cue.Crush, 1, 0.65],
  rain: [Cue.Crush, 0.7, 0.9], pillars: [Cue.BossSlam, 0.9, 1.1], shards: [Cue.Arrow, 0.9, 1.2], breath: [Cue.Splash, 1, 0.6],
  firebreath: [Cue.Splash, 1, 0.5],
};
/** Odin's automatic skills (`odin-skills.ts`), each heard once an act with a sound the game already has. */
const heardCast = new WeakMap<object, number>();
const skillCue: Record<SkillCast['skill'], [Cue, number, number]> = {
  // Chain lightning's thunder is heard once a blow; a raven's feather is a small, high whistle; a wolf falling is a
  // short howl.
  chain: [Cue.ThunderCrack, 0.45, 1.25],
  ravens: [Cue.Arrow, 0.35, 1.4],
  // A wolf falling is a short dull blow (the howl went with the horde's voices).
  wolves: [Cue.Crush, 0.4, 1.3],
};
function skillSounds(app: CombatSoundApp): void {
  const casts = skillCasts(app.town as unknown as CombatTown), last = heardCast.get(app.town) ?? -1;
  for (const cast of casts) {
    if (cast.serial <= last) continue;
    const [cue, gain, pitch] = skillCue[cast.skill];
    if (app.renderer.visible(cast.from)) sound(app, cue, cast.from, gain, pitch);
  }
  if (casts.length) heardCast.set(app.town, casts.at(-1)!.serial);
}
