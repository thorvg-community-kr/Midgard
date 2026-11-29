import { existsSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import manifest from '../../packages/native-audio/src/data/audio-manifest.json';
import { Monster, Person, Role, Calling, Race, type Hit } from '../../packages/engine/src/person';
import { CombatCue, MonsterRank, type CombatEvent } from '../../packages/engine/src/combat-events';
import { StrikeKind } from '../../packages/engine/src/strike-kind';
import type { Point } from '../../packages/engine/src/geometry';
import type { Town } from '../../packages/engine/src/town';
import { Ambience, Cue, Sound, VoiceLine } from '../../packages/native-audio/src/sound-types';
import { EffectManager } from '../../packages/native-audio/src/effect-manager';
import { cueClips, swarmBedPrefix } from '../../packages/native-audio/src/sound-catalog';
import { SoundBoard } from '../../packages/native-audio/src/sound-board';
import { SoundLibrary } from '../../packages/native-audio/src/sound-library';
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
    // A monster's blow bites a resident or a wall, shot or struck.
    expect(heard({ onPerson: true, person: 1 }, 8)).toEqual([Cue.Bite]);
    expect(heard({ onPerson: true, person: 1, ranged: true }, 9)).toEqual([Cue.Bite]);
    expect(heard({ onPerson: true, person: -1 }, 10)).toEqual([Cue.Bite]);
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

describe('combat sound: swarms and dens', () => {
  it('thins ten swarm deaths in one second to a few, each quieter than the last', () => {
    const { monster, event, frame } = fakeApp();
    for (let i = 0; i < 40; ++i) monster(i, MonsterRank.Swarmer);
    frame();
    const all = frame(
      Array.from({ length: 10 }, (_, i) => event(CombatCue.Kill, { creature: i })),
      0,
    );
    expect(all.length).toBe(combatSoundRules.deathsPerFrame);
    let total = all.length;
    const gains = all.map((s) => s.gain);
    for (let k = 1; k < 10; ++k) {
      const cues = frame([event(CombatCue.Kill, { creature: 10 + k })], k * 0.09);
      total += cues.length;
      gains.push(...cues.map((s) => s.gain));
    }
    expect(total).toBe(combatSoundRules.deathsPerSecond);
    for (let i = 1; i < gains.length; ++i) expect(gains[i]).toBeLessThanOrEqual(gains[i - 1]);
    // A second later the rout is heard again.
    expect(frame([event(CombatCue.Kill, { creature: 30 })], 2.2)).toHaveLength(1);
  });
  it('tells a death by the rank seen before the body was cleared away; animals and dens make none', () => {
    const { monsters, monster, event, frame } = fakeApp();
    monster(1, MonsterRank.Brute);
    monster(2, MonsterRank.Den);
    frame();
    monsters.length = 0;
    const cues = frame([
      event(CombatCue.Kill, { creature: 1 }),
      event(CombatCue.Kill, { creature: 2 }),
      event(CombatCue.Kill, { creature: 99 }),
    ]);
    expect(cuesOf(cues)).toEqual([Cue.SwarmDeath]);
    expect(cues[0].pitch).toBeLessThan(1);
  });
  it('sounds the den falling', () => {
    const { event, frame } = fakeApp();
    expect(cuesOf(frame([event(CombatCue.DenDestroyed)]))).toEqual([Cue.DenFall]);
  });
  it('raises the pack bed with the monsters in earshot and leaves out dens and the dead', () => {
    const { app, monsters, monster, frame } = fakeApp();
    for (let i = 0; i < 3; ++i) monster(i, MonsterRank.Swarmer);
    frame();
    expect(app.combatHud.sound.swarm).toBe(0);
    for (let i = 3; i < 15; ++i) monster(i, MonsterRank.Swarmer);
    frame();
    const some = app.combatHud.sound.swarm;
    expect(some).toBeGreaterThan(0);
    for (let i = 15; i < 60; ++i) monster(i, MonsterRank.Swarmer);
    for (let i = 60; i < 70; ++i) monster(i, MonsterRank.Swarmer, { x: edge + 10, y: 0 });
    frame();
    expect(app.combatHud.sound.swarm).toBeGreaterThan(some);
    expect(app.combatHud.sound.swarm).toBeLessThanOrEqual(1);
    monsters.length = 0;
    for (let i = 0; i < 30; ++i) monster(i, MonsterRank.Den);
    for (let i = 30; i < 60; ++i) monster(i, MonsterRank.Swarmer).health = 0;
    frame();
    expect(app.combatHud.sound.swarm).toBe(0);
  });
});

describe('combat sound: what cuts through the crowd', () => {
  it('keeps the crowd to six slots and a hit cue to three, yields a slot to a den and lets a blow displace a death', () => {
    const effects = new EffectManager();
    for (let i = 0; i < 3; ++i) {
      expect(effects.request(new Sound(Cue.Bite))).not.toBe(0n);
      effects.advance(0.06);
    }
    expect(effects.request(new Sound(Cue.Bite))).toBe(0n);
    for (const cue of [Cue.SwarmDeath, Cue.SwarmDeath, Cue.Crush]) {
      expect(effects.request(new Sound(cue))).not.toBe(0n);
      effects.advance(0.09);
    }
    expect(effects.statistics().effects).toBe(6);
    // A full crowd: its own rank finds no room, a den does, and a blow takes the place of a lesser sound.
    effects.advance(0.4);
    expect(effects.request(new Sound(Cue.SwarmDeath))).toBe(0n);
    expect(effects.request(new Sound(Cue.DenFall))).not.toBe(0n);
    expect(effects.statistics().effects).toBe(7);
    expect(effects.request(new Sound(Cue.Clash))).not.toBe(0n);
    expect(effects.statistics().effects).toBe(7);
    effects.advance(1);
    // A full mixer: the rally call still finds room.
    effects.request(new Sound(Cue.Slam));
    expect(effects.statistics().effects).toBe(8);
    expect(effects.request(new Sound(Cue.RallyCall))).not.toBe(0n);
  });
  it('limits each crowd cue by its own interval', () => {
    const effects = new EffectManager();
    expect(effects.request(new Sound(Cue.SwarmDeath))).not.toBe(0n);
    expect(effects.request(new Sound(Cue.SwarmDeath))).toBe(0n);
    effects.advance(0.1);
    expect(effects.request(new Sound(Cue.SwarmDeath))).not.toBe(0n);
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
      [Cue.SwarmDeath, 6, 0.3],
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
    const bed = manifest.filter((e) => e.name.startsWith(swarmBedPrefix));
    expect(bed).toHaveLength(1);
  });
  it('ships a file for every cue that names a sample, so none falls back to synthesis or silence', () => {
    for (const [cue, prefixes] of Object.entries(cueClips))
      for (const prefix of prefixes!) {
        const files = manifest.filter((e) => e.name.startsWith(prefix));
        expect(files.length, `${Cue[Number(cue)]}: ${prefix}`).toBeGreaterThan(0);
        for (const file of files) expect(existsSync(`public/assets/audio/${file.name}.ogg`), file.name).toBe(true);
      }
  });
  it('plays the pack bed round and round at the ambience level, silent at zero', () => {
    const library = new SoundLibrary(),
      pcm = new Int16Array(22050).map((_, i) => Math.round(8000 * Math.sin((2 * Math.PI * 200 * i) / 22050)));
    library.setClip('sfx/combat/swarm_bed_01', pcm, 22050);
    const render = (level: number) => {
      const board = new SoundBoard(library),
        mix = new Ambience();
      mix.swarm = level;
      board.setAmbience(mix);
      const out = new Float32Array(44100 * 3 * 2);
      for (let first = 0; first < out.length / 2; first += 512)
        board.render(out.subarray(first * 2, (first + 512) * 2), 512);
      let energy = 0,
        jump = 0;
      for (let i = 44100 * 2; i < out.length / 2; ++i) {
        energy += out[i * 2] ** 2;
        jump = Math.max(jump, Math.abs(out[i * 2] - out[(i - 1) * 2]));
      }
      return { energy, jump };
    };
    expect(render(0).energy).toBe(0);
    const full = render(1);
    expect(full.energy).toBeGreaterThan(1);
    // The one-second clip wraps twice in the window without a step.
    expect(full.jump).toBeLessThan(0.02);
  });
});
