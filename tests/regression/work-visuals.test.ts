import { CropStage } from '../../packages/engine/src/farm-work';
import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import ThorVG, { type ThorVGNamespace } from '@thorvg/webcanvas';
import {
  SceneNode,
  ShapeNode,
  AnimationNode,
  type PaintNode,
} from '../../packages/native-renderer/src/paint';
import { WebCanvasAdapter } from '../../packages/native-renderer/src/webcanvas-adapter';
import { WorldRendererState } from '../../packages/native-renderer/src/world-renderer-state';
import { constructionIcon } from '../../packages/native-renderer/src/construction-icon';
import { buildingIcon } from '../../packages/native-renderer/src/building-icon';
import { damagePaint, updateBuildingDamage } from '../../packages/native-renderer/src/building-damage';
import { riseAnimation, structureModel } from '../../packages/native-renderer/src/building-assets';
import { showEquipment } from '../../packages/native-renderer/src/person-equipment';
import { PersonParts, personSprite } from '../../packages/native-renderer/src/world-sprites';
import {
  clearWorkProps,
  animateFieldWork,
  animateProcessingWork,
} from '../../packages/native-renderer/src/work-motion';
import { moveAgents } from '../../packages/native-renderer/src/world-people';
import { animateAction, workPose } from '../../packages/native-renderer/src/action-motion';
import { Person, Role, Race, Calling, Activity, TreeWorkKind } from '../../packages/engine/src/person';
import { Structure, Product, structureSpec } from '../../packages/engine/src/building-catalog';
import { Tool, toolStructure } from '../../packages/engine/src/game-tools';
import { Building, Season } from '../../packages/engine/src/town-models';
import { point } from '../../packages/engine/src/geometry';
import { Traffic } from '../../packages/engine/src/traffic';
import { harvestTiming, harvestDuration, harvestSwingPeriod, hammerTiming, workElapsed } from '../../packages/engine/src/work-timing';
import type { Town } from '../../packages/engine/src/town';
class Pixels {
  constructor(
    public data: Uint8ClampedArray,
    public width: number,
    public height: number,
  ) {}
}
class MemoryCanvas {
  pixels: Uint8ClampedArray;
  constructor(
    public width: number,
    public height: number,
  ) {
    this.pixels = new Uint8ClampedArray(width * height * 4);
  }
  getContext() {
    return {
      putImageData: (image: Pixels) => (this.pixels = image.data.slice()),
      clearRect: () => this.pixels.fill(0),
    };
  }
}
let tvg: ThorVGNamespace;
beforeAll(async () => {
  vi.stubGlobal('OffscreenCanvas', MemoryCanvas);
  vi.stubGlobal('ImageData', Pixels);
  const bytes = readFileSync('node_modules/@thorvg/webcanvas/dist/thorvg.wasm');
  tvg = await ThorVG.init({
    renderer: 'sw',
    locateFile: () => `data:application/wasm;base64,${bytes.toString('base64')}`,
  });
});
afterAll(() => {
  tvg.term();
  vi.unstubAllGlobals();
});
function surface(width: number, height: number) {
  const target = new MemoryCanvas(width, height),
    canvas = new tvg.Canvas(target as any, { width, height, enableDevicePixelRatio: false }),
    adapter = new WebCanvasAdapter(tvg),
    root = new SceneNode();
  root.add(new ShapeNode().appendRect(0, 0, width, height).fill(102, 119, 95));
  canvas.add(adapter.sync(root));
  return {
    target,
    root,
    draw: () => {
      adapter.sync(root);
      canvas.update().render();
    },
    capture: (name: string) => {
      if (process.env.CAPTURE_VISUALS) {
        mkdirSync('artifacts/work-visuals', { recursive: true });
        writeFileSync(`artifacts/work-visuals/${name}-${width}x${height}.rgba`, target.pixels);
      }
    },
    dispose: () => {
      canvas.remove();
      adapter.dispose();
      canvas.destroy();
    },
  };
}
function equipTool(person: Person, item: string, slot: 'tool1' | 'tool2' = 'tool1'): void {
  const index = slot === 'tool1' ? 0 : 1;
  person.inventory[index] = { item, quantity: 1 };
  person.equipment[slot] = index + 1;
}
const flatten = (p: PaintNode): PaintNode[] => [
  p,
  ...(p instanceof SceneNode ? p.children.flatMap(flatten) : []),
];
it('renders nonempty distinct road, paving, field and structure artwork for every build card', () => {
  const tools = Array.from({ length: Tool.Count }, (_, i) => i).filter(
    (tool) => toolStructure(tool) !== undefined || [Tool.Road, Tool.Pave, Tool.Field].includes(tool),
  );
  const view = surface(720, Math.ceil(tools.length / 6) * 100);
  try {
    tools.forEach((tool, i) => {
      const icon = constructionIcon(tool, 110, 85);
      expect(flatten(icon).some((p) => p instanceof ShapeNode && p.commands.length > 0)).toBe(true);
      const cell = new SceneNode().translate((i % 6) * 120 + 5, Math.floor(i / 6) * 100 + 5);
      cell.add(icon);
      view.root.add(cell);
    });
    view.draw();
    view.capture('construction-icons');
  } finally {
    view.dispose();
  }
});
it('marks the lower right of the livestock artwork in wide build cards and square guide cards', () => {
  for (const [width, height] of [[190, 41], [56, 54]]) {
    for (const tool of [Tool.ChickenCoop, Tool.Cowshed]) {
      const view = surface(width, height);
      try {
        const kind = toolStructure(tool)!,
          plain = buildingIcon(structureModel(kind, 4), structureSpec(kind).size, width, height);
        view.root.add(plain);
        view.draw();
        const before = view.target.pixels.slice(), right = width - plain.matrix[2], bottom = height - plain.matrix[5];
        view.root.remove(plain).add(constructionIcon(tool, width, height));
        view.draw();
        let marked = 0;
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const at = (width * y + x) * 4;
            if ([0, 1, 2].every(i => before[at + i] === view.target.pixels[at + i])) continue;
            expect(x >= right - 25 && x <= right && y >= bottom - 25 && y <= bottom).toBe(true);
            marked++;
          }
        }
        expect(marked).toBeGreaterThan(120);
      } finally {
        view.dispose();
      }
    }
  }
});
it('adds exposed-surface cracks, missing material, rubble and critical smoke, and removes them after repair', () => {
  const view = surface(900, 570),
    s = new WorldRendererState(tvg),
    buildings: Building[] = [];
  const fakeTown = {
    building: (id: number) => buildings.find((b) => b.id === id) ?? null,
    clock: () => 3,
  } as Town;
  try {
    [Structure.Cottage, Structure.Sawmill, Structure.StoneStore].forEach((kind, row) =>
      [1, 0.75, 0.5, 0.25, 0.1].forEach((health, col) => {
        const size = structureSpec(kind).size,
          b = new Building(buildings.length, kind, point(size / 2, size / 2), 0.25, 4);
        b.health = health;
        buildings.push(b);
        const layout = riseAnimation(kind, 4, [], b.angle),
          picture = new AnimationNode(layout.json).frame(layout.frames - 1);
        picture.translate(-layout.originX, -layout.originY);
        const group = new SceneNode().transform([1.7, 0, col * 180 + 90, 0, 1.7, row * 190 + 130, 0, 0, 1]);
        group.add(picture).add(damagePaint(s, b));
        view.root.add(group);
      }),
    );
    updateBuildingDamage(s, fakeTown);
    view.draw();
    view.capture('building-damage');
    for (const b of buildings) {
      const damage = damagePaint(s, b);
      expect(damage.children.length > 0).toBe(b.health < 0.85);
      if (b.health < 0.6)
        expect(flatten(damage).some((p) => p instanceof ShapeNode && p.color?.slice(0, 3).join() === '44,44,68')).toBe(true);
    }
    view.draw();
    view.capture('building-damage');
    for (const b of buildings) b.health = 1;
    updateBuildingDamage(s, fakeTown);
    for (const b of buildings) expect(damagePaint(s, b).children).toHaveLength(0);
  } finally {
    s.adapter.dispose();
    view.dispose();
  }
});
it('renders field tilling/watering and saw/chisel work as distinct articulated motions', () => {
  const view = surface(640, 640);
  try {
    ['hoe', 'wateringCan', 'saw', 'hammer'].forEach((tool, row) =>
      [0.1, 0.35, 0.6, 0.9].forEach((time, col) => {
        const p = new Person(row, 'Worker', Role.Resident, Calling.Settler, Race.Human, 499096, point()),
          parts = new PersonParts(),
          sprite = personSprite(p, parts);
        showEquipment(parts, tool as any);
        clearWorkProps(parts);
        if (row < 2) animateFieldWork(parts, row === 1, time);
        else animateProcessingWork(parts, row === 2, time);
        expect(parts.arms[1].hand!.children).toContain(
          parts[tool as 'hoe' | 'wateringCan' | 'saw' | 'hammer'],
        );
        sprite.transform([4, 0, col * 160 + 48, 0, 4, row * 160 + 130, 0, 0, 1]);
        view.root.add(sprite);
        if (row === 1) expect(parts.waterDrops!.children.some((drop) => drop.alpha > 0)).toBe(true);
        if (row === 3) expect(parts.chisel!.alpha).toBe(255);
      }),
    );
    view.draw();
    view.capture('work-motion');
  } finally {
    view.dispose();
  }
});
