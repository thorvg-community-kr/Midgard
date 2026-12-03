import type { AesirId } from '../../engine/src/aesir';
import { lit, shade, type MaterialName } from '../../content/src/midgard-palette';
import { SceneNode, ShapeNode } from './paint';
import { capsules, discs, fills, type RigSkin } from './rig-skin';

// Rest-pose paths in the hero rig's world units, facing screen right. The collar covers the shoulder joints,
// and the hem and its border share the pivot under the belt. Weapons are drawn around the centre of the grip.
const ink = (material: MaterialName, shadow = false) => new ShapeNode().fill(...(shadow ? shade(material) : lit(material)));
const eye = (x: number, y: number, height: number) => ink('ink').appendRect(x, y, 0.94, height, 0.47, 0.47);

export const aesirAttire = {
  thor: { sleeve: 'bone', cuff: 'leather', legs: 'folkSlate', skin: 'skinFair', sleeveWidth: 1.94, legWidth: 1.66 },
  loki: { sleeve: 'linen', cuff: 'ochre', legs: 'hairDark', skin: 'skinFair', sleeveWidth: 1.47, legWidth: 1.33 },
  freyja: { sleeve: 'limewash', cuff: 'heather', legs: 'leather', skin: 'skinFair', sleeveWidth: 1.62, legWidth: 1.23 },
  tyr: { sleeve: 'folkSlate', cuff: 'iron', legs: 'woad', skin: 'skin', sleeveWidth: 1.76, legWidth: 1.55 },
} as const satisfies Record<AesirId, {
  sleeve: MaterialName; cuff: MaterialName; legs: MaterialName; skin: MaterialName;
  sleeveWidth: number; legWidth: number;
}>;

export function aesirCape(skin: RigSkin, id: AesirId): void {
  switch (id) {
    case 'thor':
      skin.piece('cape', ink('bannerRed', true).moveTo(-5, -17.8)
        .cubicTo(-1.4, -20.3, 2.8, -17.3, 2.1, -13.8)
        .cubicTo(1, -9.9, -3.4, -6.4, -9.6, -6.7)
        .cubicTo(-7.5, -10.2, -7.1, -15.4, -5, -17.8).close());
      break;
    case 'loki':
      skin.piece('cape', ink('bannerGreen', true).moveTo(-3.6, -18.9)
        .cubicTo(0.9, -19.5, 1.6, -15.1, 0.5, -11.4)
        .cubicTo(-0.9, -6.6, -5.3, -3.9, -9.6, -3)
        .cubicTo(-7.4, -6.8, -6.4, -16.8, -3.6, -18.9).close());
      break;
    case 'freyja':
      skin.piece('cape', ink('heather', true).moveTo(-4.2, -18)
        .cubicTo(-1.8, -18.7, 0.2, -17.5, -0.6, -15.5)
        .cubicTo(-1.9, -12.6, -4.8, -11.4, -7.7, -11.7)
        .cubicTo(-6.4, -13.6, -5.8, -17.2, -4.2, -18).close());
      break;
    case 'tyr':
      skin.piece('cape', ink('madder', true).moveTo(-4.4, -18)
        .cubicTo(-1.5, -19.2, 1.1, -16.9, 0.7, -13.6)
        .cubicTo(0.3, -9.6, -2.2, -7.3, -6.7, -6.8)
        .cubicTo(-5.9, -10.4, -6.8, -15.9, -4.4, -18).close());
      break;
  }
}

export function aesirClothes(skin: RigSkin, id: AesirId): void {
  const belt = ink('leather', true).moveTo(-3.9, -10.9)
    .cubicTo(-1.6, -10.3, 1.5, -10.3, 4.1, -11.1).lineTo(4.4, -9.5)
    .cubicTo(1.8, -8.7, -1.8, -8.7, -4.2, -9.4).close();
  if (id === 'freyja') {
    // A flared gown with enough overlap under the belt to sway over the walking legs.
    skin.piece('hem', ink('heather', true).moveTo(-3.6, -11.4).lineTo(3.8, -11.5)
      .cubicTo(3.3, -8.2, 6.3, -4.6, 6.7, -2.1)
      .cubicTo(4.8, -0.3, -4.2, -0.15, -6.3, -1.9)
      .cubicTo(-5.8, -4.8, -4, -7.4, -3.6, -11.4).close(),
    ink('limewash').moveTo(-3.6, -11.4).lineTo(3.8, -11.5)
      .cubicTo(3.5, -8.4, 5.7, -5.5, 6.2, -3.3)
      .cubicTo(3.2, -1.9, -3.6, -1.7, -5.9, -3.1)
      .cubicTo(-5.2, -5.9, -3.9, -7.6, -3.6, -11.4).close());
    skin.piece('spine', ink('limewash').moveTo(-2.6, -18.4)
      .cubicTo(-0.6, -19.3, 2.8, -19.3, 3.6, -17.8)
      .cubicTo(4.4, -15.9, 3.2, -12.8, 3.9, -10.1).lineTo(-3.8, -10)
      .cubicTo(-3.1, -12.5, -4.5, -16.8, -2.6, -18.4).close());
  } else {
    const cloth = id === 'tyr' ? 'woad' : id === 'thor' ? 'bone' : 'linen';
    const side = id === 'thor' ? 5.5 : id === 'tyr' ? 4.8 : 4.3;
    const bottom = id === 'tyr' ? -4.6 : -3.8;
    // The skirt of the tunic splits below its belt. It ends above the longer gown.
    skin.piece('hem', ink(cloth).moveTo(-3.6, -11.1).lineTo(3.8, -11.2)
      .cubicTo(3.7, -8.9, side, -6.1, side, bottom - 0.6)
      .cubicTo(side - 1.1, bottom, 1.9, bottom + 0.2, 0.9, bottom).lineTo(0.2, -6.9)
      .lineTo(-0.9, bottom - 0.1)
      .cubicTo(-2.2, bottom + 0.1, -side + 0.7, bottom - 0.2, -side, bottom - 0.8)
      .cubicTo(-side, -6.4, -3.9, -9.1, -3.6, -11.1).close(),
    ink(cloth, true).moveTo(-3.6, -11.1).lineTo(-1.2, -10.4)
      .cubicTo(-1.4, -8.1, -1.6, -5.7, -2.3, bottom)
      .cubicTo(-3.3, bottom - 0.1, -side + 0.8, bottom - 0.3, -side, bottom - 0.8)
      .cubicTo(-side, -6.4, -3.9, -9.1, -3.6, -11.1).close());
    skin.piece('spine', ink(cloth).moveTo(-4.2, -18.1)
      .cubicTo(-2.5, -19.5, 2.6, -19.2, 4.5, -17.8)
      .cubicTo(5.3, -16.2, 3.7, -12.2, 4.1, -10).lineTo(-4, -10)
      .cubicTo(-3.9, -12.5, -5.4, -16.5, -4.2, -18.1).close());
    if (id === 'tyr') skin.piece('spine', ink('iron', true).moveTo(-2.8, -17.5)
      .cubicTo(-0.6, -17.2, 1.8, -17.2, 3.8, -17.5).lineTo(3.7, -12.5)
      .cubicTo(1.7, -11.4, -0.7, -11.4, -2.3, -12.4).close());
  }
  skin.piece('hips', belt, ink('bronze').appendRect(2, -10.8, 1.45, 1.4, 0.28, 0.28));
}

export function aesirMantle(skin: RigSkin, id: AesirId): void {
  // The collar overlaps the neck as on the tree children. The neck turns with the head under the cloth.
  skin.piece('head', ink(aesirAttire[id].skin, true).moveTo(-1.95, -22.4)
    .cubicTo(-0.75, -21.95, 0.8, -21.85, 2.04, -22.17)
    .cubicTo(1.82, -20.16, 1.85, -18.52, 2.62, -17.38)
    .cubicTo(1.3, -16.58, -0.87, -16.52, -2.38, -17.36)
    .cubicTo(-1.64, -18.45, -1.58, -20.72, -1.95, -22.4).close());
  switch (id) {
    case 'thor':
      skin.piece('chest', ink('bannerRed').moveTo(-5.6, -17.4)
        .cubicTo(-4.5, -19.1, -2.6, -19.6, -1.5, -19)
        .cubicTo(0.4, -17.7, 2.2, -18.1, 3.7, -18.7)
        .cubicTo(5.7, -18.4, 6.1, -16, 5.5, -14.5)
        .cubicTo(1.1, -14.6, -2.4, -14, -5.9, -15.5).close(),
      discs(lit('gilt'), [3.6, -16.2, 0.85]));
      break;
    case 'loki':
      skin.piece('chest', ink('bannerGreen').moveTo(-5.5, -16.4)
        .cubicTo(-4.9, -18.1, -3, -19.6, -1.7, -19.3)
        .cubicTo(-0.1, -18.3, 2.8, -18.5, 4, -18.1)
        .cubicTo(5, -16.9, 4, -16, 2.9, -15.5)
        .cubicTo(0.2, -14.9, -0.9, -12.1, -4.7, -12).close(),
      fills(lit('bronze'), [[2.2, -17.4], [3.1, -16.5], [2.1, -15.6], [1.3, -16.4]]));
      break;
    case 'freyja':
      skin.piece('chest', ink('heather').moveTo(-5.4, -15.6)
        .cubicTo(-5, -17.5, -3.8, -19, -2.5, -19.2)
        .cubicTo(-0.9, -17.5, 1.6, -17.5, 3.1, -19.1)
        .cubicTo(4.4, -18.5, 5.2, -16.9, 5.5, -15.4)
        .cubicTo(1.9, -13.4, -1.6, -13.7, -5.4, -15.6).close(),
      capsules(0.58, lit('gilt'), [-1.5, -17.8, 0.65, -16.3], [0.65, -16.3, 2.8, -17.8]),
      discs(lit('gilt'), [0.65, -16.15, 0.88, 0.95]));
      break;
    case 'tyr':
      skin.piece('chest', ink('madder').moveTo(-5.4, -16.7)
        .cubicTo(-4.9, -18.7, -3.3, -19.2, -1.7, -19.1)
        .cubicTo(0.5, -17.7, 2.7, -18.2, 3.8, -18.5)
        .cubicTo(5.5, -18.2, 6.1, -16.7, 5.7, -15.5)
        .cubicTo(3, -15.3, 1.2, -16.2, -0.4, -16.2)
        .cubicTo(-2.2, -15.9, -4.4, -14.7, -5.4, -16.7).close(),
      discs(lit('bronze'), [3.8, -16.6, 0.77]));
      break;
  }
}

export function aesirHead(skin: RigSkin, id: AesirId): void {
  const faceTone = aesirAttire[id].skin;
  // Use the tree children's forehead, cheek and jaw landmarks in a shorter profile under the hair.
  const face = ink(faceTone).moveTo(-3.06, -25.23)
    .cubicTo(-2.2, -27.56, 0.19, -28, 2.38, -27.24)
    .cubicTo(4.19, -26.7, 4.92, -25.42, 4.88, -24)
    .cubicTo(4.82, -23.38, 4.86, -22.91, 5.05, -22.49)
    .cubicTo(5.13, -21.16, 4.13, -20.14, 2.92, -19.66)
    .cubicTo(1.46, -19.11, -0.66, -19.55, -1.91, -20.61)
    .cubicTo(-3.05, -21.62, -3.86, -23.55, -3.06, -25.23).close();
  const ear = () => discs(lit(faceTone), [-1.92, -22.93, 0.89, 1.04]);
  switch (id) {
    case 'thor':
      skin.piece('head', face,
        ink('hairRed').moveTo(-4.93, -21)
          .cubicTo(-4.23, -21.65, -4.51, -22.51, -4.97, -23.26)
          .cubicTo(-6.07, -25.5, -4.41, -28.15, -2.19, -29.24)
          .cubicTo(-0.22, -30.05, 2.23, -29.99, 3.81, -28.64)
          .cubicTo(4.32, -28.21, 4.8, -28.39, 5.17, -28.86)
          .cubicTo(5.52, -27.6, 4.91, -26.51, 4.24, -26.29)
          .cubicTo(3.14, -26.25, 2.17, -26.6, 1.64, -27.04)
          .cubicTo(1.03, -25.9, -0.67, -24.59, -1.82, -24.19)
          .cubicTo(-2.13, -22.07, -3.15, -20.6, -4.93, -21).close(),
        ear(),
        ink('hairRed').moveTo(-1.62, -22.33)
          .cubicTo(-0.79, -21.55, 0.25, -21.21, 1.54, -21.19)
          .cubicTo(2.86, -21.16, 4.02, -21.49, 4.99, -22.21)
          .cubicTo(5.77, -20.62, 4.94, -18.64, 3.43, -18.07)
          .cubicTo(1.85, -17.43, -0.14, -17.66, -1.27, -18.68)
          .cubicTo(-2.3, -19.62, -2.48, -21.24, -1.62, -22.33).close(),
        ink('hairRed', true).moveTo(-1.62, -22.33)
          .cubicTo(-1.28, -20.53, -0.12, -18.76, 1.57, -17.79)
          .cubicTo(-0.47, -17.72, -2.91, -19.42, -1.62, -22.33).close(),
        eye(3.56, -24.88, 1.99));
      break;
    case 'loki':
      skin.piece('head', face,
        ink('hairDark').moveTo(-5.6, -24.64)
          .cubicTo(-5.78, -27.17, -3.49, -29.21, -0.64, -29.49)
          .cubicTo(1.64, -29.77, 3.9, -29.67, 5.04, -29.15)
          .cubicTo(4.94, -27.81, 4.12, -26.88, 2.74, -26.57)
          .cubicTo(2.08, -26.71, 1.34, -26.8, 0.87, -26.46)
          .cubicTo(0.09, -25.03, -1.23, -24.47, -1.66, -23.47)
          .cubicTo(-1.99, -21.72, -3.13, -20.98, -4.48, -21.11)
          .cubicTo(-5.29, -21.65, -5.48, -23.17, -5.6, -24.64).close(),
        ear(), eye(3.6, -24.49, 1.91));
      break;
    case 'freyja':
      skin.piece('head', ink('hairFair', true).moveTo(-4.4, -28.2)
        .cubicTo(-6.8, -26.6, -5.2, -23.4, -6, -21.8)
        .cubicTo(-6.7, -19.2, -8.5, -17.1, -6.9, -14.5)
        .cubicTo(-4.5, -14.1, -3.8, -17.5, -3.9, -20.1)
        .cubicTo(-3.6, -23.2, -1.6, -26.4, -4.4, -28.2).close(),
      ink('hairFair').moveTo(-5.55, -23.3)
        .cubicTo(-2.3, -21.6, -5.75, -19.3, -5.05, -18.2)
        .cubicTo(-4.15, -17.05, -5.05, -15.35, -6.9, -14.5)
        .cubicTo(-8, -15.95, -6.32, -17.45, -6.64, -18.95)
        .cubicTo(-6.93, -20.44, -5.83, -21.39, -5.55, -23.3).close(),
      face,
      ink('hairFair').moveTo(-4.43, -22.67)
        .cubicTo(-6.03, -24.56, -5.69, -26.71, -4.11, -27.93)
        .cubicTo(-2.05, -29.66, 1.88, -29.86, 4.02, -27.85)
        .cubicTo(4.66, -27.44, 5.04, -26.54, 4.87, -25.78)
        .cubicTo(4.16, -26.52, 2.91, -26.79, 2.16, -27.41)
        .cubicTo(1.43, -25.66, -0.61, -24.5, -1.94, -23.47)
        .cubicTo(-2.93, -23.11, -3.53, -22.36, -4.43, -22.67).close(),
      ear(), eye(3.57, -24.54, 1.94));
      break;
    case 'tyr':
      skin.piece('head', face,
        ink('hairBrown').moveTo(-2.57, -23.7)
          .cubicTo(-1.29, -24.04, -0.86, -22.04, 1.08, -21.38)
          .cubicTo(2.42, -21.01, 3.88, -21.26, 4.99, -22.14)
          .cubicTo(5.82, -20.16, 4.49, -18.81, 2.35, -18.45)
          .cubicTo(-0.26, -18.18, -2.57, -20.24, -2.57, -23.7).close(),
        ink('iron', true).moveTo(-5.41, -25.29)
          .cubicTo(-5.41, -27.63, -3.24, -29.69, -0.35, -30.5)
          .cubicTo(1.81, -30.44, 4.65, -28.32, 5.44, -25.81)
          .cubicTo(3.01, -25.41, 0.97, -25.55, -0.88, -25.14)
          .cubicTo(-1.78, -24.9, -1.89, -23.6, -2.22, -22.73)
          .lineTo(-4.59, -23.2).close(),
        ink('iron').moveTo(-3.03, -26.12)
          .cubicTo(-2.7, -28.08, -1.56, -29.46, -0.35, -30.5)
          .cubicTo(1.8, -30.25, 3.89, -28.36, 4.34, -26.45).close(),
        ink('bronze').moveTo(-5.33, -26.09).cubicTo(-2.04, -26.42, 2.07, -27.04, 5.18, -26.59)
          .lineTo(5.44, -25.81).cubicTo(2.11, -26.03, -2.14, -25.57, -5.41, -25.29).close(),
        eye(3.54, -24.91, 1.91));
      break;
  }
}

export function aesirWeapon(id: AesirId): SceneNode {
  const node = new SceneNode();
  switch (id) {
    case 'thor':
      // Mjölnir's head sits above the grip. Flight and the card use this same drawing.
      return node.add(capsules(1.17, shade('leather'), [0, -3.55, 0, 1.75]))
        .add(fills(shade('iron'), [[-4.05, -3.2], [-3.55, -2.35], [3.9, -2.65], [4.05, -5.55], [3.45, -6.35], [-3.9, -6.05]]))
        .add(fills(lit('iron'), [[-3.5, -5.35], [3.45, -5.72], [3.35, -2.74], [-3.55, -2.38]]))
        .add(capsules(0.56, lit('bronze'), [-0.66, -5.27, -0.66, -3], [0.96, -5.3, 0.96, -3]));
    case 'loki':
      return node.add(capsules(0.9, shade('leather'), [0, -1.65, 0, 1.72]))
        .add(capsules(0.6, lit('bronze'), [-1.2, 1.46, 1.15, 1.46]))
        .add(ink('iron').moveTo(-0.98, 1.67).lineTo(1.12, 1.67)
          .cubicTo(1.35, 4.48, 0.74, 6.87, -1.15, 7.75)
          .cubicTo(-0.68, 5.34, -0.72, 3.86, -0.98, 1.67).close());
    case 'freyja':
      return node.add(capsules(0.98, shade('wood'), [0, -12.8, 0, 6.8]))
        .add(ink('bronze').moveTo(-0.55, -11.05)
          .cubicTo(-1.1, -12.03, -2.11, -12.82, -1.97, -14.36)
          .cubicTo(-1.83, -16, -0.48, -16.89, 0.75, -17.68)
          .cubicTo(0.72, -16.27, 2.22, -15.38, 2.05, -13.92)
          .cubicTo(1.92, -12.79, 0.84, -12.29, 0.52, -11.05).close())
        .add(ink('rime').moveTo(0.3, -16.02)
          .cubicTo(1.81, -14.95, 1.67, -13.58, 0.19, -13.01)
          .cubicTo(-1.35, -13.56, -1.14, -14.87, 0.3, -16.02).close());
    case 'tyr':
      return node.add(ink('leather', true).appendRect(-0.58, -1.83, 1.16, 3.83, 0.25, 0.25))
        .add(fills(lit('iron'), [[-1.34, -1.85], [-0.98, -10.47], [0, -12.2], [0.98, -10.47], [1.34, -1.85]]))
        .add(fills(shade('iron'), [[0.18, -1.85], [0, -12.2], [0.98, -10.47], [1.34, -1.85]]))
        .add(capsules(0.84, lit('bronze'), [-1.55, -1.73, 1.55, -1.73], [-0.67, 1.85, 0.67, 1.85]));
  }
}

export function tyrShield(x: number, y: number): SceneNode {
  return new SceneNode()
    .add(discs(shade('leather'), [x, y, 4.56, 4.95]))
    .add(discs(lit('bone'), [x + 0.06, y - 0.09, 4.02, 4.38]))
    .add(ink('madder').moveTo(x - 1.68, y - 4.02)
      .cubicTo(x - 0.86, y - 4.42, x + 0.32, y - 4.57, x + 1.12, y - 4.25)
      .lineTo(x + 1.7, y + 3.88).cubicTo(x + 0.56, y + 4.44, x - 0.45, y + 4.5, x - 1.25, y + 4.15).close())
    .add(discs(shade('iron'), [x, y, 1.56, 1.58]))
    .add(discs(lit('iron'), [x - 0.18, y - 0.25, 1.12, 1.13]));
}
