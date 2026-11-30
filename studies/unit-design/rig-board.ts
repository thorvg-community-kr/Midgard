import ThorVG from '@thorvg/webcanvas';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { itemSpec } from '../../packages/engine/src/equipment';
import { Person, Race, Role } from '../../packages/engine/src/person';
import { atMake, bear } from '../../packages/engine/src/sprout-gear';
import { unitType, unitTypes, type UnitType } from '../../packages/engine/src/unit-types';
import { SceneNode } from '../../packages/native-renderer/src/paint';
import { bowPinsAt, tierCut } from '../../packages/native-renderer/src/sprout-kind-wear';
import { showSproutModule, sproutCubicCommands, sproutModuleMatrix, sproutModuleNode, sproutModulePath, sproutModules, type SproutModule } from '../../packages/native-renderer/src/sprout-modular-art';
import { sproutHeight, sproutItem, sproutMake, sproutViewCut } from '../../packages/native-renderer/src/sprout-appearance';
import { ModularSproutFigure } from '../../packages/native-renderer/src/sprout-modular-figure';
import { ModularSproutMotion, sproutBones, sproutSockets } from '../../packages/native-renderer/src/sprout-modular-motion';
import { sproutPortraits } from '../../packages/native-renderer/src/sprout-modular-portrait';
import { newPose, sampleClip, sampleTravel, type SproutPose } from '../../packages/native-renderer/src/sprout-skeleton';
import { sproutLook, tierLook } from '../../packages/native-renderer/src/world-sprouts';
import { WebCanvasAdapter } from '../../packages/native-renderer/src/webcanvas-adapter';

type Body = 'male' | 'female';
type Cut = 'large' | 'usual' | 'crowd';
type Plate = 'figures' | 'gear' | 'motion';
type Mode = 'before' | 'after' | 'reference';
type Request = { plate: Plate; cut: Cut; mode: Mode; tree: number; enabled: boolean };

const seed = 5;
const kinds = unitTypes.map(type => type.id);
const bodies = ['male', 'female'] as const;
const makeIndexes = [0, 1, 2] as const;
const lines = [
  ['Axe', 'wooden-axe', 'worker'], ['Pick', 'wooden-pick', 'worker'], ['Hammer', 'wooden-mallet', 'worker'],
  ['Shovel', 'wooden-shovel', 'worker'], ['Spear', 'wooden-spear', 'warrior'], ['Sword', 'wooden-sword', 'warrior'],
  ['Club / mace', 'wooden-club', 'breaker'], ['Staff', 'wooden-staff', 'mage'],
  ['Bow', 'short-bow', 'archer'], ['Shield', 'shield', 'warrior'],
] as const;
const roleItems: Record<UnitType, string> = {
  worker: 'wooden-axe', warrior: 'wooden-spear', archer: 'short-bow', mage: 'wooden-staff', breaker: 'wooden-club',
};
const heads = [
  [0, 11], [1, 2], [3, 4], [5, 6], [7, 9],
];
const boardHeads = [
  ['wind', 'plait', 0], ['crop', 'crown', 1], ['side', 'pony', 2], ['knot', 'waves', 4], ['crest', 'twists', 3],
] as const;
const motionRows = [
  ['Worker run · axe', 'worker', 'wooden-axe', 'run', 3],
  ['Warrior run · spear', 'warrior', 'wooden-spear', 'run', 3],
  ['Archer draw · bow', 'archer', 'short-bow', 'bow', 3],
  ['Warrior swing · axe', 'warrior', 'wooden-axe', 'axe', 3],
  ['Breaker swing · mace', 'breaker', 'wooden-club', 'maul', 3],
  ['Mage hop · staff', 'mage', 'wooden-staff', 'hop', 3],
] as const;

const artUnit = sproutHeight / 177;
const tool = sproutSockets.tool;
const nearHand = sproutBones.bone('near-hand');
const canvas = document.querySelector('canvas')!;
const tvg = await ThorVG.init({ renderer: 'gl', locateFile: () => '/vendor/thorvg.wasm' });

function personWith(type: UnitType, head: number, tree: number, tier: number, gear: string, shield: string | null): Person {
  for (let id = 1; id < 200; id++) {
    const person = new Person(id, 'Tree child', Role.Resident, unitType(type).calling, Race.TreeBorn, 0, { x: 0, y: 0 });
    if (sproutLook(person, seed).person !== head) continue;
    person.level = tier;
    person.loot = tree;
    const item = itemSpec(gear)!;
    if (item.visual !== 'shield') bear(person, gear, item.category === 'tool' ? 'tool1' : 'weapon');
    if (shield) bear(person, shield, 'offhand');
    return person;
  }
  throw new Error(`No person seeded with portrait ${head}`);
}

function painted(part: SproutModule, motion?: ModularSproutMotion, refMatrix?: ReturnType<typeof sproutModuleMatrix>) {
  const node = sproutModuleNode(part);
  if (motion) {
    if (part.drape) node.reset().commands = sproutCubicCommands(sproutModulePath(part, motion));
    node.transform(refMatrix ?? sproutModuleMatrix(part.binding, motion, part.pins));
  }
  return node;
}

const paperLine = '/artifacts/tree-child-modules/look.ts';
const paperGear = '/artifacts/tree-child-modules/class-gear.ts';

async function render({ plate, cut, mode, tree, enabled }: Request) {
  const reference = mode === 'reference';
  setExperiments({ ...experimentDefaults(), merge: true, kindUpgrades: enabled && !reference });
  const original = reference ? await import(/* @vite-ignore */ paperLine) as typeof import('../../artifacts/tree-child-modules/look') : null;
  const originalGear = reference ? await import(/* @vite-ignore */ paperGear) as typeof import('../../artifacts/tree-child-modules/class-gear') : null;
  const zoom = cut === 'large' ? 6 : 1.4;
  const detail = sproutViewCut(zoom, cut === 'crowd' ? 160 : 1);
  const columns = plate === 'figures' ? 6 : plate === 'gear' ? 3 : 8;
  const rows = plate === 'figures' ? kinds.length : plate === 'gear' ? lines.length : motionRows.length;
  const largeWidth = { figures: 150, gear: 166, motion: 162 };
  const stepX = cut === 'large' ? largeWidth[plate] : 45;
  const stepY = cut === 'large' ? (plate === 'gear' ? 94 : 127) : 40;
  const width = columns * stepX, height = rows * stepY;
  canvas.width = width;
  canvas.height = height;
  const root = new SceneNode(), adapter = new WebCanvasAdapter(tvg);
  const surface = new tvg.Canvas(canvas, { width, height, enableDevicePixelRatio: false });

  function figure(type: UnitType, tier: number, body: Body, gear: string, pose: SproutPose, make: 0 | 1 | 2): SceneNode {
    const index = kinds.indexOf(type), head = heads[index][Number(body === 'female')];
    const shield = type === 'warrior' || type === 'breaker';
    const board = new SceneNode(), cape = enabled && tier > 1;
    if (original && originalGear) {
      const item = originalGear.gearAt(gear, (tier - 1) as 0 | 1 | 2);
      const design = {
        ...original.initialDesign, tree, body, hair: boardHeads[index][Number(body === 'female')] as string,
        hairColour: boardHeads[index][2], weapon: originalGear.upgradeWeapon(item).kind,
        shield: shield ? 'round' : 'none',
        classKit: { type, item, shield: shield ? originalGear.shieldAt((tier - 1) as 0 | 1 | 2) : null, trained: cape },
      };
      const motion = new ModularSproutMotion('left', body);
      motion.sample(pose, design.weapon, shield);
      const parts = original.compose(design).filter(part => showSproutModule(part, motion));
      const rest = new SceneNode();
      rest.transform([artUnit, 0, 0, 0, artUnit, 0, 0, 0, 1]);
      rest.children = parts.map(part => painted(part, motion, original.posedMatrix(part, motion, design)));
      board.add(rest);
    } else {
      const spec = itemSpec(atMake(gear, make))!, material = sproutMake(spec.tier);
      const person = personWith(type, head, tree, tier, spec.id, shield ? atMake('shield', make) : null);
      const look = sproutLook(person, seed);
      const engine = new ModularSproutFigure(look, detail, cape);
      engine.hold(sproutItem(spec.visual, material), material);
      engine.pose(pose);
      if (detail === 'crowd' && engine.root.children.length > 7) throw new Error('More than seven crowd fills');
      board.add(engine.root);
    }
    return board;
  }

  function gearLine(id: string, tier: number): SceneNode {
    const scene = new SceneNode(), make = (tier - 1) as 0 | 1 | 2;
    if (original && originalGear) {
      const item = originalGear.gearAt(id, make);
      const gear = id === 'shield' ? null : originalGear.upgradeWeapon(item);
      const design = {
        ...original.initialDesign, tree, shield: id === 'shield' ? 'round' : 'none',
        classKit: { type: 'warrior' as const, item: gear ? item : null, shield: gear ? null : item, trained: false },
      };
      const parts = gear ? original.weaponModules(design) : original.shieldModules(design);
      scene.children = parts.map(part => painted(part));
      if (gear?.pins) withString(scene, gear.pins);
    } else {
      const spec = itemSpec(atMake(id, make))!, material = sproutMake(spec.tier);
      const item = sproutItem(spec.visual, material), shield = id === 'shield';
      const person = personWith('warrior', 0, tree, tier, spec.id, shield ? spec.id : null);
      const look = sproutLook(person, seed);
      const parts = sproutModules(look, shield ? null : item, material, null, false)
        .filter(part => shield ? part.binding === nearHand && part.visibility === 'shield' : part.binding === tool);
      scene.children = parts.map(part => painted(part));
      if (shield) {
        const [hx, hy] = sproutSockets.near;
        const origin = new SceneNode(), stand = new SceneNode();
        origin.transform([1, 0, -hx, 0, 1, -hy, 0, 0, 1]);
        origin.add(scene);
        stand.add(origin);
        return stand;
      }
      if (item === 'bow') withString(scene, bowPinsAt(tier));
    }
    return scene;
  }

  const withString = (scene: SceneNode, { tip, span }: { tip: number; span: number }) => {
    const ink = sproutModules({ person: 0, tree }, 'bow', 'wood', null, false).find(part => part.name === 'upper string')!;
    const strip = sproutModuleNode(ink);
    strip.transform([1, 0, tip, 0, span * 2, -span, 0, 0, 1]);
    scene.children = [strip, ...scene.children];
  };

  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      let scene: SceneNode, scale: number, x = (column + .5) * stepX, y: number;
      if (plate === 'gear' && cut === 'crowd') {
        const [, item, kind] = lines[row], make = column as 0 | 1 | 2;
        scene = figure(kind, column + 1, 'male', item === 'shield' ? 'wooden-spear' : item, newPose(), make);
        scale = zoom * tierLook.scale[column + 1];
        y = (row + 1) * stepY - 5;
      } else if (plate === 'gear') {
        scene = gearLine(lines[row][1], column + 1);
        scale = cut === 'large' ? .82 : 1.4 * artUnit;
        y = (row + .5) * stepY;
        if (row <= 7) x -= stepX * .13;
      } else if (plate === 'figures') {
        const type = kinds[row], tier = column % 3 + 1;
        scene = figure(type, tier, bodies[Number(column >= 3)], roleItems[type], newPose(), 0);
        scale = zoom * tierLook.scale[tier];
        y = (row + 1) * stepY - 5;
        if (type === 'warrior') x -= cut === 'large' ? 20 : 4;
      } else {
        const [, type, item, clip, tier] = motionRows[row], phase = (column % 4) * .25 + .08;
        const pose = clip === 'run' ? sampleTravel(newPose(), clip, phase) : sampleClip(newPose(), clip, phase, false);
        scene = figure(type, tier, bodies[Number(column >= 4)], item, pose, type === 'breaker' ? 2 : 0);
        scale = zoom * tierLook.scale[tier];
        y = (row + 1) * stepY - 5;
        if (item === 'wooden-spear') x -= 27;
      }
      scene.transform([scale, 0, x, 0, scale, y, 0, 0, 1]);
      root.add(scene);
    }
  }

  surface.add(adapter.sync(root));
  surface.update().render();
  return { rows, columns, stepX, stepY, zoom, detail: reference ? 'module board' : detail };
}

const options = new URLSearchParams(location.search);
const plate = (options.get('plate') ?? 'figures') as Plate;
const cut = (options.get('cut') ?? 'large') as Cut;
const mode = (options.get('mode') ?? 'after') as Mode;
const tree = Number(options.get('tree') ?? '0'), enabled = options.get('enabled') !== 'false';
const result = await render({ plate, cut, mode, tree, enabled });

Object.assign(window, { rigBoard: result, checkRig });

function checkRig() {
  setExperiments({ ...experimentDefaults(), kindUpgrades: true, merge: true });
  const point = document.createElement('canvas').getContext('2d')!;
  const inside = (path: readonly number[], x: number, y: number) => {
    const p = new Path2D();
    p.moveTo(path[0], path[1]);
    for (let i = 2; i < path.length; i += 6) p.bezierCurveTo(path[i], path[i + 1], path[i + 2], path[i + 3], path[i + 4], path[i + 5]);
    p.closePath();
    return point.isPointInPath(p, x, y);
  };
  const at = (matrix: ReturnType<typeof sproutModuleMatrix>, x: number, y: number) => [
    matrix[0] * x + matrix[1] * y + matrix[2], matrix[3] * x + matrix[4] * y + matrix[5],
  ];
  const failures: string[] = [];
  const same = (a: readonly number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6);
  let headChecks = 0, seamChecks = 0, bowChecks = 0, shieldChecks = 0;
  for (const [head, { presentation }] of sproutPortraits.entries()) {
    for (const type of kinds) {
      for (const tier of [1, 2, 3]) {
        const item = roleItems[type], shield = type === 'warrior' || type === 'breaker';
        const person = personWith(type, head, 0, tier, item, shield ? 'shield' : null);
        const look = sproutLook(person, seed);
        if (look.head) failures.push(`Head ${head} developed gear at tier ${tier}`);
        headChecks++;
        const held = sproutItem(itemSpec(item)!.visual), cape = tier > 1;
        const parts = sproutModules(look, held, 'wood', null, cape);
        const hem = parts.find(part => part.name === 'hem')!, belt = parts.find(part => part.name === 'belt')!;
        const shoulder = parts.find(part => part.name === 'shoulder-cape'), tail = parts.find(part => part.name === 'cape-tail');
        const motion = new ModularSproutMotion('left', presentation);
        const rim = parts.find(part => part.name === 'shield edging' && part.visibility === 'shield');
        if (rim) {
          const [x, y] = sproutSockets.near;
          if (!inside(rim.path, x, y)) failures.push(`Shield missed hand for ${type}, tier ${tier}`);
          shieldChecks++;
        }
        for (let frame = 0; frame < 24; frame++) {
          for (const clip of ['run', 'hop', 'axe', 'bow', 'maul']) {
            const pose = clip === 'run' ? sampleTravel(newPose(), clip, frame / 24) : sampleClip(newPose(), clip, frame / 24, false);
            motion.sample(pose, held, shield);
            if (!same(belt.path.slice(0, 14), sproutModulePath(hem, motion))) failures.push(`Belt seam ${type} ${presentation} ${clip} ${frame}`);
            if (shoulder && tail && !same(shoulder.path.slice(0, 14), sproutModulePath(tail, motion)))
              failures.push(`Cape seam ${type} ${presentation} ${clip} ${frame}`);
            seamChecks++;
            if (type === 'archer' && clip === 'bow') {
              const string = parts.find(part => part.name === 'upper string')!;
              const lower = parts.find(part => part.name === 'lower string')!;
              const upperMatrix = sproutModuleMatrix(string.binding, motion, string.pins);
              const lowerMatrix = sproutModuleMatrix(lower.binding, motion, lower.pins);
              const nock = at(upperMatrix, 0, 1);
              if (!same(nock, at(lowerMatrix, 0, 1))) failures.push(`Bow string nock at tier ${tier}`);
              if (motion.bowDrawn) {
                const grip = motion.frame.joint(nearHand);
                const arrow = parts.find(part => part.name === 'arrow')!;
                if (!same(nock, [grip.x, grip.y]) || !same(nock, at(sproutModuleMatrix(arrow.binding, motion), 0, 0)))
                  failures.push(`Arrow and draw hand at tier ${tier}`);
              }
              bowChecks++;
            }
          }
        }
      }
    }
  }
  for (const tier of [1, 2, 3]) {
    const { tip, span } = bowPinsAt(tier);
    const stave = tierCut('bow', tier)!.filter(part => ['bow stave', 'bow-stave', 'sapwood', 'sapwood face'].includes(part.name));
    for (const y of [-span, span]) {
      if (!stave.some(part => inside(part.path, tip, y))) failures.push(`Bow pin (${tip}, ${y}) is outside the tier ${tier} stave`);
      bowChecks++;
    }
  }
  return { headChecks, seamChecks, bowChecks, shieldChecks, failures: [...new Set(failures)] };
}
