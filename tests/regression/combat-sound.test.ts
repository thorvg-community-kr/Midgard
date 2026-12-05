import { existsSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import manifest from '../../packages/native-audio/src/data/audio-manifest.json';
import { Monster, Person, Role, Calling, Race, type Hit } from '../../packages/engine/src/person';
import { CombatCue, MonsterRank, type CombatEvent } from '../../packages/engine/src/combat-events';
import { StrikeKind } from '../../packages/engine/src/strike-kind';
import type { Point } from '../../packages/engine/src/geometry';
import type { Town } from '../../packages/engine/src/town';
import { Cue, Sound, VoiceLine } from '../../packages/native-audio/src/sound-types';
import { EffectManager } from '../../packages/native-audio/src/effect-manager';
import { cueClips } from '../../packages/native-audio/src/sound-catalog';
import {
  CombatSoundState,
  combatSounds,
  combatSoundRules,
  type CombatSoundApp,
} from '../../apps/web/src/native/game-combat-sound';
import { odinPast } from '../../packages/engine/src/odin-identity';

/** Points with x beyond this are off screen and out of earshot. */
const edge = 100;
function fakeApp() {
  const hits: Hit[] = [],
    monsters: Monster[] = [],
    folk: Person[] = [],
    wildlife: Monster[] = [],
    town = {
      told: [] as string[],
      hits: () => hits,
      map: () => ({ seed: () => 5 }),
      monsters: () => monsters,
      wildlife: () => wildlife,
      people: () => folk,
      person: (id: number) => folk.find((p) => p.id === id) ?? null,
      clock: () => clock.now,
      isTitleAutoplay: () => false,
      fallen: [],
    } as unknown as Town,
    clock = { now: 0 },
    app: CombatSoundApp & { said: [number, VoiceLine][] } = {
      town,
      cues: [],
      camera: { zoom: 1 },
      renderer: { visible: (at: Point) => at.x <= edge },
      combatHud: { sound: new CombatSoundState() },
      spatial: (cue: Cue, at: Point) => new Sound(cue, at.x <= edge ? 0.45 : 0, at.x > edge ? 1 : 0),
      sayLine: vi.fn((id: number, line: VoiceLine) => (app.said.push([id, line]), true)),
      said: [],
    };
  let serial = 0n,
    eventSerial = 0n;
  const hit = (fields: Partial<Hit> = {}): Hit => {
    const h: Hit = {
      serial: serial++,
      from: { x: 1, y: 1 },
      to: { x: 2, y: 2 },
      damage: 10,
      onPerson: false,
      ranged: false,
      at: 0,
      person: 1,
      attacker: 1,
      ...fields,
    };
    hits.push(h);
    return h;
  };
  const event = (cue: CombatCue, fields: Partial<CombatEvent> = {}): CombatEvent => ({
    serial: eventSerial++,
    cue,
    at: 0,
    position: { x: 3, y: 3 },
    person: -1,
    creature: -1,
    amount: 0,
    radius: 0,
    duration: 0,
    text: '',
    skill: '',
    ...fields,
  });
  const monster = (id: number, rank: MonsterRank, at: Point = { x: 4, y: 4 }) => {
    const m = new Monster(id, 0, { ...at });
    m.rank = rank;
    monsters.push(m);
    return m;
  };
  /** One frame: the cues it queued. */
  const frame = (events: CombatEvent[] = [], now = 0): Sound[] => {
    app.cues = [];
    combatSounds(app, events, now);
    return app.cues;
  };
  /** A fighter of the settlement holding `weapon`. */
  const fighter = (id: number, weapon: string, calling = Calling.Warrior): Person => {
    const p = new Person(id, 'Fighter', Role.Resident, calling, Race.Human, 100 + id, { x: 1, y: 1 });
    p.level = 8;
    p.inventory[0] = { item: weapon, quantity: 1 };
    p.equipment.weapon = 1;
    folk.push(p);
    return p;
  };
  frame();
  return { app, hits, monsters, wildlife, folk, clock, hit, event, monster, fighter, frame };
}
const cuesOf = (sounds: Sound[]) => sounds.map((s) => s.cue);

describe('combat sound: a blow sounds as it did on 2026-11-27', () => {
  it('crushes with a mace, splashes with a staff, whistles with a shot, bites from a monster and clashes otherwise', () => {
    const { hit, fighter, frame } = fakeApp();
    fighter(1, 'flint-sword');
    fighter(2, 'flint-spear');
    fighter(3, 'mace', Calling.Cleric);
    fighter(4, 'bow', Calling.Ranger);
    fighter(5, 'staff', Calling.Mage);
    const heard = (fields: Partial<Hit>, now: number) => {
      hit({ creature: 50, ...fields });
      return cuesOf(frame([], now));
    };
    expect(heard({ person: 1, attacker: 1 }, 1)).toEqual([Cue.Clash]);
    expect(heard({ person: 2, attacker: 2 }, 2)).toEqual([Cue.Clash]);
    expect(heard({ person: 3, attacker: 3, strike: StrikeKind.Crush }, 3)).toEqual([Cue.Crush]);
    expect(heard({ person: 4, attacker: 4, ranged: true }, 4)).toEqual([Cue.Arrow]);
    expect(heard({ person: 5, attacker: 5, ranged: true, strike: StrikeKind.Splash }, 5)).toEqual([Cue.Splash]);
    // No hand behind it: a seat's volley is arrows, Thor's hammer crushes.
    expect(heard({ person: -1, attacker: undefined, ranged: true }, 6)).toEqual([Cue.Arrow]);
    expect(heard({ person: -1, attacker: undefined, ranged: true, strike: StrikeKind.Crush }, 7)).toEqual([Cue.Crush]);
    // A monster's blow bites one of Odin's and knocks on a wall; a spitter of the thought splats rime.
    expect(heard({ onPerson: true, person: 1 }, 8)).toEqual([Cue.Bite]);
    expect(heard({ onPerson: true, person: 1, ranged: true }, 9)).toEqual([Cue.Spit]);
    expect(heard({ onPerson: true, person: -1 }, 10)).toEqual([Cue.WallHit]);
  });
  it('rings a crit out as a low clash and hears a block as the shield, over the blow itself', () => {
    const { event, frame } = fakeApp();
    const [crit] = frame([event(CombatCue.Crit)], 1);
    expect(crit.cue).toBe(Cue.Clash);
    expect(crit.pitch).toBe(0.8);
    expect(cuesOf(frame([event(CombatCue.Block)], 2))).toEqual([Cue.Parry]);
    // Off screen neither is heard.
    expect(frame([event(CombatCue.Crit, { position: { x: edge + 5, y: 0 } })], 3)).toEqual([]);
  });
  it('hears a splash once, not once per enemy it caught, and nothing off screen', () => {
    const { hit, frame } = fakeApp();
    hit({ strike: StrikeKind.Splash, primary: true });
    hit({ strike: StrikeKind.Splash, primary: false });
    hit({ strike: StrikeKind.Splash, primary: false });
    hit({ strike: StrikeKind.Crush, to: { x: edge + 5, y: 0 } });
    expect(cuesOf(frame())).toEqual([Cue.Splash]);
  });
  it('folds the blows it cannot voice into the one it does: louder and heavier, never silent', () => {
    const one = fakeApp();
    one.hit({ onPerson: true, person: 2 });
    const [alone] = one.frame([], 1);
    const many = fakeApp();
    for (let i = 0; i < 12; ++i) many.hit({ onPerson: true, person: 2, attacker: 100 + i });
    const crowd = many.frame([], 1);
    expect(crowd).toHaveLength(1);
    expect(crowd[0].gain).toBeGreaterThan(alone.gain);
    expect(crowd[0].pitch).toBeLessThan(alone.pitch);
    // Blows are heard once.
    expect(many.frame([], 1.5)).toEqual([]);
    // A blow inside the gap waits and adds its weight to the next voice of its cue.
    const late = fakeApp();
    late.hit({ onPerson: true, person: 2 });
    late.frame([], 1);
    late.hit({ onPerson: true, person: 2 });
    late.hit({ onPerson: true, person: 2 });
    expect(late.frame([], 1 + combatSoundRules.blowGap / 2)).toEqual([]);
    late.hit({ onPerson: true, person: 2 });
    const [carried] = late.frame([], 1 + combatSoundRules.blowGap * 1.5);
    expect(carried.gain).toBeGreaterThan(alone.gain);
  });
  it('voices a few cues a frame, Odin first, then crits, before the crowd', () => {
    const { hit, fighter, frame } = fakeApp();
    fighter(3, 'mace', Calling.Cleric).past = odinPast;
    fighter(5, 'staff', Calling.Mage);
    for (let i = 0; i < 30; ++i) hit({ onPerson: true, person: 2, attacker: 100 + i, damage: 50 });
    hit({ strike: StrikeKind.Crush, person: 3, attacker: 3, damage: 1, creature: 9 });
    hit({ strike: StrikeKind.Splash, ranged: true, person: 5, attacker: 5, damage: 1, crit: true, creature: 9 });
    const heard = frame([], 1);
    expect(cuesOf(heard)).toEqual([Cue.Crush, Cue.Splash, Cue.Bite]);
  });
});

describe('combat sound: the horde is heard in its blows and its bosses', () => {
  it('hears a death as the body breaking, rationed in a crowd, and a boss fall by the rank seen before the body was cleared away', () => {
    const { monsters, monster, event, frame } = fakeApp();
    for (const rank of [MonsterRank.Swarmer, MonsterRank.Grunt, MonsterRank.Brute, MonsterRank.Spitter]) monster(rank + 1, rank);
    monster(50, MonsterRank.Guardian);
    frame();
    monsters.length = 0;
    // Five deaths in one frame are one break; an animal (99, never seen as a monster) is not heard.
    const kills = [1, 2, 3, 5, 99, 50].map((creature) => event(CombatCue.Kill, { creature }));
    expect(cuesOf(frame(kills, 1))).toEqual([Cue.Shatter, Cue.BossSlam]);
    // Inside the gap a death waits; after it the next is heard, fuller for the one that waited.
    monster(6, MonsterRank.Grunt);
    monster(7, MonsterRank.Grunt);
    monster(8, MonsterRank.Grunt);
    frame([], 1.01);
    expect(frame([event(CombatCue.Kill, { creature: 6 })], 1.02)).toEqual([]);
    const [next] = frame([event(CombatCue.Kill, { creature: 7 })], 1.2);
    expect(next.cue).toBe(Cue.Shatter);
    const [lone] = frame([event(CombatCue.Kill, { creature: 8 })], 3);
    expect(next.gain).toBeGreaterThan(lone.gain);
    // Off screen nothing breaks aloud.
    monster(9, MonsterRank.Grunt);
    frame([], 4);
    expect(frame([event(CombatCue.Kill, { creature: 9, position: { x: edge + 5, y: 0 } })], 5)).toEqual([]);
  });
  it('hears a boss come into view once, and its slam', () => {
    const { monster, event, frame } = fakeApp();
    const boss = monster(7, MonsterRank.Guardian, { x: edge + 20, y: 0 });
    boss.raider = true;
    boss.level = 10;
    expect(frame([], 1)).toEqual([]);
    boss.position = { x: 4, y: 4 };
    expect(cuesOf(frame([], 2))).toEqual([Cue.BossArrive]);
    expect(frame([], 3)).toEqual([]);
    expect(cuesOf(frame([event(CombatCue.Slam, { creature: 7 })], 4))).toEqual([Cue.BossSlam]);
  });
  it('sounds the den falling', () => {
    const { event, frame } = fakeApp();
    expect(cuesOf(frame([event(CombatCue.DenDestroyed)]))).toEqual([Cue.DenFall]);
  });
});

describe('combat sound: what cuts through the crowd', () => {
  it('keeps the crowd to six slots and the horde to three of them, so blows always have room', () => {
    const effects = new EffectManager();
    for (const cue of [Cue.Bite, Cue.Bite, Cue.Spit, Cue.Crush, Cue.Clash, Cue.Splash]) {
      expect(effects.request(new Sound(cue)), Cue[cue]).not.toBe(0n);
      effects.advance(0.06);
    }
    expect(effects.statistics().effects).toBe(6);
    // The horde has its three: no more bites, whatever their room; a full crowd finds no room for its own rank.
    effects.advance(0.4);
    expect(effects.request(new Sound(Cue.WallHit))).toBe(0n);
    expect(effects.request(new Sound(Cue.Arrow))).toBe(0n);
    // A den does.
    expect(effects.request(new Sound(Cue.DenFall))).not.toBe(0n);
    expect(effects.statistics().effects).toBe(7);
    effects.advance(1);
    // A full mixer: the rally call still finds room.
    effects.request(new Sound(Cue.Slam));
    expect(effects.statistics().effects).toBe(8);
    expect(effects.request(new Sound(Cue.RallyCall))).not.toBe(0n);
  });
  it("hears a boss's pattern over a full crowd", () => {
    const effects = new EffectManager();
    for (const cue of [Cue.Bite, Cue.Bite, Cue.Spit, Cue.Crush, Cue.Clash, Cue.Splash]) {
      effects.request(new Sound(cue));
      effects.advance(0.06);
    }
    expect(effects.request(new Sound(Cue.Crush))).toBe(0n);
    const boss = new Sound(Cue.Crush);
    boss.boss = true;
    expect(effects.request(boss)).not.toBe(0n);
  });
  it('keeps three voices of one hit cue', () => {
    const effects = new EffectManager();
    for (let i = 0; i < 3; ++i) {
      expect(effects.request(new Sound(Cue.Clash))).not.toBe(0n);
      effects.advance(0.06);
    }
    expect(effects.request(new Sound(Cue.Clash))).toBe(0n);
  });
  it('keeps deaths to two voices beside a full crowd, spaced by their own gap', () => {
    const effects = new EffectManager();
    for (const cue of [Cue.Bite, Cue.Bite, Cue.Spit, Cue.Crush, Cue.Clash, Cue.Splash]) {
      effects.request(new Sound(cue));
      effects.advance(0.06);
    }
    expect(effects.request(new Sound(Cue.Shatter))).not.toBe(0n);
    expect(effects.request(new Sound(Cue.Shatter))).toBe(0n);
    effects.advance(0.08);
    expect(effects.request(new Sound(Cue.Shatter))).not.toBe(0n);
    effects.advance(0.08);
    expect(effects.request(new Sound(Cue.Shatter))).toBe(0n);
  });
  it('limits each crowd cue by its own interval', () => {
    const effects = new EffectManager();
    expect(effects.request(new Sound(Cue.Bite))).not.toBe(0n);
    expect(effects.request(new Sound(Cue.Bite))).toBe(0n);
    effects.advance(0.06);
    expect(effects.request(new Sound(Cue.Bite))).not.toBe(0n);
  });
});

describe('combat sound assets', () => {
  const clips = (cue: Cue) =>
    manifest.filter((e) => cueClips[cue]!.some((prefix) => e.name.startsWith(prefix)));
  it('ships enough variations of every new cue, short, mono and at the one-shot rate', () => {
    const least: [Cue, number, number][] = [
      [Cue.Clash, 2, 1],
      [Cue.Parry, 1, 0.7],
      [Cue.Crush, 4, 0.35],
      [Cue.Splash, 4, 0.25],
      [Cue.Bite, 14, 0.25],
      [Cue.WallHit, 4, 0.27],
      [Cue.Spit, 3, 0.23],
      [Cue.Shatter, 12, 0.35],
      [Cue.BossArrive, 3, 3.1],
      [Cue.BossSlam, 3, 1.25],
      [Cue.DenFall, 1, 2],
      [Cue.WaveHorn, 1, 2.5],
    ];
    for (const [cue, count, longest] of least) {
      const found = clips(cue);
      expect(found.length, Cue[cue]).toBeGreaterThanOrEqual(count);
      for (const e of found) {
        expect(e.channels).toBe(1);
        expect(e.rate).toBe(22050);
        expect(e.frames / e.rate, e.name).toBeLessThanOrEqual(longest);
      }
    }
  });
  it('ships a file for every cue that names a sample, so none falls back to synthesis or silence', () => {
    for (const [cue, prefixes] of Object.entries(cueClips))
      for (const prefix of prefixes!) {
        const files = manifest.filter((e) => e.name.startsWith(prefix));
        expect(files.length, `${Cue[Number(cue)]}: ${prefix}`).toBeGreaterThan(0);
        for (const file of files) expect(existsSync(`public/assets/audio/${file.name}.ogg`), file.name).toBe(true);
      }
  });
});
