import { describe, expect, it } from 'vitest';
import { CombatCue, type CombatEvent } from '../../packages/engine/src/combat-events';
import type { Point } from '../../packages/engine/src/geometry';
import { addInventory } from '../../packages/engine/src/equipment';
import { odinPast } from '../../packages/engine/src/odin-identity';
import { Calling, Person, Race, Role, TreeWorkKind, type Hit, type TreeWorkEvent } from '../../packages/engine/src/person';
import { SproutKind, callingOfSprout } from '../../packages/engine/src/sprouts';
import type { Town } from '../../packages/engine/src/town';
import { EffectManager } from '../../packages/native-audio/src/effect-manager';
import { SoundBoard } from '../../packages/native-audio/src/sound-board';
import { SoundLibrary } from '../../packages/native-audio/src/sound-library';
import { Cue, Sound, VoiceLine } from '../../packages/native-audio/src/sound-types';
import { voiceSeed } from '../../packages/native-audio/src/spoken-voice';
import { phraseDuration, sproutSeed, sproutVoice, tonePhrase, toneVoice } from '../../packages/native-audio/src/tone-voice';
import { CombatSoundState, combatSounds, type CombatSoundApp } from '../../apps/web/src/native/game-combat-sound';
import { beginGiveLife, sproutAlarm, sproutSoundRules, sproutSounds } from '../../apps/web/src/native/sprout-sound';
import { queueWorkSounds } from '../../apps/web/src/native/work-audio';

/** A town of tree children on an open field, everything in view and in earshot. */
function fakeApp() {
  const folk: Person[] = [],
    hits: Hit[] = [],
    events: TreeWorkEvent[] = [],
    band = { members: [] as number[] },
    town = {
      people: () => folk,
      person: (id: number) => folk.find((p) => p.id === id) ?? null,
      folk,
      band,
      hits: () => hits,
      treeEvents: () => events,
      monsters: () => [],
      wildlife: () => [],
      map: () => ({ seed: () => 5, width: () => 64 }),
      clock: () => 0,
      isTitleAutoplay: () => false,
      fallen: [],
    } as unknown as Town,
    app: CombatSoundApp & { heardTree: bigint; gameSpeed(): number } = {
      town,
      cues: [],
      camera: { zoom: 1 },
      renderer: { visible: () => true },
      combatHud: { sound: new CombatSoundState() },
      spatial: (cue: Cue, _at: Point) => new Sound(cue, 0.45),
      sayLine: () => false,
      heardTree: 0n,
      gameSpeed: () => 1,
    };
  let id = 1,
    serial = 0n;
  const child = (kind: SproutKind, at: Point = { x: 3, y: 3 }): Person => {
    const p = new Person(id++, 'Child', Role.Resident, callingOfSprout(kind), Race.TreeBorn, 900 + id * 37, { ...at });
    folk.push(p);
    return p;
  };
  const grown = (): Person => {
    const p = new Person(id++, 'Grown', Role.Resident, Calling.Settler, Race.Human, 900 + id * 37, { x: 3, y: 3 });
    folk.push(p);
    return p;
  };
  const odin = (): Person => {
    const p = grown();
    p.past = odinPast;
    return p;
  };
  const wake = (units: number, species = 0) =>
    events.push({ serial: serial++, kind: TreeWorkKind.Wake, person: -1, cell: 3 * 64 + 3, index: 0, worker: { x: 3, y: 3 }, at: 0, units, species });
  let hitSerial = 0n;
  const hit = (fields: Partial<Hit>): void => {
    hits.push({ serial: hitSerial++, from: { x: 1, y: 1 }, to: { x: 2, y: 2 }, damage: 5, onPerson: false, ranged: false, at: 0, person: 1, creature: 50, ...fields });
  };
  /** Frames of the tree-child sounds from `from` to `to` seconds; every cue sent, with the second it was sent. */
  const run = (from: number, to: number, each?: (t: number) => void) => {
    const sent: { t: number; sound: Sound }[] = [];
    for (let t = from; t <= to + 1e-9; t += 1 / 60) {
      each?.(t);
      sproutSounds(app, t);
      for (const sound of app.cues.splice(0)) sent.push({ t, sound });
    }
    return sent;
  };
  /** One frame of the fight's sounds. */
  const fight = (now: number, combat: CombatEvent[] = []) => {
    combatSounds(app, combat, now);
    return app.cues.splice(0);
  };
  sproutSounds(app, 0);
  combatSounds(app, [], 0);
  app.cues = [];
  return { app, town, folk, band, child, grown, odin, wake, hit, run, fight };
}
const said = (sent: { t: number; sound: Sound }[], line: VoiceLine) =>
  sent.filter(({ sound }) => sound.cue === Cue.SproutVoice && sound.line === line);
const seedOf = (kind: SproutKind, n = 0) => sproutSeed(voiceSeed(700 + 131 * n, 20 + n), kind);

describe('a tree child has a small voice of its own', () => {
  it('sits far above any resident, never shrill, the four kinds a little apart', () => {
    const pitch = (kind: SproutKind) => [0, 1, 2, 3, 4, 5].map((n) => sproutVoice(seedOf(kind, n)).pitch),
      mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length,
      worker = pitch(SproutKind.Worker),
      guard = pitch(SproutKind.Fighter),
      thrower = pitch(SproutKind.Thrower),
      breaker = pitch(SproutKind.Breaker);
    for (const value of [...worker, ...guard, ...thrower, ...breaker]) {
      // The highest resident rests at 217 Hz.
      expect(value).toBeGreaterThan(260);
      expect(value).toBeLessThan(620);
    }
    expect(mean(thrower)).toBeGreaterThan(mean(worker));
    expect(mean(worker)).toBeGreaterThan(mean(guard));
    expect(mean(guard)).toBeGreaterThan(mean(breaker));
    // A crowd is a chorus: no two of a kind on one pitch, and one unit the same every time.
    expect(new Set(worker.map((value) => Math.round(value))).size).toBe(worker.length);
    expect(sproutVoice(seedOf(SproutKind.Worker, 2))).toEqual(sproutVoice(seedOf(SproutKind.Worker, 2)));
    // Airy thrower, slow breaker, everyone quicker than a resident can be.
    expect(sproutVoice(seedOf(SproutKind.Thrower)).breath).toBeGreaterThan(sproutVoice(seedOf(SproutKind.Fighter)).breath + 0.15);
    expect(sproutVoice(seedOf(SproutKind.Breaker)).pace).toBeGreaterThan(sproutVoice(seedOf(SproutKind.Worker)).pace + 0.15);
    expect(sproutVoice(seedOf(SproutKind.Worker)).pace).toBeLessThan(toneVoice(4711).pace);
  });
  it('says short round lines: made rises, its end is one small falling peep of under half a second', () => {
    for (const line of [VoiceLine.SproutMade, VoiceLine.SproutAnswer, VoiceLine.SproutWork, VoiceLine.SproutAlarm, VoiceLine.SproutGone]) {
      const notes = tonePhrase(line, seedOf(SproutKind.Breaker), 0);
      expect(notes.length, VoiceLine[line]).toBeGreaterThanOrEqual(1);
      expect(notes.length, VoiceLine[line]).toBeLessThanOrEqual(2);
      expect(phraseDuration(notes), VoiceLine[line]).toBeLessThan(0.5);
      for (const note of notes) expect(note.press, VoiceLine[line]).toBeUndefined();
    }
    const made = tonePhrase(VoiceLine.SproutMade, seedOf(SproutKind.Worker), 0);
    expect(made.at(-1)!.to).toBeGreaterThan(made[0].from + 5);
    const [gone, ...rest] = tonePhrase(VoiceLine.SproutGone, seedOf(SproutKind.Worker), 0),
      [fall] = tonePhrase(VoiceLine.Fall, 4711, 0);
    expect(rest).toEqual([]);
    expect(gone.to).toBeLessThan(gone.from - 6);
    expect(gone.level).toBeLessThan(fall.level * 0.7);
  });
});

describe('a crowd of tree children is a handful of voices', () => {
  it('keeps four of their voices in the mixer and lets their end pass without holding the blows down', () => {
    const effects = new EffectManager(),
      voice = () => {
        const s = new Sound(Cue.SproutVoice, 0.4);
        s.line = VoiceLine.SproutGone;
        s.seed = seedOf(SproutKind.Worker);
        s.duration = 0.5;
        return s;
      };
    for (let i = 0; i < 4; ++i) expect(effects.request(voice())).not.toBe(0n);
    expect(effects.request(voice())).toBe(0n);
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
      for (let first = 0; first < out.length / 2; first += 512) board.render(out.subarray(first * 2, (first + 512) * 2), 512);
      let peak = 0;
      for (let i = 8820; i < 17640; ++i) peak = Math.max(peak, Math.abs(out[i * 2]));
      return peak;
    };
    expect(blowLevel(voice())).toBeCloseTo(blowLevel(), 3);
  });
  it('hears thirty ends in one second as a few peeps', () => {
    const { folk, child, run } = fakeApp();
    for (let i = 0; i < 40; ++i) child((i % 4) as SproutKind);
    run(1, 1.1);
    let n = 0;
    const sent = run(2, 4, () => {
      if (n++ < 60 && n % 2 === 0) folk.splice(0, 1);
    });
    const peeps = said(sent, VoiceLine.SproutGone);
    expect(peeps.length).toBeGreaterThan(0);
    expect(peeps.length).toBeLessThanOrEqual(sproutSoundRules.gonePerSecond + 1);
    for (let i = 1; i < peeps.length; ++i) expect(peeps[i].t - peeps[i - 1].t).toBeGreaterThanOrEqual(sproutSoundRules.goneGap - 1e-6);
    // Never the cry of a resident falling, and nothing that speaks as a resident.
    expect(sent.some(({ sound }) => sound.cue === Cue.Speech || sound.cue === Cue.Downed || sound.cue === Cue.Fall)).toBe(false);
  });
  it('lets no more than six of their voices begin in a second, whatever happens', () => {
    const { child, wake, run } = fakeApp();
    const sent = run(1, 2.5, (t) => {
      if (t < 1.5) {
        wake(5);
        for (let i = 0; i < 5; ++i) child(SproutKind.Worker);
      }
    });
    const voices = sent.filter(({ sound }) => sound.cue === Cue.SproutVoice);
    for (const { t } of voices)
      expect(voices.filter((other) => other.t >= t && other.t < t + 1).length).toBeLessThanOrEqual(sproutSoundRules.voicesPerSecond);
  });
});

describe('Give life', () => {
  it('rises when Odin begins, folds the tree down on the wake and pops once for each unit, staggered', () => {
    const { app, child, wake, run } = fakeApp();
    beginGiveLife(app, { x: 3, y: 3 });
    expect(app.cues.map((sound) => sound.cue)).toEqual([Cue.LifeRise]);
    app.cues = [];
    const sent = run(1, 3, (t) => {
      if (Math.abs(t - 1.5) < 1e-6 || (t > 1.5 && t < 1.5 + 1 / 60 - 1e-6)) {
        wake(5);
        for (let i = 0; i < 5; ++i) child(SproutKind.Fighter);
      }
    });
    const of = (cue: Cue) => sent.filter(({ sound }) => sound.cue === cue);
    expect(of(Cue.LifeFold)).toHaveLength(1);
    const pops = of(Cue.SproutPop);
    expect(pops).toHaveLength(5);
    expect(pops[0].t).toBeGreaterThan(of(Cue.LifeFold)[0].t);
    for (let i = 1; i < pops.length; ++i) expect(pops[i].t - pops[i - 1].t).toBeGreaterThan(0.08);
    // A few of the five say that they are made; the rest only pop.
    expect(said(sent, VoiceLine.SproutMade)).toHaveLength(sproutSoundRules.madeVoices);
    // The tree is not heard falling as a felled one is.
    queueWorkSounds(app as never);
    expect(app.cues.some((sound) => sound.cue === Cue.TreeFall)).toBe(false);
  });
  it('makes one pop and one voice for one unit', () => {
    const first = fakeApp();
    first.wake(1);
    first.child(SproutKind.Worker);
    const sent = first.run(1, 2);
    expect(sent.filter(({ sound }) => sound.cue === Cue.SproutPop)).toHaveLength(1);
    expect(said(sent, VoiceLine.SproutMade)).toHaveLength(1);
  });
});

describe('the band answers a rally', () => {
  it('as one short chorus of a few voices a moment after the call, once, however large the band', () => {
    const { app, band, child, odin, run } = fakeApp();
    odin();
    for (let i = 0; i < 40; ++i) band.members.push(child((i % 4) as SproutKind).id);
    run(1, 1.1);
    app.cues.push(new Sound(Cue.RallyCall));
    const sent = run(2, 5),
      chorus = said(sent, VoiceLine.SproutAnswer);
    expect(chorus).toHaveLength(sproutSoundRules.answerVoices);
    expect(chorus[0].t - 2).toBeGreaterThanOrEqual(sproutSoundRules.answerAfter - 1e-6);
    expect(chorus.at(-1)!.t - chorus[0].t).toBeLessThan(0.4);
    // Different units answer: a chorus, not one voice copied.
    expect(new Set(chorus.map(({ sound }) => sound.seed)).size).toBe(chorus.length);
  });
  it('is silent when no tree child is of the band', () => {
    const { app, child, odin, run } = fakeApp();
    odin();
    child(SproutKind.Worker);
    run(1, 1.1);
    app.cues.push(new Sound(Cue.RallyCall));
    expect(said(run(2, 4), VoiceLine.SproutAnswer)).toEqual([]);
  });
  it('raises an alarm as a few voices and not again for a while', () => {
    const { app, child, run } = fakeApp();
    for (let i = 0; i < 30; ++i) child((i % 4) as SproutKind);
    run(1, 1.1);
    sproutAlarm(app, 2);
    sproutAlarm(app, 3);
    expect(said(run(2, 6), VoiceLine.SproutAlarm)).toHaveLength(sproutSoundRules.alarmVoices);
  });
});

describe("a tree child's blows are the fight's own, made small", () => {
  it('strikes by what it holds: bare hands blunt, a spear a point, a bow an arrow', () => {
    const { child, hit, fight } = fakeApp();
    const heard = (item: string, now: number, more: Partial<Hit> = {}) => {
      const p = child(SproutKind.Worker);
      if (item) {
        expect(addInventory(p, item)).toBe(true);
        p.equipment.weapon = p.inventory.findIndex((stack) => stack?.item === item) + 1;
      }
      hit({ person: p.id, attacker: p.id, ...more });
      return fight(now).map((sound) => sound.cue);
    };
    expect(heard('', 1)).toEqual([Cue.BluntRime]);
    expect(heard('wooden-spear', 2)).toEqual([Cue.PointRime]);
    expect(heard('short-bow', 3, { ranged: true })).toEqual([Cue.ArrowRime]);
  });
  it('is quieter and higher than a grown fighter with the same blow, and a blow on one lands on wood', () => {
    const small = fakeApp(),
      child = small.child(SproutKind.Worker);
    small.hit({ person: child.id, attacker: child.id });
    const [little] = small.fight(1);
    const big = fakeApp(),
      grown = big.grown();
    big.hit({ person: grown.id, attacker: grown.id });
    const [full] = big.fight(1);
    expect(little.cue).toBe(full.cue);
    expect(little.gain).toBeLessThan(full.gain * 0.7);
    expect(little.pitch).toBeGreaterThan(full.pitch * 1.1);
    small.hit({ onPerson: true, person: child.id, creature: undefined });
    const [struck] = small.fight(2);
    expect(struck.cue).toBe(Cue.ClawWood);
    expect(struck.gain).toBeLessThan(full.gain * 0.7);
  });
  it('goes down without a crash, a cry or a knell', () => {
    const { child, fight } = fakeApp(),
      p = child(SproutKind.Fighter),
      event = (cue: CombatCue): CombatEvent => ({
        serial: 0n,
        cue,
        at: 0,
        position: { x: 3, y: 3 },
        person: p.id,
        creature: -1,
        amount: 0,
        radius: 0,
        duration: 0,
        text: '',
        skill: '',
      });
    expect(fight(1, [event(CombatCue.Downed), event(CombatCue.Death)])).toEqual([]);
  });
});
