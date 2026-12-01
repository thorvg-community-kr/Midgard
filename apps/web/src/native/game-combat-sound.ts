// What a fight sounds like: every blow as it sounded on 2026-11-27 (the user preferred those to the hit matrix that
// replaced them), swarms, dens and guardians, thinned so a crowd stays legible while no blow goes unheard.
import type { Person, Hit, Monster } from '../../../../packages/engine/src/person';
import {
  CombatCue,
  MonsterRank,
  type CombatEvent,
} from '../../../../packages/engine/src/combat-events';
import { StrikeKind } from '../../../../packages/engine/src/strike-kind';
import { combatItem } from '../../../../packages/engine/src/equipment';
import { isOdin } from '../../../../packages/engine/src/odin-identity';
import { isSprout } from '../../../../packages/engine/src/sprouts';
import type { Point } from '../../../../packages/engine/src/geometry';
import { f32, clamp } from '../../../../packages/engine/src/numeric';
import type { Town } from '../../../../packages/engine/src/town';
import { skillCasts, type SkillCast } from '../../../../packages/engine/src/odin-skills';
import type { CombatTown } from '../../../../packages/engine/src/town-monsters';
import {
  Cue,
  Sound,
  effectVolume,
} from '../../../../packages/native-audio/src';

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
  /** The breaker's maul is the heaviest of the small blows. */
  sproutBreakerLevel: 0.7,
  sproutBreakerPitch: 1.04,
  /** A monster's blow on a tree child: small. */
  sproutStruckLevel: 0.58,
  /** Monster deaths heard in any one second, and in one frame. */
  deathsPerSecond: 5,
  deathsPerFrame: 2,
  /** Monsters in earshot (weighted by distance) before the pack bed starts, and where it is full. */
  bedFrom: 4,
  bedFull: 28,
};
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
  /** When the recent swarm deaths were heard. */
  deaths: number[] = [];
  /** The pack bed's level and pan, for the ambience mix. */
  swarm = 0;
  swarmPan = 0;
}
export interface CombatSoundApp {
  town: Town;
  cues: Sound[];
  camera: { zoom: number };
  renderer: { visible(at: Point): boolean };
  combatHud: { sound: CombatSoundState };
  spatial(cue: Cue, at: Point): Sound;
}

function push(app: CombatSoundApp, s: Sound): boolean {
  if (!(s.gain > f32(0.03)) || app.cues.length >= 32) return false;
  app.cues.push(s);
  return true;
}
function sound(app: CombatSoundApp, cue: Cue, at: Point, gain: number, pitch = 1, floor = 0): boolean {
  const s = app.spatial(cue, at);
  s.gain = f32(Math.min(1, Math.max(floor, s.gain * gain)));
  s.pitch = pitch;
  return push(app, s);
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
/** A monster's blow bites; a mace crushes, a staff's bolt splashes, a shot is an arrow and any other blow clashes. */
export function blowCue(town: Town, hit: Hit): Cue {
  if (hit.onPerson) return Cue.Bite;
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
function blowSounds(app: CombatSoundApp, now: number): void {
  const state = app.combatHud.sound,
    rules = combatSoundRules,
    groups = new Map<Cue, Hit[]>();
  const fresh: Hit[] = [];
  for (const hit of app.town.hits()) {
    if (hit.serial < state.heardBlow) continue;
    state.heardBlow = hit.serial + 1n;
    // A blow whose area caught several is heard once, at its first.
    if (hit.primary !== false && app.renderer.visible(hit.to)) fresh.push(hit);
  }
  fresh.sort((a, b) => blowWeight(app, b) - blowWeight(app, a));
  for (const hit of fresh) {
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
      pitch = (1 - rules.foldWeight * more) * small.pitch,
      gain = rules.blowGain * (1 + rules.foldGain * more) * small.level;
    if (!sound(app, cue, lead.to, gain, pitch)) {
      fold(kept + hits.length);
      continue;
    }
    ++voiced;
    state.voicedAt.set(cue, now);
    state.folded.delete(cue);
  }
}
function monsterDeath(app: CombatSoundApp, e: CombatEvent, now: number, heard: { deaths: number }): void {
  const state = app.combatHud.sound,
    rank = state.ranks.get(e.creature) ?? state.lastRanks.get(e.creature);
  // Animals (never ranked) are hunted, not fought; a den's end is its own cue.
  if (rank === undefined || rank === MonsterRank.Den || !app.renderer.visible(e.position)) return;
  if (rank === MonsterRank.Guardian) {
    sound(app, Cue.Slam, e.position, 1, 0.75);
    return;
  }
  state.deaths = state.deaths.filter((t) => now - t < 1 && t <= now);
  const big = rank === MonsterRank.Brute || rank === MonsterRank.Grunt || rank === MonsterRank.Stalker;
  if (
    !big &&
    (heard.deaths >= combatSoundRules.deathsPerFrame ||
      state.deaths.length >= combatSoundRules.deathsPerSecond)
  )
    return;
  // Each death in a busy second is a little quieter, so ten read as a rout, not a roar.
  const thin = 1 / (1 + 0.15 * state.deaths.length),
    pitch = rank === MonsterRank.Brute ? 0.7 : big ? 0.85 : 1;
  if (sound(app, Cue.SwarmDeath, e.position, (big ? 0.85 : 0.6) * thin, pitch)) {
    ++heard.deaths;
    if (!big) state.deaths.push(now);
  }
}
const pack = (m: Monster): boolean =>
  m.animal === null && m.health > 0 && m.rank !== MonsterRank.Den;
/** Notes every monster's rank and every tree child, and sets the pack bed from those in earshot. */
function remember(app: CombatSoundApp): void {
  const state = app.combatHud.sound,
    ranks = new Map<number, MonsterRank>();
  state.lastSmall = state.small;
  state.small = new Set();
  for (const p of app.town.people()) if (isSprout(p)) state.small.add(p.id);
  let weight = 0,
    pan = 0;
  const volume = Math.max(f32(0.05), effectVolume(app.camera.zoom));
  for (const m of app.town.monsters()) {
    ranks.set(m.id, m.rank);
    if (!pack(m)) continue;
    const s = app.spatial(Cue.Place, m.position),
      w = Math.min(1, s.gain / volume);
    weight += w;
    pan += w * s.pan;
  }
  state.lastRanks = state.ranks;
  state.ranks = ranks;
  const rules = combatSoundRules,
    level = clamp((weight - rules.bedFrom) / (rules.bedFull - rules.bedFrom), 0, 1);
  state.swarm = f32(level ** 0.75 * Math.min(1, volume / f32(0.45)));
  state.swarmPan = weight > 0 ? f32(clamp(pan / weight, -1, 1)) : 0;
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
    state.deaths = [];
  }
  remember(app);
  blowSounds(app, now);
  let heard = 0;
  const counted = { deaths: 0 };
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
      case CombatCue.Telegraph:
        sound(app, Cue.Swing, e.position, 1, 0.55);
        break;
      case CombatCue.Slam:
        sound(app, Cue.Slam, e.position, 1, 0.85);
        break;
      // A level gained says nothing aloud: its notice and the growth cue tell it.
      case CombatCue.Kill:
        monsterDeath(app, e, now, counted);
        break;
      case CombatCue.DenDestroyed:
        sound(app, Cue.DenFall, e.position, 1, 1, seen ? 0.4 : 0);
        break;
      case CombatCue.SiegeHorde:
        if (seen) sound(app, Cue.Howl, e.position, 0.8);
        break;
    }
  }
  skillSounds(app);
}
/** Odin's automatic skills (`odin-skills.ts`), each heard once a cast with a sound the game already has. */
const heardCast = new WeakMap<object, number>();
const skillCue: Record<SkillCast['skill'], [Cue, number, number]> = {
  spear: [Cue.Arrow, 0.9, 0.7],
  roots: [Cue.Crush, 0.9, 0.75],
  call: [Cue.RallyCall, 0.9, 1],
  mend: [Cue.Growth, 0.6, 1.1],
  // Chain lightning's thunder is heard once a blow; a raven's feather is a small, high whistle.
  chain: [Cue.ThunderCrack, 0.45, 1.25],
  ravens: [Cue.Arrow, 0.35, 1.4],
  // The first spear: the air of the throw as it leaves his hand; its landing's thunder is heard once, as it lands.
  first: [Cue.Swing, 0.9, 0.8],
  // A wolf falling is a short howl; the Valkyrie's catch and her setting down are the rise of living wood.
  wolves: [Cue.Howl, 0.5, 1.2],
  valkyrie: [Cue.LifeRise, 0.7, 1.1],
};
/** The first spear's landings still to be heard, by town: the cast's serial and when it lands. */
const landings = new WeakMap<object, { serial: number; at: number; to: Point }[]>();
function skillSounds(app: CombatSoundApp): void {
  const casts = skillCasts(app.town as unknown as CombatTown), last = heardCast.get(app.town) ?? -1;
  for (const cast of casts) {
    if (cast.serial <= last) continue;
    const [cue, gain, pitch] = skillCue[cast.skill];
    if (app.renderer.visible(cast.from)) sound(app, cue, cast.from, gain, pitch);
    if (cast.skill === 'first' && cast.to && cast.release !== undefined && cast.flight !== undefined) {
      let list = landings.get(app.town);
      if (!list) landings.set(app.town, (list = []));
      list.push({ serial: cast.serial, at: cast.release + cast.flight, to: cast.to });
    }
  }
  if (casts.length) heardCast.set(app.town, casts.at(-1)!.serial);
  const list = landings.get(app.town);
  if (list?.length) {
    const now = app.town.clock();
    for (const landing of list.filter((l) => now >= l.at)) sound(app, Cue.ThunderStrike, landing.to, 1, 0.9, 0.5);
    landings.set(app.town, list.filter((l) => now < l.at));
  }
}
