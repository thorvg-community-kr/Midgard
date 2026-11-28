// What a fight sounds like: every blow by its weapon's shape and what it strikes, skills, swarms, dens and the
// brood, thinned so a crowd stays legible while no blow goes unheard.
import { Activity, type Person, type Hit, type Monster } from '../../../../packages/engine/src/person';
import {
  CombatCue,
  MonsterRank,
  type AbilityId,
  type CombatEvent,
} from '../../../../packages/engine/src/combat-events';
import { StrikeKind, skills, skillSpec } from '../../../../packages/engine/src/skill-catalog';
import { combatItem } from '../../../../packages/engine/src/equipment';
import { isPlayerResident } from '../../../../packages/engine/src/faction';
import { isOdin } from '../../../../packages/engine/src/odin-identity';
import { spearAway } from '../../../../packages/engine/src/odin-skills';
import { isSprout } from '../../../../packages/engine/src/sprouts';
import type { Point } from '../../../../packages/engine/src/geometry';
import { f32, clamp, hash01 } from '../../../../packages/engine/src/numeric';
import type { Town } from '../../../../packages/engine/src/town';
import {
  Cue,
  Sound,
  VoiceLine,
  SpeechChannel,
  effectVolume,
  voiceSeed,
  voiceSeconds,
  voiceTakes,
  voiceVolume,
  toneLead,
} from '../../../../packages/native-audio/src';
import { whooshLead } from '../../../../packages/native-audio/src/sound-catalog';
import { fallenPerson } from './game-combat-hud';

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
  /** Level of an ordinary blow, and of a heavy one (a crit, a mace). */
  blowGain: 1.75,
  heavyGain: 2.05,
  /** A tree child's blow against a grown fighter's: smaller and a little higher, so sixty are not sixty warriors. */
  sproutLevel: 0.58,
  sproutPitch: 1.18,
  /** The breaker's maul is the heaviest of the small blows. */
  sproutBreakerLevel: 0.7,
  sproutBreakerPitch: 1.04,
  /** A monster's blow on a tree child: wood, and small. */
  sproutStruckLevel: 0.58,
  /** Level of the air of a swing against the blow it leads to. */
  whooshGain: 0.7,
  /** Monster deaths heard in any one second, and in one frame. */
  deathsPerSecond: 5,
  deathsPerFrame: 2,
  /** Seconds between den spawn sounds overall, and from one den. */
  spawnGap: 0.4,
  denSpawnGap: 2,
  /** Monsters in earshot (weighted by distance) before the pack bed starts, and where it is full. */
  bedFrom: 4,
  bedFull: 28,
};
const skillCues: Record<AbilityId, Cue> = {
  challenge: Cue.Challenge,
  whirl: Cue.Whirl,
  aimed: Cue.AimedShot,
  volley: Cue.Volley,
  burst: Cue.RuneBurst,
  frost: Cue.FrostRing,
  mend: Cue.Mend,
  sanctuary: Cue.Sanctuary,
  rally: Cue.Rally,
  dirge: Cue.Dirge,
};
/** The shape of the weapon that lands. */
export enum BlowShape {
  Edge,
  Point,
  Blunt,
  Arrow,
  Bolt,
  Claw,
}
/** What a blow lands on. Monsters are rime and old bone; residents and animals are warm. */
export enum Struck {
  Rime,
  Flesh,
  Shield,
  Wood,
  Stone,
}
const shapes: Partial<Record<string, BlowShape>> = {
  sword: BlowShape.Edge,
  axe: BlowShape.Edge,
  sickle: BlowShape.Edge,
  knife: BlowShape.Edge,
  saw: BlowShape.Edge,
  spear: BlowShape.Point,
  pickaxe: BlowShape.Point,
  hoe: BlowShape.Point,
  bow: BlowShape.Arrow,
  staff: BlowShape.Bolt,
};
/** The matrix. A pairing with no clip of its own takes the nearest: the material is kept before the shape. */
const hitCues: Record<BlowShape, Partial<Record<Struck, Cue>>> = {
  [BlowShape.Edge]: { [Struck.Rime]: Cue.EdgeRime, [Struck.Flesh]: Cue.EdgeFlesh, [Struck.Stone]: Cue.EdgeStone },
  [BlowShape.Point]: { [Struck.Rime]: Cue.PointRime, [Struck.Flesh]: Cue.EdgeFlesh, [Struck.Stone]: Cue.EdgeStone },
  [BlowShape.Blunt]: { [Struck.Rime]: Cue.BluntRime, [Struck.Flesh]: Cue.BluntFlesh, [Struck.Stone]: Cue.BluntStone },
  [BlowShape.Arrow]: {
    [Struck.Rime]: Cue.ArrowRime,
    [Struck.Flesh]: Cue.ArrowFlesh,
    [Struck.Stone]: Cue.ArrowStone,
    [Struck.Wood]: Cue.ArrowStone,
  },
  [BlowShape.Bolt]: { [Struck.Rime]: Cue.BoltRime, [Struck.Stone]: Cue.ArrowStone },
  [BlowShape.Claw]: { [Struck.Flesh]: Cue.ClawFlesh, [Struck.Wood]: Cue.ClawWood, [Struck.Stone]: Cue.ClawWood },
};
const byMaterial: Record<Struck, Cue> = {
  [Struck.Rime]: Cue.BluntRime,
  [Struck.Flesh]: Cue.BluntFlesh,
  [Struck.Shield]: Cue.Shield,
  [Struck.Wood]: Cue.ClawWood,
  [Struck.Stone]: Cue.BluntStone,
};
export const hitCue = (shape: BlowShape, struck: Struck): Cue =>
  struck === Struck.Shield
    ? Cue.Shield
    : (hitCues[shape][struck] ?? (shape === BlowShape.Bolt ? Cue.BoltRime : byMaterial[struck]));
/** Sound bookkeeping, owned by the combat HUD state and reset whenever its town is replaced. */
export class CombatSoundState {
  town: object | null = null;
  heardBlow = 0n;
  quietUntil = new Map<string, number>();
  /** When each hit cue was last voiced, and the blows since then that wait to be folded into its next voice. */
  voicedAt = new Map<Cue, number>();
  folded = new Map<Cue, { count: number; at: number }>();
  /** The swing each fighter of the band was last heard drawing back for, by the moment it lands. */
  swung = new Map<number, number>();
  /** Animals seen this frame and the last: a blow on one is a blow on flesh. */
  animals = new Set<number>();
  lastAnimals = new Set<number>();
  /** Tree children seen this frame and the last: a blow that lands as one is lost still lands on wood. */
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
  sayLine(id: number, line: VoiceLine): boolean;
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
/** A line in a person's own voice, played directly: it is theirs even when they can no longer speak. */
function cry(app: CombatSoundApp, person: Person, at: Point, line: VoiceLine, level: number, floor: number): void {
  const takes = voiceTakes(line);
  if (!takes) return;
  const s = app.spatial(Cue.Speech, at),
    seed = voiceSeed(person.look, person.id),
    take = Math.trunc(hash01(person.id, person.look, line, 0x5d2e) * takes) % takes;
  s.gain = f32(Math.min(1, Math.max(floor, s.gain * level)) * voiceVolume());
  s.line = line;
  s.seed = seed;
  s.take = take;
  s.speaker = -1;
  s.speechChannel = SpeechChannel.Selected;
  s.duration = f32(toneLead + voiceSeconds(line, seed, take) + 0.1);
  if (app.cues.length < 32) app.cues.push(s);
}
/** The skill an event is for: its id, or, from an engine that names skills only, its name. */
export function eventSkill(e: CombatEvent): AbilityId | null {
  if (e.skill) return e.skill;
  return skills.find((skill) => skill.name === e.text)?.id ?? null;
}
function skillSound(app: CombatSoundApp, e: CombatEvent, now: number): void {
  const state = app.combatHud.sound,
    id = eventSkill(e);
  if (!id || quiet(state, `skill-${id}`, 0.2, now)) return;
  const s = app.spatial(skillCues[id], e.position);
  s.gain = f32(Math.min(1, s.gain * (id === 'mend' ? 0.8 : 0.9)));
  // Skills that land later are heard landing; Volley's clip already holds its flight.
  if (id === 'burst' || id === 'frost') s.delay = f32(skillSpec(id).delay);
  push(app, s);
  if ((id === 'challenge' || id === 'rally') && e.person >= 0) app.sayLine(e.person, VoiceLine.Attack);
}
/** How telling a blow is: Odin's first, then his people's, then crits, then the rest by weight. */
function blowWeight(app: CombatSoundApp, hit: Hit): number {
  const by = hit.onPerson ? null : app.town.person(hit.attacker ?? hit.person);
  return (
    // Odin first and full, then his grown people; a tree child's small blow ranks with the crowd.
    (isOdin(by) ? 2000 : by && isPlayerResident(by) && !isSprout(by) ? 1000 : 0) +
    (hit.crit ? 500 : 0) +
    (hit.onPerson ? 100 : 0) +
    Math.min(99, hit.damage)
  );
}
export function blowShape(town: Town, hit: Hit): BlowShape {
  if (hit.onPerson) return hit.ranged ? BlowShape.Arrow : BlowShape.Claw;
  if (hit.strike === StrikeKind.Splash) return BlowShape.Bolt;
  const by = hit.attacker ?? hit.person,
    person = by >= 0 ? town.person(by) : null;
  // No hand behind it: Thor's hammer crushes, a seat's volley is arrows.
  if (!person) return hit.strike === StrikeKind.Crush || !hit.ranged ? BlowShape.Blunt : BlowShape.Arrow;
  // A tree child's blow is its weapon's, as anyone's: bare hands and a work tool are blunt.
  const shape = shapes[combatItem(person)?.visual ?? ''] ?? BlowShape.Blunt;
  return hit.ranged && shape !== BlowShape.Bolt ? BlowShape.Arrow : shape;
}
const smallOne = (state: CombatSoundState, town: Town | undefined, id: number): boolean =>
  isSprout(town?.person(id)) || state.small.has(id) || state.lastSmall.has(id);
export function struckBy(state: CombatSoundState, hit: Hit, town?: Town): Struck {
  // A wall is wood, and so is a tree child.
  if (hit.onPerson)
    return hit.blocked
      ? Struck.Shield
      : hit.person < 0 || smallOne(state, town, hit.person)
        ? Struck.Wood
        : Struck.Flesh;
  if (hit.creature === -1) return Struck.Stone;
  return hit.creature !== undefined && (state.animals.has(hit.creature) || state.lastAnimals.has(hit.creature))
    ? Struck.Flesh
    : Struck.Rime;
}
const strikerOf = (town: Town, hit: Hit): Person | null =>
  hit.onPerson ? null : (town.person(hit.attacker ?? hit.person) ?? null);
/** Gungnir passing through an enemy: Odin's thrown spear, the one blow of his that flies. */
export const spearBlow = (town: Town, hit: Hit): boolean =>
  !hit.onPerson && hit.ranged && hit.strike === StrikeKind.Pierce && hit.creature !== -1 && isOdin(strikerOf(town, hit));
export const blowCue = (town: Town, state: CombatSoundState, hit: Hit): Cue =>
  spearBlow(town, hit) ? Cue.SpearKnock : hitCue(blowShape(town, hit), struckBy(state, hit, town));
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
    // A splashing staff bolt is heard once at its primary impact.
    if (hit.primary !== false && app.renderer.visible(hit.to)) fresh.push(hit);
  }
  fresh.sort((a, b) => blowWeight(app, b) - blowWeight(app, a));
  for (const hit of fresh) {
    const cue = blowCue(app.town, state, hit);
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
      take = hash01(app.town.map().seed(), Number(lead.serial & 0xffffffffn), lead.attacker ?? lead.person, 347),
      heavy = !!lead.crit || lead.strike === StrikeKind.Crush,
      small = smallBlow(app.town, state, lead),
      pitch = ((heavy ? 0.9 : 0.98) + take * 0.05) * (1 - rules.foldWeight * more) * small.pitch,
      gain = (heavy ? rules.heavyGain : rules.blowGain) * (1 + rules.foldGain * more) * small.level;
    if (!sound(app, cue, lead.to, gain, pitch)) {
      fold(kept + hits.length);
      continue;
    }
    ++voiced;
    state.voicedAt.set(cue, now);
    state.folded.delete(cue);
  }
}
/** Odin and those of his people who are fighting: the band whose swings are heard before they land. */
const inBand = (person: Person): boolean =>
  person.health > 0 &&
  !isSprout(person) &&
  (isOdin(person) || (isPlayerResident(person) && person.activity === Activity.Fighting));
/** The air of the band's swings, started so that it ends on the contact the fighter is drawing back for. */
function swingSounds(app: CombatSoundApp): void {
  const state = app.combatHud.sound,
    clock = app.town.clock();
  for (const person of app.town.people()) {
    if (!inBand(person) || person.swingAt < 0 || clock - person.swingAt > 2.5) continue;
    // While Gungnir flies Odin has nothing to swing: his hand waits for the catch.
    if (isOdin(person) && spearAway(app.town)) continue;
    const lands = person.ready,
      lead = lands - clock;
    if (lead <= 0 || lead > whooshLead + 0.03 || state.swung.get(person.id) === lands) continue;
    const shape = shapes[combatItem(person)?.visual ?? ''] ?? BlowShape.Blunt;
    if (shape === BlowShape.Arrow || shape === BlowShape.Bolt || !app.renderer.visible(person.position)) continue;
    state.swung.set(person.id, lands);
    const s = app.spatial(Cue.Whoosh, person.position);
    s.gain = f32(Math.min(1, s.gain * combatSoundRules.whooshGain));
    s.pitch = 0.96 + 0.08 * hash01(person.id, Math.trunc(lands * 100), 0, 0x5317);
    s.delay = f32(Math.max(0, lead - whooshLead));
    push(app, s);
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
  m.animal === null && m.health > 0 && !m.insideLair && m.rank !== MonsterRank.Den;
/** Notes every monster's rank and every animal, and sets the pack bed from those in earshot. */
function remember(app: CombatSoundApp): void {
  const state = app.combatHud.sound,
    ranks = new Map<number, MonsterRank>(),
    animals = new Set<number>();
  for (const m of app.town.wildlife()) animals.add(m.id);
  state.lastSmall = state.small;
  state.small = new Set();
  for (const p of app.town.people()) if (isSprout(p)) state.small.add(p.id);
  state.lastAnimals = state.animals;
  state.animals = animals;
  let weight = 0,
    pan = 0;
  const volume = Math.max(f32(0.05), effectVolume(app.camera.zoom));
  for (const m of app.town.monsters()) {
    ranks.set(m.id, m.rank);
    if (m.animal !== null) animals.add(m.id);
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
/** Hears this frame's blows and combat events once each and keeps the pack bed's level. A crit and a block are
 * heard in the blow itself, as its weight or as the shield it lands on. `events` are the events
 * new this frame, none during the title autoplay. Residents' own moments carry floors so a crowd cannot bury them. */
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
    state.swung.clear();
    state.ranks.clear();
    state.lastRanks.clear();
    state.deaths = [];
  }
  remember(app);
  blowSounds(app, now);
  if (!town.isTitleAutoplay()) swingSounds(app);
  const counted = { deaths: 0 };
  for (const e of events) {
    const person = e.person >= 0 ? town.person(e.person) : null,
      seen = app.renderer.visible(e.position);
    switch (e.cue) {
      case CombatCue.Downed:
        // A tree child that is struck down is simply gone: its own small peep, no crash, no cry (`sprout-sound.ts`).
        if (!person || !isPlayerResident(person) || isSprout(person)) break;
        sound(app, Cue.Downed, e.position, 0.55, 1.25, 0.3);
        // The cry of someone falling comes through any fight: the mixer holds the blows down under it.
        cry(app, person, e.position, VoiceLine.Fall, 1, 0.45);
        break;
      case CombatCue.Revived:
        if (person) app.sayLine(person.id, VoiceLine.Thanks);
        break;
      case CombatCue.Death: {
        const record = town.fallen.find((f) => f.id === e.person && f.at === e.at) ?? null,
          body = record ? fallenPerson(record) : person;
        if (isSprout(body)) break;
        const knell = new Sound(Cue.Fall, 0.75);
        knell.pitch = 0.9;
        push(app, knell);
        if (body) cry(app, body, e.position, VoiceLine.Death, 0.8, 0.35);
        break;
      }
      case CombatCue.Telegraph:
        sound(app, Cue.Swing, e.position, 1, 0.55);
        break;
      case CombatCue.Slam:
        sound(app, Cue.Slam, e.position, 1, 0.85);
        break;
      case CombatCue.Enrage:
        sound(app, Cue.Howl, e.position, 0.7);
        break;
      case CombatCue.Ability:
        if (seen) skillSound(app, e, now);
        break;
      // A level gained says nothing aloud: its notice and the growth cue tell it.
      case CombatCue.Kill:
        monsterDeath(app, e, now, counted);
        break;
      case CombatCue.Spawn:
        if (seen && !quiet(state, `spawn-${e.amount}`, combatSoundRules.denSpawnGap, now)) {
          if (quiet(state, 'spawn', combatSoundRules.spawnGap, now)) break;
          sound(app, Cue.Spawn, e.position, 0.5);
        }
        break;
      case CombatCue.DenDestroyed:
        sound(app, Cue.DenFall, e.position, 1, 1, seen ? 0.4 : 0);
        break;
      case CombatCue.BroodBreak: {
        const s = new Sound(Cue.BroodBreak, 0.8, app.spatial(Cue.BroodBreak, e.position).pan);
        push(app, s);
        break;
      }
      case CombatCue.SiegeHorde:
        if (seen) sound(app, Cue.Howl, e.position, 0.8);
        break;
      case CombatCue.Wave:
        if (!quiet(state, 'wave', 4, now))
          push(app, new Sound(Cue.WaveHorn, 0.55, app.spatial(Cue.WaveHorn, e.position).pan));
        break;
    }
  }
}
