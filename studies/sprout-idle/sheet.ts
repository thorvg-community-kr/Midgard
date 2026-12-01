// One row an idle clip of the game's (left-handed) tree child, its kind's gear held, at phases across the cycle.
import ThorVG from '@thorvg/webcanvas';
import { SceneNode } from '../../packages/native-renderer/src/paint';
import type { SproutLook } from '../../packages/native-renderer/src/sprout-appearance';
import { ModularSproutFigure } from '../../packages/native-renderer/src/sprout-modular-figure';
import { newPose, sampleClip } from '../../packages/native-renderer/src/sprout-skeleton';
import { WebCanvasAdapter } from '../../packages/native-renderer/src/webcanvas-adapter';

const rows = [
  { clip: 'idle', type: 'worker', item: 'axe', shield: null },
  { clip: 'idle-stretch', type: 'worker', item: 'axe', shield: null },
  { clip: 'idle-stretch', type: 'worker', item: 'shovel', shield: null },
  { clip: 'idle-shield', type: 'warrior', item: 'sword', shield: 'wood' },
  { clip: 'idle-shield', type: 'warrior', item: 'spear', shield: 'wood' },
  { clip: 'idle-bow', type: 'archer', item: 'bow', shield: null },
  { clip: 'idle-staff', type: 'mage', item: 'staff', shield: null },
  { clip: 'idle-club', type: 'breaker', item: 'club', shield: null },
] as const;
const phases = [0, .32, .44, .56, .62, .67, .72, .77, .83];
const zoom = 17;
const tvg = await ThorVG.init({ renderer: 'gl', locateFile: (path: string) => `/public/vendor/${path}` });
const canvas = new tvg.Canvas(document.getElementById('stage') as HTMLCanvasElement, { width: 2400, height: 2050, enableDevicePixelRatio: false });
const adapter = new WebCanvasAdapter(tvg), root = new SceneNode(), pose = newPose();
rows.forEach((row, r) => phases.forEach((phase, c) => {
  const look: SproutLook = { person: r % 12, tree: 0, type: row.type, shield: row.shield } as SproutLook;
  const figure = new ModularSproutFigure(look, 'fine');
  figure.hold(row.item, 'wood');
  figure.pose(sampleClip(pose, row.clip, phase));
  figure.root.transform([zoom, 0, 110 + c * 262, 0, zoom, 230 + r * 252, 0, 0, 1]);
  root.add(figure.root);
}));
canvas.add(adapter.sync(root));
canvas.update().render();
(window as unknown as { drawn: boolean }).drawn = true;
