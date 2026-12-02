// The campaign's two new families (`campaign-steps.ts`, the experiment `steps`): the frost of the mountains (frost
// wolves, skeleton soldiers, frost giants, the frost giant lord and the skeleton king) and the fire of Muspell (fire
// wolves, armed and unarmed fire giants, the fire giant captain and Surtr). Their parts are Codex's traced sheets, cut and laid
// on rigs by `studies/foe-families/bake-parts.py` (`assets/foe-families.json`): wolves and the
// bosses on the monster rigs here, the upright ones on the tree child's modular rig (`foe-modular.ts`). Flat fills of
// palette tones.
import { MonsterRank } from '../../engine/src/combat-events';
import { Family, FoeBody, type FoeLook } from '../../engine/src/campaign-steps';
import { modularKind } from './foe-modular';
import { duskInk, mixTone, palette, type MaterialName } from '../../content/src/midgard-palette';
import { ShapeNode, type Rgb } from './paint';
import { humanoidClips, humanoidFigure } from './humanoid-rig';
import { quadrupedClips, quadrupedFigure } from './quadruped-rig';
import { PoseBank } from './rig-pose-bank';
import { discs, RigSkin } from './rig-skin';
import type { RigClip } from './rig-clip';
import type { MonsterKind } from './monster-look';
import type { BowPins } from './sprout-kind-wear';
import baked from './assets/foe-families.json';

export interface Fill {
  ink: string;
  loops: number[][][];
}
export type Parts = Record<string, Fill[]>;
/** An upright enemy on the tree child's bones, in its paper units: one near arm and one near leg, the far ones the
 * same art at the far joints. */
export interface Modular {
  top: number;
  scale: number;
  parts: Parts;
}
type SwordBend = [elbow: [number, number, number], wrist: [number, number, number]];
interface BossWield {
  at: [number, number];
  cap: number;
  bend?: SwordBend;
  layers: { bone: string; fills: Fill[] }[];
}
interface Boss {
  build: { hip: number; stance: number; neck: number };
  top: number;
  parts: Parts;
  wield?: BossWield;
}
export interface Baked {
  frost: { wolf: { parts: Parts }; lord: Boss; king: Boss };
  fire: { wolf: { parts: Parts }; captain: Boss; surtr: Boss };
  modular: { frost: { soldier: Modular }; fire: { giant: Modular }; fireBowPins: BowPins; arms: Record<string, Fill[]> };
}
export const sheets = baked as unknown as Baked;
/** Rest-pose sockets on the flame edge, in the grip bone's drawing coordinates. */
export const surtrBlade = { heel: { x: -10.4, y: -64.1 }, tip: { x: -23.16, y: -99.984 } };

const toneOf = (ink: string): Rgb => {
  const [name, side] = ink.split('.') as [MaterialName, 'lit' | 'shade'];
  return palette[name][side];
};
/** A far limb is drawn a step darker: a lit tone takes its shade, a shade falls toward dusk. */
const farTone = (ink: string): Rgb => {
  const [name, side] = ink.split('.') as [MaterialName, 'lit' | 'shade'];
  return side === 'lit' ? palette[name].shade : (mixTone(palette[name].shade, duskInk, 0.3) as Rgb);
};
/** The fills of a part as paints: neighbouring loops of one ink are one shape. With `merged`, every loop of an ink is
 * one shape whatever lies between them (the order of first appearance): fewer shapes for a crowd. With `far`, all of it
 * is one shape in the part's darkest tone. */
export function paints(fills: readonly Fill[], { merged = false, far = false, scale = 1, dx = 0, dy = 0, soften = false, colorOf = toneOf } = {}): ShapeNode[] {
  const groups: { color: Rgb; loops: number[][][] }[] = [];
  for (const fill of fills) {
    const color = far ? farTone(fill.ink) : colorOf(fill.ink);
    const into = far ? groups[0] : merged ? groups.find((g) => g.color === color) : groups.at(-1)?.color === color ? groups.at(-1) : undefined;
    if (into) into.loops.push(...fill.loops);
    else groups.push({ color, loops: [...fill.loops] });
  }
  return groups.map(({ color, loops }) => {
    const shape = new ShapeNode().fill(color[0], color[1], color[2], 255);
    for (const loop of loops) {
      if (soften && loop.length > 5) {
        const points = scale === 1 && dx === 0 && dy === 0 ? loop : loop.map(([x, y]) => [dx + x * scale, dy + y * scale]);
        softenBossLoop(shape, points);
      }
      else loop.forEach(([x, y], i) => (i ? shape.lineTo(dx + x * scale, dy + y * scale) : shape.moveTo(dx + x * scale, dy + y * scale)));
      shape.close();
    }
    return shape;
  });
}

/** Round shallow nicks within the original trace. Sharp features and long planes stay at their original knots. */
function softenBossLoop(shape: ShapeNode, loop: number[][]): void {
  for (let i = 0; i < loop.length; i++) {
    const [x, y] = loop[i], [px, py] = loop[(i + loop.length - 1) % loop.length], [nx, ny] = loop[(i + 1) % loop.length];
    const inX = x - px, inY = y - py, outX = nx - x, outY = ny - y;
    const a = Math.hypot(inX, inY), b = Math.hypot(outX, outY);
    const small = Math.min(a, b), turn = (inX * outX + inY * outY) / (a * b);
    if (small < 0.06 || small > 2.2 || turn < .6 || turn > .99) {
      if (i) shape.lineTo(x, y);
      else shape.moveTo(x, y);
      continue;
    }
    const trim = Math.min(.18, small * .28), ux = inX / a * trim, uy = inY / a * trim, vx = outX / b * trim, vy = outY / b * trim;
    if (i) shape.lineTo(x - ux, y - uy);
    else shape.moveTo(x - ux, y - uy);
    shape.cubicTo(x - ux / 3, y - uy / 3, x + vx / 3, y + vy / 3, x + vx, y + vy);
  }
}
function wolfKind(family: Family): MonsterKind {
  const figure = quadrupedFigure(),
    parts = (family === Family.Frost ? sheets.frost : sheets.fire).wolf.parts;
  return {
    bank: new PoseBank(figure),
    top: 12,
    shadow: [9.5, 3.2],
    idle: quadrupedClips.idle,
    walk: quadrupedClips.run,
    fall: quadrupedClips.fall,
    pace: 13,
    dress(_id, rank) {
      const skin = new RigSkin(figure.skeleton),
        // A swarm of them reads by its backs: the far legs are left out and every part is a few flat shapes.
        swarm = rank === MonsterRank.Swarmer;
      if (!swarm) {
        skin.piece('leg.hl.1', ...paints(parts['leg.hl.1'], { far: true }));
        skin.piece('leg.fl.1', ...paints(parts['leg.fl.1'], { far: true }));
      }
      skin.piece('hips', ...paints(parts.hips, { merged: swarm }));
      skin.piece('leg.hr.1', ...paints(parts['leg.hr.1'], { merged: true, far: swarm }));
      skin.piece('chest', ...paints(parts.chest, { merged: swarm }));
      skin.piece('leg.fr.1', ...paints(parts['leg.fr.1'], { merged: true, far: swarm }));
      skin.piece('head', ...paints(parts.head, { merged: true }));
      return { skin, attack: quadrupedClips.bite };
    },
  };
}
type BossBody = 'lord' | 'king' | 'captain' | 'surtr';
const weaponArm = 'weapon-arm', weaponForearm = 'weapon-forearm', weaponGrip = 'weapon-grip', radians = Math.PI / 180;
const surtrCarry = { arm: 217, elbow: -124, wrist: 38 };
const swings = {
  king: { ready: -67, strike: 45, settle: 52 },
  captain: { ready: -100, strike: 3, settle: 7 },
  surtr: { carry: surtrCarry.arm, ready: 0, strike: 180, settle: 184 },
};
interface Swing {
  carry?: number;
  ready: number;
  strike: number;
  settle: number;
}

/** Surtr bends his arm to carry his sword low, then extends it into the blow. The grip and sword turn together. */
function weaponAttack(body: Exclude<BossBody, 'lord'>): RigClip {
  const base = humanoidClips.slam, contact = base.markers.contact,
    surtr = body === 'surtr', raised = contact - (surtr ? 7 : 5), follow = contact + 2;
  const turns = ({ carry = 0, ready, strike, settle }: Swing) => Float32Array.from({ length: base.frames + 1 }, (_, frame) => {
    if (frame <= raised) {
      const t = frame / raised;
      return (carry + (ready - carry) * t * (2 - t)) * radians;
    }
    if (frame <= contact) {
      const t = (frame - raised) / (contact - raised);
      return (ready + (strike - ready) * t * t) * radians;
    }
    if (frame <= follow) return (strike + (settle - strike) * (frame - contact) / (follow - contact)) * radians;
    const t = (frame - follow) / (base.frames - follow);
    return (settle + (carry - settle) * t * t * (3 - 2 * t)) * radians;
  });
  const tracks = new Map([
    [weaponArm, { turn: turns(swings[body]) }],
    ['spine', { turn: turns(surtr ? { ready: 4, strike: 12, settle: 13 } : { ready: -5, strike: 7, settle: 8 }) }],
  ]);
  if (surtr) {
    tracks.set(weaponForearm, { turn: turns({ carry: surtrCarry.elbow, ready: 0, strike: -106, settle: -111 }) });
    tracks.set(weaponGrip, { turn: turns({ carry: surtrCarry.wrist, ready: 0, strike: 64, settle: 64 }) });
  }
  return {
    ...base,
    name: body + ' weapon stroke',
    loop: false,
    planted: false,
    markers: surtr ? { ...base.markers, raised } : base.markers,
    tracks,
  };
}

const swordArmLight = mixTone(palette.ash.shade, palette.ash.lit, 0.73),
  swordForearmLight = mixTone(palette.ash.shade, palette.ash.lit, 0.9),
  swordHandLight = mixTone(palette.ash.lit, palette.ink.shade, 0.21);
const armTones = (light: Rgb) => (ink: string): Rgb => ink === 'ash.lit' ? light : toneOf(ink);

/** The sword is in Surtr's far left hand. The torso and near right arm cover its shoulder as it swings. */
function dressSurtrArm(skin: RigSkin, wield: BossWield, bend: SwordBend): void {
  const pieces = (bone: string) => wield.layers.filter(layer => layer.bone === bone).flatMap(layer => layer.fills);
  skin.piece('spine', discs(palette.ash.shade, [wield.at[0], wield.at[1], wield.cap]));
  skin.piece(weaponArm, discs(palette.ash.shade, bend[0]), ...paints(pieces(weaponArm), { soften: true, colorOf: armTones(swordArmLight) }));
  skin.piece(weaponForearm, discs(palette.ash.shade, bend[1]), ...paints(pieces(weaponForearm), { soften: true, colorOf: armTones(swordForearmLight) }));
  const grip = pieces(weaponGrip), isBlade = ({ ink }: Fill) => ink === 'fire.lit' || ink === 'sea.lit';
  for (const blade of paints(grip.filter(isBlade))) skin.piece(weaponGrip, blade);
  skin.piece(weaponGrip, ...paints(grip.filter(fill => !isBlade(fill)), { soften: true, colorOf: armTones(swordHandLight) }));
  for (const layer of wield.layers) if (layer.bone === 'spine')
    skin.piece('spine', ...paints(layer.fills, { soften: true }));
}

function bossKind(family: Family, body: BossBody): MonsterKind {
  const sheet = (family === Family.Frost ? (sheets.frost as unknown as Record<string, Boss>) : (sheets.fire as unknown as Record<string, Boss>))[body],
    { wield } = sheet, bend = wield?.bend,
    { hip, stance, neck } = sheet.build,
    extra = wield ? [{ name: weaponArm, parent: 'spine', x: wield.at[0], y: wield.at[1] }] : [];
  if (bend) {
    const [elbow, wrist] = bend;
    extra.push({ name: weaponForearm, parent: weaponArm, x: elbow[0], y: elbow[1] });
    extra.push({ name: weaponGrip, parent: weaponForearm, x: wrist[0], y: wrist[1] });
  }
  const figure = humanoidFigure({
      hip, chest: hip + (neck - hip) * 0.5, neck, shoulder: stance, shoulderDrop: 1,
      upperArm: (neck - hip) * 0.3, forearm: (neck - hip) * 0.3, stance, knee: hip * 0.5, ankle: hip * 0.08,
      extra,
    }),
    attack = body === 'lord' ? humanoidClips.slam : weaponAttack(body);
  return {
    bank: new PoseBank(figure, bend ? (pose, clip) => {
      if (clip === attack) return;
      const { skeleton } = figure;
      pose.angle[skeleton.bone(weaponArm)] = surtrCarry.arm * radians;
      pose.angle[skeleton.bone(weaponForearm)] = surtrCarry.elbow * radians;
      pose.angle[skeleton.bone(weaponGrip)] = surtrCarry.wrist * radians;
    } : undefined),
    top: sheet.top,
    shadow: body === 'surtr' ? [16, 6] : [13, 5],
    idle: humanoidClips.idle,
    walk: humanoidClips.walk,
    fall: humanoidClips.fall,
    pace: 11,
    dress() {
      const skin = new RigSkin(figure.skeleton);
      skin.piece('leg.l.1', ...paints(sheet.parts['leg.l.1'], { merged: true, soften: true }));
      skin.piece('leg.r.1', ...paints(sheet.parts['leg.r.1'], { merged: true, soften: true }));
      if (wield && bend) dressSurtrArm(skin, wield, bend);
      else if (wield) {
        // The underside at the hinge sits under both pieces as they turn apart.
        const tone = body === 'king' ? palette.bone.shade : body === 'captain' ? palette.ash.lit : palette.ash.shade;
        skin.piece('spine', discs(tone, [wield.at[0], wield.at[1], wield.cap]));
        for (const layer of wield.layers)
          skin.piece(layer.bone, ...paints(layer.fills, { soften: layer.bone === 'spine' }));
      } else skin.piece('spine', ...paints(sheet.parts.mass, { soften: true }));
      return { skin, attack, cast: wield ? humanoidClips.slam : undefined };
    },
  };
}
const kinds = new Map<string, MonsterKind>();
/** The figure of a raider of a new family. */
export function familyKind(look: FoeLook): MonsterKind {
  // An upright one's held item changes how the tree child's clips move it: a kind for each.
  const key = `${look.family}:${look.body}:${look.body === FoeBody.Soldier ? look.arms : 0}`;
  let kind = kinds.get(key);
  if (!kind) {
    const { family, body } = look;
    kind =
      body === FoeBody.Wolf ? wolfKind(family)
        : body === FoeBody.Soldier || body === FoeBody.Giant ? modularKind(look)
          : bossKind(family, body === FoeBody.Lord ? 'lord' : body === FoeBody.King ? 'king' : body === FoeBody.Captain ? 'captain' : 'surtr');
    kinds.set(key, kind);
  }
  return kind;
}
/** True for a look drawn by this file rather than as Ymir's thought. */
export const ownFigure = (look: FoeLook | undefined): look is FoeLook => !!look && look.body !== FoeBody.Thought;
