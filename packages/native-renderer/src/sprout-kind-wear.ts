// Clothes by kind and gear by tier for merged tree children. A tier changes the cut of the
// gear; the equipped make determines its material and the kind determines the cloth dye (`kindColours`).
import type { Variety } from '../../engine/src/kind-varieties';
import type { UnitType } from '../../engine/src/unit-types';
import { contour, ellipse, mapped, type Cubic, type Knot } from './sprout-curves';

export interface WearLayer<Ink> {
  name: string;
  ink: Ink;
  path: Cubic;
  detail?: true;
}
export type ClothInk = 'dye' | 'dyeShade' | 'dyeLight' | 'linen' | 'linenShade' | 'pin' | 'leather' | 'shearling' |
  'ember' | 'soot' | 'rime' | 'rimeShade' | 'lime' | 'limeShade' | 'leaf' | 'gold' | 'storm';
export type GearInk = 'wood' | 'woodShade' | 'leather' | 'iron' | 'ironShade' | 'edge' |
  'bronze' | 'cord' | 'stone' | 'seed' | 'seedShade' | 'dye' | 'stain' | 'birch' |
  'ember' | 'emberShade' | 'soot' | 'rime' | 'rimeShade' | 'leaf' | 'leafShade' | 'lime' | 'gilt' | 'storm';
export type Body = 'male' | 'female';

interface Outfit {
  bodice: WearLayer<ClothInk>[];
  lower: WearLayer<ClothInk>[];
  cuffs?: ClothInk;
}

export interface BowPins { tip: number; span: number }
const curve = (...knots: Knot[]): Cubic => contour(knots);
const gearPart = (name: string, ink: GearInk, path: Cubic, detail?: true): WearLayer<GearInk> => ({ name, ink, path, detail });
const layer = (name: string, ink: ClothInk, path: Cubic): WearLayer<ClothInk> => ({ name, ink, path });
const pin = (x: number, y: number) => ({ ...layer('bronze pin', 'pin', ellipse(x, y, 3.1, 4.2)), detail: true as const });

const workerBib = layer('work apron bib', 'dyeShade', curve(
  [-27, -105], [-19, -108], [-14, -98], [12, -98], [18, -108], [25, -106],
  [21, -94], [17, -78], [-17, -78], [-21, -94],
));
const guardYoke = layer('guard’s dipped yoke', 'dye', curve(
  [-31, -102], [-23, -107], [-13, -105], [2, -94], [17, -106], [26, -107],
  [31, -102], [22, -91], [2, -81, .22], [-20, -89], [-30, -92],
));
const guardBib = layer('linen throat', 'linen', curve([-14, -105], [2, -96, .25], [17, -105], [2, -90, .12]));
const huntWrap = layer('wool cross-wrap', 'dyeShade', curve(
  [-32, -102], [-23, -107], [-15, -106], [-6, -98], [12, -91], [26, -88],
  [25, -79], [13, -80], [-9, -87], [-29, -93, .35],
));
const runeFront = layer('woven chest facing', 'dye', curve(
  [-20, -108], [-9, -107], [2, -101], [13, -108], [22, -108], [15, -95],
  [13, -78], [-15, -78], [-16, -97],
));

// The tops of these panels reach into the belt. The garment and its facings share the same hem map.
const outfits: Record<UnitType, Record<Body, Outfit>> = {
  worker: {
    male: {
      bodice: [workerBib],
      lower: [layer('half apron', 'dyeLight', curve([-23, -74], [2, -73], [-2, -42], [-7, -29, .3],
        [-21, -26, .3], [-34, -31, .27], [-31, -44]))],
    },
    female: {
      bodice: [workerBib, pin(-15, -100), pin(13, -100)],
      lower: [layer('apron fall', 'dyeLight', curve([-20, -74], [19, -74], [22, -48], [31, -24, .35],
        [12, -16, .4], [-12, -16, .4], [-30, -24, .36], [-25, -46]))],
    },
  },
  warrior: {
    male: {
      bodice: [guardYoke, guardBib],
      lower: [
        layer('near guard panel', 'dyeLight', curve([-23, -73], [-3, -70], [-7, -44], [-12, -27, .25], [-28, -22, .22])),
        layer('far guard panel', 'dyeLight', curve([8, -72], [24, -74], [33, -28, .21], [15, -35, .21])),
      ],
    },
    female: {
      bodice: [guardYoke, guardBib, pin(-14, -96), pin(16, -96)],
      lower: [layer('shaped overdress', 'dyeLight', curve([-23, -74], [23, -74], [32, -33, .25],
        [10, -22, .28], [-4, -28], [-33, -34, .29]))],
    },
  },
  archer: {
    male: {
      bodice: [huntWrap],
      lower: [layer('turned wrap edge', 'dye', curve([-24, -74], [3, -73], [-6, -52], [-31, -32], [-28, -53]))],
    },
    female: {
      bodice: [huntWrap, pin(-17, -99)],
      lower: [layer('diagonal wrap fall', 'dye', curve([-23, -74], [9, -72], [1, -53], [-16, -35, .35],
        [-37, -23, .32], [-28, -52]))],
    },
  },
  mage: {
    male: {
      bodice: [runeFront, pin(1, -99)],
      lower: [
        layer('near woven facing', 'dye', curve([-18, -74], [-4, -72], [-7, -49], [-12, -21], [-25, -22])),
        layer('far woven facing', 'dye', curve([8, -72], [20, -74], [27, -22], [14, -21], [10, -53])),
      ],
    },
    female: {
      bodice: [runeFront, pin(1, -99)],
      lower: [layer('woven robe panel', 'dye', curve([-14, -74], [13, -74], [17, -53], [23, -16, .28],
        [1, -13, .32], [-23, -16, .28], [-17, -51]))],
    },
  },
};

// The varieties of a kind (`kind-varieties.ts`) wear its outfit with their own accents over it, so the three mages and
// the archer and the skald read apart at the close cuts; in the crowd they fold into the kind's cloth fills.
const emberSash = layer('ember sash', 'ember', curve(
  [-26, -104], [-18, -108], [22, -84, .4], [21, -77], [12, -79], [-24, -97, .4],
));
const rimeMantle = layer('rime mantle', 'rime', curve(
  [-33, -101, .26], [-22, -110, .26], [2, -104], [26, -110, .3], [33, -100, .3], [22, -93], [2, -97], [-22, -93],
));
const rimeClasp = { ...layer('rime clasp', 'rimeShade', ellipse(2, -98, 3.6, 3.6)), detail: true as const };
const stole = (x: number) => layer('herb stole', 'lime', curve([x - 3.5, -108, .3], [x + 3.5, -108, .3], [x + 3.5, -77, .2], [x - 3.5, -77, .2]));
const stoleTail = (x: number) => layer('stole tail', 'lime', curve([x - 3.5, -74], [x + 3.5, -74], [x + 3.2, -36], [x, -31, .5], [x - 3.2, -36]));
const leafPin = { ...layer('leaf brooch', 'leaf', curve([-15, -97, .6], [-11, -102, .6], [-7, -97, .6], [-11, -92, .6])), detail: true as const };
const boltSash = layer('bolt sash', 'gold', curve(
  [-26, -104], [-18, -108], [0, -98, .1], [-3, -94, .1], [22, -84], [21, -77], [12, -79], [-9, -87, .1], [-6, -91, .1], [-24, -97],
));
const skaldSash = layer('skald’s sash', 'gold', curve(
  [24, -106], [30, -101], [-17, -79, .4], [-26, -81], [-20, -88, .4],
));
const varietyOutfits: Partial<Record<Variety, Record<Body, Outfit>>> = {
  fire: {
    male: { bodice: [runeFront, emberSash], lower: outfits.mage.male.lower.map((l) => ({ ...l, ink: 'soot' as ClothInk })) },
    female: { bodice: [runeFront, emberSash], lower: outfits.mage.female.lower.map((l) => ({ ...l, ink: 'soot' as ClothInk })) },
  },
  lightning: {
    male: { bodice: [runeFront, boltSash], lower: outfits.mage.male.lower.map((l) => ({ ...l, ink: 'storm' as ClothInk })) },
    female: { bodice: [runeFront, boltSash], lower: outfits.mage.female.lower.map((l) => ({ ...l, ink: 'storm' as ClothInk })) },
  },
  ice: {
    male: { bodice: [runeFront, rimeMantle, rimeClasp], lower: outfits.mage.male.lower.map((l) => ({ ...l, ink: 'rimeShade' as ClothInk })) },
    female: { bodice: [runeFront, rimeMantle, rimeClasp], lower: outfits.mage.female.lower.map((l) => ({ ...l, ink: 'rimeShade' as ClothInk })) },
  },
  healer: {
    male: { bodice: [runeFront, stole(-11), stole(11), leafPin], lower: [...outfits.mage.male.lower, stoleTail(-11), stoleTail(11)] },
    female: { bodice: [runeFront, stole(-11), stole(11), leafPin], lower: [...outfits.mage.female.lower, stoleTail(-11), stoleTail(11)] },
  },
  skald: {
    male: { bodice: [skaldSash, pin(-15, -100)], lower: outfits.archer.male.lower },
    female: { bodice: [skaldSash, pin(-15, -100)], lower: outfits.archer.female.lower },
  },
};

export const kindHem: Record<UnitType, { width: number; length: number; slant: number }> = {
  worker: { width: .98, length: -1, slant: 0 },
  warrior: { width: 1.07, length: 0, slant: 0 },
  archer: { width: .91, length: -2, slant: 7 },
  mage: { width: .91, length: 3, slant: 0 },
};

const studyHaft = (from: number, to: number, width = 3.6) => gearPart('haft', 'woodShade', curve(
  [from, -width * .83, .45], [3, -width], [to, -width * .82, .32],
  [to, width * .82, .32], [4, width], [from, width * .83, .45],
));
const grip = (half: number, width: number) => gearPart('grip wrap', 'leather', curve(
  [-half, -width, .28], [half, -width, .28], [half, width, .28], [-half, width, .28],
));

const studies: readonly { id: string; label: string; description: string; action: string; layers: WearLayer<GearInk>[] }[] = [
  {
    id: 'axe', label: 'Bearded axe', action: 'axe',
    description: 'A compact one-handed axe with a low curved blade.',
    layers: [
      studyHaft(-17, 37, 4.2), grip(7, 4.9),
      gearPart('iron head', 'iron', [
        27, -4, 30, -9, 36, -9, 41, -7, 41, -1, 47, 5, 51, 13,
        47, 19, 35, 23, 24, 20, 30, 13, 33, 8, 31, 3, 30, 0, 28, -1, 27, -4,
      ]),
      gearPart('cutting bevel', 'edge', [
        49, 9, 50, 10, 51, 12, 51, 13, 47, 19, 35, 23, 24, 20,
        26, 18, 27, 16, 28, 15, 37, 17, 46, 13, 49, 9,
      ]),
      gearPart('head socket', 'ironShade', curve([27, -6, .32], [40, -7, .32], [41, 2], [31, 2, .32])),
    ],
  },
  {
    id: 'spear', label: 'Leaf spear', action: 'thrust',
    description: 'A long ash shaft carries a wide, ridged leaf point.',
    layers: [
      studyHaft(-41, 75, 3.05), grip(8, 4.2),
      gearPart('spearhead', 'iron', [
        62, -4, 69, -5, 70, -11, 78, -11, 87, -9, 96, -2, 101, 0,
        93, 4, 85, 10, 78, 10, 72, 10, 70, 5, 62, 4, 62, 1, 62, -1, 62, -4,
      ]),
      gearPart('ridge', 'edge', [78, -11, 87, -9, 96, -2, 101, 0, 93, -1, 81, 2, 74, 1, 75, -4, 77, -7, 78, -11]),
      gearPart('ferrule', 'leather', curve([58, -4], [71, -5], [71, 5], [58, 4])),
    ],
  },
  {
    id: 'sword', label: 'Timber guard seax', action: 'cut',
    description: 'A broad straight edge with a clipped tip and warm brass fittings.',
    layers: [
      gearPart('handle', 'leather', curve([-18, -3, .42], [14, -4, .3], [14, 4, .3], [-18, 3, .42])),
      gearPart('pommel', 'bronze', curve([-19, -6, .3], [-12, -6, .4], [-12, 6, .4], [-19, 6, .3])),
      gearPart('blade', 'iron', curve([10, -7, .2], [55, -8], [69, 2, .12], [59, 7, .1], [10, 7, .2])),
      gearPart('bevel', 'edge', curve([13, 3], [61, 4], [69, 2, .1], [59, 7, .1], [13, 7])),
      gearPart('crossguard', 'bronze', curve([7, -10, .42], [13, -13, .35], [15, -8], [15, 9], [12, 13, .35], [7, 9, .42])),
    ],
  },
  {
    id: 'hammer', label: 'Oak mallet', action: 'hammer',
    description: 'A bound block of oak makes the head easy to read in motion.',
    layers: [
      studyHaft(-20, 40, 4.6), grip(8, 5.4),
      gearPart('oak block', 'wood', curve([30, -21, .42], [45, -22, .38], [52, -15, .42],
        [52, 15, .46], [44, 22, .35], [30, 20, .55], [26, 12], [27, -13])),
      gearPart('facing', 'woodShade', curve([48, -18, .35], [53, -14, .35], [53, 16, .45],
        [44, 22, .35], [30, 20, .47], [28, 16], [45, 16, .55])),
      gearPart('upper band', 'ironShade', curve([29, -17, .2], [50, -18, .32], [52, -12, .24], [28, -11, .2])),
      gearPart('lower band', 'ironShade', curve([27, 11, .29], [53, 11, .3], [52, 17, .32], [28, 17, .3])),
    ],
  },
  {
    id: 'bow', label: 'Yew recurve', action: 'bow',
    description: 'Swept tips and a pale inner limb give the bow a clear profile.',
    layers: [
      gearPart('recurve stave', 'woodShade', [
        -29, -50, -21, -51, -20, -41, -14, -37,
        -7, -32, 3, -27, 5, -16, 6, -11, 5, -5, 4, 0, 5, 7, 7, 12, 5, 17,
        2, 27, -7, 32, -14, 37, -20, 41, -21, 51, -29, 50,
        -29, 47, -27, 44, -26, 42, -24, 32, -15, 25, -9, 19,
        -4, 15, -4, 8, -4, 0, -4, -8, -4, -15, -9, -19,
        -15, -25, -24, -32, -26, -42, -27, -44, -29, -47, -29, -50,
      ]),
      gearPart('sapwood', 'wood', [
        -27, -48, -22, -48, -21, -40, -17, -36,
        -8, -29, 1, -23, 2, -15, 1, -8, 1, -4, 0, 0, 1, 4, 1, 8, 2, 15,
        1, 23, -8, 29, -17, 36, -21, 40, -22, 48, -27, 48,
        -25, 45, -24, 41, -23, 38, -17, 28, -7, 24, -3, 17,
        0, 11, -2, 4, -2, 0, -2, -4, 0, -11, -3, -17,
        -7, -24, -17, -28, -23, -38, -24, -41, -25, -45, -27, -48,
      ]),
      gearPart('bow grip', 'leather', curve([-5, -9, .45], [5, -9, .48], [5, 9, .48], [-5, 9, .45])),
    ],
  },
  {
    id: 'staff', label: 'Seed staff', action: 'cast',
    description: 'Dark branches cup a pale green seed in a small fork.',
    layers: [
      studyHaft(-25, 61, 4.4), grip(8, 5.2),
      gearPart('fork', 'woodShade', curve([51, -4], [58, -12], [73, -13, .47], [76, -9, .42],
        [66, -7], [66, 7], [77, 9, .44], [73, 13, .48], [59, 11], [51, 5])),
      gearPart('seed', 'seedShade', curve([66, -8, .38], [77, -12, .38], [86, -6, .22], [90, 3, .48],
        [80, 11, .45], [70, 8], [64, 2, .44])),
      gearPart('light on seed', 'seed', curve([66, -8, .25], [76, -12, .32], [86, -6],
        [86, 0, .42], [77, 5, .22], [69, 2, .6])),
    ],
  },
];


type GearLayers = WearLayer<GearInk>[];
const part = gearPart;
const shaft = (from: number, to: number, radius = 3.6): WearLayer<GearInk> =>
  part('ashwood shaft', 'woodShade', curve([from, -radius], [to, -radius, .34], [to, radius, .33], [from, radius, .3]));
const ferrule = (x: number, radius = 5, ink: GearInk = 'leather'): WearLayer<GearInk> =>
  part('binding', ink, curve([x - 6, -radius, .3], [x + 6, -radius, .3], [x + 6, radius, .28], [x - 6, radius, .28]));
const fromStudy = (id: string): GearLayers => studies.find(weapon => weapon.id === id)!.layers;
type Cut = (level: number) => GearLayers;

const axes: Cut = tier => {
  if (tier === 3) return fromStudy('axe');
  return [
    shaft(-16, 39, 4.2),
    part(tier === 1 ? 'carved head' : 'flint bit', tier === 1 ? 'wood' : 'stone', tier === 1
      ? curve([29, -6, .34], [38, -7, .28], [41, 1], [45, 13, .35],
        [37, 17, .36], [24, 16, .36], [29, 6])
      : curve([29, -7, .23], [37, -7], [41, -2], [45, 6], [48, 13, .15], [41, 18], [24, 21, .1], [27, 9])),
    part('edge plane', tier === 1 ? 'woodShade' : 'iron', tier === 1
      ? curve([43, 10], [45, 13], [37, 17], [25, 16], [27, 13], [37, 14])
      : curve([44, 9], [47, 13, .19], [40, 18], [24, 21], [26, 16], [37, 15])),
    ferrule(34, 5),
  ];
};

const picks: Cut = tier => [
  shaft(-38, 56, 4.15),
  part('pick head', tier === 1 ? 'wood' : tier === 2 ? 'stone' : 'iron', tier === 1
    ? curve([50, -7], [59, -9, .35], [63, 5], [57, 24, .14], [47, 32, .08], [52, 18], [49, 3])
    : tier === 2
      ? curve([45, -26, .12], [53, -22], [61, -10], [65, 5], [60, 23], [52, 30, .17],
        [50, 19], [54, 3], [49, -13])
      : curve([37, -34, .12], [52, -24], [61, -9], [64, 5], [58, 27], [49, 37, .14],
        [50, 23], [52, 5], [48, -11])),
  part('worked edge', tier === 3 ? 'edge' : tier === 2 ? 'iron' : 'woodShade',
    curve([57, 8], [60, 10], [57, 23], [52, 28], [54, 16])),
  ferrule(55, tier === 1 ? 5.4 : 6, tier === 3 ? 'ironShade' : 'cord'),
];

const hammers: Cut = tier => {
  if (tier === 1) return fromStudy('hammer');
  return [
    shaft(-25, 42, 4.7), ferrule(0, 5.3),
    part('hammer block', tier === 2 ? 'stone' : 'iron', tier === 2
      ? curve([31, -16, .45], [46, -17, .46], [55, -9, .55], [54, 11, .52],
        [47, 19, .44], [32, 18, .46], [26, 11], [26, -9])
      : curve([30, -20, .32], [50, -21, .29], [54, -15], [51, 14], [53, 23, .24],
        [31, 23, .27], [26, 17], [29, 12], [28, -9])),
    part('hammer face', tier === 2 ? 'ironShade' : 'edge', curve([30, 10], [50, 10], [53, 17, .27],
      [50, 21, .35], [29, 20, .31], [26, 16, .21])),
    ferrule(39, 6.3, tier === 2 ? 'cord' : 'ironShade'),
  ];
};

const shovelBlades = [
  curve([35, -5], [45, -14, .43], [57, -15, .48], [64, -8, .46], [66, 0, .48],
    [61, 13, .48], [55, 16, .42], [44, 14, .5], [35, 5]),
  curve([37, -6], [46, -16, .26], [64, -16], [70, -9, .31], [70, 9, .33],
    [63, 16], [46, 16, .26], [37, 6]),
  curve([37, -6, .3], [47, -20, .32], [60, -17], [73, 0, .22], [59, 17], [47, 20, .32], [37, 6]),
];
const shovels: Cut = tier => [
  shaft(-35, 48, 4), ferrule(0, 5),
  part('shovel blade', tier === 1 ? 'wood' : tier === 2 ? 'stone' : 'iron', shovelBlades[tier - 1]),
  part('blade spine', tier === 1 ? 'woodShade' : 'edge', curve([43, -4, .25], [tier === 3 ? 69 : 62, 0, .2],
    [49, 5], [43, 3, .3]), true),
];

const spears: Cut = tier => {
  if (tier === 3) return fromStudy('spear');
  return [
    shaft(-40, tier === 2 ? 77 : 84, 3.25), ferrule(0, 4.6),
    part('spear point', tier === 1 ? 'wood' : 'stone', tier === 1
      ? curve([69, -4, .22], [80, -7, .24], [95, 0, .12], [81, 7], [69, 4, .3])
      : curve([69, -5], [74, -12, .18], [85, -9], [98, 0, .06], [88, 6], [77, 11, .14], [71, 5])),
    part('point plane', tier === 1 ? 'woodShade' : 'iron', curve([76, -6], [96, 0, .04], [81, 3], [74, 1])),
    ferrule(68, 4.6, 'cord'),
  ];
};

const swords: Cut = tier => {
  if (tier === 3) return fromStudy('sword');
  return [
    part('sword handle', 'leather', curve([-18, -4, .42], [15, -4, .28], [15, 4, .28], [-18, 4, .42])),
    part('sword blade', tier === 1 ? 'wood' : 'stone', tier === 1
      ? curve([10, -6, .3], [56, -6], [64, -2, .3], [64, 3, .35], [55, 7], [10, 7, .31])
      : curve([12, -7, .2], [32, -8], [43, -6], [57, -8], [69, -1, .14], [59, 7], [25, 8], [12, 7, .2])),
    part('edge', tier === 1 ? 'woodShade' : 'iron', curve([15, 3], [51, 2], [62, 1], [56, 7], [15, 7])),
    ferrule(9, 9.5, tier === 1 ? 'woodShade' : 'bronze'),
  ];
};

const maces: Cut = tier => {
  if (tier === 1) return [
    part('knotwood cudgel', 'woodShade', curve([-26, -3, .52], [17, -4], [36, -9], [50, -13, .53],
      [58, -7, .43], [58, 7, .46], [49, 13, .42], [24, 7], [-24, 4, .47])),
    part('knotwood grain', 'wood', curve([29, -6], [48, -12], [55, -7], [47, -3], [30, 1])),
    ferrule(0, 5.1),
  ];
  return [
    shaft(-27, 52, 4.55), ferrule(0, 5.8),
    part('mace head', tier === 2 ? 'stone' : 'ironShade', tier === 2
      ? curve([32, -15, .32], [45, -23, .22], [56, -15, .19], [62, -4, .3], [58, 12, .28],
        [50, 20, .26], [36, 18, .31], [29, 9])
      : curve([32, -14], [38, -26, .22], [45, -19], [53, -25, .21], [60, -15],
        [60, 15], [53, 25, .24], [44, 20], [38, 25, .23], [31, 14])),
    part('raised plane', tier === 2 ? 'ironShade' : 'iron', curve([35, -14], [45, -21, .19], [52, -17],
      [50, -2], [42, 17, .2], [35, 14])),
    ferrule(33, 5.4, tier === 2 ? 'cord' : 'bronze'),
  ];
};

const staffs: Cut = tier => {
  if (tier === 3) return fromStudy('staff');
  return [
    shaft(-25, 65, 4.35), ferrule(0, 5.1),
    part('crooked staff crown', 'woodShade', curve([51, -3], [59, -6], [65, -14, .4],
      [73, -15, .42], [78, -7, .35], [74, -4], [69, -8], [65, -2], [61, 5])),
    ...(tier === 1
      ? [part('carved crown', 'wood', curve([63, -7], [66, -13], [73, -14], [77, -8], [70, -9]))]
      : [
        part('rune stone', 'stone', curve([64, -12, .27], [75, -16, .24], [84, -7, .28],
          [83, 5, .24], [72, 10, .21], [62, 2, .3])),
        part('rune inlay', 'seed', curve([67, -4], [78, -10], [78, 3], [74, 4], [74, -3], [68, 1])),
        ferrule(62, 5.8, 'cord'),
      ]),
  ];
};

/** A closed path of straight cubics through the points: for what is truly sharp, a crystal's facets. */
const facets = (...points: [number, number][]): Cubic => {
  const out: Cubic = [...points[0]];
  for (let i = 1; i <= points.length; i++) {
    const [ax, ay] = points[i - 1], [bx, by] = points[i % points.length];
    out.push(ax + (bx - ax) / 3, ay + (by - ay) / 3, ax + (bx - ax) * 2 / 3, ay + (by - ay) * 2 / 3, bx, by);
  }
  return out;
};
// The mages' varieties hold their own staffs (`kind-varieties.ts`); the tier sets the cut as for every line.
/** Fire: a charred staff forking at its head round a tongue of flame. */
const fireStaffs: Cut = tier => {
  const k = 1 + (tier - 1) * .18;
  return [
    shaft(-25, 60, 4.3),
    part('charred end', 'soot', curve([38, -4.5, .3], [60, -4.5, .3], [60, 4.5, .3], [38, 4.5, .3])),
    part('forked head', 'soot', curve([55, -4], [65, -7], [74, -14 * k, .3], [80, -13 * k, .3], [70, -3],
      [70, 3], [80, 13 * k, .3], [74, 14 * k, .3], [65, 7], [55, 4])),
    part('flame', 'emberShade', curve([66, -6 * k, .45], [79, -9 * k, .4], [70 + 26 * k, 0, .08], [79, 9 * k, .4], [66, 6 * k, .45])),
    part('flame heart', 'ember', curve([69, -3.5 * k, .45], [78, -5 * k, .4], [68 + 19 * k, 0, .08], [78, 5 * k, .4], [69, 3.5 * k, .45])),
    ...(tier > 1 ? [ferrule(55, 5.4, tier === 3 ? 'gilt' : 'bronze')] : []),
    ...(tier === 3 ? [part('second tongue', 'emberShade', curve([74, -9, .4], [86, -18, .1], [80, -7, .4]))] : []),
  ];
};
/** Lightning: a staff bound in storm-blue under a gilt bolt, sharp as a bolt is, its upper arm lit. */
const lightningStaffs: Cut = tier => {
  const k = 1 + (tier - 1) * .16, w = 2.3 * (1 + (tier - 1) * .1),
    at = (u: number, v: number): [number, number] => [60 + v * 2.1 * k, (u - 3) * w];
  return [
    shaft(-25, 60, 4.3), ferrule(0, 5),
    part('storm collar', 'storm', curve([50, -5, .3], [62, -5.5, .3], [62, 5.5, .3], [50, 5, .3])),
    part('bolt', 'gilt', facets(at(0, 0), at(6, 0), at(3, 7), at(8, 7), at(-1, 18), at(2, 9), at(-2, 9))),
    part('lit arm', 'lime', facets(at(0, 0), at(2, 0), at(1.5, 7), at(-2, 9))),
    ...(tier > 1 ? [ferrule(48, 5.4, tier === 3 ? 'gilt' : 'bronze')] : []),
    ...(tier === 3 ? [part('spark', 'gilt', facets([68, 10], [77, 15], [73, 16], [80, 23], [68, 15], [72, 14]))] : []),
  ];
};
/** Water and ice: a pale staff crowned with a shard of rime between two small ones. */
const iceStaffs: Cut = tier => {
  const k = 1 + (tier - 1) * .2;
  return [
    shaft(-25, 62, 4.2), ferrule(0, 5),
    part('near shard', 'rimeShade', facets([60, -2], [64, -7], [74 + 4 * k, -19 * k], [79 + 4 * k, -16 * k], [68, -1])),
    part('far shard', 'rimeShade', facets([60, 2], [68, 1], [79 + 4 * k, 16 * k], [74 + 4 * k, 19 * k], [64, 7])),
    part('crystal', 'rimeShade', facets([60, -6], [70, -9 * k], [76 + 12 * k, -5 * k], [80 + 12 * k, 0], [76 + 12 * k, 5 * k], [70, 9 * k], [60, 6])),
    part('lit facet', 'rime', facets([62, -5], [70, -8 * k], [76 + 12 * k, -4.5 * k], [80 + 12 * k, 0], [68, 0])),
    part('lit shard', 'rime', facets([64, -6], [74 + 4 * k, -18 * k], [70, -6]), true),
    ferrule(58, 5.4, tier === 1 ? 'cord' : 'bronze'),
  ];
};
/** The healer: a crooked wooden staff in bud, a pouch of herbs hung at its neck. */
const healerStaffs: Cut = tier => {
  const leaf = (x: number, y: number, dx: number, dy: number, ink: GearInk) => part('leaf', ink, curve(
    [x, y, .6], [x + dx * .5 - dy * .35, y + dy * .5 + dx * .35, .6], [x + dx, y + dy, .1], [x + dx * .5 + dy * .35, y + dy * .5 - dx * .35, .6]));
  return [
    shaft(-25, 64, 4.3), ferrule(0, 5),
    part('crooked crown', 'woodShade', curve([55, -3], [64, -5], [70, -11, .4], [76, -9, .4], [72, -3], [66, 2], [58, 4])),
    leaf(70, -10, 15, -15, 'leafShade'),
    leaf(75, -8, 21, 2, 'leaf'),
    leaf(64, -4, 4, -19, 'leaf'),
    ...(tier > 1 ? [leaf(60, 3, 12, 13, 'leafShade'), ferrule(52, 5.2, 'gilt')] : []),
    ...(tier === 3 ? [part('pale bud', 'lime', ellipse(82, -15, 4.6, 4.6))] : []),
    part('herb pouch', 'leather', curve([46, 4], [54, 4], [56, 14, .5], [50, 19, .5], [44, 14, .5])),
    part('pouch cord', 'cord', curve([47, 3], [53, 3], [53, 6], [47, 6]), true),
  ];
};
/** The skald's lyre, held where an archer holds a bow and plucked with the bow's draw. */
const lyres: Cut = tier => lyreParts(tier).map((layer) => ({ ...layer, path: mapped(layer.path, (x, y) => [x * 1.3 - 4, y * 1.3]) }));
const lyreParts: Cut = tier => [
  part('near arm', 'woodShade', curve([-25, 8], [-30, -16, .4], [-27, -33, .3], [-20, -33, .3], [-22, -16, .4], [-18, 6])),
  part('far arm', 'woodShade', curve([-1, 6], [3, -16, .4], [-1, -33, .3], [6, -33, .3], [9, -16, .4], [5, 8])),
  part('yoke', tier === 3 ? 'gilt' : 'wood', curve([-29, -35, .3], [8, -35, .3], [8, -29, .3], [-29, -29, .3])),
  ...[-16, -11, -6].map((x) => part('lyre string', 'cord', curve([x - .7, -29, .1], [x + .7, -29, .1], [x + .7, 8, .1], [x - .7, 8, .1]), true)),
  part('sound box', 'wood', curve([-26, 5, .4], [5, 5, .4], [6, 20, .5], [-10, 28, .5], [-27, 20, .5])),
  part('bridge', tier === 1 ? 'woodShade' : 'bronze', curve([-19, 11, .2], [-2, 11, .2], [-2, 14, .2], [-19, 14, .2])),
  ...(tier > 1 ? [part('arm cap', 'bronze', ellipse(-24, -33, 3.2, 3.2), true), part('arm cap', 'bronze', ellipse(2, -33, 3.2, 3.2), true)] : []),
];

const bowPins: readonly BowPins[] = [{ tip: -24, span: 37 }, { tip: -27, span: 48 }, { tip: -30, span: 58 }];
const bows: Cut = tier => {
  if (tier === 2) return fromStudy('bow');
  const { tip: pin, span } = bowPins[tier - 1], tip = pin + 2;
  const crown = tier === 1 ? 4.5 : 3.5;
  return [
    part('bow stave', 'woodShade', [
      tip - 2, -span - 1,
      tip + 4, -span + 3, crown, -.50 * span, crown, 0,
      crown, .50 * span, tip + 4, span - 3, tip - 2, span + 1,
      tip - 4, span - 1, tip - 4, span - 4, tip - 3, span - 6,
      tip + 1, span - 11, -5, .37 * span, -5, 0,
      -5, -.37 * span, tip + 1, -span + 11, tip - 3, -span + 6,
      tip - 4, -span + 4, tip - 4, -span + 1, tip - 2, -span - 1,
    ]),
    part('sapwood face', 'wood', [
      tip, -span, tip + 7, -span + 14, crown, -.38 * span, crown - 1, 0,
      crown, .38 * span, tip + 7, span - 14, tip, span,
      tip - 2, span - 4, -1, .46 * span, -1, 0,
      -1, -.46 * span, tip - 2, -span + 4, tip, -span,
    ], true),
    part('handle wrap', tier === 1 ? 'cord' : 'leather', curve([-5, -8, .41], [5, -8, .44], [5, 8, .41], [-5, 8, .4])),
  ];
};



function shieldCut(tier: number): GearLayers {
  const width = [22, 26, 31][tier - 1], height = [23, 31, 35][tier - 1];
  const layers = [
    part('shield edging', tier === 3 ? 'ironShade' : 'leather', ellipse(-1, 1, width, height)),
    part('shield board', tier === 1 ? 'birch' : 'stain', ellipse(-1, 1, width - 3.4, height - 3.4), true),
    part('painted plank', 'dye', curve([-8, 7 - height, .35], [7, 7 - height, .35],
      [9, 1], [6, height - 4, .37], [-7, height - 4, .36]), true),
  ];
  if (tier === 2) {
    for (const [x, y] of [[-17, -14], [14, -15], [15, 16], [-16, 17]]) {
      layers.push(part('stone stud', 'stone', curve([x - 4, y - 2, .25], [x - 1, y - 4, .22],
        [x + 3, y - 2, .15], [x + 3, y + 2, .21], [x, y + 4, .24], [x - 4, y + 2, .26]), true));
    }
  }
  if (tier === 3) layers.push(part('bright rim arc', 'iron', [
    -29, 8, -32, -5, -25, -24, -14, -29, -4, -33, 7, -31, 15, -26,
    5, -29, -2, -28, -10, -25, -19, -21, -26, -8, -29, 8,
  ], true));
  layers.push(
    part('shield boss', tier === 1 ? 'woodShade' : 'ironShade', ellipse(0, 1, tier === 1 ? 7 : 8.1, tier === 1 ? 7.6 : 8.8), true),
    part('boss face', tier === 1 ? 'bronze' : 'edge', ellipse(-1.2, -.6, 4.5, 4.9), true),
  );
  return layers;
}


/** The outfit a tree child of `type` wears, by its figure's cut. */
export const kindOutfit = (type: UnitType, body: Body, variety?: Variety | null): Outfit =>
  (variety && varietyOutfits[variety]?.[body]) || outfits[type][body];
/** The gear lines with a cut a tier, by the game's held item. */
const lines: Record<string, Cut> = {
  axe: axes, pick: picks, hammer: hammers, shovel: shovels, spear: spears,
  sword: swords, club: maces, maul: maces, staff: staffs, bow: bows,
  'staff-fire': fireStaffs, 'staff-lightning': lightningStaffs, 'staff-ice': iceStaffs, 'staff-healer': healerStaffs, lyre: lyres,
};
/** The line a variety holds in place of its kind's (`kind-varieties.ts`): a mage's own staff, a skald's lyre. */
export function varietyLine(item: string | null, variety: Variety | null | undefined): string | null {
  if (!item || !variety) return item;
  if (item === 'staff' && (variety === 'fire' || variety === 'lightning' || variety === 'ice' || variety === 'healer')) return 'staff-' + variety;
  if (item === 'bow' && variety === 'skald') return 'lyre';
  return item;
}
/** Shorten the working end without shrinking the grip or thinning the head. */
export const lineScale: Record<string, number> = { axe: 0.8, hammer: 0.8, shovel: 0.75 };
const cutCache = new Map<string, GearLayers | null>();
/** The cut of `item` at `tier` (1 to 3), or null for an item with no line here. */
export function tierCut(item: string, tier: number): GearLayers | null {
  const key = item + tier;
  let cut = cutCache.get(key);
  if (cut === undefined) cutCache.set(key, (cut = lines[item] ? lines[item](Math.max(1, Math.min(3, tier))) : null));
  return cut;
}
/** A bow's string pins at `tier`. */
export const bowPinsAt = (tier: number): BowPins => bowPins[Math.max(1, Math.min(3, tier)) - 1];
const shieldCache = new Map<number, GearLayers>();
/** The shield's cut at `tier`. */
export function tierShield(tier: number): GearLayers {
  const t = Math.max(1, Math.min(3, tier));
  let cut = shieldCache.get(t);
  if (!cut) shieldCache.set(t, (cut = shieldCut(t)));
  return cut;
}
