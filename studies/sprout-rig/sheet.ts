import { sproutModules, type SproutModule } from '../../packages/native-renderer/src/sprout-modular-art';
import { sproutBones } from '../../packages/native-renderer/src/sprout-modular-motion';

const parts = sproutModules({ person: 0, tree: 0 }, null, 'wood', null);
const svgPart = (part: SproutModule, panel: string) => {
  const fill = '#' + part.ink.map(value => value.toString(16).padStart(2, '0')).join('');
  const d = part.commands.map(([command, ...values]) => [command, ...values].join(' ')).join(' ');
  return `<path id="${panel}-${part.name}" fill="${fill}" d="${d}"/>`;
};
const groups = [
  { id: 'head', label: 'Head', names: ['hair', 'face', 'eye'], pivot: 'head' },
  { id: 'bodice', label: 'Shoulder cape and bodice', names: ['cape-tail', 'bodice', 'shoulder-cape', 'belt'], pivot: 'torso' },
  { id: 'hem', label: 'Tunic hem', names: ['hem', 'hem-facing'], pivot: 'hem' },
  { id: 'arm', label: 'Right sleeve and hand', names: ['near-hand', 'near-sleeve'], pivot: 'near-sleeve' },
  { id: 'far-arm', label: 'Left sleeve and hand', names: ['far-hand', 'far-sleeve'], pivot: 'far-sleeve' },
  { id: 'leg', label: 'Leg with integrated foot', names: ['near-leg'], pivot: 'near-leg' },
];

export function moduleSheet(): string {
  const panels = groups.map(({ id, label, names, pivot }, index) => {
    const shapes = parts.filter(part => names.includes(part.name));
    const joint = sproutBones.bone(pivot), px = sproutBones.restX[joint], py = sproutBones.restY[joint];
    const x = 342 + index % 3 * 246, y = 50 + Math.floor(index / 3) * 207;
    const coordinates = shapes.flatMap(part => part.path);
    const xs = coordinates.filter((_v, i) => i % 2 === 0), ys = coordinates.filter((_v, i) => i % 2 === 1);
    const a = Math.min(...xs, px), b = Math.max(...xs, px), c = Math.min(...ys, py), d = Math.max(...ys, py);
    const scale = Math.min(1.7, 150 / (b - a), 112 / (d - c));
    const dx = x + 115 - (a + b) * scale / 2, dy = y + 82 - (c + d) * scale / 2;
    return `<g id="${id}">
      <rect x="${x}" y="${y}" width="230" height="187" rx="4" fill="#f4ecdd"/>
      <g transform="translate(${dx} ${dy}) scale(${scale})">
        ${[...shapes].sort((left, right) => names.indexOf(left.name) - names.indexOf(right.name)).map(part => svgPart(part, id)).join('')}
        <circle cx="${px}" cy="${py}" r="${4 / scale}" fill="#f4bd69" stroke="#4d412e" stroke-width="${1 / scale}"/>
      </g>
      <text x="${x + 14}" y="${y + 165}">${label}</text>
    </g>`;
  });
  return `<svg role="img" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1082 474" width="1082" height="474">
  <title>Midgard tree child module sheet</title>
  <desc>Assembled worker beside six parts. Small gold dots show the joint position in each module.</desc>
  <style>text{font:15px system-ui,sans-serif;fill:#2c3829}</style>
  <g id="module-sheet-root">
    <rect width="1082" height="474" rx="7" fill="#e6dfce"/>
    <rect x="18" y="50" width="304" height="394" rx="4" fill="#d9dfc8"/>
    <ellipse cx="164" cy="391" rx="78" ry="10" fill="#ccd4b8"/>
    <g id="assembled" transform="translate(164 390) scale(1.66)">
      ${parts.map(part => svgPart(part, 'assembled')).join('')}
    </g>
    <text x="32" y="422">Assembled</text>
    <text x="18" y="30">Tree child · Joint placement</text>
    ${panels.join('\n')}
  </g>
</svg>`;
}
