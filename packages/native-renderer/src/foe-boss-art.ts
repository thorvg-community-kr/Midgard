// Each boss is cut into a few cubic forms at the same joints used by its walk and slam.
import { palette, type Rgb } from '../../content/src/midgard-palette';
import { FoeBody } from '../../engine/src/campaign-steps';
import { fireGiant, frostGiant, giantHeadPaints, paintedForm, rimeGiant, skullPaints, type GiantTones } from './foe-giant-art';
import { humanoidClips, humanoidFigure, type HumanoidBuild } from './humanoid-rig';
import type { MonsterKind } from './monster-look';
import { capsule, moved, oval, pen, scaled, turned, type Form } from './outline-form';
import { PoseBank } from './rig-pose-bank';
import { RigSkin } from './rig-skin';

type BossBody = FoeBody.Lord | FoeBody.King | FoeBody.Captain | FoeBody.Surtr;
type BossCut = BossBody | 'rime';
type Weapon = 'axe' | 'hammer' | 'sword';
interface BossDesign {
  readonly build: HumanoidBuild;
  readonly colors: GiantTones;
  readonly head: readonly [number, number];
  readonly shoulder: Rgb;
  readonly weapon: Weapon;
  readonly blade: Rgb;
  readonly bladeSize: number;
}

const rime: BossDesign = {
  build: { hip: 15.8, chest: 25, neck: 31, stance: 4.2, knee: 8, ankle: 1.8,
    shoulder: 9.9, shoulderDrop: 2.3, upperArm: 8.2, forearm: 8.4 },
  colors: rimeGiant, head: [.26, .22], shoulder: palette.rime.shade,
  weapon: 'hammer', blade: palette.iron.shade, bladeSize: .9,
};

function designOf(body: BossCut): BossDesign {
  switch (body) {
    case 'rime': return rime;
    case FoeBody.Lord: return {
      build: { hip: 15.4, chest: 27, neck: 34, stance: 5.3, knee: 7.7, ankle: 1.3,
        shoulder: 11.5, shoulderDrop: 3.1, upperArm: 8.6, forearm: 8.5 },
      colors: frostGiant, head: [.28, .232], shoulder: palette.rime.lit,
      weapon: 'axe', blade: palette.rime.shade, bladeSize: 1,
    };
    case FoeBody.King: return {
      build: { hip: 13.8, chest: 22.5, neck: 29.7, stance: 5.6, knee: 6.9, ankle: 1.1,
        shoulder: 8, shoulderDrop: 2.2, upperArm: 6.5, forearm: 6.7 },
      colors: { skin: palette.bone.lit, shade: palette.bone.shade, hair: palette.bone.lit,
        mane: palette.bone.shade, cloth: palette.void.shade, trim: palette.bronze.shade },
      head: [.21, .19], shoulder: palette.iron.shade, weapon: 'sword', blade: palette.iron.lit, bladeSize: .7,
    };
    case FoeBody.Captain: return {
      build: { hip: 14.9, chest: 28, neck: 35.7, stance: 6.1, knee: 7.5, ankle: 1.2,
        shoulder: 12.1, shoulderDrop: 4.1, upperArm: 8.2, forearm: 8.8 },
      colors: fireGiant, head: [.27, .228], shoulder: palette.ash.lit,
      weapon: 'hammer', blade: palette.fire.lit, bladeSize: 1.04,
    };
    case FoeBody.Surtr: return {
      build: { hip: 17.5, chest: 34, neck: 45, stance: 8.1, knee: 8.8, ankle: 1.4,
        shoulder: 16, shoulderDrop: 5.4, upperArm: 11.5, forearm: 12 },
      colors: { ...fireGiant, skin: palette.skinDeep.lit, shade: palette.ash.lit,
        cloth: palette.hudWell.lit, trim: palette.fire.shade },
      head: [.34, .28], shoulder: palette.ash.lit,
      weapon: 'sword', blade: palette.lava.lit, bladeSize: 1.38,
    };
  }
}

const axe = [pen(13, -1)
  .cubic(16, -3, 17, -11, 24, -12)
  .cubic(28, -9, 29, -2, 28, 4)
  .cubic(27, 7, 25, 10, 22, 11)
  .cubic(20, 7, 19, 4, 13, 3).close()];
const hammer = [pen(11, -6)
  .cubic(12, -8, 21, -9, 24, -7)
  .cubic(27, -5, 27, 5, 24, 7)
  .cubic(21, 9, 12, 8, 11, 6)
  .cubic(10, 4, 10, -4, 11, -6).close()];
const hammerFace = [pen(22, -7).cubic(27, -8, 27, 7, 22, 7).line(20, 3).line(20, -3).close()];
const sword = [pen(5, -3.9).line(35, -3.8)
  .cubic(40, -3.6, 44, -1.6, 47, 0)
  .cubic(44, 1.6, 40, 3.6, 35, 3.8).line(5, 3.9).close()];
const swordEdge = [pen(6, -2.9).line(34, -2.8)
  .cubic(39, -2.7, 44, -1.4, 47, 0)
  .cubic(43, 0.5, 40, 0.7, 35, 0.7).line(6, 0.8).close()];
const crossguard = [capsule(4, -5.8, 4, 5.8, 1.4)];
const crown = [pen(-6.8, -8)
  .cubic(-7, -9.5, -7.7, -12, -8, -13.4)
  .cubic(-6.4, -14.8, -4.5, -11.2, -3, -11.8)
  .cubic(-1.3, -12.1, -1.9, -16, 0.3, -16.2)
  .cubic(1.9, -16.3, 2.6, -12.9, 3.8, -13)
  .cubic(5.1, -13.4, 6.9, -16, 8, -14.8)
  .cubic(7.9, -12.9, 7.2, -10, 6.8, -8.3)
  .cubic(2.3, -7, -2.2, -7.1, -6.8, -8).close()];

function weaponPaints(design: BossDesign, x: number, y: number) {
  const { weapon, blade, bladeSize } = design;
  const paint = (color: Rgb, form: Form) =>
    paintedForm(color, moved(turned(scaled(form, bladeSize), Math.PI / 2), x, y));
  const haft = paint(palette.beam.lit, [capsule(-6, 0, weapon === 'sword' ? 6 : 19, 1.55, 1.45)]);
  if (weapon === 'axe') return [haft, paint(blade, axe)];
  if (weapon === 'hammer') return [haft, paint(palette.ash.shade, hammer), paint(blade, hammerFace)];
  return [haft, paint(palette.iron.shade, sword), paint(blade, swordEdge), paint(palette.beam.lit, crossguard)];
}

function bodyPaints(skin: RigSkin, design: BossDesign, king: boolean): void {
  const { colors, build, shoulder } = design;
  const { neck, hip, stance, knee } = build;
  const w = build.shoulder, y = -neck + build.shoulderDrop;
  const thigh = (x: number) => [capsule(x, -hip, x, -knee, w * .42, w * .35)];
  const boot = (x: number) => [pen(x - w * .32, -knee - 1.4)
    .cubic(x - w * .14, -knee - 2.3, x + w * .22, -knee - 1.8, x + w * .32, -knee)
    .cubic(x + w * .37, -knee * .6, x + w * .21, -3.6, x + w * .48, -2.3)
    .cubic(x + w * .56, -1.6, x + w * .61, -0.5, x + w * .45, 0)
    .cubic(x + w * .18, 0.7, x - w * .38, 0.6, x - w * .42, -0.6)
    .cubic(x - w * .48, -2.3, x - w * .33, -3, x - w * .32, -knee - 1.4).close()];
  skin.piece('leg.l.1', paintedForm(palette.void.shade, thigh(-stance)));
  skin.piece('leg.l.2', paintedForm(palette.void.shade, boot(-stance)));
  skin.piece('leg.r.1', paintedForm(colors.cloth, thigh(stance)));
  skin.piece('leg.r.2', paintedForm(colors.cloth, boot(stance)));

  const backArm = paintedForm(colors.shade, [capsule(-w, y, -w, y + build.upperArm, w * .37, w * .26)]);
  const wrist = y + build.upperArm + build.forearm;
  skin.piece('arm.l.1', backArm);
  skin.piece('arm.l.2', paintedForm(colors.shade, [capsule(-w, y + build.upperArm, -w, wrist, w * .28, w * .24)]));

  const torso = [pen(-w * 1.28, y + 1)
    .cubic(-w * 1.26, y - 6, -w * .50, y - 7, -w * .2, y - 4)
    .cubic(w * .21, y - 2.8, w * .34, y - 6, w * .74, y - 5)
    .cubic(w * 1.03, y - 4.6, w * 1.29, y - 0.8, w * 1.2, y + 3)
    .cubic(w * 1.1, -hip - 3, w * .72, -hip + 2, w * .65, -hip + 3)
    .cubic(w * .32, -hip + 4.1, -w * .44, -hip + 4.1, -w * .72, -hip + 3)
    .cubic(-w * .89, -hip - .1, -w * 1.27, y + 4.5, -w * 1.28, y + 1).close()];
  const mantle = [pen(-w * 1.23, y + 1)
    .cubic(-w * 1.26, y - 4.4, -w * .71, y - 6.8, -w * .32, y - 5.1)
    .cubic(w * .10, y - 2.8, w * .25, y - 5.4, w * .68, y - 5.1)
    .cubic(w * 1.03, y - 4.7, w * 1.21, y - 2, w * 1.18, y + 3)
    .cubic(w * .76, y + 3.2, w * .44, y + 6.7, w * .05, y + 7.5)
    .cubic(-w * .34, y + 7.1, -w * .74, y + 3.4, -w * 1.23, y + 5.1).close()];
  const belt = [pen(-w * .86, -hip - 3.7)
    .cubic(-w * .45, -hip - 2.3, w * .31, -hip - 2.3, w * .88, -hip - 4)
    .line(w * .83, -hip - 1.2)
    .cubic(w * .37, -hip + .7, -w * .44, -hip + .6, -w * .79, -hip - .9).close()];
  skin.piece('spine', paintedForm(colors.cloth, torso), paintedForm(shoulder, mantle), paintedForm(colors.trim, belt));

  if (king) {
    const ribs = [3, 6, 9].map((offset) => {
      const top = y + 5 + offset;
      return pen(-w * .54, top).cubic(-w * .16, top + 1.6, w * .38, top + 2.2, w * .68, top - .2)
        .cubic(w * .41, top + 3.2, -w * .27, top + 3.4, -w * .54, top).close();
    });
    skin.piece('spine', paintedForm(palette.bone.shade, ribs));
    skin.piece('head', ...skullPaints(0, -neck, ...design.head), paintedForm(palette.bronze.lit, moved(crown, 0, -neck)));
  } else skin.piece('head', ...giantHeadPaints(colors, 0, -neck, ...design.head));

  skin.piece('arm.r.1', paintedForm(colors.skin, [capsule(w, y, w, y + build.upperArm, w * .39, w * .29)]));
  skin.piece('arm.r.2', paintedForm(colors.skin, [capsule(w, y + build.upperArm, w, wrist, w * .30, w * .26)]),
    paintedForm(colors.trim, [capsule(w, wrist - w * .19, w, wrist - w * .09, w * .27)]));
  skin.piece('hand.r', ...weaponPaints(design, w, wrist), paintedForm(colors.skin, [oval(w, wrist, w * .25, w * .23)]));
}

const bosses = new Map<BossCut, MonsterKind>();
export function cubicBossKind(body: BossCut): MonsterKind {
  const cached = bosses.get(body);
  if (cached) return cached;
  const design = designOf(body), figure = humanoidFigure(design.build);
  const king = body === FoeBody.King;
  const kind: MonsterKind = {
    bank: new PoseBank(figure),
    top: design.build.neck + (king ? 16.2 : 54 * design.head[1]),
    shadow: body === FoeBody.Surtr ? [16, 6] : [13, 5],
    idle: humanoidClips.idle,
    walk: humanoidClips.walk,
    fall: humanoidClips.fall,
    pace: 11,
    dress() {
      const skin = new RigSkin(figure.skeleton);
      bodyPaints(skin, design, king);
      return { skin, attack: humanoidClips.slam };
    },
  };
  bosses.set(body, kind);
  return kind;
}
