import type { Rgb } from './building-catalog';
export enum Mood { Content, Cheerful, Tired, Exhausted, Hungry, Stressed, Hurt, Asleep, Fierce }
import { Person } from './person';
import { MouthStyle, type Appearance } from './person-appearance';
import {
  resolveCharacterAssets,
  useCharacterReference,
} from './character-reference';
import { callingOutfit, castMember, legacyHairAsset } from './character-cast';
import { f32 as f } from './numeric';
export const rgb = (r = 0, g = 0, b = 0): Rgb => ({ r, g, b });
export function scaleColor(c: Rgb, k: number): Rgb {
  k = f(k);
  return rgb(
    Math.trunc(Math.min(255, f(c.r * k))),
    Math.trunc(Math.min(255, f(c.g * k))),
    Math.trunc(Math.min(255, f(c.b * k))),
  );
}
export function mixColor(a: Rgb, b: Rgb, t: number): Rgb {
  t = f(t);
  return rgb(
    Math.trunc(f(a.r + f(f(b.r - a.r) * t))),
    Math.trunc(f(a.g + f(f(b.g - a.g) * t))),
    Math.trunc(f(a.b + f(f(b.b - a.b) * t))),
  );
}
/** Value-initialized native Appearance, including the header's member defaults. */
export function defaultAppearance(): Appearance {
  return {
    skin: rgb(),
    skinShade: rgb(),
    hair: rgb(),
    hairShade: rgb(),
    eyes: rgb(),
    cloth: rgb(),
    clothShade: rgb(),
    trim: rgb(),
    hairStyle: 0,
    headwear: 0,
    nose: 0,
    whiskers: 0,
    eyeStyle: 0,
    faceWidth: 0,
    jaw: 0,
    eyeSize: 0,
    eyeGap: 0,
    browWeight: 0,
    mouthWidth: 0,
    jawWidth: 1,
    chinLength: 1,
    bodyHeight: 1,
    bodyWidth: 1,
    freckles: false,
    scar: false,
    earring: false,
    old: false,
    eyepatch: false,
    warpaint: false,
    tippedHair: false,
    comely: false,
    pointedEars: false,
    slitPupils: false,
    seed: 0,
    faceShape: 0,
    mouthStyle: 0,
    fringeStyle: 0,
    hairFinish: 0,
    hairEnd: rgb(180, 150, 120),
    irisSize: 1,
    eyeTilt: 0,
    cheekFullness: f(0.5),
    lipFullness: 1,
    eyeWidth: 1,
    eyeHeight: 1,
    eyeLevel: 0,
    lidDrop: 0,
    noseScale: 1,
    earScale: 1,
    equipmentScale: 1,
    bodyType: 0,
    faceAsset: 0,
    hairAsset: 0,
    eyeReference: 0,
    outfitAsset: 0,
    earAsset: 0,
    scalpAsset: 0,
    scalpWidth: 1,
    scalpHeight: 1,
    foreheadShift: 0,
    templeWidth: 1,
    hairCap: 255,
    hairFringe: 255,
    hairBack: 255,
    hairTied: 255,
    hairLength: 1,
    sideLockGap: 0,
    earTilt: 0,
    earHeight: 0,
    faceBlend: 0,
    eyeOpenness: 1,
    eyeRoundness: 0,
    eyeStroke: 1,
    mouthCurve: 0,
    scalpTarget: 255,
    jawTarget: 255,
    scalpBlend: 0,
    jawBlend: 0,
    portraitEyeKind: 0,
    portraitEyeForm: 0,
    eyeOutline: false,
    upperLid: true,
    browVisible: false,
    browReference: 0,
    pupilHeight: f(1.35),
    pupilY: f(-0.22),
    browWidth: 1,
    browSpacing: 1,
    browHeight: 0,
    browTilt: 0,
    browCurve: 0,
  };
}
export function appearanceOf(person: Person): Appearance {
  if (person.customLook) {
    const look = structuredClone(person.customLook);
    resolveCharacterAssets(look);
    return look;
  }
  // Legacy heads only: the game draws residents from their likeness (see character-cast).
  const cast = castMember(person.look),
    a = defaultAppearance();
  a.seed = person.look;
  a.bodyType = cast.body;
  useCharacterReference(a, legacyHairAsset(cast.cut));
  a.outfitAsset = person.calling;
  a.skin = { ...cast.skin };
  a.skinShade = mixColor(a.skin, rgb(123, 81, 69), f(0.18));
  a.hair = { ...cast.hair };
  a.hairShade = scaleColor(a.hair, f(0.72));
  a.hairEnd = { ...a.hair };
  a.eyes = rgb(20, 23, 22);
  a.faceWidth = f(0.5);
  a.jaw = f(0.4);
  a.eyeSize = 1;
  a.eyeGap = f(8.4);
  a.browWeight = 1;
  a.mouthWidth = 6;
  a.mouthStyle = MouthStyle.Neutral;
  a.whiskers = cast.whiskers;
  a.freckles = cast.freckles;
  a.scar = cast.scar;
  a.warpaint = cast.paint;
  const outfit = callingOutfit(person.calling, person.look);
  a.cloth = { ...outfit.cloth };
  a.clothShade = scaleColor(a.cloth, f(0.68));
  a.trim = { ...outfit.trim };
  return a;
}
