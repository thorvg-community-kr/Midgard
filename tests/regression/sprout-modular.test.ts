import { describe, expect, it } from 'vitest';
import type { ThorVGNamespace } from '@thorvg/webcanvas';
import { mixTone, palette } from '../../packages/content/src/midgard-palette';
import { contains, overlaps, segmentDistance, type Point } from '../../packages/engine/src/geometry';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { choosePerk } from '../../packages/engine/src/odin-perks';
import { Activity } from '../../packages/engine/src/person';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { unitTypes } from '../../packages/engine/src/unit-types';
import { harvestTiming } from '../../packages/engine/src/work-timing';
import { beginConstructionStroke } from '../../packages/engine/src/work-stroke';
import { SceneNode, ShapeNode } from '../../packages/native-renderer/src/paint';
import { sproutCrowdInks, sproutModules, showSproutModule, sproutModuleMatrix, sproutModulePath, type SproutModule } from '../../packages/native-renderer/src/sprout-modular-art';
import { distantContour } from '../../packages/native-renderer/src/sprout-curves';
import { ModularSproutFigure } from '../../packages/native-renderer/src/sprout-modular-figure';
import { ModularSproutMotion, sproutBones, sproutSockets } from '../../packages/native-renderer/src/sprout-modular-motion';
import { pilotPortrait, sproutPortraits } from '../../packages/native-renderer/src/sprout-modular-portrait';
import { batchSprouts, SproutBatch } from '../../packages/native-renderer/src/sprout-batches';
import { cuePhase, cueTo, keyPose, mixPose, newPose, sampleClip } from '../../packages/native-renderer/src/sprout-skeleton';
import { moveSprout, sproutLook } from '../../packages/native-renderer/src/world-sprouts';
import { WorldRendererState } from '../../packages/native-renderer/src/world-renderer-state';

const look = { person: pilotPortrait, tree: 0 };
const motion = new ModularSproutMotion();
const pose = newPose();
const nearLeg = sproutBones.bone('near-leg'), farLeg = sproutBones.bone('far-leg');
const farHand = sproutBones.bone('far-hand');
const footHeights = () => [
  motion.frame.carry(nearLeg, -17, -5).y,
  motion.frame.carry(farLeg, 14, -5).y,
];
const outlineOf = (points: readonly number[]): Point[] => {
  const outline: Point[] = [];
  for (let i = 0; i < points.length - 2; i += 2)
    outline.push({ x: points[i], y: points[i + 1] });
  return outline;
};

describe('the modular tree child', () => {
  it('selects a left-hand rig and individual pick body for each type through the world renderer', () => {
    const seed = 1, town = newOdinTown(seed), at = town.world.camp();
    choosePerk(town, 'type:warrior');
    choosePerk(town, 'units:shields');
    const state = new WorldRendererState({} as ThorVGNamespace);
    state.sceneView = true;
    state.rows = Array.from({ length: 256 }, () => new SceneNode());
    const view = { x: -100, y: -100, w: 200, h: 200 };
    const portraits = new Set<number>();
    for (const { id } of unitTypes) {
      const person = makeSprout(town, 0, at, id);
      person.activity = id === 'worker' ? Activity.Roadwork : Activity.Fighting;
      person.ready = town.clock() + 1;
      if (id === 'worker') beginConstructionStroke(town, person, 0, at, 'laying');
      moveSprout(state, town, person, 0, view, state.rows.length, undefined);
      const sprite = state.sprouts.get(person.id)!;
      const appearance = sproutLook(person, seed);
      portraits.add(appearance.person);
      expect(sprite.figure).toBeInstanceOf(ModularSproutFigure);
      expect(sprite.figure.primary).toBe('left');
      expect(sprite.wears.type).toBe(id);
      expect(sprite.pick.body).toEqual([sprite.figure.root]);
      if (id === 'mage') expect(sprite.clip).toBe('cast');
      if (id === 'archer') expect(sprite.clip).toBe('bow');
      if (id === 'breaker') expect(sprite.clip).toBe('maul');
      if (id === 'worker') expect(sprite.clip).toBe('dig');
      if (id === 'warrior' || id === 'breaker') expect(sprite.wears.shield).toBe('wood');
    }
    expect(portraits.size).toBeGreaterThan(1);
  });

  it.each([4, 0.8])('mounts the training cape on the standing archer at zoom %s', zoom => {
    const town = newOdinTown(1), at = town.world.camp();
    const state = new WorldRendererState({} as ThorVGNamespace);
    state.sceneView = true;
    state.view.zoom = zoom;
    state.rows = Array.from({ length: 256 }, () => new SceneNode());
    const view = { x: -100, y: -100, w: 200, h: 200 };
    expect(choosePerk(town, 'type:archer')).toBe(true);
    const archer = makeSprout(town, TreeSpecies.GreenFir, at, 'archer');
    const draw = () => moveSprout(state, town, archer, 0, view, state.rows.length, undefined);
    const outlineCount = (scene: SceneNode): number => scene.children.reduce((sum, node) => {
      if (node instanceof SceneNode) return sum + outlineCount(node);
      return sum + (node instanceof ShapeNode ? (node.rings?.count ?? 1) : 0);
    }, 0);

    draw();
    draw();
    const sprite = state.sprouts.get(archer.id)!;
    if (zoom < 1) expect(sprite.resting).not.toBe('');
    const before = outlineCount(sprite.paint);
    expect(choosePerk(town, 'units:archer')).toBe(true);
    draw();
    expect(state.sprouts.get(archer.id)).toBe(sprite);
    expect(outlineCount(sprite.paint)).toBe(before + 2);
    expect(makeSprout(town, TreeSpecies.SnowTree, at, 'archer').unitStats?.trained).toBe(true);
  });

  it('assembles both presentations and the twelve hairstyles on the same waist seam', () => {
    const portraits = new Set<string>();
    for (const [person, preset] of sproutPortraits.entries()) {
      portraits.add(preset.presentation);
      for (const { id: type } of unitTypes) {
        const modules = sproutModules({ person, type, tree: person % 4 }, null, 'wood', null);
        const skirt = modules.find(part => part.name === 'hem')!;
        const belt = modules.find(part => part.name === 'belt')!;
        expect(skirt.path.slice(0, 14)).toEqual(belt.path.slice(0, 14));
        expect(skirt.path.slice(-8)).toEqual(belt.path.slice(-8));
        expect(modules.filter(part => part.name === 'eye')).toHaveLength(1);
        expect(modules.filter(part => part.name === 'ear').length).toBeLessThanOrEqual(1);
        expect(modules.every(part => part.commands.at(-1)?.[0] === 'Z')).toBe(true);
        const figure = new ModularSproutFigure({ person, type, tree: person % 4 }, 'crowd');
        expect(figure.root.children.length).toBeLessThanOrEqual(7);
      }
    }
    expect(portraits).toEqual(new Set(['male', 'female']));
    expect(sproutModules({ person: 5, tree: 0 }, null, 'wood', null).some(part => part.name === 'beard')).toBe(true);
    expect(sproutModules({ person: 10, tree: 0 }, null, 'wood', null).some(part => part.name === 'moustache')).toBe(true);
  });

  it('gives the female figure a compact bodice and a full hem', () => {
    const [male, female] = [0, 4].map(person => sproutModules({ ...look, person }, null, 'wood', null));
    const width = (parts: SproutModule[], name: string) => {
      const x = parts.find(part => part.name === name)!.contour.filter((_, i) => i % 2 === 0);
      return Math.max(...x) - Math.min(...x);
    };
    for (const name of ['bodice', 'belt', 'shoulder-cape', 'near-sleeve', 'far-sleeve'])
      expect(width(female, name)).toBeLessThan(width(male, name) * .85);
    expect(width(female, 'hem')).toBeGreaterThanOrEqual(width(male, 'hem'));
    for (const name of ['bodice', 'belt', 'shoulder-cape', 'cape-tail', 'near-sleeve', 'far-sleeve'])
      expect(female.find(part => part.name === name)!.commands).toHaveLength(male.find(part => part.name === name)!.commands.length);
    const standard = new ModularSproutMotion('left', 'male'), compact = new ModularSproutMotion('left', 'female');
    for (const motion of [standard, compact]) motion.sample(newPose(), null, false);
    const head = sproutBones.bone('head');
    expect(compact.frame.joint(head).y).toBeGreaterThan(standard.frame.joint(head).y + 5);
    expect(compact.frame.joint(nearLeg)).toEqual(standard.frame.joint(nearLeg));
  });

  it('opens the short male hem below the belt and retains the longer trimmed skirt on female figures', () => {
    for (const { id: type } of unitTypes) {
      const [male, female] = [0, 4].map(person => sproutModules({ ...look, type, person }, null, 'wood', null));
      const hemOf = (parts: SproutModule[]) => outlineOf(parts.find(part => part.name === 'hem')!.contour);
      const [split, skirt] = [hemOf(male), hemOf(female)];
      expect(male.some(part => part.name === 'hem-facing')).toBe(false);
      expect(female.some(part => part.name === 'hem-facing')).toBe(true);
      const lining = male.find(part => part.name === 'hem-lining')!;
      expect(contains(outlineOf(lining.contour), { x: 3, y: -52 })).toBe(true);
      expect(contains(outlineOf(lining.contour), { x: 3, y: -9 })).toBe(false);
      expect(Math.max(...split.map(point => point.y))).toBeLessThan(Math.max(...skirt.map(point => point.y)) - 5);
      expect(contains(split, { x: 3, y: -68 })).toBe(true);
      expect(contains(split, { x: 3, y: -52 })).toBe(false);
      expect(contains(skirt, { x: 3, y: -52 })).toBe(true);
      for (const x of [-18, 19]) expect(contains(split, { x, y: -52 })).toBe(true);
    }
  });

  it.each([0, 4])('keeps white cloth as the base and dyes the cloth and portrait %i’s shield by kind, not by tree', person => {
    // The user, 2026-12-01: "just make the clothes' colour differ by branch, to tell them apart."
    const dyes = [
      ['worker', palette.soil],
      ['warrior', palette.madder],
      ['archer', palette.pine],
      ['mage', palette.heather],
      ['breaker', palette.ochre],
    ] as const;
    for (const [type, dye] of dyes) {
      const wears = { ...look, person, type, shield: type === 'warrior' ? 'wood' as const : null };
      const parts = sproutModules(wears, 'axe', 'wood', null);
      const ink = (name: string) => parts.find(part => part.name === name)?.ink;
      const crowd = sproutCrowdInks(wears, 'axe', 'wood');
      expect(ink('hem')).toEqual(palette.folkOat.lit);
      expect(ink('near-sleeve')).toEqual(palette.folkOat.lit);
      expect(ink('far-sleeve')).toEqual(palette.folkOat.shade);
      expect(ink('bodice')).toEqual(dye.lit);
      expect(crowd[parts.find(part => part.name === 'bodice')!.rank]).toEqual(dye.lit);
      const trim = parts.find(part => part.name === 'hem-facing');
      if (person === 4) expect(trim?.ink).toEqual(dye.shade);
      if (type !== 'archer') expect(ink('shoulder-cape')).toEqual(dye.shade);
      expect(crowd[parts.find(part => part.name === 'hem')!.rank]).toEqual(palette.folkOat.lit);
      if (wears.shield) {
        const face = parts.find(part => part.name === 'shield-face' && part.visibility === 'shield')!;
        expect(face.ink).toEqual(mixTone(palette.folkOat.shade, dye.shade, .72));
        expect(ink('shield-rim')).toEqual(palette.folkLeather.shade);
        expect(crowd[face.rank]).toEqual(face.ink);
      }
    }
    // Children of every tree, one kind: one dye.
    const town = newOdinTown(1), at = town.world.camp();
    const trees = [TreeSpecies.GreenFir, TreeSpecies.RussetFir, TreeSpecies.SnowTree, TreeSpecies.Snag];
    const cloth = new Set(trees.map(tree => sproutModules(sproutLook(makeSprout(town, tree, at, 'mage'), 1), null, 'wood', null)
      .find(part => part.name === 'bodice')!.ink.join()));
    expect([...cloth]).toEqual([palette.heather.lit.join()]);
  });

  it('shows the warrior with a shield and spear and gives the staff and shovel distinct shapes', () => {
    const warrior = { person: 3, tree: 0, type: 'warrior' as const, shield: 'wood' as const };
    const spear = sproutModules(warrior, 'spear', 'wood', null);
    const shield = spear.find(part => part.visibility === 'shield')!;
    motion.sample(keyPose(pose, 'spear-thrust'), 'spear', true);
    expect(showSproutModule(shield, motion)).toBe(true);
    const grip = motion.frame.joint(sproutSockets.left);
    const toolAt = motion.frame.carry(sproutSockets.tool, 0, 0);
    expect(Math.hypot(toolAt.x - grip.x, toolAt.y - grip.y)).toBeLessThan(.001);
    const staff = sproutModules({ ...look, type: 'mage' }, 'staff', 'iron', null);
    expect(staff.some(part => part.name === 'staff-collar')).toBe(true);
    const tool = (item: string) => sproutModules(look, item, 'wood', null).find(part => part.name === 'tool-head')!.path;
    expect(tool('shovel')).not.toEqual(tool('pick'));
  });

  it('keeps the game weapon on the left wrist and its shield on the right wrist', () => {
    const rig = new ModularSproutMotion();
    const warrior = { ...look, type: 'warrior' as const, shield: 'wood' as const };
    const parts = sproutModules(warrior, 'spear', 'wood', null);
    const shield = parts.find(part => part.visibility === 'shield')!;
    expect(shield.binding).toBe(sproutSockets.right);
    const tool = parts.find(part => part.name === 'haft')!;
    const torso = parts.find(part => part.name === 'bodice')!;
    for (const name of ['far-sleeve', 'far-hand']) {
      const arm = parts.find(part => part.name === name)!;
      expect(parts.indexOf(arm)).toBeLessThan(parts.indexOf(tool));
      expect(arm.rank).toBeLessThan(tool.rank);
    }
    expect(parts.indexOf(tool)).toBeLessThan(parts.indexOf(torso));
    expect(tool.rank).toBeLessThan(torso.rank);
    expect(shield.rank).toBeGreaterThan(torso.rank);
    const figure = new ModularSproutFigure(warrior, 'crowd');
    figure.hold('spear');
    figure.pose(newPose());
    expect(figure.root.children.length).toBeLessThanOrEqual(7);
    for (const [clip, item] of [['thrust', 'spear'], ['cut', 'sword'], ['bow', 'bow'], ['cast', 'staff'], ['maul', 'club'], ['dig', 'shovel']]) {
      for (let i = 0; i <= 24; i++) {
        const run = sampleClip(newPose(), 'run', i % 12 / 12, true, i >= 12);
        const action = sampleClip(newPose(), clip, i / 24);
        for (const step of [run, action, mixPose(newPose(), run, action, .5)]) {
          rig.sample(step, item, item === 'spear' || item === 'sword');
          const wrist = rig.frame.joint(sproutSockets.left);
          const grip = rig.frame.carry(sproutSockets.tool, 0, 0);
          expect(Math.hypot(grip.x - wrist.x, grip.y - wrist.y)).toBeLessThan(.001);
          const cuff = rig.frame.carry(sproutBones.bone('far-sleeve'), ...sproutSockets.far);
          expect(Math.hypot(cuff.x - wrist.x, cuff.y - wrist.y)).toBeLessThan(.001);
        }
      }
    }
    rig.sample(keyPose(pose, 'spear-thrust'), 'spear', true);
    expect(showSproutModule(shield, rig)).toBe(true);
  });

  it.each(['right', 'left'] as const)('hides the %s-hand rig’s shield grip while the shield is carried', (primary) => {
    const motion = new ModularSproutMotion(primary);
    const dressed = { ...look, shield: 'wood' as const };
    const offhand = primary === 'left' ? 'near-hand' : 'far-hand';
    const visible = (item: string, pose: ReturnType<typeof newPose>) => {
      motion.sample(pose, item, true);
      return sproutModules(dressed, item, 'wood', null, true, primary).filter(part => showSproutModule(part, motion));
    };
    const carried = visible('axe', newPose());
    expect(carried.some(part => part.name === offhand)).toBe(false);
    expect(carried.some(part => part.visibility === 'shield')).toBe(true);
    if (primary === 'left') {
      const covered = ['shield-rim', 'shoulder-cape', 'cape-tail'];
      for (const pose of [newPose(), sampleClip(newPose(), 'walk', .25), keyPose(newPose(), 'axe-strike')]) {
        const shapes = visible('axe', pose);
        const elbow = motion.frame.carry(sproutBones.bone('near-sleeve'), -41, -80);
        const covers = (part: SproutModule) => {
          const points = distantContour(sproutModulePath(part, motion));
          const outline = Array.from({ length: points.length / 2 - 1 }, (_, i) =>
            motion.frame.carry(part.binding as number, points[2 * i], points[2 * i + 1]));
          return contains(outline, elbow);
        };
        expect(covers(shapes.find(part => part.name === 'near-sleeve')!), pose.clip).toBe(true);
        expect(shapes.filter(part => covered.includes(part.name)).some(covers), pose.clip).toBe(false);
      }
    }
    const stowed = visible('shovel', sampleClip(newPose(), 'dig', .56));
    expect(stowed.some(part => part.name === offhand)).toBe(true);
    expect(stowed.some(part => part.name === 'shield-face' && part.visibility === 'stowed')).toBe(true);
  });

  it.each(['right', 'left'] as const)('plants the %s-hand shovel at ground height on the roadwork cue', (primary) => {
    const motion = new ModularSproutMotion(primary);
    const blade = sproutModules(look, 'shovel', 'wood', null).find(part => part.name === 'tool-head')!;
    const lowest = (phase: number) => {
      motion.sample(sampleClip(pose, 'dig', phase), 'shovel', false);
      let y = -Infinity;
      for (let i = 0; i < blade.contour.length; i += 2)
        y = Math.max(y, motion.frame.carry(sproutSockets.tool, blade.contour[i], blade.contour[i + 1]).y);
      return y;
    };
    expect(lowest(.3)).toBeLessThan(-10);
    expect(Math.abs(lowest(cuePhase('dig')))).toBeLessThan(4);
  });

  it.each(['right', 'left'] as const)('keeps %s-hand tools clear of all twelve faces through travel and work transitions', (primary) => {
    const options = [['spear', 'thrust', 'warrior', 'wood'], ['staff', 'cast', 'mage', null],
      ['shovel', 'dig', 'worker', null]] as const;
    const headParts = new Set(['face', 'hair', 'beard', 'moustache', 'headgear', 'crown', 'temple']);
    for (const [item, clip, type, shield] of options) {
      for (const [person, { presentation }] of sproutPortraits.entries()) {
        const motion = new ModularSproutMotion(primary, presentation);
        const projected = (part: SproutModule) => Array.from({ length: part.contour.length / 2 - 1 }, (_, i) =>
          motion.frame.carry(part.binding as number, part.contour[2 * i], part.contour[2 * i + 1]));
        const modules = sproutModules({ person, tree: 0, type, shield }, item, 'wood', null, undefined, primary);
        const head = modules.filter(part => headParts.has(part.name));
        const tool = modules.filter(part => part.name === 'haft' || part.name === 'tool-head');
        for (let frame = 0; frame <= 32; frame++) {
          const run = sampleClip(newPose(), 'run', (frame % 16) / 16, true, frame >= 16);
          const work = sampleClip(newPose(), clip, frame / 32);
          for (const p of [run, work, mixPose(newPose(), run, work, .35), mixPose(newPose(), run, work, .7)]) {
            motion.sample(p, item, !!shield);
            const outlines = head.map(projected);
            const hitsHead = tool.some(part => {
              const outline = projected(part);
              return outlines.some(near => overlaps(outline, near));
            });
            expect(hitsHead, `${item}, portrait ${person}, ${p.clip} frame ${frame}, blend ${p.blend}`).toBe(false);
          }
        }
      }
    }
  });

  it('retains each rigid cubic path and bends the hem in front of the legs', () => {
    const figure = new ModularSproutFigure(look);
    const nodes = [...figure.root.children] as SceneNode[];
    const shapes = nodes.flatMap(node => node.children as ShapeNode[]);
    const commands = shapes.map(shape => shape.commands);
    const versions = shapes.map(shape => shape.pathVersion);
    const modules = sproutModules(look, null, 'wood', null);
    const index = (name: string) => modules.findIndex(part => part.name === name);
    expect(index('near-leg')).toBeLessThan(index('hem'));
    expect(index('far-sleeve')).toBeLessThan(index('bodice'));
    expect(index('near-sleeve')).toBeGreaterThan(index('bodice'));
    expect(index('cape-tail')).toBeGreaterThan(index('near-sleeve'));
    expect(index('cape-tail')).toBeLessThan(index('shoulder-cape'));
    expect(index('shoulder-cape')).toBeGreaterThan(index('bodice'));
    expect(index('hair')).toBeLessThan(index('face'));
    expect(index('face')).toBeLessThan(index('eye'));
    expect(modules).toHaveLength(16);
    expect(sproutModules(look, null, 'wood', null, false)).toHaveLength(14);
    expect(commands.reduce((sum, path) => sum + path.length, 0)).toBeLessThanOrEqual(132);
    const before = nodes.map(node => node.matrix);
    for (const at of [0, .19, .5, .82, 1]) figure.pose(sampleClip(pose, 'run', at));
    expect(figure.root.children).toEqual(nodes);
    for (const [i, shape] of shapes.entries()) {
      if (modules[i].drape) expect(shape.pathVersion).toBeGreaterThan(versions[i]);
      else {
        expect(shape.commands).toBe(commands[i]);
        expect(shape.pathVersion).toBe(versions[i]);
      }
    }
    expect(nodes.some((node, i) => node.matrix !== before[i])).toBe(true);
  });

  it('exchanges the run legs without a seam and lands a jump on both feet', () => {
    motion.sample(sampleClip(pose, 'run', 1), null, false);
    const end = [...motion.frame.matrices];
    motion.sample(sampleClip(pose, 'run', 0, true, true), null, false);
    expect([...motion.frame.matrices]).toEqual(end);
    motion.sample(keyPose(pose, 'run-catch'), null, false);
    expect(Math.max(...footHeights())).toBeCloseTo(-5, 4);
    motion.sample(keyPose(pose, 'run-flight'), null, false);
    expect(Math.max(...footHeights())).toBeLessThan(-12);
    motion.sample(keyPose(pose, 'hop-air'), null, false);
    expect(Math.max(...footHeights())).toBeLessThan(-30);
    motion.sample(keyPose(pose, 'hop-land'), null, false);
    for (const y of footHeights()) expect(y).toBeCloseTo(-5, 4);
  });

  it.each(['male', 'female'] as const)('plants both feet as the %s figure sits and breathes', presentation => {
    const motion = new ModularSproutMotion('left', presentation);
    const hips = sproutBones.bone('hips');
    motion.sample(newPose(), 'axe', false);
    const standing = motion.frame.joint(hips).y;
    for (const phase of [0, .25, .5, .75, 1]) {
      motion.sample(sampleClip(newPose(), 'sit', phase), 'axe', true);
      expect(motion.frame.joint(hips).y - standing).toBeGreaterThan(40);
      expect(motion.frame.carry(nearLeg, -17, -5).y).toBeCloseTo(-5, 4);
      expect(motion.frame.carry(farLeg, 14, -5).y).toBeCloseTo(-5, 4);
      expect(motion.shieldBack).toBe(true);
    }
  });

  it.each([0, 4])('covers portrait %i’s shoulders and hips throughout travel, jumping, and chopping', person => {
    const look = { person, tree: 0 };
    const presentation = sproutPortraits[person].presentation;
    const motion = new ModularSproutMotion('left', presentation);
    const modules = new Map(sproutModules(look, 'axe', 'wood', null).map(part =>
      [part.name, { part, outline: outlineOf(part.contour) }]));
    let fittedHem: Point[];
    const fit = () => fittedHem = outlineOf(distantContour(sproutModulePath(modules.get('hem')!.part, motion)));
    const covers = (name: string, joint: Point): boolean => {
      const { part, outline } = modules.get(name)!;
      const [a, b, x, c, d, y] = sproutModuleMatrix(part.binding, motion);
      const det = a * d - b * c, dx = joint.x - x, dy = joint.y - y;
      const fitted = name === 'hem' ? fittedHem : part.drape ? outlineOf(distantContour(sproutModulePath(part, motion))) : outline;
      return contains(fitted, { x: (d * dx - b * dy) / det, y: (a * dy - c * dx) / det });
    };
    const shoulders = [sproutBones.bone('near-sleeve'), sproutBones.bone('far-sleeve')];
    const waist = sproutBones.bone('hem'), torso = sproutBones.bone('torso');
    const wrists = [sproutBones.bone('near-hand'), farHand];
    for (const clip of ['walk', 'run', 'hop', 'axe'])
      for (let i = 0; i <= 24; i++) {
        motion.sample(sampleClip(pose, clip, i / 24, clip !== 'hop'), clip === 'axe' ? 'axe' : null, false);
        fit();
        const at = `${clip} · ${i}/24`;
        expect(motion.frame.joint(waist), at).toEqual(motion.frame.joint(torso));
        const shoulderCape = motion.frame.joint(sproutBones.bone('cape'));
        expect(shoulderCape, at).toEqual(motion.frame.joint(shoulders[0]));
        expect(covers('cape-tail', shoulderCape), at).toBe(true);
        for (const [side, shoulder] of shoulders.entries()) {
          expect(covers('bodice', motion.frame.joint(shoulder)), at).toBe(true);
          const cuff = motion.frame.carry(shoulder, ...motion.cuffs[side]), hand = motion.frame.joint(wrists[side]);
          expect(Math.hypot(cuff.x - hand.x, cuff.y - hand.y), at).toBeLessThan(.001);
        }
        for (const hip of [nearLeg, farLeg]) {
          expect(covers('hem', motion.frame.joint(hip)), at).toBe(true);
          if (presentation === 'male') {
            const thigh = motion.frame.carry(hip, sproutBones.restX[hip], -50);
            expect(covers('hem', thigh), at).toBe(true);
          }
        }
      }
    motion.sample(newPose(), null, false);
    fit();
    for (const [leg, x] of [['near-leg', -17], ['far-leg', 14]] as const) {
      const exposed = Array.from({ length: 62 }, (_, i) => ({ x, y: i - 62 }))
        .filter(point => covers(leg, point) && !covers('hem', point));
      expect(exposed.length).toBeGreaterThan(0);
      expect(exposed.every(point => point.y > (presentation === 'male' ? -15 : -8))).toBe(true);
    }
    if (presentation === 'male') return;
    // Only the toes can emerge as the skirt lifts during both running steps and the jump.
    for (const clip of ['run', 'hop']) {
      for (let frame = 0; frame < 64; frame++) {
        const running = clip === 'run';
        motion.sample(sampleClip(pose, clip, running ? frame % 32 / 32 : frame / 63, running, running && frame >= 32), null, false);
        fit();
        for (const [leg, x] of [[nearLeg, -17], [farLeg, 14]] as const) {
          for (const y of [-52, -44, -36, -28, -21]) {
            const point = motion.frame.carry(leg, x, y);
            expect(covers('hem', point), `${clip} frame ${frame}, leg ${leg}, height ${y}`).toBe(true);
          }
          for (const point of modules.get(sproutBones.names[leg])!.outline) {
            if (point.y >= -21) continue;
            const moved = motion.frame.carry(leg, point.x, point.y);
            expect(covers('hem', moved), `${clip} frame ${frame}, leg ${leg}, edge at ${point.y}`).toBe(true);
          }
        }
      }
    }
  });

  it('pins both belt edges in the bodice and skirt while the front hem lifts on a jump', () => {
    const parts = sproutModules(look, null, 'wood', null);
    const cubics = (name: string) => {
      const { path } = parts.find(part => part.name === name)!;
      return Array.from({ length: (path.length - 2) / 6 }, (_, k) => path.slice(k * 6, k * 6 + 8));
    };
    const [top, right, , left] = cubics('belt');
    const bodice = cubics('bodice');
    const skirt = parts.find(part => part.name === 'hem')!;
    expect(bodice).toContainEqual(left);
    expect(bodice).toContainEqual(right);
    for (const clip of ['run', 'hop', 'axe'])
      for (let i = 0; i <= 24; i++) {
        motion.sample(sampleClip(pose, clip, i / 24, clip !== 'hop'), null, false);
        const hem = sproutModulePath(skirt, motion);
        expect(hem.slice(0, 8)).toEqual(top);
        expect(hem.slice(6, 14)).toEqual(right);
        expect(hem.slice(-8)).toEqual(left);
      }
    motion.sample(keyPose(pose, 'hop-air'), null, false);
    const hem = sproutBones.bone('hem'), front = motion.frame.carry(hem, 44, -26), back = motion.frame.carry(hem, -45, -27);
    expect(front.y).toBeLessThan(back.y - 12);
    motion.sample(keyPose(pose, 'hop-land'), null, false);
    expect(Math.abs(motion.frame.carry(hem, 44, -26).y - motion.frame.carry(hem, -45, -27).y)).toBeLessThan(4);
  });

  it.each([0, 4])('keeps portrait %i’s cape seam fixed when the sleeve lifts and the tail follows through', person => {
    const look = { person, tree: 0 };
    const figure = new ModularSproutFigure(look);
    const parts = sproutModules(look, null, 'wood', null);
    const nodes = figure.root.children as SceneNode[];
    const mounted = nodes.flatMap(node => (node.children as ShapeNode[]).map(shape => ({ node, shape })));
    const front = mounted[parts.findIndex(part => part.name === 'shoulder-cape')];
    const tail = mounted[parts.findIndex(part => part.name === 'cape-tail')];
    const atRest = tail.shape.commands.slice(3);
    const running = sampleClip(newPose(), 'run', .83, true, true);
    const jumping = sampleClip(newPose(), 'hop', .39, false);
    const poses = [
      ...Array.from({ length: 16 }, (_, i) => sampleClip(newPose(), 'run', i % 8 / 8, true, i >= 8)),
      ...Array.from({ length: 18 }, (_, i) => sampleClip(newPose(), 'hop', i / 18, false)),
      ...Array.from({ length: 26 }, (_, i) => sampleClip(newPose(), 'axe', i / 26)),
      ...Array.from({ length: 17 }, (_, i) => mixPose(newPose(), running, jumping, i / 16)),
    ];
    let bends = false;
    for (const p of poses) {
      figure.pose(p);
      expect(tail.node.matrix, p.clip).toEqual(front.node.matrix);
      expect(tail.shape.commands.slice(0, 3), p.clip).toEqual(front.shape.commands.slice(0, 3));
      bends ||= tail.shape.commands.slice(3).some((command, i) =>
        command.some((value, j) => value !== atRest[i][j]));
    }
    expect(bends).toBe(true);
  });

  it.each([0, 4])('covers portrait %i’s near sleeve through both running steps', person => {
    const look = { person, tree: 0 };
    const motion = new ModularSproutMotion('left', sproutPortraits[person].presentation);
    const parts = sproutModules(look, null, 'wood', null);
    const outline = (name: string) => {
      const part = parts.find(part => part.name === name)!;
      const points = Array.from({ length: part.contour.length / 2 - 1 }, (_, i) =>
        ({ x: part.contour[i * 2], y: part.contour[i * 2 + 1] }));
      expect(typeof part.binding).toBe('number');
      return { bone: part.binding as number, points };
    };
    const sleeve = outline('near-sleeve'), cape = outline('shoulder-cape'), hair = outline('hair');
    const tail = parts.find(part => part.name === 'cape-tail')!;
    motion.sample(newPose(), null, false);
    const crownY = motion.frame.joint(sleeve.bone).y + 8;
    const crown = sleeve.points.filter(point => point.y <= crownY);
    const posed = (bone: number, points: readonly Point[]) =>
      points.map(point => motion.frame.carry(bone, point.x, point.y));
    for (let i = 0; i < 128; i++) {
      motion.sample(sampleClip(pose, 'run', (i % 64) / 64, true, i >= 64), null, false);
      const panel = posed(cape.bone, cape.points), head = posed(hair.bone, hair.points);
      const fold = distantContour(sproutModulePath(tail, motion));
      const tailOutline = Array.from({ length: fold.length / 2 - 1 }, (_, n) =>
        motion.frame.carry(tail.binding as number, fold[n * 2], fold[n * 2 + 1]));
      for (const point of posed(sleeve.bone, crown))
        expect([panel, tailOutline, head].some(part => contains(part, point)), `Run at ${i}/128`).toBe(true);
    }
  });

  it.each(['right', 'left'] as const)('holds the short axe in the %s hand through movement and contact', (primary) => {
    const motion = new ModularSproutMotion(primary);
    const gripBone = sproutSockets[primary];
    const freeBone = primary === 'left' ? sproutSockets.right : sproutSockets.left;
    const blade = sproutModules(look, 'axe', 'wood', null, undefined, primary).find(part => part.name === 'tool-head')!;
    let edge = 0;
    for (let i = 2; i < blade.contour.length; i += 2)
      if (Math.abs(blade.contour[i + 1]) > Math.abs(blade.contour[edge + 1])) edge = i;
    const edgeFromShaft = () => {
      const tip = motion.frame.carry(sproutSockets.tool, blade.contour[edge], blade.contour[edge + 1]);
      const shaft = motion.frame.carry(sproutSockets.tool, blade.contour[edge], 0);
      return { x: tip.x - shaft.x, y: tip.y - shaft.y };
    };
    const at = harvestTiming.impact / 1.2;
    const contact = sampleClip(newPose(), 'axe', cueTo('axe', at, at));
    const checkGrip = (sample: ReturnType<typeof newPose>, context: string) => {
      motion.sample(sample, null, false);
      const freeHand = motion.frame.joint(freeBone);
      motion.sample(sample, 'axe', false);
      const grip = motion.frame.carry(sproutSockets.tool, 0, 0);
      const end = motion.frame.carry(sproutSockets.tool, 34.4, 0);
      const heel = motion.frame.carry(sproutSockets.tool, -16, 0);
      const hand = motion.frame.joint(gripBone);
      expect(Math.hypot(hand.x - grip.x, hand.y - grip.y), context).toBeLessThan(.0001);
      expect(motion.frame.joint(freeBone)).toEqual(freeHand);
      expect(segmentDistance(freeHand, heel, end), context).toBeGreaterThan(9);
      if (primary === 'left') {
        const leading = edgeFromShaft();
        if (['idle', 'walk', 'carry'].includes(sample.clip) && !sample.previous) {
          expect(Math.abs(leading.x), context).toBeLessThan(3);
          expect(leading.y, context).toBeGreaterThan(15);
        } else expect(leading.x, context).toBeGreaterThan(1);
      }
    };
    for (const clip of ['idle', 'walk', 'carry', 'run', 'hop', 'axe'])
      for (let i = 0; i <= 24; i++)
        checkGrip(sampleClip(pose, clip, i / 24, clip !== 'hop', clip === 'run'), `${clip} at ${i}/24`);
    for (const blend of [0, .25, .5, .75, 1]) {
      checkGrip(mixPose(pose, keyPose(newPose(), 'run-flight'), contact, blend), `Blend at ${blend}`);
    }
    const grip = motion.frame.carry(sproutSockets.tool, 0, 0);
    const axeEnd = motion.frame.carry(sproutSockets.tool, 34.4, 0);
    expect(axeEnd.x).toBeGreaterThan(grip.x + 20);
    const leading = edgeFromShaft();
    if (primary === 'left') {
      expect(leading.x).toBeGreaterThan(6);
      expect(leading.y).toBeGreaterThan(12);
    } else {
      expect(axeEnd.y).toBeGreaterThan(grip.y + 20);
      expect(leading.x).toBeGreaterThan(10);
    }
  });

  it('raises the cape with the axe windup and follows through past the strike', () => {
    const parts = sproutModules(look, 'axe', 'wood', null);
    const front = parts.find(part => part.name === 'shoulder-cape')!;
    const tail = parts.find(part => part.name === 'cape-tail')!;
    let tip = 0;
    for (let i = 6; i < tail.path.length; i += 6)
      if (tail.path[i + 1] > tail.path[tip + 1]) tip = i;
    const exposure = (p: ReturnType<typeof newPose>) => {
      motion.sample(p, 'axe', false);
      const fitted = sproutModulePath(tail, motion);
      expect(fitted.slice(0, 14)).toEqual(front.path.slice(0, 14));
      return { x: fitted[tip], y: fitted[tip + 1] };
    };
    const ready = exposure(keyPose(pose, 'axe-windup'));
    const raised = exposure(keyPose(pose, 'axe-overhead'));
    const lag = exposure(sampleClip(pose, 'axe', .45));
    const impact = exposure(keyPose(pose, 'axe-strike'));
    const recovery = exposure(keyPose(pose, 'axe-follow'));
    expect(raised.x).toBeLessThan(ready.x - 10);
    expect(raised.y).toBeLessThan(ready.y - 7);
    expect(lag.x).toBeLessThan(raised.x);
    expect(impact.x).toBeGreaterThan(lag.x + 8);
    expect(recovery.x).toBeGreaterThan(ready.x);
    expect(exposure(sampleClip(pose, 'axe', 1))).toEqual(ready);
  });

  const swingCases = [['right', 0], ['left', 0], ['right', 4], ['left', 4]] as const;
  it.each(swingCases)('keeps %s-hand wide swings clear of portrait %i’s head and free hand', (primary, person) => {
    const look = { person, tree: 0 };
    const motion = new ModularSproutMotion(primary, sproutPortraits[person].presentation);
    const hand = primary === 'left' ? 'far-hand' : 'near-hand';
    const free = primary === 'left' ? 'near-hand' : 'far-hand';
    const swings = [['axe', 'axe'], ['pick', 'pick'], ['hammer', 'hammer'],
      ['cut', 'sword'], ['maul', 'maul'], ['maul', 'club']] as const;
    for (const [clip, item] of swings) {
      const parts = sproutModules(look, item, 'wood', null, undefined, primary);
      const projected = (name: string) => {
        const part = parts.find(part => part.name === name)!;
        return Array.from({ length: part.contour.length / 2 - 1 }, (_, i) =>
          motion.frame.carry(part.binding as number, part.contour[i * 2], part.contour[i * 2 + 1]));
      };
      const check = (p: ReturnType<typeof newPose>, at: string) => {
        motion.sample(p, item, false);
        const clear = [projected('hair'), projected('face')];
        if (item === 'axe') clear.push(projected(free));
        for (const name of [hand, 'haft', item === 'sword' ? 'blade' : 'tool-head']) {
          const outline = projected(name);
          expect(clear.some(part => overlaps(outline, part)), `${item} ${name} at ${at}`).toBe(false);
        }
      };
      for (let i = 0; i <= 128; i++)
        check(sampleClip(pose, clip, i / 128), `${clip} ${i}/128`);
      for (const opposite of [false, true]) {
        const run = sampleClip(newPose(), 'run', .75, true, opposite);
        for (let f = 0; f <= 16; f++) {
          const swing = sampleClip(newPose(), clip, f / 16);
          for (let i = 1; i < 8; i++)
            check(mixPose(pose, run, swing, i / 8), `${clip} ${f}/16 blend ${i}/8`);
        }
      }
    }
  });

  it.each([48, 18, 12, 8])('keeps the exact bow release with %i crowd drawings', (drawings) => {
    const crowded = new ModularSproutFigure(look, 'crowd'), reference = new ModularSproutFigure(look, 'crowd');
    const cue = cuePhase('bow'), pose = newPose();
    crowded.hold('bow');
    reference.hold('bow');
    const rings = (figure: ModularSproutFigure) => figure.root.children.map(node => (node as ShapeNode).rings);
    crowded.pose(sampleClip(pose, 'bow', cue - 0.0002), true, drawings);
    const windup = rings(crowded);
    crowded.pose(sampleClip(pose, 'bow', cue - 0.0001), true, drawings);
    expect(rings(crowded).every((ring, i) => ring === windup[i])).toBe(true);
    crowded.pose(sampleClip(pose, 'bow', cue), true, drawings);
    reference.pose(sampleClip(pose, 'bow', cue));
    expect(rings(crowded)).toEqual(rings(reference));
    expect(rings(crowded)).not.toEqual(windup);
  });

  it('releases the bow on cue and keeps compact figures batchable with gear', () => {
    const modules = sproutModules(look, 'bow', 'wood', null);
    const arrow = modules.find(part => part.name === 'arrow')!;
    const face = modules.findIndex(part => part.name === 'face');
    const cape = modules.find(part => part.name === 'shoulder-cape')!;
    for (const name of ['upper string', 'lower string', 'bow-stave', 'arrow']) {
      const index = modules.findIndex(part => part.name === name);
      expect(index).toBeLessThan(face);
      expect(index).toBeGreaterThan(modules.indexOf(cape));
      expect(modules[index].rank).toBeGreaterThan(cape.rank);
    }
    motion.sample(keyPose(pose, 'bow-draw'), 'bow', false);
    expect(showSproutModule(arrow, motion)).toBe(true);
    motion.sample(keyPose(pose, 'bow-loose'), 'bow', false);
    expect(showSproutModule(arrow, motion)).toBe(false);
    const figures = Array.from({ length: 6 }, (_, i) => {
      const figure = new ModularSproutFigure({ ...look, person: i % 2 ? 4 : 0, shield: 'iron' }, 'crowd');
      figure.hold(i % 2 ? 'sword' : 'axe', 'stone');
      figure.carry(i === 4, true);
      figure.pose(sampleClip(pose, 'run', i / 6));
      figure.root.translate(i * 30, 0);
      expect(figure.root.children.length).toBeLessThanOrEqual(7);
      return figure.root;
    });
    const [first] = batchSprouts(figures, 1.4);
    expect(first).toBeInstanceOf(SproutBatch);
    expect((first as SproutBatch).cards).toBe(true);
  });
});
