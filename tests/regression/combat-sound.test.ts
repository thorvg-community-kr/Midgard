import { existsSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import manifest from '../../packages/native-audio/src/data/audio-manifest.json';
import { Activity, Monster, Person, Role, Calling, Race, type Hit } from '../../packages/engine/src/person';
import {
  CombatCue,
  MonsterRank,
  type AbilityId,
  type CombatEvent,
} from '../../packages/engine/src/combat-events';
import { StrikeKind, skills } from '../../packages/engine/src/skill-catalog';
import type { Point } from '../../packages/engine/src/geometry';
import type { Town } from '../../packages/engine/src/town';
import { Ambience, Cue, Sound, VoiceLine, isHitCue } from '../../packages/native-audio/src/sound-types';
import { EffectManager } from '../../packages/native-audio/src/effect-manager';
import { cueClips, swarmBedPrefix, whooshLead } from '../../packages/native-audio/src/sound-catalog';
import { SoundBoard } from '../../packages/native-audio/src/sound-board';
import { SoundLibrary } from '../../packages/native-audio/src/sound-library';
import {
  BlowShape,
  CombatSoundState,
  Struck,
  combatSounds,
  combatSoundRules,
  hitCue,
  type CombatSoundApp,
} from '../../apps/web/src/native/game-combat-sound';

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

describe('combat sound: a blow is its weapon by what it strikes', () => {
  it('varies the pitch at contact and gives a heavy blow a lower register', () => {
    const play = () => {
      const { hit, frame } = fakeApp();
      hit({ damage: 1 });
      const [a] = frame([], 0);
      hit({ damage: 1 });
      const [b] = frame([], 1);
      hit({ damage: 1, crit: true });
      const [heavy] = frame([], 2);
      expect(a.pitch).not.toBe(b.pitch);
      expect(heavy.pitch).toBeLessThan(Math.min(a.pitch, b.pitch));
      expect(heavy.gain).toBeGreaterThan(a.gain);
      return [a.pitch, b.pitch, heavy.pitch];
    };
    expect(play()).toEqual(play());
  });
  it('tells the weapon in the hand: edge, point, blunt, arrow and bolt on a monster', () => {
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
    expect(heard({ person: 1, attacker: 1 }, 1)).toEqual([Cue.EdgeRime]);
    expect(heard({ person: 2, attacker: 2 }, 2)).toEqual([Cue.PointRime]);
    expect(heard({ person: 3, attacker: 3, strike: StrikeKind.Crush }, 3)).toEqual([Cue.BluntRime]);
    expect(heard({ person: 4, attacker: 4, ranged: true }, 4)).toEqual([Cue.ArrowRime]);
    expect(heard({ person: 5, attacker: 5, ranged: true, strike: StrikeKind.Splash }, 5)).toEqual([Cue.BoltRime]);
    // No hand behind it: a seat's volley is arrows, Thor's hammer crushes.
    expect(heard({ person: -1, attacker: undefined, ranged: true }, 6)).toEqual([Cue.ArrowRime]);
    expect(heard({ person: -1, attacker: undefined, ranged: true, strike: StrikeKind.Crush }, 7)).toEqual([Cue.BluntRime]);
  });
  it('tells what is struck: rime, an animal, a dungeon, a resident, a shield, a wall', () => {
    const { hit, fighter, wildlife, frame } = fakeApp();
    fighter(1, 'flint-sword');
    fighter(3, 'mace', Calling.Cleric);
    wildlife.push(new Monster(70, -1, { x: 2, y: 2 }));
    frame([], 0.5);
    const heard = (fields: Partial<Hit>, now: number) => {
      hit(fields);
      return cuesOf(frame([], now));
    };
    expect(heard({ person: 1, attacker: 1, creature: 70 }, 1)).toEqual([Cue.EdgeFlesh]);
    expect(heard({ person: 1, attacker: 1, creature: -1 }, 2)).toEqual([Cue.EdgeStone]);
    expect(heard({ person: 3, attacker: 3, creature: -1 }, 3)).toEqual([Cue.BluntStone]);
    expect(heard({ onPerson: true, person: 1 }, 4)).toEqual([Cue.ClawFlesh]);
    expect(heard({ onPerson: true, person: 1, ranged: true }, 5)).toEqual([Cue.ArrowFlesh]);
    expect(heard({ onPerson: true, person: 1, blocked: true, damage: 0 }, 6)).toEqual([Cue.Shield]);
    expect(heard({ onPerson: true, person: -1 }, 7)).toEqual([Cue.ClawWood]);
  });
  it('has a cue for every pairing of shape and material', () => {
    const shapes = [BlowShape.Edge, BlowShape.Point, BlowShape.Blunt, BlowShape.Arrow, BlowShape.Bolt, BlowShape.Claw],
      materials = [Struck.Rime, Struck.Flesh, Struck.Shield, Struck.Wood, Struck.Stone];
    for (const shape of shapes)
      for (const struck of materials) expect(isHitCue(hitCue(shape, struck)), `${shape}/${struck}`).toBe(true);
  });
  it('hears a splash once, not once per enemy it caught, and nothing off screen', () => {
    const { hit, frame } = fakeApp();
    hit({ strike: StrikeKind.Splash, primary: true });
    hit({ strike: StrikeKind.Splash, primary: false });
    hit({ strike: StrikeKind.Splash, primary: false });
    hit({ strike: StrikeKind.Crush, to: { x: edge + 5, y: 0 } });
    expect(cuesOf(frame())).toEqual([Cue.BoltRime]);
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
  it('voices a few cues a frame, the blows of Odin and his people before the crowd', () => {
    const { hit, fighter, frame } = fakeApp();
    fighter(3, 'mace', Calling.Cleric);
    fighter(5, 'staff', Calling.Mage);
    for (let i = 0; i < 30; ++i) hit({ onPerson: true, person: 2, attacker: 100 + i, damage: 50 });
    hit({ strike: StrikeKind.Crush, person: 3, attacker: 3, damage: 1, creature: 9 });
    hit({ strike: StrikeKind.Splash, ranged: true, person: 5, attacker: 5, damage: 1, crit: true, creature: 9 });
    const heard = frame([], 1);
    expect(cuesOf(heard)).toEqual([Cue.BoltRime, Cue.BluntRime, Cue.ClawFlesh]);
  });
  it('lets the band be heard drawing back just before the blow lands', () => {
    const { clock, fighter, frame } = fakeApp();
    const swordsman = fighter(1, 'flint-sword'),
      archer = fighter(4, 'bow', Calling.Ranger);
    for (const p of [swordsman, archer]) {
      p.activity = Activity.Fighting;
      p.swingAt = 9;
      p.ready = 10;
    }
    clock.now = 9.5;
    expect(frame([], 9.5)).toEqual([]);
    clock.now = 10 - whooshLead;
    const [air, ...rest] = frame([], 10 - whooshLead);
    expect(air.cue).toBe(Cue.Whoosh);
    expect(rest).toEqual([]);
    // One swing, one sound.
    clock.now = 10 - whooshLead / 2;
    expect(frame([], clock.now)).toEqual([]);
  });
});

describe('combat sound: skills', () => {
  it('gives every skill a distinct cue and keeps the shout for Challenge and the verse', () => {
    const { app, event, frame } = fakeApp();
    const heard = new Set<Cue>();
    skills.forEach((spec, i) => {
      const cues = frame([event(CombatCue.Ability, { skill: spec.id, text: spec.name, person: 4 })], i);
      expect(cues).toHaveLength(1);
      heard.add(cues[0].cue);
    });
    expect(heard.size).toBe(skills.length);
    expect(app.said.filter(([, line]) => line === VoiceLine.Attack)).toHaveLength(2);
  });
  it('reads a skill from its name when the event has no id, and lets late skills land late', () => {
    const { event, frame } = fakeApp();
    const [burst] = frame([event(CombatCue.Ability, { text: 'Rune Burst', skill: '' })]);
    expect(burst.cue).toBe(Cue.RuneBurst);
    expect(burst.delay).toBeGreaterThan(0);
    const [volley] = frame([event(CombatCue.Ability, { skill: 'volley' satisfies AbilityId })], 1);
    expect(volley.delay).toBe(0);
  });
});

describe('combat sound: swarms, dens and the brood', () => {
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
  it('lets a den be heard spawning now and then, not every time', () => {
    const { event, frame } = fakeApp();
    let heard = 0;
    for (let t = 0; t < 4; t += 0.1)
      heard += frame(
        [event(CombatCue.Spawn, { amount: 5 }), event(CombatCue.Spawn, { amount: 6 })],
        t,
      ).length;
    // Two dens, each heard at most every denSpawnGap seconds.
    expect(heard).toBeGreaterThan(1);
    expect(heard).toBeLessThanOrEqual(2 * Math.ceil(4 / combatSoundRules.denSpawnGap));
  });
  it('sounds the den falling, the brood breaking and a raid wave, the last two even off screen', () => {
    const { event, frame } = fakeApp();
    expect(cuesOf(frame([event(CombatCue.DenDestroyed)]))).toEqual([Cue.DenFall]);
    const far = { x: edge + 50, y: 0 },
      cues = frame(
        [
          event(CombatCue.BroodBreak, { position: far, amount: 30 }),
          event(CombatCue.Wave, { position: far, amount: 20 }),
        ],
        1,
      );
    expect(cuesOf(cues)).toEqual([Cue.BroodBreak, Cue.WaveHorn]);
    expect(cues.every((s) => s.gain > 0.3 && s.pan === 1)).toBe(true);
    expect(frame([event(CombatCue.Wave, { position: far })], 2)).toEqual([]);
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

describe('combat sound: residents cut through the crowd', () => {
  it('hears a resident going down even off screen, with their own cry', () => {
    const { app, event, frame } = fakeApp();
    const person = new Person(4, 'Askr', Role.Resident, Calling.Warrior, Race.Human, 13880, {
      x: edge + 30,
      y: 0,
    });
    person.health = 1;
    app.town.person = (() => person) as never;
    const cues = frame([event(CombatCue.Downed, { person: 4, position: { x: edge + 30, y: 0 } })]);
    const downed = cues.find((s) => s.cue === Cue.Downed),
      cry = cues.find((s) => s.cue === Cue.Speech);
    expect(downed?.gain).toBeGreaterThanOrEqual(0.3);
    expect(cry?.line).toBe(VoiceLine.Fall);
    expect(cry?.gain).toBeGreaterThan(0.4);
    expect(cry?.duration).toBeGreaterThan(0.3);
  });
  it('keeps the crowd to six slots and a hit cue to three, yields a slot to a skill and lets a blow displace a death', () => {
    const effects = new EffectManager();
    for (let i = 0; i < 3; ++i) {
      expect(effects.request(new Sound(Cue.ClawFlesh))).not.toBe(0n);
      effects.advance(0.06);
    }
    expect(effects.request(new Sound(Cue.ClawFlesh))).toBe(0n);
    for (const cue of [Cue.SwarmDeath, Cue.SwarmDeath, Cue.Spawn]) {
      expect(effects.request(new Sound(cue))).not.toBe(0n);
      effects.advance(0.09);
    }
    expect(effects.statistics().effects).toBe(6);
    // A full crowd: its own rank finds no room, a skill does, and a blow takes the place of a lesser sound.
    effects.advance(0.4);
    expect(effects.request(new Sound(Cue.Spawn))).toBe(0n);
    expect(effects.request(new Sound(Cue.Mend))).not.toBe(0n);
    expect(effects.statistics().effects).toBe(7);
    expect(effects.request(new Sound(Cue.EdgeRime))).not.toBe(0n);
    expect(effects.statistics().effects).toBe(7);
    effects.advance(1);
    // A full mixer: a resident's fall, the death knell and the rally call still find room.
    effects.request(new Sound(Cue.Challenge));
    expect(effects.statistics().effects).toBe(8);
    expect(effects.request(new Sound(Cue.Downed))).not.toBe(0n);
    expect(effects.request(new Sound(Cue.Fall))).not.toBe(0n);
    expect(effects.request(new Sound(Cue.RallyCall))).not.toBe(0n);
  });
  it('limits each crowd cue by its own interval', () => {
    const effects = new EffectManager();
    expect(effects.request(new Sound(Cue.SwarmDeath))).not.toBe(0n);
    expect(effects.request(new Sound(Cue.SwarmDeath))).toBe(0n);
    effects.advance(0.1);
    expect(effects.request(new Sound(Cue.SwarmDeath))).not.toBe(0n);
  });
  it('holds the blows down under a rally call and under the cry of someone falling', () => {
    const library = new SoundLibrary(),
      pcm = new Int16Array(22050 * 2).map((_, i) => Math.round(12000 * Math.sin((2 * Math.PI * 600 * i) / 22050)));
    for (let take = 1; take <= 4; ++take) library.setClip(`sfx/combat/edge_rime_0${take}`, pcm, 22050);
    const blowLevel = (over?: Sound) => {
      const board = new SoundBoard(library),
        blow = new Sound(Cue.EdgeRime, 0.4);
      blow.pan = -1;
      board.play(blow);
      if (over) {
        over.pan = 1;
        board.play(over);
      }
      const out = new Float32Array(44100 * 2);
      for (let first = 0; first < out.length / 2; first += 512)
        board.render(out.subarray(first * 2, (first + 512) * 2), 512);
      // The blow is alone in the left channel; its level once the mixer has had time to give way.
      let peak = 0;
      for (let i = 13230; i < 22050; ++i) peak = Math.max(peak, Math.abs(out[i * 2]));
      return peak;
    };
    const plain = blowLevel(),
      cry = new Sound(Cue.Speech, 0.5);
    cry.line = VoiceLine.Fall;
    cry.seed = 77;
    cry.speaker = -1;
    cry.duration = 0.6;
    expect(blowLevel(new Sound(Cue.RallyCall, 0.6))).toBeLessThan(plain * 0.6);
    expect(blowLevel(cry)).toBeLessThan(plain * 0.6);
  });
});

describe('combat sound assets', () => {
  const clips = (cue: Cue) =>
    manifest.filter((e) => cueClips[cue]!.some((prefix) => e.name.startsWith(prefix)));
  it('ships enough variations of every new cue, short, mono and at the one-shot rate', () => {
    const least: [Cue, number, number][] = [
      ...Array.from({ length: Cue.ArrowStone - Cue.EdgeRime + 1 }, (_, i): [Cue, number, number] => [
        Cue.EdgeRime + i,
        4,
        0.18,
      ]),
      [Cue.Whoosh, 3, 0.25],
      [Cue.SwarmDeath, 6, 0.3],
      [Cue.Spawn, 3, 0.7],
      [Cue.DenFall, 1, 2],
      [Cue.BroodBreak, 1, 3.5],
      [Cue.WaveHorn, 1, 2.5],
      ...[
        Cue.Challenge,
        Cue.Whirl,
        Cue.AimedShot,
        Cue.Volley,
        Cue.RuneBurst,
        Cue.FrostRing,
        Cue.Mend,
        Cue.Sanctuary,
        Cue.Rally,
        Cue.Dirge,
      ].map((cue): [Cue, number, number] => [cue, 2, 1.25]),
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
