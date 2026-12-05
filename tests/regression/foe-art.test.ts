import { describe, expect, it } from 'vitest';
import { mixTone, palette } from '../../packages/content/src/midgard-palette';
import { Family, FoeArms, FoeBody, type FoeLook } from '../../packages/engine/src/campaign-steps';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { DungeonKind } from '../../packages/engine/src/world-types';
import { paints, sheets } from '../../packages/native-renderer/src/foe-families';
import { bossGripPoint, bossHand, bossWeapon, captainChest, type ArmedBoss } from '../../packages/native-renderer/src/foe-boss-weapons';
import { armedBossFootGround, kingThighTrim } from '../../packages/native-renderer/src/foe-boss-limbs';
import { rimeGiantWrap } from '../../packages/native-renderer/src/foe-giant-wrap';
import { bossDrawing } from '../../packages/native-renderer/src/boss-poses';
import { monsterBody, monsterHand, monsterKind, poseMonster } from '../../packages/native-renderer/src/monster-figures';
import { rankScale } from '../../packages/native-renderer/src/monster-rank-look';
import { identity, SceneNode, ShapeNode, type Matrix, type PaintNode } from '../../packages/native-renderer/src/paint';
import type { RigClip } from '../../packages/native-renderer/src/rig-clip';
import { giantFootDepth, sproutFootY, sproutSockets } from '../../packages/native-renderer/src/sprout-modular-motion';
import { surtrBlade } from '../../packages/native-renderer/src/surtr-arm';
import { boughClubAngle } from '../../packages/native-renderer/src/thought-parts';
import { rimeSurtrKind } from '../../studies/foe-families/rime-surtr';
import { giantBow } from '../../packages/native-renderer/src/foe-modular';

const foe = (family: Family, body: FoeBody, arms = FoeArms.None): FoeLook => ({ family, body, arms });
const kindOf = (look: FoeLook, rank = MonsterRank.Grunt) => monsterKind(DungeonKind.Cave, rank, look);
const shapesOf = (node: PaintNode): ShapeNode[] =>
  node instanceof SceneNode ? node.children.flatMap(shapesOf) : node instanceof ShapeNode ? [node] : [];

type Point = readonly [number, number];
const at = (m: Matrix, [x, y]: Point): Point => [m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]];
function expectPoint(a: Point, b: Point): void {
  expect(a[0]).toBeCloseTo(b[0], 3);
  expect(a[1]).toBeCloseTo(b[1], 3);
}

// Sample the cubic edges as well as their knots, since a curved collar can wrap around a joint.
function covers(node: PaintNode, [x, y]: Point): boolean {
  return shapesOf(node).some(shape => {
    const loops: Point[][] = [];
    for (const command of shape.commands) {
      if (command[0] === 'M') loops.push([[command[1], command[2]]]);
      if (command[0] === 'L') loops.at(-1)!.push([command[1], command[2]]);
      if (command[0] === 'C') {
        const loop = loops.at(-1)!, [ax, ay] = loop.at(-1)!;
        const [, bx, by, cx, cy, dx, dy] = command;
        for (let i = 1; i <= 8; i++) {
          const t = i / 8, u = 1 - t;
          loop.push([
            u ** 3 * ax + 3 * u ** 2 * t * bx + 3 * u * t ** 2 * cx + t ** 3 * dx,
            u ** 3 * ay + 3 * u ** 2 * t * by + 3 * u * t ** 2 * cy + t ** 3 * dy,
          ]);
        }
      }
    }
    return loops.some(loop => {
      let inside = false;
      for (let i = 0; i < loop.length; i++) {
        const [ax, ay] = loop[i], [bx, by] = loop[(i + 1) % loop.length];
        if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) inside = !inside;
      }
      return inside;
    });
  });
}

describe('campaign enemy art', () => {
  it('puts armed fire infantry at the height of a brute and keeps the wolves low', () => {
    const brute = kindOf(foe(Family.Fire, FoeBody.Giant), MonsterRank.Brute);
    const bruteHeight = brute.top * .6 * rankScale(MonsterRank.Brute)[1];
    const soldier = kindOf(foe(Family.Fire, FoeBody.Soldier, FoeArms.Club));
    const archer = kindOf(foe(Family.Fire, FoeBody.Soldier, FoeArms.Bow), MonsterRank.Spitter);
    expect(soldier.top * .7).toBeCloseTo(bruteHeight, 0);
    expect(archer.top * .7).toBeCloseTo(bruteHeight, 0);
    expect(kindOf(foe(Family.Fire, FoeBody.Wolf)).top * .72).toBeLessThan(bruteHeight * .4);
  });

  it('reuses the eyeless fire giant silhouette in frost materials', () => {
    const skin = (family: Family) => kindOf(foe(family, FoeBody.Giant), MonsterRank.Brute).dress(0, MonsterRank.Brute).skin;
    const cold = shapesOf(skin(Family.Frost).node), hot = shapesOf(skin(Family.Fire).node);
    expect(cold.map(shape => shape.commands)).toEqual(hot.map(shape => shape.commands));
    expect(cold.map(shape => shape.color)).not.toEqual(hot.map(shape => shape.color));
    expect(sheets.modular.fire.giant.parts.head.map(fill => fill.ink)).toEqual(['ash.shade', 'ash.lit']);
  });

  it('leaves the rime giant’s waist uncovered', () => {
    const rank = MonsterRank.Guardian, wrap = JSON.stringify(rimeGiantWrap().commands);
    const { skin } = monsterKind(DungeonKind.GiantHall, rank).dress(0, rank);
    const { skin: variant } = rimeSurtrKind().dress(0, rank);
    const hasWrap = (node: PaintNode) => shapesOf(node).some(shape => JSON.stringify(shape.commands) === wrap);
    expect(hasWrap(skin.node)).toBe(false);
    expect(hasWrap(variant.node)).toBe(true);
  });

  it.each([
    [Family.Fire, FoeBody.Soldier, FoeArms.Club, MonsterRank.Grunt, [0, -70.724]],
    [Family.Fire, FoeBody.Giant, FoeArms.None, MonsterRank.Brute, [0, -70.724]],
    [Family.Frost, FoeBody.Giant, FoeArms.Club, MonsterRank.Brute, [0, -70.302]],
    [Family.Frost, FoeBody.Giant, FoeArms.None, MonsterRank.Brute, [0, -70.302]],
    [Family.Fire, FoeBody.Captain, FoeArms.None, MonsterRank.Guardian, [0, -20.7701]],
  ] as const)('pins the waist and covers both thighs on the moving giant (%s/%s)', (family, body, arms, rank, waistPin) => {
    const kind = kindOf(foe(family, body, arms), rank), captain = body === FoeBody.Captain;
    const { skin, attack, cast } = kind.dress(0, rank), { skeleton } = skin;
    const outlines = shapesOf(skin.node).filter(shape => !shape.commands.length);
    const wrap = outlines[captain ? 3 : 2], waist = skeleton.bone(captain ? 'spine' : 'torso');
    const thighs = captain ? [['leg.l.1', 'leg.l.2'], ['leg.r.1', 'leg.r.2']]
      : [['near-leg', 'near-knee'], ['far-leg', 'far-knee']];
    const restJoint = (joint: number): Point => [skeleton.restX[joint], skeleton.restY[joint]];
    const travel = kind.run ?? kind.walk;
    for (const clip of new Set([kind.idle, kind.walk, travel, attack, cast ?? attack, kind.fall])) {
      for (let frame = 0; frame < clip.frames; frame++) {
        const pose = kind.bank.pose(clip, frame);
        skin.pose(pose);
        const belt = wrap.commands[1];
        if (belt[0] !== 'C') throw new Error('Expected an attached waist along the top of the wrap');
        expectPoint([belt[5], belt[6]], at(pose[waist], waistPin));
        for (const [hipName, kneeName] of thighs) {
          const hip = skeleton.bone(hipName), knee = skeleton.bone(kneeName);
          const [hx, hy] = at(pose[hip], restJoint(hip)), [kx, ky] = at(pose[knee], restJoint(knee));
          for (const progress of clip === kind.fall ? [.12] : [.12, .45, .78]) {
            const x = hx + progress * (kx - hx), y = hy + progress * (ky - hy);
            for (const side of [-1, 1]) {
              const edge = side * (captain ? 1.65 : 9.5 * pose[waist][0]);
              expect(covers(wrap, [x + edge, y]), `${clip.name} frame ${frame}, ${hipName} at ${progress}`).toBe(true);
            }
          }
        }
      }
    }
  });

  it.each([
    [Family.Frost, FoeArms.Club], [Family.Frost, FoeArms.Bow],
    [Family.Fire, FoeArms.Club], [Family.Fire, FoeArms.Bow],
  ])('keeps giant weapon %s/%s on its grips throughout the motion', (family, arms) => {
    const bow = arms === FoeArms.Bow;
    const rank = bow ? MonsterRank.Spitter : MonsterRank.Grunt;
    const kind = kindOf(foe(family, family === Family.Frost ? FoeBody.Giant : FoeBody.Soldier, arms), rank);
    const { skin, attack } = kind.dress(0, rank), { children } = skin.node;
    const bone = (name: string) => skin.skeleton.bone(name);
    const firstAttack = kind.bank.pose(attack, attack.markers.contact ?? 0);
    skin.pose(firstAttack);
    const layerOf = (name: string) => children.flatMap((node, i) =>
      node.matrix.every((value, j) => value === Math.fround(firstAttack[bone(name)][j])) ? [i] : []);
    const [tool] = layerOf('tool'), [torso] = layerOf('torso');
    expect(tool).toBeGreaterThan(torso);
    const [frontArm] = layerOf('near-sleeve'), [farArm] = layerOf('far-sleeve'),
      [nearFist] = layerOf('near-hand'), [farFist] = layerOf('far-hand');
    expect(frontArm).toBeLessThan(tool);
    expect(nearFist).toBeGreaterThan(tool);
    expect(farArm).toBeLessThan(torso);
    expect(covers(children[nearFist], sproutSockets.near)).toBe(true);
    if (bow) {
      expect(farFist).toBeGreaterThan(tool);
      expect(covers(children[farFist], sproutSockets.far)).toBe(true);
    }
    expect(covers(children[tool], [0, 0])).toBe(true);
    // A giant draws its bow larger about the grip (`giantBow`).
    const k = giantBow[family === Family.Frost ? 'frost' : 'fire'], tip = sheets.modular.fireBowPins.tip * k, span = sheets.modular.fireBowPins.span * k;
    if (bow) {
      expect(covers(children[tool], [tip, -span])).toBe(true);
      expect(covers(children[tool], [tip, span])).toBe(true);
    }

    for (const clip of [kind.idle, kind.walk, kind.run!, attack]) {
      for (let frame = 0; frame < clip.frames; frame++) {
        const pose = kind.bank.pose(clip, frame), weapon = pose[bone('tool')];
        const near = at(pose[bone('near-sleeve')], sproutSockets.near);
        const far = at(pose[bone('far-sleeve')], sproutSockets.far);
        expectPoint(at(pose[bone('near-hand')], sproutSockets.near), near);
        expectPoint(at(pose[bone('far-hand')], sproutSockets.far), far);
        expectPoint(bow ? far : near, at(weapon, [0, 0]));
        if (!bow) {
          const torso = pose[bone('torso')];
          const forward = weapon[0] * torso[0] + weapon[3] * torso[3];
          expect(forward, `${clip.name} frame ${frame}, club head ahead of the grip`).toBeGreaterThan(0);
          if (clip !== attack) expect(weapon[0] * torso[1] + weapon[3] * torso[4]).toBeGreaterThan(0);
        }
        if (bow) {
          expectPoint(at(pose[bone('bow-upper')], [0, 0]), at(weapon, [tip, -span]));
          expectPoint(at(pose[bone('bow-lower')], [0, 0]), at(weapon, [tip, span]));
          if (clip === attack && frame < (attack.markers.contact ?? 0)) {
            expectPoint(at(pose[bone('bow-upper')], [0, 1]), near);
            expectPoint(at(pose[bone('arrow')], [0, 0]), near);
          }
        }
      }
    }
  });

  it.each([Family.Frost, Family.Fire])('lands the giant’s club on the ground at contact (%s)', family => {
    const body = family === Family.Frost ? FoeBody.Giant : FoeBody.Soldier;
    const rank = family === Family.Frost ? MonsterRank.Brute : MonsterRank.Grunt;
    const kind = kindOf(foe(family, body, FoeArms.Club), rank);
    const { skin, attack } = kind.dress(0, rank), { skeleton } = skin;
    const tool = skeleton.bone('tool'), contact = attack.markers.contact;
    const impact = kind.bank.pose(attack, contact);
    skin.pose(impact);
    const weapon = skin.node.children.find(node => node.matrix.every((value, i) => value === Math.fround(impact[tool][i])));
    expect(weapon).toBeDefined();
    const edges = shapesOf(weapon!).flatMap(shape => shape.commands.flatMap(([command, x, y]) =>
      command === 'M' || command === 'L' ? [[x, y] as Point] : []));
    const feet = ['near', 'far'].map(side => ({
      bone: skeleton.bone(`${side}-foot`), x: skeleton.restX[skeleton.bone(`${side}-leg`)],
    }));
    const clearance = (frame: number) => {
      const pose = kind.bank.pose(attack, frame);
      const floor = Math.max(...feet.map(({ bone, x }) => at(pose[bone], [x, 0])[1]));
      return floor - Math.max(...edges.map(point => at(pose[tool], point)[1]));
    };
    const [near, far] = feet;
    expect(at(impact[near.bone], [near.x, 0])[1]).toBeCloseTo(0, 4);
    expect(at(impact[far.bone], [far.x, 0])[1]).toBeCloseTo(-giantFootDepth * impact[far.bone][0], 4);
    expect(clearance(contact)).toBeCloseTo(0, 2);
    expect(clearance(Math.ceil(contact) + 1)).toBeCloseTo(0, 2);
    for (let frame = 0; frame < attack.frames; frame++)
      expect(clearance(frame), `club clearance at frame ${frame}`).toBeGreaterThanOrEqual(-.005);
    expect(clearance(contact - 5)).toBeGreaterThan(5);
    expect(clearance(contact + 6)).toBeGreaterThan(1);
  });

  it.each([
    [Family.Frost, FoeBody.Giant, MonsterRank.Brute],
    [Family.Fire, FoeBody.Giant, MonsterRank.Brute],
    [Family.Fire, FoeBody.Soldier, MonsterRank.Grunt],
    [Family.Fire, FoeBody.Soldier, MonsterRank.Swarmer],
  ])('stomps with a planted support foot when the giant is unarmed (%s/%s, rank %s)', (family, body, rank) => {
    const kind = kindOf(foe(family, body), rank);
    const { skin, attack } = kind.dress(0, rank), { skeleton } = skin;
    const stampingFoot = skeleton.bone('far-foot'), supportFoot = skeleton.bone('near-foot');
    const lead = skeleton.restX[skeleton.bone('far-leg')], rear = skeleton.restX[skeleton.bone('near-leg')];
    const contact = attack.markers.contact;
    const raised = kind.bank.pose(attack, contact - 5), landed = kind.bank.pose(attack, contact);
    const [stampX, ground] = at(landed[stampingFoot], [lead, 0]), support = at(landed[supportFoot], [rear, 0]);
    expect(ground).toBeCloseTo(-giantFootDepth * landed[stampingFoot][0], 4);
    expect(support[1]).toBeCloseTo(0, 4);
    expect(stampX).toBeGreaterThan(support[0]);
    expect(at(raised[stampingFoot], [lead, 0])[0]).toBeCloseTo(stampX, 3);
    expect(at(raised[stampingFoot], [lead, 0])[1]).toBeLessThan(ground - 25 * raised[stampingFoot][0]);
    for (let frame = 0; frame < attack.frames; frame++) {
      const pose = kind.bank.pose(attack, frame);
      expectPoint(at(pose[supportFoot], [rear, 0]), support);
      expect(at(pose[stampingFoot], [lead, 0])[1]).toBeLessThanOrEqual(ground + .0001);
    }
  });

  it('lands a fire giant’s stomp on each hit between held crowd drawings', () => {
    const body = new SceneNode();
    monsterBody(body, DungeonKind.Cave, 0, MonsterRank.Swarmer, true, foe(Family.Fire, FoeBody.Soldier));
    const [leg] = shapesOf(body);
    const sole = () => {
      const toe = leg.commands[5];
      if (toe[0] !== 'C') throw new Error('Expected a toe on the leading foot');
      return [toe[5], toe[6]] as const;
    };
    const ground = sole()[1], crowd = { walking: false, moved: 0, hold: 3 };
    poseMonster(body, { ...crowd, windup: 1, blow: -1, clock: 1 }, 1, 8);
    expect(sole()[1]).toBeLessThan(-5);
    poseMonster(body, { ...crowd, blow: 0, clock: 1.01 }, 1.01, 8);
    const contact = sole();
    expect(contact[1]).toBeCloseTo(ground, 4);
    poseMonster(body, { ...crowd, blow: .98, clock: 1.597 }, 1.597, 8);
    expect(sole()[1]).toBeLessThan(-5);
    poseMonster(body, { ...crowd, blow: .015, clock: 1.61 }, 1.61, 8);
    expectPoint(sole(), contact);
  });

  it.each([Family.Frost, Family.Fire])('bends the giant’s calves into level soles without a rigid ankle (%s)', family => {
    const kind = kindOf(foe(family, FoeBody.Giant), MonsterRank.Brute);
    const { skin, attack } = kind.dress(0, MonsterRank.Brute), { skeleton } = skin;
    const outlines = shapesOf(skin.node).filter(shape => !shape.commands.length).slice(0, 2);
    expect(outlines).toHaveLength(2);
    expect(skin.signature()).toBe(kind.dress(1, MonsterRank.Brute).skin.signature());
    expect(skin.signature()).toBeTruthy();
    const calfTravel: number[][] = [[], []];
    for (const clip of [kind.idle, kind.walk, kind.run!, attack, kind.fall]) {
      for (let frame = 0; frame <= clip.frames; frame++) {
        const pose = kind.bank.pose(clip, frame);
        skin.pose(pose);
        const height = ['far', 'near'].map((side, i) => {
          const foot = skeleton.bone(`${side}-foot`), leg = skeleton.bone(`${side}-leg`), x = skeleton.restX[leg];
          expectPoint(at(pose[foot], [x, sproutFootY]), at(pose[leg], [x, sproutFootY]));
          const commands = outlines[i].commands, toe = commands[5], heel = commands[6];
          if (toe[0] !== 'C' || heel[0] !== 'C') throw new Error('Expected a toe and a heel');
          const calf = commands[3];
          if (calf[0] !== 'C') throw new Error('Expected a curved calf');
          if (clip === kind.walk) calfTravel[i].push((calf[5] - toe[5]) / pose[foot][0]);
          const width = side === 'far' ? .9 : 1;
          expectPoint([toe[5], toe[6]], at(pose[foot], [x + 10.4 * width, 0]));
          expectPoint([heel[5], heel[6]], at(pose[foot], [x - 9.5 * width, 0]));
          expect(toe[6]).toBeCloseTo(heel[6], 4);
          const front = commands[2], back = commands.at(-3)!;
          if (front[0] !== 'C' || back[0] !== 'C') throw new Error('Expected the front and back of the knee');
          expect(Math.hypot(front[5] - back[5], front[6] - back[6])).toBeCloseTo(25 * pose[foot][0], 3);
          const ground = side === 'far' ? -giantFootDepth * pose[foot][0] : 0;
          const onGround = Math.abs(heel[6] - ground) < .0001;
          const travel = clip === kind.walk ? 76 : clip === kind.run ? 96 : 0;
          if (travel && onGround) {
            const next = kind.bank.pose(clip, frame + 1);
            const [nextX, nextY] = at(next[foot], [x, 0]);
            const [currentX] = at(pose[foot], [x, 0]);
            if (Math.abs(nextY - ground) < .0001)
              expect(nextX - currentX).toBeCloseTo(-travel / clip.frames * pose[foot][0], 4);
          }
          return heel[6] - ground;
        });
        if (clip === kind.walk || clip === kind.run) expect(Math.max(...height)).toBeCloseTo(0, 4);
      }
    }
    for (const range of calfTravel) expect(Math.max(...range) - Math.min(...range)).toBeGreaterThan(5);
  });

  it('lets the fire giant’s arms hang during idle and walk with a club or empty hands', () => {
    for (const arms of [FoeArms.None, FoeArms.Club]) {
      const kind = kindOf(foe(Family.Fire, arms ? FoeBody.Soldier : FoeBody.Giant, arms));
      const { skin } = kind.dress(0, MonsterRank.Grunt), { skeleton } = skin;
      const arm = skeleton.bone('near-sleeve'), wrist = skeleton.bone('near-hand'), torso = skeleton.bone('torso');
      const shoulder: Point = [skeleton.restX[arm], skeleton.restY[arm]];
      for (const clip of [kind.idle, kind.walk]) {
        for (let frame = 0; frame < clip.frames; frame++) {
          const pose = kind.bank.pose(clip, frame);
          const [sx, sy] = at(pose[arm], shoulder), [x, y] = at(pose[wrist], sproutSockets.near);
          const [, b, , , d] = pose[torso];
          expect(((x - sx) * b + (y - sy) * d) / Math.hypot(b, d)).toBeGreaterThan(47 * Math.hypot(b, d));
        }
      }
    }
  });

  it.each([
    [Family.Frost, FoeBody.Lord], [Family.Fire, FoeBody.Captain],
  ])('plants the boss’s soles on its leg rig (%s/%s)', (family, body) => {
    const kind = kindOf(foe(family, body), MonsterRank.Guardian);
    const { skin, attack, cast } = kind.dress(0, MonsterRank.Guardian);
    const lord = body === FoeBody.Lord, feet = skin.node.children.slice(lord ? 1 : 0, lord ? 3 : 2).flatMap(shapesOf);
    expect(feet.map(foot => foot.color?.slice(0, 3))).toEqual(lord
      ? [palette.rimeCrest.shade, palette.rimeCrest.lit] : [palette.ash.shade, palette.ash.lit]);
    const restFeet: number[][] = [];
    const flatSoleClips = lord ? [kind.walk] : cast ? [kind.walk, attack, cast] : [kind.walk, attack];
    for (const clip of flatSoleClips) {
      expect(clip.planted).toBe(true);
      for (let frame = 0; frame <= clip.frames; frame++) {
        skin.pose(kind.bank.pose(clip, frame));
        const bottom = feet.map(({ commands }, side) => {
          const index = commands.findIndex(point =>
            point[0] === 'C' && point[1] > point[5] &&
            Math.abs(point[2] - point[4]) < 0.0001 && Math.abs(point[2] - point[6]) < 0.0001);
          const sole = commands[index];
          if (sole?.[0] !== 'C') throw new Error('Expected a flat sole from toe to heel');
          for (const point of commands) if (point[0] === 'C') expect(point[6]).toBeLessThanOrEqual(sole[6] + 0.001);
          const soleAndAnkle = lord ? [sole] : commands.slice(index - 2, index + 3);
          const foot = soleAndAnkle.flatMap(point => {
            if (point[0] !== 'C') throw new Error('Expected continuous foot and ankle curves');
            return [point[1] - sole[1], point[2] - sole[2], point[3] - sole[1], point[4] - sole[2], point[5] - sole[1], point[6] - sole[2]];
          });
          const rest = restFeet[side] ??= foot;
          foot.forEach((value, i) => expect(value).toBeCloseTo(rest[i], 4));
          return sole[6] - (!lord && side === 0 ? armedBossFootGround.r : 0);
        });
        expect(Math.max(...bottom)).toBeCloseTo(0, 4);
      }
    }
  });

  it('keeps the Skeleton King’s foot pieces flat on the ground through his planted clips', () => {
    const kind = kindOf(foe(Family.Frost, FoeBody.King), MonsterRank.Guardian);
    const { skin, attack, cast } = kind.dress(0, MonsterRank.Guardian), { skeleton } = skin;
    const feet = [skin.node.children[3], skin.node.children[6]];
    const bones = ['foot.r', 'foot.l'].map(name => skeleton.bone(name));
    expect(feet.map(foot => shapesOf(foot)[0].color?.slice(0, 3))).toEqual([palette.bone.shade, palette.bone.lit]);
    for (const clip of [kind.walk, attack, cast!]) {
      expect(clip.planted).toBe(true);
      for (let frame = 0; frame <= clip.frames; frame++) {
        const pose = kind.bank.pose(clip, frame);
        skin.pose(pose);
        const ground = feet.map((foot, i) => {
          const bone = bones[i], x = skeleton.restX[bone];
          expect(foot.matrix).toEqual(pose[bone].map(Math.fround));
          const [heel, , , toe] = shapesOf(foot)[0].commands;
          if (heel[0] !== 'M' || toe[0] !== 'C') throw new Error('Expected a heel and toe on each foot piece');
          const [, heelY] = at(foot.matrix, [heel[1], heel[2]]);
          const [, toeY] = at(foot.matrix, [toe[5], toe[6]]);
          expect(heelY).toBeCloseTo(toeY, 4);
          expect(heelY).toBeCloseTo(at(pose[bone], [x, -kingThighTrim])[1], 4);
          return heelY - (i === 0 ? armedBossFootGround.r : 0);
        });
        expect(Math.max(...ground)).toBeCloseTo(0, 4);
      }
    }
  });

  it.each([
    [Family.Frost, FoeBody.King], [Family.Fire, FoeBody.Captain],
  ])('walks on two ground depths with steady support steps (%s/%s)', (family, body) => {
    const kind = kindOf(foe(family, body), MonsterRank.Guardian), rank = MonsterRank.Guardian;
    const { skeleton } = kind.dress(0, rank).skin, { walk, bank } = kind;
    const soleY = body === FoeBody.King ? -kingThighTrim : 0, stride = kind.stepTravel!.walk / walk.frames;
    const planted: number[] = [];
    for (const [index, side] of (['l', 'r'] as const).entries()) {
      const foot = skeleton.bone(`foot.${side}`), x = skeleton.restX[foot], floor = armedBossFootGround[side];
      const sole = (clip: RigClip, frame: number) => at(bank.pose(clip, frame)[foot], [x, soleY]);
      expect(sole(kind.idle, 0)[1]).toBeCloseTo(floor, 2);
      planted[index] = 0;
      for (let frame = 0; frame < walk.frames; frame++) {
        const [x1, y1] = sole(walk, frame), [x2, y2] = sole(walk, frame + 1);
        expect(y1).toBeLessThanOrEqual(floor + .0001);
        if (Math.abs(y1 - floor) < .0001 && Math.abs(y2 - floor) < .0001) {
          expect(x2 - x1).toBeCloseTo(-stride, 4);
          planted[index]++;
        }
      }
    }
    expect(planted[0]).toBeGreaterThan(planted[1]);
  });

  it('shortens the Skeleton King’s thighs while keeping his shins and a low swing foot', () => {
    const rank = MonsterRank.Guardian, kind = kindOf(foe(Family.Frost, FoeBody.King), rank);
    const { skeleton } = kind.dress(0, rank).skin, build = sheets.frost.king.build;
    for (const side of ['l', 'r'] as const) {
      const hip = skeleton.bone(`leg.${side}.1`), knee = skeleton.bone(`leg.${side}.2`), foot = skeleton.bone(`foot.${side}`);
      expect(skeleton.restY[knee] - skeleton.restY[hip]).toBeCloseTo(build.hip * .5 - kingThighTrim, 4);
      expect(skeleton.restY[foot] - skeleton.restY[knee]).toBeCloseTo(build.hip * .42, 4);
      const lift = Array.from({ length: kind.walk.frames }, (_, frame) => {
        const pose = kind.bank.pose(kind.walk, frame);
        return armedBossFootGround[side] - at(pose[foot], [skeleton.restX[foot], -kingThighTrim])[1];
      });
      expect(Math.max(...lift)).toBeGreaterThan(.8);
      expect(Math.max(...lift)).toBeLessThan(1.55);
    }
  });

  it('keeps the Skeleton King’s support foot in place as the figure advances', () => {
    const rank = MonsterRank.Guardian, look = foe(Family.Frost, FoeBody.King), kind = kindOf(look, rank);
    const body = new SceneNode();
    monsterBody(body, DungeonKind.Cave, 0, rank, true, look);
    const foot = (body.children[0] as SceneNode).children[6];
    const { skeleton } = kind.dress(0, rank).skin, x = skeleton.restX[skeleton.bone('foot.l')];
    const speed = kind.stepTravel!.walk / kind.walk.frames;
    let planted = 0;
    for (let frame = 0; frame < 7; frame++) {
      const clock = frame / 24;
      poseMonster(body, { walking: true, moved: 0, groundAdvance: frame ? speed : 0, blow: -1, clock });
      const [localX, y] = at(foot.matrix, [x, -kingThighTrim]);
      if (frame === 0) planted = localX;
      expect(localX + frame * speed).toBeCloseTo(planted, 4);
      expect(y).toBeCloseTo(0, 4);
    }
  });

  it('draws the Skeleton King’s original wrap in front of the legs and under his arms', () => {
    const kind = kindOf(foe(Family.Frost, FoeBody.King), MonsterRank.Guardian);
    const { skin, attack } = kind.dress(0, MonsterRank.Guardian), { skeleton } = skin;
    const [art] = paints(sheets.frost.king.parts.wrap, { soften: true });
    const cut = JSON.stringify(art.commands), children = skin.node.children;
    const wrap = children.findIndex(node => node instanceof ShapeNode && JSON.stringify(node.commands) === cut);
    const hips = skeleton.bone('hips'), shoulder = skeleton.bone('boss-shoulder.l');
    expect(wrap).toBeGreaterThan(6);
    for (const clip of [kind.idle, kind.walk, attack]) {
      for (let frame = 0; frame < clip.frames; frame++) {
        const pose = kind.bank.pose(clip, frame);
        skin.pose(pose);
        const arm = children.findIndex(node => node.matrix.every((value, i) => value === Math.fround(pose[shoulder][i])));
        expect(wrap).toBeLessThan(arm);
        expect(children[wrap].matrix.every((value, i) => value === Math.fround(pose[hips][i]))).toBe(true);
      }
    }
  });

  it('overlaps the fire captain’s left shoulder with his moving arm cap', () => {
    const kind = kindOf(foe(Family.Fire, FoeBody.Captain), MonsterRank.Guardian);
    const { skin, attack, cast } = kind.dress(0, MonsterRank.Guardian), { skeleton } = skin;
    const arm = shapesOf(skin.node).filter(shape => !shape.commands.length).at(-1)!;
    const chest = new SceneNode();
    for (const shape of captainChest()) chest.add(shape);
    const shoulder = skeleton.bone('boss-shoulder.l');
    const x = skeleton.restX[shoulder], y = skeleton.restY[shoulder];
    for (const clip of [kind.idle, kind.walk, attack, cast!]) {
      for (let frame = 0; frame < clip.frames; frame++) {
        const pose = kind.bank.pose(clip, frame);
        skin.pose(pose);
        for (const [dx, dy] of [[-1.6, 0], [1.6, 0], [0, -2.7], [0, 1.6]]) {
          expect(covers(chest, [x + dx, y + dy])).toBe(true);
          expect(covers(arm, at(pose[shoulder], [x + dx, y + dy]))).toBe(true);
        }
      }
    }
  });

  it('shades the fire captain’s left arm and fist lighter than his right', () => {
    const rank = MonsterRank.Guardian, kind = kindOf(foe(Family.Fire, FoeBody.Captain), rank);
    const { skin } = kind.dress(0, rank), { skeleton } = skin;
    const outlines = shapesOf(skin.node).filter(shape => !shape.commands.length);
    const pose = kind.bank.pose(kind.idle, 0);
    skin.pose(pose);
    const bright = mixTone(palette.ash.lit, palette.ink.shade, 0.34);
    const dark = mixTone(palette.ash.shade, palette.ash.lit, 0.75);
    for (const [side, tone] of [['l', bright], ['r', dark]] as const) {
      const shoulder = skeleton.bone(`boss-shoulder.${side}`), hand = skeleton.bone(bossHand(side));
      const joint = at(pose[shoulder], [skeleton.restX[shoulder], skeleton.restY[shoulder]]);
      const arm = outlines.find(shape => covers(shape, joint));
      const fist = shapesOf(skin.node).find(shape => shape.matrix.every((value, i) => value === Math.fround(pose[hand][i])));
      expect(arm?.color?.slice(0, 3)).toEqual(tone);
      expect(fist?.color?.slice(0, 3)).toEqual(tone);
    }
  });

  it('draws the fire captain’s left arm, gripping hand and weapon above his beard', () => {
    const kind = kindOf(foe(Family.Fire, FoeBody.Captain), MonsterRank.Guardian);
    const { skin, attack } = kind.dress(0, MonsterRank.Guardian), { skeleton } = skin;
    const { children } = skin.node;
    const arm = children.findLastIndex(node => node instanceof ShapeNode && !node.commands.length);
    const beard = paints(sheets.fire.captain.parts.head, { soften: true }).map(shape => JSON.stringify(shape.commands));
    const head = children.findIndex(node => {
      const parts = shapesOf(node).map(shape => JSON.stringify(shape.commands));
      return parts.length === beard.length && parts.every((part, i) => part === beard[i]);
    });
    const pose = kind.bank.pose(attack, attack.markers.contact);
    skin.pose(pose);
    const layer = (name: string) => children.findIndex(node =>
      node.matrix.every((value, i) => value === Math.fround(pose[skeleton.bone(name)][i])));
    const weapon = layer(bossWeapon), grip = layer(bossHand('l'));
    expect(arm).toBeGreaterThanOrEqual(0);
    expect(weapon).toBeGreaterThan(arm);
    expect(grip).toBeGreaterThan(weapon);
    expect(head).toBeGreaterThanOrEqual(0);
    expect(arm).toBeGreaterThan(head);
  });

  it('draws the frost lord’s leading leg behind his nearer leg', () => {
    const kind = kindOf(foe(Family.Frost, FoeBody.Lord), MonsterRank.Guardian);
    const { skin } = kind.dress(0, MonsterRank.Guardian);
    skin.pose(kind.bank.pose(kind.idle, 0));
    const [far, near] = skin.node.children.slice(1, 3).flatMap(shapesOf);
    const farHeel = far.commands[7], nearHeel = near.commands[7];
    if (farHeel[0] !== 'C' || nearHeel[0] !== 'C') throw new Error('Expected the two soles');
    expect(farHeel[5]).toBeGreaterThan(nearHeel[5]);
    expect(far.color?.slice(0, 3)).toEqual(palette.rimeCrest.shade);
    expect(near.color?.slice(0, 3)).toEqual(palette.rimeCrest.lit);
  });

  it('keeps the frost lord’s waist wrap over the chest and the left hip through the whole slam', () => {
    const rank = MonsterRank.Guardian, kind = kindOf(foe(Family.Frost, FoeBody.Lord), rank);
    const { skin, attack } = kind.dress(0, rank), { skeleton } = skin;
    const wrap = skin.node.children.find(node =>
      node instanceof ShapeNode && node.color?.slice(0, 3).join() === palette.void.shade.join());
    if (!wrap) throw new Error('Expected a skinned waist wrap');
    const leftHip = skeleton.bone('leg.l.1'), spine = skeleton.bone('spine');
    const joint: Point = [skeleton.restX[leftHip], skeleton.restY[leftHip]];
    for (const clip of [kind.idle, kind.walk, attack]) {
      for (let frame = 0; frame <= clip.frames; frame++) {
        const pose = kind.bank.pose(clip, frame);
        skin.pose(pose);
        const [x, y] = at(pose[leftHip], joint);
        for (const dx of [-1.5, 0, 1.5]) for (const dy of [-1.3, 0, .9]) {
          expect(covers(wrap, [x + dx, y + dy]), `${clip.name} frame ${frame}, left hip`).toBe(true);
        }
        expect(covers(wrap, at(pose[spine], [0, -20.8])), `${clip.name} frame ${frame}, waist`).toBe(true);
      }
    }
  });

  it('raises the frost lord’s fists from his shoulders and keeps the beard between his arms', () => {
    const kind = kindOf(foe(Family.Frost, FoeBody.Lord), MonsterRank.Guardian);
    const { skin, attack } = kind.dress(0, MonsterRank.Guardian), { skeleton } = skin, spine = skeleton.bone('spine');
    const { children } = skin.node;
    const hasTone = (node: PaintNode, tone: readonly number[]) =>
      shapesOf(node).some(shape => shape.color?.slice(0, 3).join() === tone.join());
    const chest = children.find(node => hasTone(node, palette.rimeCrest.lit) && hasTone(node, palette.rimeCrest.shade))!;
    const beard = children.findIndex(node => hasTone(node, palette.rime.lit));
    expect(shapesOf(chest).some(shape => shape.color?.slice(0, 3).join() === palette.rime.lit.join())).toBe(false);
    const raised = kind.bank.pose(attack, attack.markers.contact - 5), rest = kind.bank.pose(kind.idle, 0);
    skin.pose(raised);
    const arms = (['r', 'l'] as const).map(side => {
      const arm = skeleton.bone(`lord-arm.${side}`), matrix = raised[arm].map(Math.fround);
      const layer = children.findIndex(node => node.matrix.every((value, i) => value === matrix[i]));
      expect(layer).toBeGreaterThanOrEqual(0);
      return { arm, layer };
    });
    expect(arms[0].layer).toBe(0);
    expect(arms[0].layer).toBeLessThan(beard);
    expect(arms[1].layer).toBeGreaterThan(beard);
    for (const { arm } of arms) {
      const shoulder: Point = [skeleton.restX[arm], skeleton.restY[arm]], fist: Point = [shoulder[0], shoulder[1] + 21];
      for (const [dx, dy] of [[-1.4, 0], [1.4, 0], [0, -1.4], [0, 1.4]])
        expect(covers(chest, [shoulder[0] + dx, shoulder[1] + dy])).toBe(true);
      expectPoint(at(raised[arm], shoulder), at(raised[spine], shoulder));
      expect(at(raised[arm], fist)[1]).toBeLessThan(at(raised[arm], shoulder)[1] - 7);
      expect(at(rest[arm], fist)[1]).toBeGreaterThan(at(rest[arm], shoulder)[1] + 15);
    }
    for (const clip of [kind.idle, kind.walk, attack]) {
      for (let frame = 0; frame < clip.frames; frame++) {
        const pose = kind.bank.pose(clip, frame);
        skin.pose(pose);
        for (const { arm, layer } of arms) expect(children[layer].matrix).toEqual(pose[arm].map(Math.fround));
      }
    }
  });

  it('steps into a half-kneel and lands both of the frost lord’s fists together', () => {
    const rank = MonsterRank.Guardian, kind = kindOf(foe(Family.Frost, FoeBody.Lord), rank);
    const { skin, attack } = kind.dress(0, rank), { skeleton } = skin;
    const arms = [skin.node.children[0], skin.node.children.at(-1)!];
    const armBones = ['r', 'l'].map(side => skeleton.bone(`lord-arm.${side}`));
    const [front, rear] = skin.node.children.slice(1, 3).flatMap(shapesOf);
    const frontFoot = skeleton.bone('foot.r'), rearFoot = skeleton.bone('foot.l');
    const rearShin = skeleton.bone('leg.l.2');
    const impact = attack.markers.contact, raised = attack.markers.raised;
    const frontSole: Point = [skeleton.restX[frontFoot], 0], rearX = skeleton.restX[rearFoot];
    const before = at(kind.bank.pose(attack, raised)[frontFoot], frontSole);
    const calfEdge = (): Point => {
      const edge = rear.commands[3];
      if (edge[0] !== 'C') throw new Error('Expected a curve from the knee into the calf');
      return [edge[5], edge[6]];
    };
    skin.pose(Array.from({ length: skeleton.count }, () => identity));
    const restCalf = calfEdge();
    const bottom = (commands: ShapeNode['commands'], matrix = identity) => {
      let last = 0, deepest = -Infinity;
      for (const cmd of commands) {
        if (cmd[0] === 'M' || cmd[0] === 'L') {
          last = at(matrix, [cmd[1], cmd[2]])[1];
          deepest = Math.max(deepest, last);
        }
        if (cmd[0] !== 'C') continue;
        const [, x1, y1, x2, y2, x3, y3] = cmd;
        const [, a] = at(matrix, [x1, y1]), [, b] = at(matrix, [x2, y2]), [, end] = at(matrix, [x3, y3]);
        for (let i = 1; i <= 48; i++) {
          const t = i / 48, u = 1 - t;
          deepest = Math.max(deepest, u ** 3 * last + 3 * u * u * t * a + 3 * u * t * t * b + t ** 3 * end);
        }
        last = end;
      }
      return deepest;
    };
    for (let frame = 0; frame <= attack.frames; frame++) {
      const pose = kind.bank.pose(attack, frame);
      skin.pose(pose);
      expect(Math.max(bottom(front.commands), bottom(rear.commands)), `leg support at drawing ${frame}`).toBeCloseTo(0, 3);
      for (const [i, arm] of arms.entries()) {
        const clearance = -Math.max(...shapesOf(arm).map(shape => bottom(shape.commands, pose[armBones[i]])));
        expect(clearance, `fist ${i + 1} at drawing ${frame}`).toBeGreaterThanOrEqual(-.015);
        if (frame >= impact && frame <= impact + 2) expect(clearance).toBeCloseTo(0, 1);
        if (frame === raised) expect(clearance).toBeGreaterThan(14);
      }
      if (frame === raised + 1) expect(at(pose[frontFoot], frontSole)[1]).toBeLessThan(-1);
      if (frame >= impact && frame <= impact + 2) {
        const [stepX, soleY] = at(pose[frontFoot], frontSole);
        const [toeX, toeY] = at(pose[rearFoot], [rearX + 4.45, 0]);
        const [heelX, heelY] = at(pose[rearFoot], [rearX - 3.15, 0]);
        expect(stepX - before[0]).toBeGreaterThan(2.5);
        expect(soleY).toBeCloseTo(0, 4);
        expect(toeY).toBeCloseTo(0, 1);
        expect(heelX).toBeCloseTo(toeX, 4);
        expect(heelY).toBeLessThan(toeY - 5);
        expect(bottom(rear.commands.slice(0, 4))).toBeCloseTo(0, 1);
        // The calf's visible edge moves with both sides of the ankle joint.
        const [calfX, calfY] = calfEdge();
        const [footX, footY] = at(pose[rearFoot], restCalf), [shinX, shinY] = at(pose[rearShin], restCalf);
        const footShare = Math.hypot(calfX - footX, calfY - footY), shinShare = Math.hypot(calfX - shinX, calfY - shinY);
        expect(Math.min(footShare, shinShare)).toBeGreaterThan(.25);
        expect(footShare + shinShare).toBeCloseTo(Math.hypot(shinX - footX, shinY - footY), 4);
      }
    }
  });

  it('preserves Surtr’s original blade outline and flame planes during path cleanup', () => {
    const surtr = kindOf(foe(Family.Fire, FoeBody.Surtr), MonsterRank.Guardian);
    const { skin } = surtr.dress(0, MonsterRank.Guardian);
    const upperBody = shapesOf(skin.node);
    const originalBlade = sheets.fire.surtr.wield!.layers.filter(layer => layer.bone === 'weapon-grip').flatMap(layer => layer.fills)
      .filter(fill => fill.ink === 'fire.lit' || fill.ink === 'sea.lit');
    expect(originalBlade).toHaveLength(2);
    for (const original of paints(originalBlade)) {
      expect(upperBody.find(shape => shape.color?.join() === original.color?.join())?.commands).toEqual(original.commands);
    }
    expect(upperBody.some(shape => shape.commands.some(([verb]) => verb === 'C'))).toBe(true);
    expect(upperBody.some(shape => shape.color?.slice(0, 3).join() === palette.fire.lit.join())).toBe(true);
  });

  it('matches the Skeleton King’s arm and hand shading to the leg on each side', () => {
    const rank = MonsterRank.Guardian, kind = kindOf(foe(Family.Frost, FoeBody.King), rank);
    const { skin, attack } = kind.dress(0, rank), { skeleton } = skin;
    const pose = kind.bank.pose(attack, attack.markers.contact);
    skin.pose(pose);
    const toneOf = (bone: string) => {
      const matrix = pose[skeleton.bone(bone)].map(Math.fround);
      const part = skin.node.children.find(node => node.matrix.every((value, i) => value === matrix[i]));
      if (!(part instanceof ShapeNode)) throw new Error(`Expected a filled part bound to ${bone}`);
      return part.color?.slice(0, 3);
    };
    for (const [side, tone] of [['l', palette.bone.lit], ['r', palette.bone.shade]] as const) {
      expect(toneOf(`foot.${side}`)).toEqual(tone);
      expect(toneOf(`boss-shoulder.${side}`)).toEqual(mixTone(tone, palette.bone.shade, 0.18));
      expect(toneOf(`boss-elbow.${side}`)).toEqual(tone);
      expect(toneOf(bossHand(side))).toEqual(tone);
    }
  });

  it.each([
    ['king', Family.Frost, FoeBody.King], ['captain', Family.Fire, FoeBody.Captain],
  ] as const)('draws the %s’s whole weapon under all of its grips', (body: ArmedBoss, family, look) => {
    const kind = kindOf(foe(family, look), MonsterRank.Guardian);
    const { skin, attack, cast } = kind.dress(0, MonsterRank.Guardian), { skeleton } = skin;
    const tool = skeleton.bone(bossWeapon);
    const matchedPart = (matrix: Matrix) => skin.node.children.findIndex(node => node.matrix.every((value, i) => value === Math.fround(matrix[i])));
    const contact = kind.bank.pose(attack, attack.markers.contact);
    skin.pose(contact);
    const weaponLayer = matchedPart(contact[tool]);
    const [shaft, ...head] = shapesOf(skin.node.children[weaponLayer]);
    expect(shaft.commands.map(command => command[0])).toEqual(['M', 'L']);
    const end = shaft.commands[1];
    if (end[0] !== 'L') throw new Error('The shaft should run all the way to the head');
    expect(head.some(plane => covers(plane, [end[1], end[2]]))).toBe(true);
    const grips = (['l', 'r'] as const).flatMap(side => {
      const point = bossGripPoint(body, side);
      if (!point) return [];
      const hand = skeleton.bone(bossHand(side)), index = matchedPart(contact[hand]);
      expect(index).toBeGreaterThan(weaponLayer);
      const fist: Point = [skeleton.restX[hand], skeleton.restY[hand]];
      expect(covers(skin.node.children[index], fist)).toBe(true);
      return [{ point, fist, hand }];
    });
    expect(grips).toHaveLength(body === 'king' ? 2 : 1);
    for (const clip of [kind.idle, kind.walk, attack, cast!]) {
      for (let frame = 0; frame <= clip.frames; frame++) {
        const pose = kind.bank.pose(clip, frame);
        for (const { point, fist, hand } of grips) expectPoint(at(pose[hand], fist), at(pose[tool], point));
      }
    }
  });

  it.each([
    ['Skeleton King', Family.Frost, FoeBody.King], ['Fire Giant Captain', Family.Fire, FoeBody.Captain],
  ] as const)('keeps the %s’s arm bones rigid and its forearm from bending backward', (_name, family, body) => {
    const kind = kindOf(foe(family, body), MonsterRank.Guardian);
    const { skin, attack, cast } = kind.dress(0, MonsterRank.Guardian), { skeleton } = skin;
    const rest = (bone: number): Point => [skeleton.restX[bone], skeleton.restY[bone]];
    for (const side of ['l', 'r'] as const) {
      const upper = skeleton.bone(`boss-shoulder.${side}`), elbow = skeleton.bone(`boss-elbow.${side}`),
        hand = skeleton.bone(bossHand(side));
      for (const clip of [kind.idle, kind.walk, attack, cast!, kind.fall]) {
        for (let frame = 0; frame <= clip.frames; frame++) {
          const pose = kind.bank.pose(clip, frame);
          const [sx, sy] = at(pose[upper], rest(upper));
          const [ex, ey] = at(pose[elbow], rest(elbow));
          const [hx, hy] = at(pose[hand], rest(hand));
          expectPoint(at(pose[upper], rest(elbow)), [ex, ey]);
          expectPoint(at(pose[elbow], rest(hand)), [hx, hy]);
          const ax = ex - sx, ay = ey - sy, bx = hx - ex, by = hy - ey;
          const bend = Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
          expect(Math.abs(bend), `${clip.name} frame ${frame}, ${side} elbow`).toBeLessThan(105 * Math.PI / 180);
          const forward = side === 'r' || body === FoeBody.Captain;
          expect(bend).toBeLessThan(0);
          if (forward) {
            const spine = pose[skeleton.bone('spine')];
            expect(bx * spine[0] + by * spine[3], `${clip.name} frame ${frame}, ${side} forearm`).toBeGreaterThan(0);
            if (clip === attack) expect(bx, `${clip.name} frame ${frame}, ${side} forearm on screen`).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it('seats Surtr’s weapon arm on the body through the entire swing', () => {
    const kind = kindOf(foe(Family.Fire, FoeBody.Surtr), MonsterRank.Guardian);
    const { skin, attack } = kind.dress(0, MonsterRank.Guardian), arm = skin.skeleton.bone('weapon-arm'), torso = skin.skeleton.bone('spine');
    const joint: Point = [skin.skeleton.restX[arm], skin.skeleton.restY[arm]];
    const motion = { swing: true, start: 5, contact: 6.3, heading: { x: 1, y: 0 } };
    const contact = bossDrawing(attack, motion, motion.contact);
    expect(contact).toBe(attack.markers.contact);
    expect(bossDrawing(attack, motion, 6.25)).toBeGreaterThan(contact - 5);
    expect(bossDrawing(attack, motion, 6.5)).toBeGreaterThan(contact);
    for (let frame = 0; frame <= attack.frames; frame++) {
      const pose = kind.bank.pose(attack, frame);
      expectPoint(at(pose[arm], joint), at(pose[torso], joint));
      if (frame === contact) {
        skin.pose(pose);
        expect(pose[arm]).not.toEqual(pose[torso]);
        expect(skin.node.children.some(piece => piece.matrix.every((value, i) => value === Math.fround(pose[arm][i])))).toBe(true);
      }
    }
    const rest = kind.bank.pose(attack, 0)[arm];
    kind.bank.pose(attack, attack.frames)[arm].forEach((value, i) => expect(value).toBeCloseTo(rest[i]));
  });

  it('lets Surtr’s sword arm hang and matches the rime giant’s stroke with his left hand', () => {
    const kind = kindOf(foe(Family.Fire, FoeBody.Surtr), MonsterRank.Guardian);
    const { skin, attack } = kind.dress(0, MonsterRank.Guardian), { skeleton } = skin;
    const rime = monsterKind(DungeonKind.GiantHall, MonsterRank.Guardian);
    const { skin: rimeSkin, attack: chop } = rime.dress(0, MonsterRank.Guardian);
    const upper = skeleton.bone('weapon-arm'), elbow = skeleton.bone('weapon-forearm'), wrist = skeleton.bone('weapon-grip'), torso = skeleton.bone('spine');
    const joint = (bone: number): Point => [skeleton.restX[bone], skeleton.restY[bone]];
    const length = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
    const reach = length(joint(upper), joint(elbow)) + length(joint(elbow), joint(wrist));
    const bladePitch = (pose: readonly Matrix[]) => {
      const [guardX, guardY] = at(pose[wrist], [-11.09, -62.01]);
      const [tipX, tipY] = at(pose[wrist], [-23.16, -99.984]);
      const [forwardX, , , forwardY] = pose[torso], x = tipX - guardX, y = tipY - guardY;
      return Math.atan2(forwardX * y - forwardY * x, forwardX * x + forwardY * y) * 180 / Math.PI;
    };
    expect(skeleton.restX[upper]).toBeLessThan(skeleton.restX[torso]);
    const idle = kind.bank.pose(kind.idle, 0);
    skin.pose(idle);
    const near = skeleton.bone('rest-arm');
    skin.node.children.at(-2)!.matrix.forEach((value, index) => expect(value).toBeCloseTo(idle[near][index], 4));
    const handDrop = (pose: readonly Matrix[]) => {
      const [sx, sy] = at(pose[upper], joint(upper)), [wx, wy] = at(pose[wrist], joint(wrist));
      return (wx - sx) * pose[torso][1] + (wy - sy) * pose[torso][4];
    };
    expect(attack.markers.contact).toBe(chop.markers.contact);
    for (const frame of [attack.markers.raised, attack.markers.contact]) {
      const reference = rime.bank.pose(chop, frame), { skeleton: rig } = rimeSkin;
      const [a, b, , c, d] = reference[rig.bone('hand.r')];
      const x = a * Math.cos(boughClubAngle) + b * Math.sin(boughClubAngle);
      const y = c * Math.cos(boughClubAngle) + d * Math.sin(boughClubAngle);
      const [forwardX, , , forwardY] = reference[rig.bone('spine')];
      const clubPitch = Math.atan2(forwardX * y - forwardY * x, forwardX * x + forwardY * y) * 180 / Math.PI;
      expect(bladePitch(kind.bank.pose(attack, frame))).toBeCloseTo(clubPitch, 2);
    }
    for (const clip of [kind.idle, kind.walk, attack]) {
      for (let frame = 0; frame <= clip.frames; frame++) {
        const pose = kind.bank.pose(clip, frame);
        expectPoint(at(pose[upper], joint(elbow)), at(pose[elbow], joint(elbow)));
        expectPoint(at(pose[elbow], joint(wrist)), at(pose[wrist], joint(wrist)));
        if (clip !== attack || frame === 0 || frame === clip.frames) {
          expect(handDrop(pose)).toBeGreaterThan(reach * 0.95);
          expect(bladePitch(pose)).toBeGreaterThan(5);
          expect(bladePitch(pose)).toBeLessThan(30);
          expect(at(pose[wrist], [surtrBlade.tip.x, surtrBlade.tip.y])[1]).toBeLessThan(-1);
        }
      }
    }
  });

  it('keeps the round-three body and gait in the head, hands, and sword variant', () => {
    const rank = MonsterRank.Guardian, reference = monsterKind(DungeonKind.GiantHall, rank), variant = rimeSurtrKind();
    const normal = reference.dress(0, rank), fire = variant.dress(0, rank);
    expect(variant.walk).toBe(reference.walk);
    expect(fire.attack).toBe(normal.attack);
    for (const clip of [variant.walk, fire.attack]) {
      for (const frame of [0, clip.frames / 2, clip.frames - 1]) {
        const before = reference.bank.pose(clip, frame), after = variant.bank.pose(clip, frame);
        for (const bone of ['hips', 'spine', 'chest', 'leg.l.1', 'leg.l.2', 'leg.r.1', 'leg.r.2'])
          expect(after[fire.skin.skeleton.bone(bone)]).toEqual(before[normal.skin.skeleton.bone(bone)]);
      }
    }
  });

  it('gives both of Surtr’s arms the same shoulder-to-elbow and elbow-to-wrist lengths', () => {
    const { at: leftShoulder, bend, nearArm } = sheets.fire.surtr.wield!;
    const [leftElbow, leftWrist] = bend!, [rightShoulder, rightElbow, rightWrist] = nearArm!;
    const length = (from: Point, to: Point) => Math.hypot(to[0] - from[0], to[1] - from[1]);
    expect(length(leftShoulder, leftElbow)).toBeCloseTo(length(rightShoulder, rightElbow), 2);
    expect(length(leftElbow, leftWrist)).toBeCloseTo(length(rightElbow, rightWrist), 2);
    expect(length(leftShoulder, leftElbow)).toBeCloseTo(length(leftElbow, leftWrist), 2);
  });

  it('walks with the rime giant’s narrow stance and swings the empty arm against its step', () => {
    const rank = MonsterRank.Guardian;
    const surtr = kindOf(foe(Family.Fire, FoeBody.Surtr), rank);
    const { skin: { skeleton } } = surtr.dress(0, rank);
    const rime = monsterKind(DungeonKind.GiantHall, rank).dress(0, rank).skin.skeleton;
    const stance = (rig: typeof skeleton) => {
      const l = rig.bone('leg.l.1'), r = rig.bone('leg.r.1');
      return (rig.restX[r] - rig.restX[l]) / -rig.restY[r];
    };
    expect(stance(skeleton)).toBeCloseTo(stance(rime), 1);
    const [, , wrist] = sheets.fire.surtr.wield!.nearArm!;
    const arm = skeleton.bone('rest-arm'), torso = skeleton.bone('spine');
    const shoulder: Point = [skeleton.restX[arm], skeleton.restY[arm]];
    const forward = (clip: RigClip, frame: number) => {
      const pose = surtr.bank.pose(clip, frame);
      const [sx, sy] = at(pose[torso], shoulder), [x, y] = at(pose[arm], wrist);
      expectPoint(at(pose[arm], shoulder), [sx, sy]);
      expect((x - sx) * pose[torso][1] + (y - sy) * pose[torso][4]).toBeGreaterThan(20);
      return (x - sx) * pose[torso][0] + (y - sy) * pose[torso][3];
    };
    const hanging = forward(surtr.idle, 0);
    expect(forward(surtr.walk, 0) - hanging).toBeGreaterThan(2);
    expect(forward(surtr.walk, surtr.walk.frames / 2) - hanging).toBeLessThan(-2);
  });

  it('plants Surtr’s two soles in turn with a connected outline on each leg', () => {
    const kind = kindOf(foe(Family.Fire, FoeBody.Surtr), MonsterRank.Guardian);
    const { skin } = kind.dress(0, MonsterRank.Guardian), { skeleton } = skin, { walk } = kind;
    const feet = [skeleton.bone('foot.l'), skeleton.bone('foot.r')];
    expect(walk.planted).toBe(true);
    const soles = (frame: number) => {
      const pose = kind.bank.pose(walk, frame);
      skin.pose(pose);
      return feet.map((foot, side) => {
        const x = skeleton.restX[foot], heel = at(pose[foot], [x - 3.1, 0]), toe = at(pose[foot], [x + 3.55, 0]);
        expect(heel[1]).toBeCloseTo(toe[1], 3);
        const outline = shapesOf(skin.node.children[side]);
        expect(outline).toHaveLength(1);
        const commands = outline[0].commands;
        expect(commands.filter(([verb]) => verb === 'M')).toHaveLength(1);
        const knotAt = (point: Point) => commands.findIndex(command =>
          command[0] === 'C' && Math.hypot(command[5] - point[0], command[6] - point[1]) < 0.001);
        const toeKnot = knotAt(toe), heelKnot = knotAt(heel);
        expect(toeKnot).toBeGreaterThan(1);
        expect(heelKnot).toBe(toeKnot + 1);
        // Each side reaches the sole from up the shin, without a low ankle knot that can fold in a step.
        for (const command of [commands[toeKnot - 1], commands[heelKnot + 1]]) {
          if (command[0] !== 'C') throw new Error('The shin should extend to the edge of the sole');
          expect(heel[1] - command[6]).toBeGreaterThan(1.5);
        }
        return heel[1];
      });
    };
    for (let frame = 0; frame < walk.frames; frame++) expect(Math.max(...soles(frame))).toBeCloseTo(0, 3);
    for (const height of soles(0)) expect(height).toBeCloseTo(0, 3);
    expect(soles(walk.frames / 4)[0]).toBeCloseTo(0, 3);
    expect(soles(walk.frames / 4)[1]).toBeLessThan(-1);
    expect(soles(walk.frames * 3 / 4)[0]).toBeLessThan(-1);
    expect(soles(walk.frames * 3 / 4)[1]).toBeCloseTo(0, 3);
  });

  it('keeps Surtr’s knee width while the outline takes only part of the shin’s turn', () => {
    const kind = kindOf(foe(Family.Fire, FoeBody.Surtr), MonsterRank.Guardian);
    const { skin, attack } = kind.dress(0, MonsterRank.Guardian), { skeleton } = skin;
    const turn = (matrix: Matrix) => Math.atan2(matrix[3], matrix[0]);
    for (const clip of [kind.walk, attack]) {
      for (let frame = 0; frame <= clip.frames; frame++) {
        const pose = kind.bank.pose(clip, frame);
        skin.pose(pose);
        for (const [index, side] of ['l', 'r'].entries()) {
          const thigh = turn(pose[skeleton.bone(`leg.${side}.1`)]), shin = turn(pose[skeleton.bone(`leg.${side}.2`)]);
          const commands = shapesOf(skin.node.children[index])[0].commands;
          const front = commands[2], back = commands.at(-3)!;
          if (front[0] !== 'C' || back[0] !== 'C') throw new Error('Expected two knee outline points');
          const dx = front[5] - back[5], dy = front[6] - back[6];
          expect(Math.atan2(dy, dx) - thigh).toBeCloseTo((shin - thigh) * 0.3, 3);
          expect(Math.hypot(dx, dy)).toBeCloseTo(6.3, 3);
        }
      }
    }
  });

  it('keeps the shadow under Surtr’s waist and out of his chest', () => {
    const kind = kindOf(foe(Family.Fire, FoeBody.Surtr), MonsterRank.Guardian);
    const { skin, attack } = kind.dress(0, MonsterRank.Guardian);
    const pose = kind.bank.pose(attack, attack.markers.raised);
    skin.pose(pose);
    const spine = pose[skin.skeleton.bone('spine')].map(Math.fround);
    const trunk = skin.node.children.filter(node => node.matrix.every((value, i) => value === spine[i]));
    const toneAt = (point: Point) => trunk.flatMap(shapesOf)
      .findLast(shape => covers(shape, point))?.color?.slice(0, 3);
    expect(toneAt([-0.9, -30.5])).toEqual(palette.ash.lit);
    expect(toneAt([-3.2, -28.2])).toEqual(palette.ash.lit);
    expect(toneAt([-3.2, -19])).toEqual(palette.ash.shade);
    expect(toneAt([3.2, -26.1])).toBeUndefined();
  });

  it('joins Surtr’s forearms across the wrists and draws the left hand over the handle', () => {
    const kind = kindOf(foe(Family.Fire, FoeBody.Surtr), MonsterRank.Guardian);
    const { skin, attack } = kind.dress(0, MonsterRank.Guardian), { skeleton } = skin;
    const art = shapesOf(skin.node), { guard } = surtrBlade;
    const forearm = skeleton.bone('weapon-forearm'), grip = skeleton.bone('weapon-grip'), nearArm = skeleton.bone('rest-arm');
    const joint = (bone: number): Point => [skeleton.restX[bone], skeleton.restY[bone]];
    const middle = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const pommel = art.findIndex(shape => shape.color?.slice(0, 3).join() === palette.wood.shade.join());
    expect(pommel).toBeGreaterThanOrEqual(0);
    const [, nearElbow, nearWrist] = sheets.fire.surtr.wield!.nearArm!;
    for (const clip of [kind.idle, kind.walk, attack]) {
      for (let frame = 0; frame <= clip.frames; frame++) {
        const pose = kind.bank.pose(clip, frame);
        skin.pose(pose);
        const outlines = skin.node.children.filter(shape => shape instanceof ShapeNode && shape.matrix === identity);
        const near = outlines.find(shape => covers(shape, at(pose[nearArm], middle(nearElbow, nearWrist))) &&
          covers(shape, at(pose[nearArm], nearWrist)));
        const far = outlines.find(shape => covers(shape, at(pose[forearm], middle(joint(forearm), joint(grip)))) &&
          covers(shape, at(pose[grip], joint(grip))));
        expect(near).toBeDefined();
        expect(art.indexOf(far!)).toBeGreaterThan(pommel);
        expect(art.indexOf(near!)).toBeGreaterThan(art.indexOf(far!));
        expect(covers(far!, at(pose[grip], [guard.x, guard.y]))).toBe(false);
      }
    }
  });

  it.each([true, false])('draws Surtr’s sword contact inside a held animation frame (swing: %s)', swing => {
    const look = foe(Family.Fire, FoeBody.Surtr), body = new SceneNode(), rank = MonsterRank.Guardian;
    const kind = kindOf(look, rank), { skin, attack } = kind.dress(32, rank);
    monsterBody(body, DungeonKind.Cave, 32, rank, false, look);
    const blade = shapesOf(body).find(shape => shape.color?.slice(0, 3).join() === palette.fire.lit.join())!;
    const boss = { swing, start: 4, contact: 5.3, heading: { x: 1, y: 0 } };
    const before = { walking: false, moved: 0, blow: -1, clock: 5.2, boss };
    const impact = kind.bank.pose(attack, attack.markers.contact)[skin.skeleton.bone('weapon-grip')];
    poseMonster(body, before, 1);
    expect(blade.matrix).not.toEqual(impact);
    poseMonster(body, { ...before, clock: 5.3 - 1e-7 }, 1);
    expect(blade.matrix).toEqual(impact);
  });

  it('moves the fire on Surtr’s blade during idle and keeps it on the sword grip', () => {
    const body = new SceneNode();
    monsterBody(body, DungeonKind.Cave, 0, MonsterRank.Guardian, false, foe(Family.Fire, FoeBody.Surtr));
    const shapes = shapesOf(body);
    const flame = shapes.find(shape => shape.color?.slice(0, 3).join() === palette.sea.lit.join())!;
    const blade = shapes.find(shape => shape.color?.slice(0, 3).join() === palette.fire.lit.join())!;
    const outline = flame.commands, edge = blade.commands;
    poseMonster(body, { walking: false, moved: 0, blow: -1, clock: 0.25 });
    expect(flame.commands).not.toEqual(outline);
    expect(blade.commands).toEqual(edge);
    expect(flame.matrix).toEqual(blade.matrix);
  });

  it('moves the rime giant’s hand and replaces its club while it swings a tree', () => {
    const body = new SceneNode();
    monsterBody(body, DungeonKind.GiantHall, 42, MonsterRank.Guardian);
    const hand = monsterHand(body), club = (body.children[0] as SceneNode).children.at(-2)!;
    expect(club.alpha).toBe(255);
    const boss = { swing: true, start: 4, contact: 5, heading: { x: 1, y: 0 } };
    poseMonster(body, { walking: false, moved: 0, blow: -1, clock: 5, boss, carryingTree: true });
    expect(monsterHand(body)).not.toEqual(hand);
    expect(club.alpha).toBe(0);
    poseMonster(body, { walking: false, moved: 0, blow: -1, clock: 6 });
    expect(club.alpha).toBe(255);
  });
});
