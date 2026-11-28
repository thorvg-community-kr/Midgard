// The Norse form pass: three building families redrawn as block models (data only, the Building Studio's format).
//   townhouse, manor   -> a long timber hall under a low, long turf roof
//   keep, castle       -> a banked ringfort: an earth bank, a palisade on it, a gate and a hall inside, growing by tier
//   mage-tower         -> a stave tower of stacked, stepped shingle roofs
// Footprints and entrances stay: in every look the door block keeps its x0, x1 and y1, which is all the entrance
// is told from (`Building.entrance`). Run, then run migrate.mjs to write the files in the game's own encoding:
//   node studies/building-materials/norse-forms.mjs && node studies/building-materials/migrate.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const folder = resolve(import.meta.dirname, '../../packages/content/assets/buildings');
// One door height across the kit: a door wall is this high wherever a door stands.
const doorWall = 16;
const block = (bounds, wall, roof, shape, wallMaterial, roofMaterial, more = {}) => ({
  bounds, wall, roof, shape, wallMaterial, roofMaterial, base: 0, delay: 0, windows: 0, door: false, trim: 'none',
  ornament: 'none', accentMaterial: 'bannerRed', ...more,
});
const patch = (bounds, material, more = {}) => ({ bounds, material, furrows: 0, delay: 0, ...more });
function rewrite(id, model) {
  const path = resolve(folder, id + '.json'),
    asset = JSON.parse(readFileSync(path, 'utf8'));
  asset.version = 2;
  asset.variants = asset.variants.map((variant, look) => {
    const door = variant.blocks.filter((b) => b.door && !b.base).sort((a, b) => b.bounds[3] - a.bounds[3])[0];
    const banner = variant.blocks.find((b) => b.ornament === 'banner')?.accentMaterial ?? 'bannerRed';
    return model({ x0: door.bounds[0], x1: door.bounds[2], y1: door.bounds[3] }, look, banner);
  });
  writeFileSync(path, JSON.stringify(asset, null, 2) + '\n');
}

// A town house: one hall as long as its plot, low walls, a roof whose ridge runs the long way, a woodpile behind.
rewrite('townhouse', (d, look) => ({
  patches: [],
  blocks: [
    block([d.x0, 0.36, d.x1, d.y1], doorWall, 15 + (look % 2), 'gable-x', 'wood', 'turf', { windows: 1, door: true, trim: 'timber' }),
    block(look % 3 === 1 ? [0.5, 0.18, 0.84, 0.32] : [0.16, 0.18, 0.5, 0.32], 5, 0, 'flat', 'wood', 'thatch', { delay: 10 }),
  ],
}));
// A manor: the same hall grown to the length of two plots, with a small store across an open forecourt.
rewrite('manor', (d, look, banner) => ({
  patches: [patch([0.15, d.y1 + 0.05, 1.95, 1.95], 'soil')],
  blocks: [
    block([d.x0, 0.22, d.x1, d.y1], doorWall, 22, 'gable-x', 'wood', 'turf', { windows: 3, door: true, trim: 'timber', ornament: 'banner', accentMaterial: banner }),
    block(look % 2 ? [1.3, 1.3, 1.8, 1.8] : [1.25, 1.35, 1.85, 1.8], 9, 10, look % 2 ? 'gable-y' : 'gable-x', 'wood', 'turf', { delay: 8, door: false }),
    block([1.05, 1.5, 1.2, 1.8], 4, 0, 'flat', 'wood', 'thatch', { delay: 14 }),
  ],
}));
// The ring: an earth bank on four sides with a palisade standing on it, open at a gate before the hall's door.
function ring(bank, stakes, gate, delay = 0) {
  const sides = [
    [0.55, 0.1, 2.45, 0.4],
    [0.1, 0.55, 0.4, 2.45],
    [2.6, 0.55, 2.9, 2.45],
  ];
  // The front bank is cut in two where the way to the door passes through.
  const front = [
    [0.55, 2.6, gate - 0.22, 2.9],
    [gate + 0.22, 2.6, 2.45, 2.9],
  ];
  const out = [];
  [...sides, ...front].forEach(([x0, y0, x1, y1], i) => {
    const late = delay + (i < 2 ? 0 : 6);
    out.push(block([x0 - 0.06, y0 - 0.06, x1 + 0.06, y1 + 0.06], bank, 0, 'flat', 'turf', 'turf', { delay: late }));
    out.push(block([x0 + 0.04, y0 + 0.04, x1 - 0.04, y1 - 0.04], stakes, 0, 'flat', 'wood', 'wood', { base: bank, trim: 'stakes', delay: late + 3 }));
  });
  return out;
}
const gatePost = (x, wall, delay) => block([x - 0.07, 2.62, x + 0.07, 2.88], wall, 0, 'flat', 'beam', 'beam', { delay });
// The keep tier: the bank is raised and a long hall fills the ring.
rewrite('keep', (d, look, banner) => {
  const gate = d.x0 + (d.x1 - d.x0) * 0.28;
  return {
    patches: [patch([0.45, 0.45, 2.55, 2.55], 'soil')],
    blocks: [
      ...ring(7, 9, gate),
      block([d.x0, d.y1 - 0.72, d.x1, d.y1], doorWall, 22, 'gable-x', 'wood', 'shingle', { windows: 2, door: true, trim: 'timber', ornament: 'banner', accentMaterial: banner, delay: 14 }),
      gatePost(gate - 0.22, 22, 10),
      gatePost(gate + 0.22, 22, 10),
      block([0.6, 0.6, 1.0, 1.0], 8, 8, 'gable-y', 'wood', 'shingle', { delay: 18 }),
    ],
  };
});
// The castle tier: a higher bank, a roofed gate, a watch platform, a great hall behind the hall of the door.
rewrite('castle', (d, look, banner) => {
  const gate = d.x0 + (d.x1 - d.x0) * 0.28;
  return {
    patches: [patch([0.45, 0.45, 2.55, 2.55], 'soil')],
    blocks: [
      ...ring(11, 10, gate),
      block([0.5, 0.5, 0.86, 0.86], 34, 10, 'pyramid', 'wood', 'shingle', { windows: 1, ornament: 'banner', accentMaterial: banner, delay: 5 }),
      block([0.95, 0.62, 2.4, 1.2], doorWall + 4, 30, 'gable-x', 'wood', 'shingle', { windows: 3, trim: 'timber', ornament: 'banner', accentMaterial: banner, delay: 12 }),
      block([d.x0, d.y1 - 0.72, d.x1, d.y1], doorWall, 22, 'gable-x', 'wood', 'shingle', { windows: 2, door: true, trim: 'timber', delay: 16 }),
      gatePost(gate - 0.22, 28, 10),
      gatePost(gate + 0.22, 28, 10),
      block([gate - 0.32, 2.58, gate + 0.32, 2.92], 4, 9, 'gable-x', 'beam', 'shingle', { base: 28, delay: 16 }),
    ],
  };
});
// A stave tower: four storeys, each smaller than the one below and each under its own shingle roof.
rewrite('mage-tower', (d) => {
  const storey = (inset, base, wall, roof, more = {}) =>
    block([d.x0 + inset, 0.18 + inset, d.x1 - inset, d.y1 - inset], wall, roof, 'pyramid', 'wood', 'shingle', { base, delay: base / 4, ...more });
  return {
    patches: [],
    blocks: [
      storey(0, 0, doorWall - 2, 12, { door: true }),
      storey(0.07, 20, 9, 11, { windows: 1 }),
      storey(0.13, 36, 8, 11),
      storey(0.19, 51, 7, 18, { ornament: 'crystal', accentMaterial: 'crystal' }),
    ],
  };
});
console.log('rewrote townhouse, manor, keep, castle, mage-tower');
