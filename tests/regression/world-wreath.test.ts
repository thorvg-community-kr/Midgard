import { actOn, performAct } from '../../packages/engine/src/odin-act';
import { describe, expect, it } from 'vitest';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { noteOdinInput } from '../../packages/engine/src/odin-on-his-own';
import { isSprout } from '../../packages/engine/src/sprouts';
import type { Town } from '../../packages/engine/src/town';
import { sealFloors, sealable } from '../../packages/engine/src/gate-seals';
import { WorldMap, treePosition } from '../../packages/engine/src/world-map';
import { Terrain } from '../../packages/engine/src/world-types';
import { Rect } from '../../packages/native-ui/src/types';
import { distance, point, project } from '../../packages/engine/src/geometry';
import { worldTreeFoot } from '../../packages/engine/src/world-tree-bough';
import { branchCovers, branchPlan, shoreAround } from '../../packages/native-renderer/src/world-tree';
import { cullWreath, paintWreathPiece, wreathArt, wreathLeaf, wreathPieces } from '../../packages/native-renderer/src/world-wreath';
import { SceneNode } from '../../packages/native-renderer/src/paint';

/** Odin, set down beside the nearest tree, is given the act of giving it life (he does it only when told). */
function firstTreeChild(town: Town): void {
  const odin = odinOf(town)!,
    map = town.world;
  let foot: { x: number; y: number } | null = null, cell = -1;
  for (let y = 0; y < map.height(); y++)
    for (let x = 0; x < map.width(); x++) {
      const trees = map.at(x, y).trees;
      if (!trees) continue;
      const at = treePosition(map, x, y, trees - 1);
      if (map.revealed(at) && (!foot || distance(at, odin.position) < distance(foot, odin.position))) [foot, cell] = [at, y * map.width() + x];
    }
  odin.position = town.grid.nearestWalkable(point(foot!.x + 0.6, foot!.y + 0.6));
  noteOdinInput(town);
  performAct(town, actOn(town, 'tree', cell)!);
  for (let i = 0; i < 60 * 30 && !town.folk.some(isSprout); ++i) town.advance(1 / 60);
  expect(town.folk.some(isSprout)).toBe(true);
}
describe("the World Tree's wreath round the coasts", () => {
  it('lies the same from the same seed, out at sea, with a stretch for every place of the thought', () => {
    const one = wreathPieces(WorldMap.generate(5, 176, 176, true), null),
      two = wreathPieces(WorldMap.generate(5, 176, 176, true), null),
      map = WorldMap.generate(5, 176, 176, true);
    expect(JSON.stringify(two)).toBe(JSON.stringify(one));
    expect(one.length).toBeGreaterThan(25);
    for (const piece of one) expect(map.at(Math.floor(piece.at.x), Math.floor(piece.at.y)).terrain).toBe(Terrain.Sea);
    map.dungeons().forEach((site, gate) => {
      if (sealable(site)) expect(one.some((piece) => piece.gate === gate)).toBe(true);
    });
  });
  // The user, 2026-11-30: "The World Tree's health does not need to be shown." Its leaves count nothing.
  it('is gold where it lies in the play area and green round the rest of the continent, from the first frame', () => {
    const town = newOdinTown(5),
      pieces = wreathPieces(town.map()),
      worn = pieces.map((piece) => wreathLeaf(town, piece));
    expect([worn.filter((leaf) => leaf === 'gold').length, worn.filter((leaf) => leaf === 'green').length]).toEqual([0, 41]);
    firstTreeChild(town);
    expect(pieces.map((piece) => wreathLeaf(town, piece))).toEqual(worn);
  });
  it('draws no bare twig: a piece is its limb alone until its sprays are out', () => {
    const piece = wreathPieces(WorldMap.generate(5, 176, 176, true), null)[0],
      bare = new SceneNode();
    paintWreathPiece(bare, piece, 'bare');
    // Water shadow, foam, lit bark, shade and fissures.
    expect(bare.children.length).toBe(5);
  });
  it('builds and shows nothing of a piece until it is in view', () => {
    const town = newOdinTown(5),
      art = wreathArt(town.map(), null, null);
    cullWreath(art, town, new Rect(-90000, -90000, 400, 300), 0);
    expect(art.holders.every((holder) => holder.alpha === 0 && holder.children.length === 0)).toBe(true);
    const first = art.pieces[0].bounds;
    cullWreath(art, town, new Rect(first.x + first.w / 2 - 1, first.y + first.h / 2 - 1, 2, 2), 0);
    expect(art.holders[0].alpha).toBe(255);
    expect(art.holders[0].children.length).toBeGreaterThan(0);
    const shown = art.holders.filter((holder) => holder.alpha === 255).length;
    expect(shown).toBeLessThanOrEqual(2);
    expect(art.holders.filter((holder) => holder.children.length > 0).length).toBe(shown);
  });
});

describe("the World Tree's great branch", () => {
  it('rises out of the dark tarn off the founding shore and lies over no land of that shore', () => {
    for (const seed of [5, 11, 23, 42]) {
      const map = WorldMap.generate(seed, 176, 176, true),
        foot = worldTreeFoot(map)!,
        base = project(foot.x, foot.y),
        plan = branchPlan(map);
      // It rises out of the sea.
      expect(map.at(Math.floor(foot.x), Math.floor(foot.y)).terrain).not.toBe(Terrain.Grass);
      // Every tile of the shore round the tarn (a dozen tiles of land or more together) stays clear of it.
      const shore = shoreAround(map, foot);
      expect(shore.length).toBeGreaterThan(200);
      for (const t of shore) expect(branchCovers(base, project(t.x + 0.5, t.y + 0.5), 0, plan), `seed ${seed} tile ${t.x},${t.y}`).toBe(false);
    }
  });
});
