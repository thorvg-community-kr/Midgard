// Stills of the world's drawings in a 120 by 94 illustration. Context owns each assembled picture
// for the lifetime of its card. Dealing or choosing a card moves the retained paint as one piece.
import type { Paint, Scene } from '@thorvg/webcanvas';
import { Product } from '../../../../packages/engine/src/building-catalog';
import { buildingSets } from '../../../../packages/engine/src/building-sets';
import { Tool } from '../../../../packages/engine/src/game-tools';
import { perkUnit, type PerkSpec } from '../../../../packages/engine/src/odin-perks';
import type { UnitType } from '../../../../packages/engine/src/unit-types';
import { palette } from '../../../../packages/content/src/midgard-palette';
import { buildingAppearanceRevision } from '../../../../packages/native-renderer/src/building-assets';
import { structureIcon } from '../../../../packages/native-renderer/src/building-icon';
import { constructionIcon } from '../../../../packages/native-renderer/src/construction-icon';
import { OdinDoll, odinLevel, odinRest, odinStoop, odinStride, odinThrust } from '../../../../packages/native-renderer/src/odin-figure';
import type { SproutMake } from '../../../../packages/native-renderer/src/sprout-appearance';
import { ModularSproutFigure } from '../../../../packages/native-renderer/src/sprout-modular-figure';
import { SceneNode, ShapeNode } from '../../../../packages/native-renderer/src/paint';
import { particleShapes, type ShapeName } from '../../../../packages/native-renderer/src/particles/particle-shapes';
import { RavenFigure } from '../../../../packages/native-renderer/src/raven-figure';
import { wolfPicture } from '../../../../packages/native-renderer/src/odin-wolf-figures';
import { runes } from '../../../../packages/engine/src/odin-runes';
import type { AesirId } from '../../../../packages/engine/src/aesir';
import { gjallarhorn } from '../../../../packages/native-renderer/src/aesir-attire';
import { goldenBoar } from '../../../../packages/native-renderer/src/aesir-boar-figure';
import { aesirFlyingHammer, aesirParts, AesirPose, poseAesir } from '../../../../packages/native-renderer/src/aesir-figures';
import { shoreFir } from '../../../../packages/native-renderer/src/shore-cutouts';
import { fill, opaque } from '../../../../packages/native-renderer/src/vector-paint';
import { newPose, sampleClip } from '../../../../packages/native-renderer/src/sprout-skeleton';
import { Rect, type Context } from '../../../../packages/native-ui/src';
import { hudPaint } from './hud-paint';
import { resourcePicture } from './resource-icon-hud';

const width = 120, height = 94;
const margin = new Rect(4, 3, 112, 88);
// Each kind wears its own colour (`kindColours`), as in the world.
const cast: Record<UnitType, [person: number, item: string, clip: string, phase: number]> = {
  worker: [9, 'axe', 'idle', 0],
  warrior: [3, 'sword', 'cut', 0.3],
  archer: [11, 'bow', 'bow', 0.46],
  mage: [8, 'staff', 'cast', 0.18],
};

function child(c: Context, type: UnitType, make: SproutMake = 'wood', item?: string, shield = false, action?: [clip: string, phase: number]): Paint {
  const [person, held, clip, phase] = cast[type];
  const figure = new ModularSproutFigure({ person: item ? 2 : person, type, shield: shield ? make : null });
  figure.hold(item ?? held, make);
  figure.pose(sampleClip(newPose(), action?.[0] ?? (item ? 'idle' : clip), action?.[1] ?? phase, false));
  return hudPaint(c, figure.root);
}

/** Fit the whole silhouette, including its weapon. Preserve any transform inside the source picture. */
function fit(c: Context, scene: Scene, source: Paint, box: Rect): void {
  const holder = new c.tvg.Scene();
  holder.add(source);
  source.dispose();
  const b = holder.bounds(), k = Math.min(box.w / Math.max(1, b.width), box.h / Math.max(1, b.height));
  holder.transform({ e11: k, e12: 0, e13: box.x + (box.w - k * b.width) / 2 - k * b.x,
    e21: 0, e22: k, e23: box.y + (box.h - k * b.height) / 2 - k * b.y, e31: 0, e32: 0, e33: 1 });
  scene.add(holder);
  holder.dispose();
}
/** A particle's flat shape (`particle-shapes.ts`) as a picture: each layer filled in its palette tone, never stroked,
 * turned by `angle`. */
function flatShape(c: Context, name: ShapeName, tones: readonly (readonly [number, number, number])[], angle = 0): Paint {
  const scene = new SceneNode(), cos = Math.cos(angle), sin = Math.sin(angle);
  const at = (loop: Float32Array, i: number): [number, number] => [loop[i] * cos - loop[i + 1] * sin, loop[i] * sin + loop[i + 1] * cos];
  particleShapes[name].layers.forEach((layer, k) => {
    const shape = new ShapeNode();
    for (const loop of layer) {
      shape.moveTo(...at(loop, 0));
      for (let i = 2; i + 5 < loop.length; i += 6) shape.cubicTo(...at(loop, i), ...at(loop, i + 2), ...at(loop, i + 4));
      shape.close();
    }
    fill(shape, opaque(tones[Math.min(k, tones.length - 1)]));
    scene.add(shape);
  });
  return hudPaint(c, scene);
}
function pair(c: Context, scene: Scene, left: Paint, right: Paint): void {
  fit(c, scene, left, new Rect(0, 8, 60, 72));
  fit(c, scene, right, new Rect(52, 13, 68, 78));
}
/** A fir of the shore in the world's own inks, standing on its foot at the origin. */
function fir(c: Context, halfWidth: number, height: number, flip: boolean): Paint {
  const stem = new ShapeNode(), lit = new ShapeNode(), shade = new ShapeNode(), tree = new SceneNode();
  shoreFir(stem, lit, shade, undefined, 0, 0, halfWidth, height, height * 0.16, 0, flip);
  fill(stem, opaque(palette.beam.lit));
  fill(shade, opaque(palette.pine.shade));
  fill(lit, opaque(palette.pine.lit));
  tree.add(stem).add(shade).add(lit);
  return hudPaint(c, tree);
}
/** A god of the Æsir (`aesir-figures.ts`) standing, striking or calling his skill, facing the card's middle. */
function god(c: Context, id: AesirId, pose: AesirPose): Paint {
  const parts = aesirParts(id);
  const t = pose === AesirPose.Strike ? (id === 'skadi' ? 0.21 : 0.32) : pose === AesirPose.Call ? 0.5 : 0;
  poseAesir(parts, pose, t, 0, 1);
  return hudPaint(c, parts.skin.node);
}
/** A card of the Æsir: the god, and beside him the sign of what he brings. */
function aesirPicture(c: Context, scene: Scene, row: PerkSpec): void {
  const up = row.id.startsWith('aesir-up:'), key = row.id.slice(row.id.indexOf(':') + 1), id = (up ? key.split('-')[0] : key) as AesirId,
    gilt = [palette.gilt.lit, palette.gilt.shade] as const, bolt = [palette.gilt.lit, palette.limewash.lit] as const,
    flame = [palette.fire.lit, palette.fire.shade] as const, stone = [palette.stone.lit, palette.stone.shade, palette.void.lit] as const;
  const strike = key === 'thor-girdle' || key === 'tyr-shield' || id === 'skadi';
  fit(c, scene, god(c, id, up ? (strike ? AesirPose.Strike : AesirPose.Call) : AesirPose.Idle), new Rect(2, 3, 70, 88));
  const sign = (name: ShapeName, tones: readonly (readonly [number, number, number])[], box: Rect, angle = 0) => fit(c, scene, flatShape(c, name, tones, angle), box);
  switch (up ? key : id) {
    case 'thor': sign('bolt', bolt, new Rect(74, 6, 36, 54), 0.2); break;
    case 'thor-storm':
      sign('bolt', bolt, new Rect(68, 2, 22, 40), 0.15);
      sign('bolt', bolt, new Rect(92, 14, 22, 40), 0.3);
      sign('bolt', bolt, new Rect(76, 44, 22, 40), 0.2);
      break;
    case 'thor-mjolnir': fit(c, scene, hudPaint(c, aesirFlyingHammer()), new Rect(76, 18, 34, 34)); break;
    case 'thor-girdle': sign('runeUruz', stone, new Rect(80, 40, 30, 46)); break;
    case 'loki': sign('tongue', flame, new Rect(76, 34, 34, 50)); break;
    case 'loki-bewilder': sign('wisp', [palette.heather.lit, palette.heather.shade], new Rect(74, 20, 38, 40)); break;
    case 'loki-twin':
      sign('tongue', flame, new Rect(70, 38, 24, 44));
      sign('tongue', flame, new Rect(92, 30, 24, 50));
      break;
    case 'loki-logi': sign('tongue', flame, new Rect(68, 14, 46, 74)); break;
    case 'freyja': sign('feather', [palette.leather.lit, palette.leather.shade], new Rect(74, 10, 40, 60), 0.6); break;
    case 'freyja-valkyries':
      sign('arrow', [palette.iron.lit, palette.iron.shade], new Rect(74, 8, 20, 60), Math.PI / 2 + 0.2);
      sign('arrow', [palette.iron.lit, palette.iron.shade], new Rect(94, 20, 20, 60), Math.PI / 2 - 0.1);
      break;
    case 'freyja-necklace': sign('dot', gilt, new Rect(78, 30, 30, 30)); break;
    case 'freyja-falcon':
      sign('feather', [palette.leather.lit, palette.leather.shade], new Rect(70, 8, 32, 44), 0.5);
      sign('feather', [palette.leather.lit, palette.leather.shade], new Rect(86, 40, 32, 44), 0.8);
      break;
    case 'tyr': case 'tyr-oath': sign('runeTiwaz', stone, new Rect(78, 30, 30, 54)); break;
    case 'tyr-gleipnir': sign('wisp', [palette.limewash.lit, palette.rime.shade], new Rect(74, 24, 38, 40)); break;
    case 'tyr-shield': sign('runeTiwaz', stone, new Rect(84, 40, 24, 44)); break;
    case 'heimdall': case 'heimdall-ward': case 'heimdall-echo': {
      fit(c, scene, hudPaint(c, gjallarhorn()), new Rect(73, 15, 42, 55));
      if (key === 'heimdall-ward') {
        for (let i = 0; i < 3; i++) sign('diamond', gilt, new Rect(77 + 13 * i, 62, 9, 15), Math.PI / 2);
      }
      if (key === 'heimdall-echo') sign('bolt', gilt, new Rect(88, 60, 20, 20), -0.7);
      break;
    }
    case 'skadi': case 'skadi-reach':
      sign('arrow', [palette.rime.lit, palette.iron.shade], new Rect(73, 17, 43, 54), -0.64);
      break;
    case 'skadi-trail': {
      const mark = [palette.rime.shade, palette.iron.shade] as const;
      sign('diamond', mark, new Rect(74, 49, 14, 25), Math.PI / 2);
      sign('diamond', mark, new Rect(98, 23, 15, 28), Math.PI / 2);
      break;
    }
    case 'freyr': case 'freyr-breach': case 'freyr-reach': {
      fit(c, scene, hudPaint(c, goldenBoar().node), new Rect(72, 22, 44, 48));
      if (key === 'freyr-reach') sign('arrow', gilt, new Rect(73, 60, 44, 20));
      if (key === 'freyr-breach') {
        sign('arrow', gilt, new Rect(74, 60, 19, 19), 2.5);
        sign('arrow', gilt, new Rect(96, 60, 19, 19), 0.64);
      }
      break;
    }
  }
}
function picture(c: Context, row: PerkSpec): Scene {
  const scene = new c.tvg.Scene(), id = row.id.split(':')[1];
  if (row.kind === 'aesir') aesirPicture(c, scene, row);
  else if (row.kind === 'set') {
    const set = buildingSets.find(s => s.id === id)!;
    if (set.tool === Tool.Road) fit(c, scene, hudPaint(c, constructionIcon(Tool.Road, 120, 94)), margin);
    else if (set.structures.length === 1) fit(c, scene, hudPaint(c, structureIcon(set.structures[0], 82, 82)), margin);
    else {
      const members = set.structures, rows = Math.ceil(members.length / 2), h = height / rows;
      members.forEach((kind, i) => {
        const box = new Rect((i % 2) * 57 + 1, Math.floor(i / 2) * h + (rows === 1 ? (i ? 10 : -6) : 0), 62, h - 2);
        fit(c, scene, hudPaint(c, structureIcon(kind, 82, 82)), box);
      });
    }
  } else if (row.kind === 'odin') {
    const doll = new OdinDoll(), p = odinRest();
    if (id === 'pace') odinStride(p, 1.8);
    if (id === 'blow') odinThrust(p, 0.55, 0.55, 340, -44);
    if (id === 'work') odinStoop(p, 0.9);
    if (id === 'reach') odinLevel(p, 0.85, 270, -125);
    if (id === 'spear') odinThrust(p, 0.6, 0.55, 460, -20);
    doll.pose(p);
    fit(c, scene, hudPaint(c, doll.root), id === 'pull' ? new Rect(10, 3, 82, 88) : margin);
    if (id === 'pull') fit(c, scene, resourcePicture(c, Product.Wood), new Rect(83, 46, 29, 22));
  } else if (row.kind === 'odinskill') {
    // Odin's own skills (an experiment): Odin with his ravens, or with Geri and Freki at his side.
    const doll = new OdinDoll();
    doll.pose(odinRest());
    fit(c, scene, hudPaint(c, doll.root), new Rect(0, 3, 76, 88));
    // Odin with lightning leaping from his spear.
    if (id === 'chain') {
      const bolt = [palette.gilt.lit, palette.limewash.lit] as const;
      fit(c, scene, flatShape(c, 'boltCrisp', bolt, 0.5), new Rect(62, 14, 30, 30));
      fit(c, scene, flatShape(c, 'boltCrisp', bolt, -0.4), new Rect(84, 30, 32, 26));
    }
    // Odin with Huginn and Muninn (`raven-figure.ts`), one in the downstroke and one gliding.
    if (id === 'ravens') {
      const huginn = new RavenFigure('huginn'), muninn = new RavenFigure('muninn');
      huginn.beat(0.4);
      muninn.hold('glide');
      for (const raven of [huginn, muninn]) raven.node.transform([-1, 0, 0, 0, 1, 0, 0, 0, 1]);
      fit(c, scene, hudPaint(c, huginn.node), new Rect(72, 4, 40, 34));
      fit(c, scene, hudPaint(c, muninn.node), new Rect(78, 46, 36, 24));
    }
    // Odin with Geri and Freki at his side.
    if (id === 'wolves') {
      fit(c, scene, hudPaint(c, wolfPicture('geri', false)), new Rect(62, 48, 56, 40));
      fit(c, scene, hudPaint(c, wolfPicture('freki', true)), new Rect(68, 12, 48, 34));
    }
  } else if (row.kind === 'rune') {
    // A rune of Odin's: its stone with its sign cut in it (`odin-runes.ts`).
    const rune = runes.find((r) => r.id === row.id), name = ('rune' + (rune?.sign ?? 'uruz')[0].toUpperCase() + (rune?.sign ?? 'uruz').slice(1)) as ShapeName;
    fit(c, scene, flatShape(c, name, [palette.stone.lit, palette.stone.shade, palette.void.lit]), new Rect(30, 4, 60, 86));
  } else if (row.kind === 'mana') {
    // Odin's upright crystal meter. The three rows show capacity, a fallen enemy's return and successive drops.
    const { hudWell, crystal } = palette;
    const bar = new c.tvg.Shape().appendRect(24, 12, 19, 70, {rx: 5, ry: 5}).fill(...hudWell.lit);
    scene.add(bar); bar.dispose();
    const fill = id === 'most' ? 62 : id === 'kill' ? 32 : 46;
    const water = new c.tvg.Shape().appendRect(28, 78 - fill, 11, fill, {rx: 3, ry: 3}).fill(...crystal.shade);
    scene.add(water); water.dispose();
    const crest = new c.tvg.Shape().appendRect(28, 78 - fill, 11, 8, {rx: 3, ry: 3}).fill(...crystal.lit);
    scene.add(crest); crest.dispose();
    fit(c, scene, resourcePicture(c, Product.Mana), new Rect(48, 18, 51, 58));
    if (id === 'flow') fit(c, scene, resourcePicture(c, Product.Mana), new Rect(94, 11, 16, 19));
    if (id === 'kill') fit(c, scene, resourcePicture(c, Product.Bones), new Rect(83, 61, 29, 24));
  } else if (row.kind === 'land') {
    // What comes back: a grown fir, a young one rising beside it and a whole rock.
    fit(c, scene, fir(c, 14, 60, false), new Rect(4, 4, 46, 84));
    fit(c, scene, fir(c, 14, 60, true), new Rect(44, 34, 30, 54));
    fit(c, scene, resourcePicture(c, Product.Stone), new Rect(74, 52, 42, 36));
  } else if (row.kind === 'life' || id === 'work') {
    pair(c, scene, child(c, 'worker'), child(c, 'worker', 'wood', id === 'work' ? 'hammer' : 'pick'));
  } else if (id === 'blow' || id === 'health') {
    pair(c, scene, child(c, 'warrior'), child(c, id === 'blow' ? 'archer' : 'worker'));
  } else if (id === 'stone' || id === 'iron') {
    fit(c, scene, child(c, 'warrior', id), new Rect(1, 3, 96, 87));
    fit(c, scene, resourcePicture(c, id === 'stone' ? Product.Stone : Product.IronIngot), new Rect(89, 56, 29, 28));
  } else if (id === 'leap') {
    // Leaping strike: a warrior in the air, its weapon overhead.
    fit(c, scene, child(c, 'warrior', 'wood', 'axe', false, ['leap', 0.55]), margin);
  } else if (id === 'thrust') {
    // A spear driven home: the line it runs through.
    fit(c, scene, child(c, 'warrior', 'wood', 'spear', false, ['thrust', 0.5]), margin);
  } else if (id.startsWith('master-')) {
    // A mastery: the kind itself in the stroke of its own fight.
    // Crushing blows (`master-breaker`) is the maul warrior's: a warrior swinging its maul.
    const maul = id === 'master-breaker', type = maul ? 'warrior' : id.slice('master-'.length) as UnitType,
      [, , clip, phase] = maul ? [0, 'club', 'maul', 0.26] as const : cast[type];
    fit(c, scene, child(c, type, 'iron', maul ? 'club' : undefined, type === 'warrior' && !maul, [clip, Math.min(0.95, phase + 0.2)]), margin);
  } else if (id === 'born-2' || id === 'born-3' || id === 'rise') {
    // A born tier, or a tier grown: a child of the first tier beside a larger one.
    fit(c, scene, child(c, 'worker'), new Rect(0, 40, 44, 50));
    fit(c, scene, child(c, 'warrior'), id === 'born-3' ? new Rect(36, 0, 84, 90) : new Rect(40, 16, 72, 74));
  } else if (id.startsWith('disengage-') && perkUnit(row)) {
    // Disengage: the kind running off.
    fit(c, scene, child(c, perkUnit(row)!, 'wood', undefined, false, ['run', 0.3]), margin);
  } else if (/^(tough|pace|quick|skill)-/.test(id) && perkUnit(row)) {
    // A kind's own endless rows and its drill: two of the kind standing, one running, or one in its stroke.
    const type = perkUnit(row)!, [, , clip, phase] = cast[type];
    if (id.startsWith('tough-')) pair(c, scene, child(c, type), child(c, type));
    else fit(c, scene, child(c, type, 'wood', undefined, false, id.startsWith('pace-') ? ['run', 0.3] : [clip, Math.min(0.95, phase + 0.2)]), margin);
  } else if (id === 'workers-fight') {
    // A worker swinging its axe at what came near it.
    fit(c, scene, child(c, 'worker', 'wood', 'axe', false, ['axe', 0.5]), margin);
  } else if (id === 'healing') {
    pair(c, scene, child(c, 'mage'), child(c, 'worker'));
  } else {
    const type = id === 'shields' || id === 'sweeps' ? 'warrior' : id === 'chain' || id === 'burst' || id === 'ward' ? 'mage' : id === 'arrows' || id === 'reach' || id === 'aim' ? 'archer' : id as UnitType;
    fit(c, scene, child(c, type, 'wood', undefined, id === 'shields'), margin);
  }
  return scene;
}
const kindBox = 100;
/**
 * The picture of a kind of tree child holding its weapon, the level-up card's own drawing of it, fitted to `box`: the
 * kinds' tiles beside Odin's arc (the user, 2026-11-30: "Show the choosing of units with icons."). Assembled once and
 * reused; only its place on screen changes.
 */
export function kindPicture(c: Context, type: UnitType, box: Rect): void {
  const k = Math.min(box.w, box.h) / kindBox;
  if (k <= 0) return;
  c.paint('kind-picture/' + type, () => {
    const scene = new c.tvg.Scene();
    fit(c, scene, child(c, type), new Rect(0, 0, kindBox, kindBox));
    return scene;
  }, {
    e11: k, e12: 0, e13: box.x + (box.w - kindBox * k) / 2,
    e21: 0, e22: k, e23: box.y + (box.h - kindBox * k) / 2, e31: 0, e32: 0, e33: 1,
  });
}
export function perkPicture(c: Context, row: PerkSpec, box: Rect): void {
  const k = Math.min(box.w / width, box.h / height);
  if (k <= 0) return;
  const set = row.kind === 'set' ? buildingSets.find(set => row.id === 'set:' + set.id) : null;
  const revision = set?.structures.map(buildingAppearanceRevision).join('/') ?? '';
  c.paint('perk-picture/' + row.id + '/' + revision, () => picture(c, row), {
    e11: k, e12: 0, e13: box.x + (box.w - width * k) / 2,
    e21: 0, e22: k, e23: box.y + (box.h - height * k) / 2, e31: 0, e32: 0, e33: 1,
  });
}
