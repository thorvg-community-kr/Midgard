// Broad forms for the campaign's giants. Fire and frost share the same rig cuts.
import { mixTone, palette } from '../../content/src/midgard-palette';
import { capsule, moved, oval, pen, scaled, shapeOf, type Form } from './outline-form';
import type { Rgb } from './paint';
import { sproutSockets } from './sprout-modular-motion';
import type { RigSkin } from './rig-skin';

export interface GiantTones {
  skin: Rgb;
  shade: Rgb;
  hair: Rgb;
  mane: Rgb;
  cloth: Rgb;
  trim: Rgb;
}

export const frostGiant: GiantTones = {
  skin: palette.rimeCrest.lit, shade: palette.rimeCrest.shade,
  hair: palette.rime.lit, mane: palette.rime.shade,
  cloth: palette.woad.shade, trim: palette.rimeCrest.shade,
};
export const fireGiant: GiantTones = {
  skin: mixTone(palette.skinDeep.lit, palette.fire.lit, .44), shade: palette.skinDeep.shade,
  hair: palette.hairBrown.shade, mane: palette.ash.shade,
  cloth: palette.ash.shade, trim: palette.madder.lit,
};
export const rimeGiant: GiantTones = {
  skin: palette.rimeCrest.shade, shade: palette.void.lit,
  hair: palette.rime.lit, mane: palette.sky.shade,
  cloth: palette.void.shade, trim: palette.rime.shade,
};

export const paintedForm = (color: Rgb, form: Form) => shapeOf(form).fill(...color);

/** The head attaches at the tree child's neck. The shared silhouette reaches 54 paper units above it. */
const neckX = 4, neckY = -112;
export const giantPaperTop = 166;

const mane = [pen(44, -137)
  .cubic(43, -154, 26, -166, 8, -166)
  .cubic(-13, -166, -30, -161, -35, -148)
  .cubic(-39, -137, -37, -130, -48, -123)
  .cubic(-43, -120, -37, -120, -31, -124)
  .cubic(-34, -114, -29, -108, -29, -103)
  .cubic(-10, -104, 0, -110, 6, -122)
  .cubic(17, -121, 29, -123, 44, -137).close()];
const face = [pen(13, -154)
  .cubic(31, -154, 44, -146, 46, -134)
  .cubic(47, -124, 42, -114, 34, -109)
  .cubic(23, -103, 3, -104, -4, -114)
  .cubic(-16, -111, -25, -118, -21, -127)
  .cubic(-19, -132, -14, -134, -8, -130)
  .cubic(-5, -143, 4, -152, 13, -154).close()];
const forelock = pen(-27, -147)
  .cubic(-16, -163, 8, -168, 26, -161)
  .cubic(34, -158, 42, -153, 43, -146)
  .cubic(27, -148, 21, -141, 10, -135)
  .cubic(5, -132, 1, -132, -6, -132)
  .cubic(-6, -137, -14, -141, -21, -132)
  .cubic(-26, -134, -28, -141, -27, -147).close();
const beard = pen(-7, -120)
  .cubic(1, -118, 6, -123, 16, -122)
  .cubic(25, -121, 28, -116, 37, -118)
  .cubic(42, -119, 45, -124, 46, -126)
  .cubic(49, -114, 44, -105, 34, -101)
  .cubic(27, -98, 25, -87, 16, -87)
  .cubic(11, -87, 10, -93, 8, -96)
  .cubic(3, -90, -2, -92, -4, -100)
  .cubic(-5, -105, -13, -109, -11, -117)
  .cubic(-10, -120, -9, -120, -7, -120).close();
const eyes = [oval(20, -131, 3.8, 4.6), oval(38, -132, 2.9, 4)];
const brows = [
  pen(8, -137).cubic(14, -142, 22, -141, 28, -137).cubic(22, -135, 14, -136, 8, -137).close(),
  pen(32, -138).cubic(36, -141, 42, -142, 45, -138).cubic(42, -136, 36, -137, 32, -138).close(),
];
const atHead = (form: Form, x: number, y: number, sx: number, sy: number) =>
  moved(scaled(form, sx, sy), x - neckX * sx, y - neckY * sy);

export function giantHeadPaints(tones: GiantTones, x = neckX, y = neckY, sx = 1, sy = sx) {
  return [
    paintedForm(tones.mane, atHead(mane, x, y, sx, sy)),
    paintedForm(tones.skin, atHead(face, x, y, sx, sy)),
    paintedForm(tones.hair, atHead([forelock, beard, ...brows], x, y, sx, sy)),
    paintedForm(palette.void.shade, atHead(eyes, x, y, sx, sy)),
  ];
}

const skull = [pen(39, -132)
  .cubic(38, -153, 27, -166, 5, -167)
  .cubic(-17, -168, -31, -154, -31, -135)
  .cubic(-31, -120, -22, -117, -13, -114)
  .cubic(-11, -104, 0, -101, 14, -102)
  .cubic(27, -103, 34, -108, 33, -118)
  .cubic(38, -121, 40, -126, 39, -132).close()];
const skullFace = [pen(-26, -140)
  .cubic(-24, -157, -9, -167, 5, -167)
  .cubic(27, -166, 38, -153, 39, -132)
  .cubic(40, -126, 38, -121, 33, -118)
  .cubic(29, -122, 23, -120, 19, -114)
  .cubic(12, -116, 2, -116, -4, -113)
  .cubic(-8, -121, -26, -118, -26, -140).close()];
const skullEyes = [oval(12, -138, 8, 9), oval(32, -138, 4.5, 7)];
export const skullPaperTop = 167;

export function skullPaints(x = neckX, y = neckY, sx = 1, sy = sx) {
  return [
    paintedForm(palette.bone.shade, atHead(skull, x, y, sx, sy)),
    paintedForm(palette.bone.lit, atHead(skullFace, x, y, sx, sy)),
    paintedForm(palette.void.shade, atHead(skullEyes, x, y, sx, sy)),
  ];
}

const torso = [pen(-49, -92)
  .cubic(-47, -107, -28, -116, -10, -114)
  .cubic(-1, -112, 7, -110, 15, -114)
  .cubic(34, -115, 47, -107, 49, -95)
  .cubic(50, -83, 36, -74, 29, -66)
  .cubic(17, -61, -20, -61, -31, -66)
  .cubic(-39, -74, -51, -82, -49, -92).close()];
const chest = [pen(-31, -102)
  .cubic(-20, -114, -5, -107, 7, -106)
  .cubic(27, -113, 42, -107, 46, -95)
  .cubic(47, -83, 34, -77, 21, -76)
  .cubic(9, -75, -2, -80, -9, -80)
  .cubic(-26, -78, -42, -86, -31, -102).close()];
const kilt = [pen(-33, -69)
  .cubic(-16, -64, 13, -64, 33, -69)
  .cubic(34, -54, 36, -43, 41, -36)
  .cubic(22, -29, -20, -29, -39, -36)
  .cubic(-35, -45, -35, -57, -33, -69).close()];
const belt = [pen(-34, -74)
  .cubic(-11, -67, 15, -67, 33, -74)
  .line(35, -65)
  .cubic(13, -59, -15, -59, -35, -65)
  .close()];
const nearLeg = [pen(-29, -69)
  .cubic(-23, -74, -9, -74, -5, -66)
  .cubic(-5, -55, -9, -39, -10, -25)
  .cubic(-11, -16, -11, -13, -2, -8)
  .cubic(2, -6, 2, -1, -5, 0)
  .cubic(-14, 1, -26, 0, -31, -2)
  .cubic(-33, -8, -29, -18, -30, -28)
  .cubic(-31, -43, -35, -60, -29, -69).close()];
const nearArm = [capsule(-29, -100, -29, -65, 13, 9)];
const nearCuff = [pen(-39, -72)
  .cubic(-34, -71, -25, -70, -19, -73).line(-19, -64)
  .cubic(-24, -62, -34, -62, -39, -65).close()];
const farArm = moved(nearArm, 55, 1), farLeg = moved(nearLeg, 31, 0);
const nearHand = [oval(...sproutSockets.near, 8.5, 8)], farHand = [oval(...sproutSockets.far, 8.5, 8)];

export function giantUnderdress(skin: RigSkin, tones: GiantTones, farLimb: boolean): void {
  skin.piece('far-leg', paintedForm(mixTone(tones.cloth, palette.void.shade, .45), farLeg));
  if (farLimb) skin.piece('far-sleeve', paintedForm(tones.shade, farArm));
  skin.piece('near-leg', paintedForm(tones.cloth, nearLeg));
  skin.piece('torso', paintedForm(tones.shade, torso), paintedForm(tones.skin, chest), paintedForm(tones.cloth, kilt), paintedForm(tones.trim, belt));
  skin.piece('head', ...giantHeadPaints(tones));
}

export function giantOverdress(skin: RigSkin, tones: GiantTones, farLimb: boolean): void {
  skin.piece('near-sleeve', paintedForm(tones.skin, nearArm), paintedForm(tones.trim, nearCuff));
  skin.piece('near-hand', paintedForm(tones.skin, nearHand));
  if (farLimb) skin.piece('far-hand', paintedForm(tones.shade, farHand));
}

// The club's grip sits at the origin of the tool bone, in the fist in every pose.
const clubHaft = [capsule(-21, 0, 49, 0, 5, 5)];
const clubHead = [pen(29, -8)
  .cubic(38, -9, 44, -17, 55, -17)
  .cubic(66, -17, 72, -10, 72, 0)
  .cubic(72, 9, 64, 15, 53, 15)
  .cubic(42, 15, 39, 9, 29, 8)
  .cubic(26, 3, 26, -3, 29, -8).close()];

export const giantClub = (frost: boolean) => [
  paintedForm(palette.wood.shade, clubHaft),
  paintedForm(frost ? palette.rime.shade : palette.ash.lit, clubHead),
];
