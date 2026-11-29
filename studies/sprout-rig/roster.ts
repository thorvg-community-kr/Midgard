import { itemSpec } from '../../packages/engine/src/equipment';
import { sproutGearRules } from '../../packages/engine/src/sprout-gear';
import { TreeSpecies } from '../../packages/engine/src/sprouts';
import { unitTypes, type UnitType } from '../../packages/engine/src/unit-types';
import { sproutItem, sproutMake, type SproutLook, type SproutMake } from '../../packages/native-renderer/src/sprout-appearance';
import { showSproutModule, sproutCubicCommands, sproutModuleMatrix, sproutModulePath, sproutModules } from '../../packages/native-renderer/src/sprout-modular-art';
import { ModularSproutMotion, sproutBones } from '../../packages/native-renderer/src/sprout-modular-motion';
import { sproutPortraits } from '../../packages/native-renderer/src/sprout-modular-portrait';
import { newPose, sampleClip } from '../../packages/native-renderer/src/sprout-skeleton';

const head = sproutBones.bone('head');
const round = (n: number) => Math.round(n * 100) / 100;

/** A still from the same assembled paths and joint solver as the game. */
function posedUnit(look: SproutLook, item: string | null, make: SproutMake, clip: string, phase: number, portrait = false): string {
  const motion = new ModularSproutMotion(undefined, sproutPortraits[look.person].presentation);
  motion.sample(sampleClip(newPose(), clip, phase), item, !!look.shield);
  return sproutModules(look, item, make, null)
    .filter(part => showSproutModule(part, motion) && (!portrait || part.binding === head || part.name === 'neck'))
    .map(part => {
      const [a, b, tx, c, d, ty] = sproutModuleMatrix(part.binding, motion);
      const transform = [a, c, b, d, tx, ty].map(round).join(' ');
      const path = sproutCubicCommands(sproutModulePath(part, motion))
        .map(([cmd, ...coords]) => [cmd, ...coords.map(round)].join(' ')).join(' ');
      const color = '#' + part.ink.map(channel => channel.toString(16).padStart(2, '0')).join('');
      return `<path fill="${color}" transform="matrix(${transform})" d="${path}"/>`;
    }).join('');
}

type Example = { person: number; gear: string; clip: string; phase: number };
const examples: Record<UnitType, readonly Example[]> = {
  worker: [
    { person: 0, gear: sproutGearRules.tools[0], clip: 'axe', phase: .34 },
    { person: 4, gear: sproutGearRules.tools[3], clip: 'dig', phase: .56 },
  ],
  warrior: [
    { person: 5, gear: sproutGearRules.arms.warrior[0], clip: 'thrust', phase: .48 },
    { person: 11, gear: sproutGearRules.arms.warrior[2], clip: 'cut', phase: .58 },
  ],
  archer: [
    { person: 1, gear: sproutGearRules.arms.archer[0], clip: 'bow', phase: .46 },
    { person: 6, gear: sproutGearRules.arms.archer[0], clip: 'bow', phase: .58 },
  ],
  mage: [
    { person: 10, gear: sproutGearRules.arms.mage[0], clip: 'cast', phase: .48 },
    { person: 9, gear: sproutGearRules.arms.mage[0], clip: 'cast', phase: .29 },
  ],
  breaker: [
    { person: 7, gear: sproutGearRules.arms.breaker[0], clip: 'maul', phase: .38 },
    { person: 2, gear: sproutGearRules.arms.breaker[0], clip: 'maul', phase: .67 },
  ],
};

const treeDyes = [
  [TreeSpecies.GreenFir, 'Green fir'],
  [TreeSpecies.RussetFir, 'Russet fir'],
  [TreeSpecies.SnowTree, 'Snow tree'],
  [TreeSpecies.Snag, 'Dead snag'],
] as const;

const bodyPoses = [
  { label: 'Idle', clip: 'idle', phase: 0, item: null },
  { label: 'Run', clip: 'run', phase: .35, item: null },
  { label: 'Jump', clip: 'hop', phase: .4, item: null },
  { label: 'Chop', clip: 'axe', phase: .61, item: 'axe' },
] as const;

export function rosterSheet(): string {
  const roles = unitTypes.map(({ id, name }, i) => {
    const x = 18 + i * 224;
    const figures = examples[id].map(({ person, gear, clip, phase }, n) => {
      const held = itemSpec(gear)!;
      const make = sproutMake(held.tier), item = sproutItem(held.visual, make);
      const wears = { person, type: id, tree: n, shield: sproutGearRules.shielded.includes(id) ? 'wood' as const : null };
      const center = x + (item === 'spear' ? 84 : 103);
      const y = 234 + n * 167;
      return `<ellipse cx="${center}" cy="${y}" rx="39" ry="5" fill="#cdd5bc"/>
        <g transform="translate(${center} ${y}) scale(.73)">${posedUnit(wears, item, make, clip, phase)}</g>
        <text class="gear" x="${x + 15}" y="${y + 22}">${held.name}${wears.shield ? ' and shield' : ''}</text>`;
    }).join('');
    return `<g id="${id}">
      <rect x="${x}" y="74" width="210" height="365" rx="6" fill="#dce4cb"/>
      <text class="role" x="${x + 15}" y="101">${name}</text>
      ${figures}
    </g>`;
  }).join('');
  const bodies = bodyPoses.map(({ label, clip, phase, item }, i) => {
    const x = 18 + i * 280;
    const figures = [0, 4].map((person, side) => {
      const center = x + 60 + side * 114, y = 654;
      const presentation = sproutPortraits[person].presentation;
      return `<ellipse cx="${center}" cy="${y}" rx="29" ry="4" fill="#cdd5bc"/>
        <g transform="translate(${center} ${y}) scale(.56)">${posedUnit({ person, tree: TreeSpecies.GreenFir }, item, 'wood', clip, phase)}</g>
        <text class="note" text-anchor="middle" x="${center}" y="${y + 20}">${presentation === 'male' ? 'Male' : 'Female'}</text>`;
    }).join('');
    return `<g>
      <rect x="${x}" y="499" width="266" height="190" rx="6" fill="#dce4cb"/>
      <text class="gear" x="${x + 15}" y="521">${label}</text>
      ${figures}
    </g>`;
  }).join('');
  const dyes = treeDyes.map(([tree, label], i) => {
    const x = 18 + i * 280;
    const figure = posedUnit({ tree, person: 0, type: 'warrior', shield: 'wood' }, 'axe', 'wood', 'idle', 0);
    return `<g>
      <rect x="${x}" y="741" width="266" height="181" rx="6" fill="#dce4cb"/>
      <ellipse cx="${x + 132}" cy="889" rx="39" ry="5" fill="#cdd5bc"/>
      <g transform="translate(${x + 132} 889) scale(.76)">${figure}</g>
      <text class="gear" text-anchor="middle" x="${x + 132}" y="910">${label}</text>
    </g>`;
  }).join('');
  const gallery = sproutPortraits.map(({ name, presentation }, person) => {
    const x = 18 + (person % 6) * 187, y = 983 + Math.floor(person / 6) * 150;
    return `<g id="portrait-${person}">
      <rect x="${x}" y="${y}" width="174" height="138" rx="6" fill="#f8eedc"/>
      <g transform="translate(${x + 84} ${y + 151}) scale(.8)">${posedUnit({ person, tree: person % 4 }, null, 'wood', 'idle', 0, true)}</g>
      <text class="gear" x="${x + 12}" y="${y + 111}">${name}</text>
      <text class="note" x="${x + 12}" y="${y + 128}">${presentation === 'female' ? 'Female' : 'Male'}</text>
    </g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" width="1142" height="1288" viewBox="0 0 1142 1288">
    <title>Midgard tree child rig roster</title>
    <desc>Five game roles, two body proportions through four poses, four tree dyes, and twelve portraits.</desc>
    <style>
      text { font: 15px system-ui, sans-serif; fill: #2a3827 }
      .title { font: 31px Georgia, serif }
      .role { font: 21px Georgia, serif }
      .gear { font-size: 12px; font-weight: 600 }
      .note { font-size: 11px; fill: #56674b }
    </style>
    <rect width="1142" height="1288" rx="8" fill="#eae0cf"/>
    <text x="18" y="46" class="title">Tree child rigs</text>
    ${roles}
    <text x="18" y="482" class="role">Body proportions</text>
    ${bodies}
    <text x="18" y="724" class="role">Tree dyes</text>
    ${dyes}
    <text x="18" y="966" class="role">Interchangeable portraits</text>
    ${gallery}
  </svg>`;
}

export interface RosterLoadout {
  look: SproutLook;
  item: string | null;
  make: SproutMake;
}

export function mixedRoster(count: number): RosterLoadout[] {
  return Array.from({ length: count }, (_, i) => {
    const { id: type } = unitTypes[i % unitTypes.length];
    const row = Math.floor(i / unitTypes.length);
    const arms = type === 'worker' ? sproutGearRules.tools : sproutGearRules.arms[type];
    const gear = itemSpec(arms[row % arms.length])!;
    const make = gear.visual === 'bow' ? 'wood' : sproutMake(1 + row % 3);
    return {
      look: {
        type,
        person: i % sproutPortraits.length,
        tree: Math.floor(i / sproutPortraits.length) % 4,
        shield: sproutGearRules.shielded.includes(type) ? make : null,
      },
      item: sproutItem(gear.visual, make),
      make,
    };
  });
}
