// Native soundscape timing with recorded environmental reactions.
import { shakeBuzz } from './haptics';
import type { Point } from '../../../../packages/engine/src/geometry';
import type { GameAppState } from './game-app-state';
import { f32 as f, clamp, hash01 } from '../../../../packages/engine/src/numeric';
import { Weather } from '../../../../packages/engine/src/climate';
import { Thunderstorm } from '../../../../packages/engine/src/thunderstorm';
import { Town } from '../../../../packages/engine/src/town';
import { AnimalKind, type Monster } from '../../../../packages/engine/src/person';
import { sproutSounds } from './sprout-sound';
import { aesirSounds, thorThunder } from './god-sounds';
import { thunderFactor } from '../../../../packages/engine/src/thor-visit';
import {
  Cue,
  Sound,
  Moment,
  MusicDirector,
} from '../../../../packages/native-audio/src';
export interface GameSoundApp extends GameAppState {
  director: MusicDirector;
  storm: Thunderstorm;
  toScreen(at: Point): Point;
  spatial(cue: Cue, at: Point): Sound;
  gameSpeed(): number;
  cue(cue: Cue): void;
  playMoment(moment: Moment, seconds: number): void;
}
export function playMoment(this: GameSoundApp, moment: Moment, seconds: number): void {
  const track = this.director.moment(moment, seconds);
  if (!track) return;
  const tune = new Sound(Cue.Music);
  tune.track = track;
  this.cues.push(tune);
}
export function soundscape(this: GameSoundApp, seconds: number): void {
  sproutSounds(this, seconds);
  // The phone pulses with the view's shake (`haptics.ts`).
  shakeBuzz(this, (this.renderer as { trauma?: number }).trauma ?? 0);
  const sky = this.town.climate(),
    dark = sky.night > f(0.5),
    roll = (salt: number) => hash01(this.town.map().seed(), Math.trunc(seconds * 10), salt, 0x4a7e);
  if (this.soundscaping) {
    const shown =
        this.selected,
      placed = this.cues.some((sound) => sound.cue === Cue.Place);
    if (shown !== this.heardSelected && shown >= 0 && !placed) this.cues.push(new Sound(Cue.Open, 0.55));
    if (this.status !== this.heardStatus && this.status) this.cue(Cue.Refuse);
    if (dark !== this.wasDark) this.playMoment(dark ? Moment.Dusk : Moment.Dawn, seconds);
  }
  this.heardSelected =
    this.selected;
  this.heardStatus = this.status;
  this.wasDark = dark;
  const wet = sky.weather === Weather.Rain || sky.weather === Weather.Storm;
  if (seconds >= this.nextRaven) {
    const near = clamp(f(f(this.camera.zoom - f(0.3)) / f(0.9)), 0, 1),
      chance = roll(2);
    if (this.soundscaping && !dark && !wet && near > f(0.2))
      this.cues.push(
        new Sound(Cue.Raven, f(f(f(0.22) + f(f(0.2) * chance)) * near), f(f(chance * f(1.6)) - f(0.8))),
      );
    this.nextRaven = seconds + 40 + f(80 * chance);
  }
  const animalCall = (pig: boolean) => {
    let caller: Monster | null = null;
    let best = -1;
    for (const animal of this.town.wildlife())
      if (
        animal.health > 0 &&
        !this.town.animalAsleep(animal) &&
        (animal.animal === AnimalKind.Pig) === pig &&
        this.renderer.visible(animal.position)
      ) {
        const score = hash01(this.town.map().seed(), animal.id, Math.trunc(seconds / 10), 199);
        if (score > best) {
          best = score;
          caller = animal;
        }
      }
    if (this.soundscaping && this.gameSpeed() > 0 && caller) {
      const sound = this.spatial(Cue.Cow + caller.animal!, caller.position);
      sound.gain = f(sound.gain * f(0.4));
      if (sound.gain > f(0.03)) this.cues.push(sound);
    }
  };
  if (seconds >= this.nextAnimal) {
    animalCall(false);
    this.nextAnimal = seconds + 10 + f(12 * roll(11));
  }
  // Pigs make brief individual grunts, with quiet gaps instead of a long call sequence.
  if (seconds >= this.nextPig) {
    animalCall(true);
    this.nextPig = seconds + 4 + f(4 * roll(12));
  }
  let animalHeard = 0;
  for (const call of this.town.wildlifeCalls()) {
    if (call.serial < this.heardAnimal) continue;
    this.heardAnimal = BigInt.asUintN(64, call.serial + 1n);
    if (
      !this.soundscaping ||
      animalHeard >= 2 ||
      this.town.clock() - call.at > 0.3 ||
      !this.renderer.visible(call.position)
    )
      continue;
    const sound = this.spatial(Cue.Cow + call.kind, call.position);
    sound.gain = f(sound.gain * f(0.55));
    if (sound.gain > f(0.03)) {
      this.cues.push(sound);
      ++animalHeard;
    }
  }
  if (this.gameSpeed() > 0) {
    const day = BigInt(Math.trunc(this.town.clock() / Town.secondsPerDay)),
      activity = f(Thunderstorm.activity(this.town.map().seed(), day) * thunderFactor(this.town)),
      strike = this.storm.update(seconds, sky.weather, sky.intensity, activity);
    if (strike) {
      this.renderer.lightning(strike);
      const loudness = [f(0.9), f(0.75), f(0.55), f(0.4)],
        thunder = new Sound(
          Cue.ThunderCrack + strike.reach,
          loudness[strike.reach],
          f(clamp(f(f(strike.across * 2) - 1), -1, 1) * f(0.8)),
        );
      thunder.delay = strike.delay;
      this.cues.push(thunder);
    }
    this.cues.push(...thorThunder(this.town, (at) => this.renderer.visible(at), (cue, at) => this.spatial(cue, at)));
    this.cues.push(...aesirSounds(this.town, (at) => this.renderer.visible(at), (cue, at) => this.spatial(cue, at)));
  }
  this.soundscaping = true;
}
