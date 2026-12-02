// Thunder for the bolts Thor calls down: as he comes, with each hammer strike, and as he goes; and the Æsir's skills.
import type { Point } from '../../../../packages/engine/src/geometry';
import { f32 as f } from '../../../../packages/engine/src/numeric';
import { Reach } from '../../../../packages/engine/src/thunderstorm';
import { BoltKind } from '../../../../packages/engine/src/thor-visit';
import type { Town } from '../../../../packages/engine/src/town';
import { Cue, type Sound } from '../../../../packages/native-audio/src';
import { aesirCasts, type AesirCast } from '../../../../packages/engine/src/aesir-heroes';
import type { CombatTown } from '../../../../packages/engine/src/town-monsters';

const heard = new WeakMap<Town, bigint>();
/** New bolts in view, as thunder: a hammer strike cracks close by, his coming and going right overhead. */
export function thorThunder(town: Town, visible: (at: Point) => boolean, spatial: (cue: Cue, at: Point) => Sound): Sound[] {
  let next = heard.get(town) ?? 0n;
  const out: Sound[] = [];
  for (const bolt of town.thor.bolts) {
    if (bolt.serial < next) continue;
    next = bolt.serial + 1n;
    if (town.clock() - bolt.at > 0.5 || !visible(bolt.position)) continue;
    const hammer = bolt.kind === BoltKind.Hammer,
      sound = spatial(Cue.ThunderCrack + (hammer ? Reach.Near : Reach.Overhead), bolt.position);
    // A bolt at the player's feet: as loud as the weather's nearest strikes, never quieter than half of one.
    sound.gain = f(Math.max(f(0.45), sound.gain) * (hammer ? f(0.85) : 1));
    out.push(sound);
  }
  heard.set(town, next);
  return out;
}

const castsHeard = new WeakMap<Town, number>();
/** The Æsir's skills in view (`aesir-heroes.ts`), by existing cues: Thor's throw and Týr's sweep are a swing, Loki's
 * fire a splash, Freyja's mending and a god joining the growth cue, a Valkyrie's spear landing a crush, a god falling a
 * slam; Thor's lightning is heard as his bolts are, above. */
export function aesirSounds(town: Town, visible: (at: Point) => boolean, spatial: (cue: Cue, at: Point) => Sound): Sound[] {
  const casts = aesirCasts(town as unknown as CombatTown), out: Sound[] = [];
  let seen = castsHeard.get(town) ?? -1;
  const cues: Partial<Record<AesirCast['kind'], Cue>> = { hammer: Cue.Swing, sweep: Cue.Swing, fire: Cue.Splash, mend: Cue.Growth, join: Cue.Growth, spear: Cue.Crush, fall: Cue.Slam };
  for (const cast of casts) {
    if (cast.serial <= seen) continue;
    seen = cast.serial;
    const cue = cues[cast.kind];
    if (cue === undefined || town.clock() - cast.at > 0.5 || !visible(cast.to)) continue;
    const sound = spatial(cue, cast.to);
    sound.gain = f(Math.max(f(0.35), sound.gain) * f(0.8));
    if (cast.kind === 'spear') sound.delay = cast.span;
    out.push(sound);
  }
  castsHeard.set(town, seen);
  return out;
}
