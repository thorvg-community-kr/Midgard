import references from '../data/character-references.json';
import { FaceShape, PortraitEyeForm, PortraitEyeKind, type Appearance } from './person-appearance';
import { HairCut } from './likeness';
import { clamp, f32 as f } from './numeric';
export const faceBaseCount = 30,
  hairAssetCount = 150,
  savedHairAssetCount = hairAssetCount + HairCut.Mane + 1,
  baldHairAsset = 19,
  outfitAssetCount = 14;
const baseIndex = (i: number) => clamp(i, 0, faceBaseCount - 1);
/** Saved resident cuts follow the original studio's asset range in the same byte. */
export const residentHairCut = (asset: number): HairCut | null =>
  asset >= hairAssetCount && asset < savedHairAssetCount ? asset - hairAssetCount : null;
/** The closest studio asset for a renderer using the reference heads. */
export const legacyHairAsset = (cut: HairCut): number =>
  cut < HairCut.Topknot && cut !== HairCut.Shag
    ? cut
    : ({
        [HairCut.Shag]: 14,
        [HairCut.Topknot]: 19,
        [HairCut.WarBraid]: 19,
        [HairCut.CrownBraid]: 16,
        [HairCut.SideBraid]: 6,
        [HairCut.Mane]: 5,
      }[cut as number] ?? 0);
export function safeCharacterHairAsset(i: number): number {
  const cut = residentHairCut(i);
  if (cut !== null) i = legacyHairAsset(cut);
  return i < 0 || i >= hairAssetCount ? baldHairAsset : references.looks[i].fallback;
}
export const characterOutfitReady = (i: number): boolean => i >= 0 && i < outfitAssetCount && i !== 10;
export const safeCharacterOutfitAsset = (i: number): number => (characterOutfitReady(i) ? i : 0);
export function setCharacterHeadBase(a: Appearance, i: number): void {
  a.faceAsset = a.scalpAsset = baseIndex(i);
  a.scalpWidth = a.scalpHeight = a.templeWidth = 1;
  a.foreheadShift = 0;
  a.scalpTarget = a.jawTarget = 255;
  a.scalpBlend = a.jawBlend = 0;
}
export function resolveCharacterAssets(a: Appearance): void {
  if (residentHairCut(a.hairAsset) === null) a.hairAsset = safeCharacterHairAsset(a.hairAsset);
  a.outfitAsset = safeCharacterOutfitAsset(a.outfitAsset);
  a.hairCap = a.hairFringe = a.hairBack = a.hairTied = 255;
}
export function useCharacterReference(a: Appearance, i: number): void {
  i = safeCharacterHairAsset(i);
  const source = references.looks[i];
  setCharacterHeadBase(a, source.native_face);
  a.hairAsset = i;
  a.earAsset = source.native_face;
  a.eyeReference = a.browReference = source.eye;
  a.hairCap = a.hairFringe = a.hairBack = a.hairTied = 255;
  a.faceWidth = f(0.5);
  a.jaw = f(0.4);
  a.jawWidth = a.chinLength = 1;
  a.faceShape = FaceShape.Natural;
  a.faceBlend = 0;
  a.cheekFullness = f(0.5);
  a.hairLength = 1;
  a.sideLockGap = 0;
  a.earScale = 1;
  a.earHeight = a.earTilt = 0;
  a.eyeSize = a.eyeWidth = a.eyeHeight = a.eyeOpenness = a.eyeStroke = a.irisSize = 1;
  a.eyeGap = f(8.4);
  a.eyeLevel = a.eyeTilt = a.eyeRoundness = a.lidDrop = 0;
  a.pupilHeight = f(1.35);
  a.pupilY = f(-0.22);
  a.upperLid = true;
  a.portraitEyeKind = source.group === 4 ? PortraitEyeKind.Open : PortraitEyeKind.Dots;
  a.portraitEyeForm = source.group === 4 ? PortraitEyeForm.Reference : PortraitEyeForm.Round;
  a.eyeOutline = a.browVisible = source.group === 4;
  a.browWidth = a.browSpacing = a.browWeight = 1;
  a.browHeight = a.browTilt = a.browCurve = 0;
  a.mouthWidth = 6;
  a.mouthCurve = 0;
  a.lipFullness = a.noseScale = 1;
}
