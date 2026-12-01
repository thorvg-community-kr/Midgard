// What the horde sounds like in the game's own mixer: real fights of the engine heard through the page's sound code
// (`combatSounds`, `sproutSounds`, `ambience`) and rendered offline by the mixer that runs on the audio thread
// (`SoundBoard`), its clips decoded by ffmpeg from the shipped Ogg files.
//   node studies/horde-sound/run.mjs record <out dir> [scene ...]
// Writes <scene>.wav (the full mix), <scene>.horde.wav (only the horde's sounds), <scene>.allies.wav (everything else
// but the weather) and <scene>.json (cues asked for and
// voiced, by cue, and the most voices at once) for every scene.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Camera, add, distance, point, project, type Point } from '../../packages/engine/src/geometry';
import { setPhase } from '../../packages/engine/src/battle-state';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { odinOf } from '../../packages/engine/src/odin-identity';
import { isBoss, sendBoss } from '../../packages/engine/src/boss-raids';
import { planRaiderApproach } from '../../packages/engine/src/monster-navigation';
import type { CombatTown } from '../../packages/engine/src/town-monsters';
import type { Town } from '../../packages/engine/src/town';
import { SoundBoard } from '../../packages/native-audio/src/sound-board';
import { SoundLibrary } from '../../packages/native-audio/src/sound-library';
import { Cue, Sound } from '../../packages/native-audio/src/sound-types';
import { combatSounds, CombatSoundState } from '../../apps/web/src/native/game-combat-sound';
import { sproutSounds } from '../../apps/web/src/native/sprout-sound';
import { ambience, spatial } from '../../apps/web/src/native/game-ambience';
import { createCombatTown, presetSetup, type CombatSetup } from '../../apps/web/src/native/combat-simulator';
import type { CombatEvent } from '../../packages/engine/src/combat-events';

const root = process.env.HORDE_SOUND_ROOT ?? process.cwd(),
  out = process.argv[3] ?? 'artifacts/refactor/horde-sound/recordings',
  wanted = process.argv.slice(4),
  rate = 44100,
  fps = 60,
  frame = rate / fps;

/** Every effect clip of the manifest, decoded once as the browser host does (mono 16-bit at its own rate). */
function library(): SoundLibrary {
  const lib = new SoundLibrary();
  for (const entry of lib.entries) {
    if (entry.name.startsWith('music/')) continue;
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', join(root, 'public/assets/audio', entry.name + '.ogg'),
      '-f', 's16le', '-ac', '1', '-ar', String(entry.rate), '-'], { maxBuffer: 1 << 28 });
    const pcm = new Int16Array(entry.frames);
    pcm.set(new Int16Array(raw.buffer, raw.byteOffset, Math.min(entry.frames, raw.byteLength >> 1)));
    lib.setClip(entry.name, pcm, entry.rate);
  }
  return lib;
}

interface Scene {
  name: string;
  seconds: number;
  view: { width: number; height: number; zoom: number };
  make(): Town;
  /** Where the camera looks, each frame. */
  look(town: Town): Point;
  /** Things the scene does at a moment: a horn, a wave of crumbling. */
  step?(town: Town, t: number, cues: Sound[]): void;
}
const desktop = { width: 1440, height: 900, zoom: 3.2 },
  widest = { width: 1440, height: 900, zoom: 2.455 },
  phone = { width: 390, height: 844, zoom: 1.06 };
const none = { plain: 0, swarm: 0, brute: 0, spitter: 0 };
const field = (setup: Partial<CombatSetup>): CombatSetup => ({ ...presetSetup('crowd'), ...setup });
/** A day of the campaign: its family, and the day's battle on (the rounds keep the band home before it). */
const steps = (round: number) => (town: Town) => {
  setExperiments({ ...experimentDefaults(), steps: round > 0 });
  if (round <= 0) return;
  town.told.push(`round:${round}`);
  setPhase(town, 'round');
};
/** Moves every raider `by` tiles off and lets it walk in again. */
function sendOff(town: Town, by: Point): void {
  for (const m of town.beasts) {
    if (!m.raider) continue;
    m.position = town.grid.nearestWalkable(add(m.position, by));
    m.home = { ...m.position };
    m.path = [];
    planRaiderApproach(town, m);
  }
}
const middleOf = (town: Town): Point => {
  const odin = odinOf(town);
  return odin ? odin.position : point(28, 28);
};
let held: Point | null = null;
const fixed = (town: Town) => (held ??= { ...middleOf(town) });
/** Halfway between Odin's side and the raiders, as they stood when the scene began: where the lines meet. */
const front = (town: Town) => {
  if (held) return held;
  const foes = town.beasts.filter((m) => m.raider && m.health > 0);
  const x = foes.reduce((a, m) => a + m.position.x, 0) / Math.max(1, foes.length),
    y = foes.reduce((a, m) => a + m.position.y, 0) / Math.max(1, foes.length),
    o = middleOf(town);
  return (held = { x: (o.x + x) / 2, y: (o.y + y) / 2 });
};
function crumbleWave(town: Town, from: Point, since: number): void {
  const reach = Math.max(0, since - 0.6) * 14, odin = odinOf(town);
  for (const m of [...town.beasts])
    if (m.raider && m.health > 0 && distance(m.position, from) <= reach)
      (town as unknown as CombatTown).hurtCreature(m, m.health + 1, odin ?? null);
}
const arrivalSetup = field({ seed: 31, setting: 'lines', children: 40, posted: true,
  gear: { sword: 12, spear: 8, longbow: 10, 'iron-mace': 4, 'iron-shield': 16 }, foes: { ...none, plain: 12, swarm: 70, spitter: 6 } });
const familySetup = field({ seed: 33, setting: 'lines', children: 40, posted: true,
  gear: { sword: 12, spear: 8, longbow: 10, 'iron-mace': 4, 'iron-shield': 16 }, foes: { ...none, plain: 20, swarm: 50, brute: 6, spitter: 8 } });
function familyScene(name: string, round: number): Scene {
  return {
    name, seconds: 24, view: desktop,
    make: () => { setExperiments({ ...experimentDefaults(), steps: round > 0 }); const town = createCombatTown(familySetup); steps(round)(town); sendOff(town, point(6, -2)); return town; },
    look: front,
  };
}
function bossScene(name: string, round: number, slot: number): Scene {
  return {
    name, seconds: 34, view: desktop,
    make: () => {
      setExperiments({ ...experimentDefaults(), steps: round > 0 });
      const town = createCombatTown(field({ seed: 35, setting: 'lines', children: 30, posted: true,
        gear: { sword: 10, spear: 6, longbow: 8, 'iron-shield': 12 }, foes: { ...none, swarm: 24, plain: 6 } }));
      steps(round)(town);
      sendBoss(town as unknown as CombatTown, 0, slot);
      sendOff(town, point(16, -6));
      // The boss comes in from just out of view, behind its group.
      const odin = odinOf(town)!;
      for (const m of town.beasts)
        if (isBoss(m)) {
          m.position = town.grid.nearestWalkable(add(odin.position, point(15, -5)));
          m.home = { ...m.position };
          m.path = [];
          planRaiderApproach(town, m);
        }
      return town;
    },
    look: fixed,
    // Odin is kept standing: the scene is the boss's sound, not the end of a run.
    step: (town) => { const odin = odinOf(town); if (odin) odin.health = 1; },
  };
}
const scenes: Scene[] = [
  {
    name: 'arrive', seconds: 26, view: desktop,
    make: () => { setExperiments(experimentDefaults()); const town = createCombatTown(arrivalSetup); sendOff(town, point(18, -6)); return town; },
    look: fixed,
    // The day begins with the dawn horn, then the group walks in.
    step: (_town, t, cues) => { if (Math.abs(t - 1) < 0.5 / fps) cues.push(new Sound(Cue.DuskHorn, 0.9)); },
  },
  {
    name: 'fight', seconds: 24, view: widest,
    make: () => { setExperiments(experimentDefaults()); return createCombatTown(presetSetup('crowd')); },
    look: front,
  },
  {
    name: 'fight-phone', seconds: 24, view: phone,
    make: () => { setExperiments(experimentDefaults()); return createCombatTown(presetSetup('crowd')); },
    look: front,
  },
  familyScene('thought', 0),
  familyScene('frost', 8),
  familyScene('fire', 12),
  bossScene('boss', 0, 1),
  bossScene('surtr', 15, 5),
  {
    name: 'dusk', seconds: 22, view: widest,
    make: () => { setExperiments(experimentDefaults()); return createCombatTown(presetSetup('crowd')); },
    look: front,
    // The day's boss falls at 10 s: the horde left crumbles in a wave from where it fell.
    step: (town, t) => { if (t >= 10) crumbleWave(town, front(town), t - 10); },
  },
];

/** The horde's own sounds, for the stem that holds only them. */
const hordeCue = (cue: Cue): boolean => {
  const name = Cue[cue] ?? '';
  return /Bite|Wall|Death|Rattle|Spit|Boss|Slam|Swing|Howl|DenFall|Horde/.test(name);
};

function writeWav(path: string, pcm: Float32Array): void {
  const data = Buffer.alloc(pcm.length * 2);
  for (let i = 0; i < pcm.length; ++i) data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(pcm[i] * 32767))), i * 2);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8); head.write('fmt ', 12);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([head, data]));
}

function record(scene: Scene, lib: SoundLibrary): void {
  held = null;
  const town = scene.make(),
    full = new SoundBoard(lib),
    horde = new SoundBoard(lib),
    allies = new SoundBoard(lib),
    { width, height, zoom } = scene.view,
    camera = new Camera(0, 0, zoom),
    app = {
      town, cues: [] as Sound[], camera, viewWidth: width, viewHeight: height,
      renderer: { visible: () => true }, combatHud: { sound: new CombatSoundState() },
      toScreen: (at: Point) => camera.toScreen(project(at.x, at.y), width, height),
      spatial: (cue: Cue, at: Point) => spatial.call(app as never, cue, at),
    },
    frames = Math.round(scene.seconds * fps),
    mix = new Float32Array(frames * frame * 2),
    stem = new Float32Array(frames * frame * 2),
    ours = new Float32Array(frames * frame * 2),
    chunk = new Float32Array(frame * 2),
    asked = new Map<string, number>(),
    voiced = new Map<string, number>();
  let heard = 0n, most = 0;
  for (const e of town.combatEvents()) if (e.serial >= heard) heard = e.serial + 1n;
  for (let f = 0; f < frames; ++f) {
    const t = f / fps, look = scene.look(town), at = project(look.x, look.y);
    camera.x = at.x;
    camera.y = at.y;
    app.cues = [];
    scene.step?.(town, t, app.cues);
    town.advance(1 / fps);
    const events: CombatEvent[] = [];
    for (const e of town.combatEvents()) if (e.serial >= heard) { heard = e.serial + 1n; events.push(e); }
    sproutSounds(app as never, t);
    combatSounds(app as never, events, t);
    const mood = ambience.call(app as never);
    mood.music = 0;
    full.setAmbience(mood);
    const quiet = Object.assign(Object.create(Object.getPrototypeOf(mood)), mood, { rain: 0, wind: 0, night: 0, birds: 0, fire: 0, water: 0, woods: 0, chopping: 0, hammering: 0 });
    // The stems hold no weather; before the trim the horde's stem also held its bed (`Ambience.swarm`), the allies' none.
    horde.setAmbience(quiet);
    allies.setAmbience(Object.assign(Object.create(Object.getPrototypeOf(mood)), quiet, { swarm: 0 }));
    for (const sound of app.cues) {
      const name = Cue[sound.cue];
      asked.set(name, (asked.get(name) ?? 0) + 1);
      const before = full.effectStatistics().accepted;
      full.play(sound);
      if (full.effectStatistics().accepted > before) voiced.set(name, (voiced.get(name) ?? 0) + 1);
      if (hordeCue(sound.cue)) horde.play(sound);
      else allies.play(sound);
    }
    full.render(chunk, frame);
    mix.set(chunk, f * frame * 2);
    horde.render(chunk, frame);
    stem.set(chunk, f * frame * 2);
    allies.render(chunk, frame);
    ours.set(chunk, f * frame * 2);
    most = Math.max(most, full.effectStatistics().effects);
  }
  mkdirSync(out, { recursive: true });
  writeWav(join(out, `${scene.name}.wav`), mix);
  writeWav(join(out, `${scene.name}.horde.wav`), stem);
  writeWav(join(out, `${scene.name}.allies.wav`), ours);
  const raiders = town.beasts.filter((m) => m.raider && m.health > 0).length;
  writeFileSync(join(out, `${scene.name}.json`), JSON.stringify({ scene: scene.name, seconds: scene.seconds, view: scene.view,
    asked: Object.fromEntries(asked), voiced: Object.fromEntries(voiced), mostVoices: most, raidersLeft: raiders }, null, 1));
  console.log(scene.name, 'asked', Object.fromEntries(asked), 'voiced', Object.fromEntries(voiced), 'most', most);
}

const lib = library();
for (const scene of scenes) if (!wanted.length || wanted.includes(scene.name)) record(scene, lib);
