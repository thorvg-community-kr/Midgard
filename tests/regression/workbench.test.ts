import { describe, expect, it } from 'vitest';
import { Structure, buildWork, structureSpec } from '../../packages/engine/src/building-catalog';
import { Tool, toolStructure } from '../../packages/engine/src/game-tools';
import { itemCatalog, itemMaterial, itemSpec, isCraftStation } from '../../packages/engine/src/equipment';
import { BUILDING_ASSETS } from '../../packages/content/src/assets';
import { decodeBuildingAsset } from '../../packages/native-renderer/src/building-asset';
import { validateBuildingCompatibility } from '../../packages/native-renderer/src/building-assets';


describe('the workbench building', () => {
  it('is a small, cheap, unstaffed timber bench, appended to the catalog', () => {
    expect(Structure.Workbench).toBe(38);
    expect(toolStructure(Tool.Workbench)).toBe(Structure.Workbench);
    const spec = structureSpec(Structure.Workbench);
    expect(spec.size).toBeLessThanOrEqual(1);
    expect(spec.cost).toMatchObject({ gold: 0, stone: 0, planks: 0, cutStone: 0 });
    expect(spec.cost.wood).toBeGreaterThan(0);
    expect(spec.cost.wood).toBeLessThan(structureSpec(Structure.Camp).cost.wood);
    expect([spec.jobs, spec.residents, spec.requiredPopulation]).toEqual([0, 0, 0]);
    expect(spec.next).toBe(Structure.Count);
    expect(buildWork(Structure.Workbench)).toBeLessThan(buildWork(Structure.Tent));
    // No other building grows into it, and none lost its own growth to the appended kind.
    for (let kind = 0; kind < Structure.Count; ++kind)
      expect(structureSpec(kind).next).not.toBe(Structure.Workbench);
    const asset = decodeBuildingAsset(JSON.stringify(BUILDING_ASSETS.Workbench));
    expect(asset.id).toBe('workbench');
    expect(() => validateBuildingCompatibility(asset, Structure.Workbench)).not.toThrow();
    expect(isCraftStation(Structure.Workbench) && isCraftStation(Structure.Weaponsmith)).toBe(true);
    expect(isCraftStation(Structure.Camp)).toBe(false);
  });
});



describe('what gear is made of', () => {
  it('gives every tool, weapon and shield a material, and names the smith’s tools by theirs', () => {
    for (const item of itemCatalog) {
      if (item.category === 'resource') expect(item.material, item.id).toBeNull();
      if (item.category === 'tool' || item.category === 'weapon')
        expect(item.material, item.id).not.toBeNull();
      if (/^Wooden /.test(item.name)) expect(item.material, item.id).toBe('wood');
      if (item.category !== 'resource' && /^Iron /.test(item.name)) expect(item.material, item.id).toBe('iron');
      if (/^(Stone|Flint) /.test(item.name)) expect(item.material, item.id).toBe('stone');
      // A level-1 bench works wood; stone and iron need it upgraded.
      if (item.workshop === Structure.Workbench && item.material) expect(item.stationLevel, item.id).toBe(Math.min(3, item.tier));
    }
    expect(itemMaterial('shield')).toBe('wood');
    expect(itemMaterial('mace')).toBe('stone');
    expect(itemMaterial('bow')).toBe('wood');
    expect(itemMaterial('staff')).toBe('stone');
    expect(itemMaterial('wooden-staff')).toBe('wood');
    expect(itemMaterial('wood')).toBeNull();
    // Ids stay, so saves still load; only the names say the metal.
    expect(['axe', 'pickaxe', 'hammer', 'hoe', 'saw'].map((id) => itemSpec(id)!.name)).toEqual([
      'Iron axe',
      'Iron pick',
      'Iron hammer',
      'Iron hoe',
      'Iron saw',
    ]);
    for (const id of ['axe', 'pickaxe', 'hammer', 'hoe', 'saw', 'watering-can']) {
      expect(itemMaterial(id), id).toBe('iron');
      expect(itemSpec(id)!.workshop).toBe(Structure.Workbench);
      expect(itemSpec(id)!.stationLevel).toBe(3);
    }
  });
});
