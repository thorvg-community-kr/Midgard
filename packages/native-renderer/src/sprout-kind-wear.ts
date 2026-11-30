// Clothes by kind and gear by tier for merged tree children, an experiment behind `kindUpgrades` (`experiments.ts`).
// The user, 2026-12-01: "Separate clothes for each branch / weapons and equipment that change on upgrade." Ported from
// the Codex session's board (2026-11-30, `artifacts/tree-child-modules/class-outfits.ts`, `class-gear.ts`, `gear.ts`):
// ten outfits (each kind, a male and a female cut) drawn over the rig's bodice and hem, and three cuts of every gear
// line. There a cut followed the make; here it follows the unit's tier, and the make still colours the head
// (`sproutInk('work', look, make)`): tier is the shape of what it holds, make its material.
import type { UnitType } from '../../engine/src/unit-types';
import { contour, ellipse, type Cubic, type Knot } from './sprout-curves';

export interface WearLayer<Ink> {
  name: string;
  ink: Ink;
  path: Cubic;
}
export type ClothInk = 'dye' | 'dyeShade' | 'dyeLight' | 'linen' | 'linenShade' | 'seam' | 'pin' | 'pinShade'
  | 'leather' | 'shearling' | 'iron';
export type GearInk = 'wood' | 'woodShade' | 'leather' | 'iron' | 'ironShade' | 'edge' |
  'bronze' | 'cord' | 'stone' | 'seed' | 'seedShade' | 'dye' | 'stain' | 'birch';
export type Body = 'male' | 'female';
export interface Outfit {
  id: string;
  label: string;
  description: string;
  cape: boolean;
  bodice: WearLayer<ClothInk>[];
  lower?: Record<Body, WearLayer<ClothInk>[]>;
  shoulder?: WearLayer<ClothInk>[];
  dyedSleeves?: boolean;
}
export interface BowPins { tip: number; span: number }
const curve = (...knots: Knot[]): Cubic => contour(knots);
const gearPart = (name: string, ink: GearInk, path: Cubic): WearLayer<GearInk> => ({ name, ink, path });

const layer = (name: string, ink: ClothInk, path: Cubic): WearLayer<ClothInk> => ({ name, ink, path });
const clasp = (x: number, y: number, large = 1) => layer('oval bronze brooch', 'pin', ellipse(x, y, 3.8 * large, 5.1 * large));
const fieldPouch = (x: number, y: number) => [
  layer('leather pouch', 'leather', curve([x - 8, y - 6, .25], [x + 8, y - 5, .25], [x + 8, y + 7, .44],
    [x + 1, y + 10, .44], [x - 8, y + 7, .42])),
  layer('pouch tab', 'pin', ellipse(x, y, 2.3, 2.3)),
];
const hewTab = (side: -1 | 1, ink: ClothInk) => layer('coat facing', ink,
  curve([side * 8, -72], [side * 23, -73], [side * 26, -52], [side * 19, -45, .25], [side * 9, -48, .25]));

const outfits: Record<UnitType, Record<Body, Outfit>> = {
  worker: {
    male: {
      id: 'worker-male', label: 'Forester’s tunic', cape: false,
      description: 'Oat linen, a leather work bib, and a belt pouch over short panels.',
      bodice: [
        layer('bib braces', 'leather', curve([-26, -108], [-20, -109], [-13, -96], [10, -95], [17, -107],
          [23, -108], [16, -91], [-18, -91])),
        layer('leather work bib', 'linenShade', curve([-17, -96, .35], [16, -96, .35], [14, -79, .26], [-17, -79, .26])),
        layer('bib beam', 'seam', curve([-18, -97, .22], [16, -97, .24], [15, -93], [-17, -93])),
      ],
      lower: { male: fieldPouch(-17, -62), female: [] },
    },
    female: {
      id: 'worker-female', label: 'Gatherer’s apron dress', cape: false,
      description: 'Two bronze pins fasten the straps of a pale apron dress.',
      bodice: [
        layer('shoulder straps', 'dyeShade', curve([-25, -107], [-20, -108], [-15, -97], [12, -97], [18, -108],
          [23, -108], [16, -92], [-18, -92])),
        layer('fitted apron', 'dyeLight', curve([-17, -98, .28], [17, -98, .28], [19, -79, .24], [-17, -79, .24])),
        clasp(-16, -98, .8), clasp(14, -98, .8),
      ],
      lower: {
        male: [],
        female: [
          layer('apron fall', 'dyeLight', curve([-18, -72], [19, -72], [29, -27, .28], [11, -20, .4],
            [-12, -20, .4], [-28, -27, .34])),
          ...fieldPouch(19, -60),
        ],
      },
    },
  },
  warrior: {
    male: {
      id: 'warrior-male', label: 'Guard’s quilted jack', cape: false,
      description: 'A stout linen jack with leather edges and two broad quilted seams.',
      bodice: [
        layer('yoke outline', 'leather', curve([-33, -103], [-24, -110], [-12, -108], [0, -101], [15, -107],
          [26, -109], [33, -101], [26, -92], [11, -92], [-1, -97], [-17, -91], [-29, -91])),
        layer('quilted front', 'linenShade', curve([-21, -96], [-7, -99], [16, -99], [24, -92],
          [24, -82], [-20, -82])),
        layer('left quilt seam', 'shearling', curve([-14, -93], [-7, -97], [-3, -95], [-11, -87], [-15, -87])),
        layer('right quilt seam', 'shearling', curve([6, -94], [12, -97], [16, -95], [8, -87], [3, -87])),
      ],
      lower: { male: [hewTab(-1, 'linenShade'), hewTab(1, 'linenShade')], female: [] },
    },
    female: {
      id: 'warrior-female', label: 'Shield-bearer’s overdress', cape: false,
      description: 'A belted ivory overdress with a V-shaped leather front and paired bronze pins.',
      bodice: [
        layer('leather yoke', 'leather', curve([-30, -104], [-20, -109], [-9, -105], [1, -94], [13, -105],
          [24, -110], [31, -104], [24, -94], [9, -82], [-7, -82], [-24, -95])),
        layer('inset bib', 'linen', curve([-15, -98], [0, -91], [15, -98], [11, -83], [-11, -83])),
        clasp(-13, -96, .9), clasp(14, -97, .9),
      ],
      lower: {
        male: [],
        female: [layer('dipped overdress facing', 'dyeLight', curve([-26, -72], [26, -72], [27, -45],
          [14, -38, .45], [-6, -41], [-25, -43, .36]))],
      },
    },
  },
  archer: {
    male: {
      id: 'archer-male', label: 'Hunter’s crossbelt', cape: false,
      description: 'A narrow leather crossbelt lies flat over a wool-trimmed tunic.',
      bodice: [
        layer('wrap edge', 'dye', curve([-32, -104], [-20, -110], [-11, -102], [1, -96], [22, -88],
          [24, -83], [10, -87], [-9, -95], [-23, -101], [-30, -99])),
        layer('quiver crossbelt', 'leather', curve([-25, -107], [-17, -108], [2, -94],
          [23, -82], [16, -79], [-5, -91], [-28, -103])),
        layer('crossbelt buckle', 'pin', curve([-3, -96], [4, -96], [7, -90], [0, -89])),
      ],
    },
    female: {
      id: 'archer-female', label: 'Fletcher’s wrap dress', cape: false,
      description: 'A diagonal wool wrap overlaps an ivory skirt and frees the bow arm.',
      bodice: [
        layer('one-shoulder wrap', 'dye', curve([-31, -105], [-18, -109], [-8, -103], [5, -98],
          [27, -94], [27, -87], [11, -88], [-12, -92], [-30, -95])),
        layer('crossbelt', 'leather', curve([22, -109], [27, -106], [17, -96], [-8, -79],
          [-16, -80], [8, -96])),
        clasp(-17, -99, .72),
      ],
      lower: {
        male: [],
        female: [layer('diagonal wrap fall', 'dyeLight', curve([-24, -73], [7, -71], [1, -51],
          [-12, -31, .34], [-26, -24, .26], [-33, -29], [-27, -52]))],
      },
    },
  },
  mage: {
    male: {
      id: 'mage-male', label: 'Rune-keeper’s coat', cape: false,
      description: 'A pale split coat with two woven facings and a bronze throat clasp.',
      bodice: [
        layer('near woven facing', 'dyeShade', curve([-21, -109], [-12, -109], [-4, -101],
          [-7, -79], [-16, -80], [-13, -100])),
        layer('far woven facing', 'dye', curve([16, -107], [23, -109], [24, -103],
          [18, -79], [10, -79], [13, -99])),
        clasp(2, -99, .85),
      ],
      lower: { male: [hewTab(-1, 'dyeLight'), hewTab(1, 'dyeLight')], female: [] },
      shoulder: [clasp(-10, -103, 1.06)],
    },
    female: {
      id: 'mage-female', label: 'Rune-weaver’s gown', cape: false,
      description: 'An ivory gown with a woven diamond at the collar and a flared front panel.',
      bodice: [
        layer('woven collar', 'dyeShade', curve([-26, -106], [-16, -109], [2, -100], [23, -109],
          [30, -104], [13, -94], [2, -92], [-11, -95])),
        layer('woven diamond', 'pin', curve([1, -100, .14], [9, -94, .12], [1, -88, .1], [-7, -94, .1])),
        layer('diamond center', 'linen', curve([1, -97], [5, -94], [1, -91], [-3, -94])),
      ],
      lower: {
        male: [],
        female: [layer('woven skirt panel', 'dyeLight', curve([-12, -71], [12, -71], [16, -46],
          [24, -22], [1, -24], [-22, -22], [-16, -46]))],
      },
      shoulder: [clasp(-10, -103, 1.06)],
    },
  },
  breaker: {
    male: {
      id: 'breaker-male', label: 'Hewer’s shearling coat', cape: false, dyedSleeves: true,
      description: 'A wide pale shearling collar sits above a heavy leather carrying strap.',
      bodice: [
        layer('shearling shoulder yoke', 'shearling', curve([-34, -103], [-24, -110], [-11, -109],
          [4, -104], [15, -109], [28, -108], [35, -101], [28, -91], [13, -94], [3, -96],
          [-11, -94], [-26, -91])),
        layer('carrying strap', 'leather', curve([20, -108], [28, -106], [13, -92],
          [-9, -79], [-21, -81], [5, -95])),
        clasp(8, -96, .8),
      ],
      lower: { male: [hewTab(-1, 'leather'), hewTab(1, 'linenShade')], female: [] },
    },
    female: {
      id: 'breaker-female', label: 'Oak-bearer’s belted coat', cape: false, dyedSleeves: true,
      description: 'A broad folded collar and low leather facing define the heavy work coat.',
      bodice: [
        layer('near turned collar', 'shearling', curve([-34, -104], [-22, -110], [-10, -108], [-5, -101],
          [-11, -92], [-28, -95])),
        layer('far turned collar', 'shearling', curve([12, -106], [25, -109], [32, -104], [24, -97], [8, -96])),
        layer('leather front', 'leather', curve([-11, -96], [8, -100], [18, -91], [13, -79], [-17, -79])),
        clasp(10, -91, 1.05),
      ],
      lower: {
        male: [],
        female: [
          layer('heavy split facing', 'linenShade', curve([-25, -73], [19, -73], [27, -43], [18, -34, .28],
            [5, -42], [-9, -34], [-30, -39, .36])),
          ...fieldPouch(-19, -64),
        ],
      },
    },
  },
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

const shovels: Cut = tier => [
  shaft(-35, 48, 4), ferrule(0, 5),
  part('shovel blade', tier === 1 ? 'wood' : 'iron', tier === 1
    ? curve([35, -5], [45, -15, .43], [58, -16, .48], [66, -9, .46], [68, 0, .48], [63, 13, .48],
      [56, 17, .42], [44, 15, .5], [35, 5])
    : curve([37, -6, .3], [47, -17, .42], [65, -14, .4], [70, -7, .35], [72, 0, .33],
      [68, 11, .43], [62, 16, .33], [47, 16, .36], [38, 6])),
  part('leading rim', tier === 1 ? 'woodShade' : 'edge',
    curve([63, -12], [68, -5], [69, 4, .4], [64, 13], [59, 14], [62, 5], [63, -3])),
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

const bowPins: readonly BowPins[] = [{ tip: -22, span: 37 }, { tip: -27, span: 48 }, { tip: -28, span: 58 }];
const bows: Cut = tier => {
  if (tier === 2) return fromStudy('bow');
  const { tip, span } = bowPins[tier - 1];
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
    ]),
    part('handle wrap', tier === 1 ? 'cord' : 'leather', curve([-5, -8, .41], [5, -8, .44], [5, 8, .41], [-5, 8, .4])),
  ];
};



function shieldCut(tier: number): GearLayers {
  const width = tier === 1 ? 26 : tier === 2 ? 28 : 29;
  const layers = [
    part('shield edging', tier === 3 ? 'ironShade' : 'leather', ellipse(-1, 1, width, width + 1)),
    part('shield board', tier === 1 ? 'birch' : 'stain', ellipse(-1, 1, width - 3.4, width - 2.4)),
    part('painted plank', tier === 1 ? 'wood' : 'dye', curve([-8, 3 - width, .33], [7, 4 - width, .28],
      [9, 1], [6, width - 2, .37], [-7, width - 1, .36])),
  ];
  if (tier === 2) {
    for (const [x, y] of [[-17, -14], [14, -15], [15, 16], [-16, 17]]) {
      layers.push(part('stone stud', 'stone', curve([x - 4, y - 2, .25], [x - 1, y - 4, .22],
        [x + 3, y - 2, .15], [x + 3, y + 2, .21], [x, y + 4, .24], [x - 4, y + 2, .26])));
    }
  }
  if (tier === 3) layers.push(part('bright rim arc', 'iron', [
    -26, 8, -28, -5, -21, -21, -12, -25, -3, -28, 7, -27, 13, -23,
    5, -25, -1, -24, -9, -21, -16, -18, -23, -7, -26, 8,
  ]));
  layers.push(
    part('shield boss', tier === 1 ? 'woodShade' : 'ironShade', ellipse(0, 1, tier === 1 ? 7 : 8.1, tier === 1 ? 7.6 : 8.8)),
    part('boss face', tier === 1 ? 'bronze' : 'edge', ellipse(-1.2, -.6, 4.5, 4.9)),
  );
  return layers;
}


/** The outfit a tree child of `type` wears, by its figure's cut. */
export const kindOutfit = (type: UnitType, body: Body): Outfit => outfits[type][body];
/** The gear lines with a cut a tier, by the game's held item. */
const lines: Record<string, Cut> = { axe: axes, pick: picks, hammer: hammers, shovel: shovels, spear: spears, sword: swords, club: maces, staff: staffs, bow: bows };
/** How much smaller a line is drawn than the board drew it, to keep the game's reach and grips. */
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
