import { SceneNode, ShapeNode, type Rgb } from './paint';
import { lightParts } from './sprout-light';
import { crowdFrame, clearCrowdFrame } from './sprout-crowd-picture';
import { Rings } from './outline-rings';
import { crowdLayers } from './sprout-batches';
import { changeSteps, newPose, type SproutPose, type Exposure } from './sprout-skeleton';
import { exposure, drawingAt, changeDrawing } from './sprout-inbetweens';
import type { Address } from './sprout-drawings';
import type { Costume } from './sprout-ink-drawing';
import { distantContour, type Cubic } from './sprout-curves';
import { sproutHeight, sproutInk, sproutLookKey, type SproutDetail, type SproutLook, type SproutMake } from './sprout-appearance';

export * from './sprout-appearance';
export { hopSeconds, momentSeconds } from './sprout-skeleton';
// Detail uses native cubics. Only the distant band flattens these same control points.
const fromPaper = sproutHeight / 177;
interface Dress {
  look: SproutLook;
  cut: SproutDetail;
  facing: number;
  item: string | null;
  make: SproutMake;
  load: 'load' | 'logs' | null;
}
interface Outline {
  rank: number;
  rings: Rings;
  ink: Rgb;
  commands: ShapeNode['commands'];
}
const drawnCache = new Map<string, readonly Outline[]>();
const emptyRings = new Rings();
function nativePath(path: Cubic): ShapeNode['commands'] {
  const k = fromPaper, commands: ShapeNode['commands'] = [['M', path[0] * k, path[1] * k]];
  for (let i = 2; i < path.length; i += 6)
    commands.push(['C', path[i] * k, path[i + 1] * k, path[i + 2] * k, path[i + 3] * k, path[i + 4] * k, path[i + 5] * k]);
  commands.push(['Z']);
  return commands;
}
function distantPath(r: Rings, p: Cubic, hole = false): void {
  const points = distantContour(p);
  for (let i = 0; i < points.length; i += 2) {
    const j = hole ? points.length - 2 - i : i;
    r.corner(points[j] * fromPaper, points[j + 1] * fromPaper);
  }
  r.close();
}
const crowdSlots: Record<string, number> = {
  'near-leg': 0, 'far-leg': 1, 'quiver': 0, 'basket': 0, 'log-0': 0, 'log-1': 0,
  'near-leg-shade': 1, 'far-leg-shade': 1, 'eye': 1,
  'tunic': 2, 'far-sleeve': 2, 'near-sleeve': 2, 'mantle': 2, 'hauberk': 2,
  'tunic-shade': 3, 'far-sleeve-shade': 3, 'near-sleeve-shade': 3, 'mantle-shade': 3, 'hauberk-shade': 3,
  'shield-face': 4, 'haft': 4, 'blade': 4, 'tool-head': 4, 'bow-stave': 4,
  'bow-string-upper': 4, 'bow-string-lower': 4, 'arrow': 4,
  'face': 5, 'near-mitten': 5, 'far-mitten': 5, 'far-grip-mitten': 5, 'crown': 5,
  'hair': 6, 'nape': 6, 'beard': 6, 'moustache': 6, 'headgear': 6,

};
function paintDrawing(a: Address, d: Dress, costume: Costume, old?: Address, step = 0): readonly Outline[] {
  const { look, cut, item, make, load } = d;
  let memo = [a.track, a.index, a.t, a.opposite, sproutLookKey(look), cut, d.facing, item, make, load].join('/');
  if (old) memo += '|' + [old.track, old.index, old.t, old.opposite, step].join('/');
  const cached = drawnCache.get(memo);
  if (cached)
    return cached;
  const drawing = old ? changeDrawing(old, a, costume, step / changeSteps) : drawingAt(a, costume);
  const parts = lightParts(drawing.parts, d.facing, cut === 'crowd'), out: Outline[] = [];
  if (cut === 'crowd') {
    const coat = look.mail ? 'mail' : parts.find(p => p.name === 'mantle')?.ink ?? parts.find(p => p.name === 'tunic')!.ink;
    const inks = ['folkLeather', 'folkLeather.shade', coat, coat.split('.')[0] + '.shade', item === 'bow' ? 'folkWood' : 'work',
      'skin', look.head ? 'cap' : look.person === 8 ? 'cloth' : look.person === 9 ? 'folkOat' : 'hair'];
    const slots = new Map<number, Outline>();
    for (const p of parts) {
      const rank = p.name === 'nape' && look.person === 8 && !look.head ? 2 : crowdSlots[p.name];
      if (rank === undefined)
        continue;
      if (p.name === 'nape' && (look.person === 10 || look.head)) continue;
      let layer = slots.get(rank);
      if (!layer) {
        layer = { rank, rings: new Rings(), commands: [], ink: sproutInk(inks[rank], look, rank === 6 ? (look.head?.make ?? make) : make) };
        slots.set(rank, layer);
      }
      distantPath(layer.rings, p.path);
      // The dark legging layer also supplies the eye. Its window in the face keeps
      // the eye dark for blond and grey hair without adding an eighth crowd fill.
      if (p.name === 'eye' && slots.has(5)) distantPath(slots.get(5)!.rings, p.path, true);
    }
    for (const layer of [...slots.values()].sort((a, b) => a.rank - b.rank)) {
      layer.rings.points = layer.rings.points.slice(0, layer.rings.used);
      layer.rings.sizes = layer.rings.sizes.slice(0, layer.rings.count);
      out.push(layer);
    }
  }
  else {
    for (const part of parts) {
      if (cut !== 'fine' && /-thumb$|^links-|^buckle-inset$/.test(part.name))
        continue;
      const mat = part.ink.startsWith('cap') ? (part.name.startsWith('shield') ? look.shield : look.head?.make) ?? make : make;
      out.push({ rank: out.length, ink: sproutInk(part.ink, look, mat), rings: emptyRings, commands: nativePath(part.path) });
    }
  }
  if (drawnCache.size >= 1024)
    drawnCache.delete(drawnCache.keys().next().value!);
  drawnCache.set(memo, out);
  return out;
}
function chosen(p: Exposure, d: Dress, costume: Costume): Address {
  let track = p.clip;
  if (track === 'idle' || track === 'gone') {
    if (d.load)
      track = 'load-cloth';
    else if (d.item && (d.item !== 'axe' || p.clip === 'gone'))
      track = d.item + '-cloth';
    else if (track === 'idle' && !d.item)
      track = 'portrait';
  }
  const cell = exposure(track === 'take' && !d.item ? { ...p, phase: 0 } : p, costume, track);
  if (d.cut === 'crowd') cell.t = 0;
  return cell;
}
export class SproutFigure {
  readonly root = new SceneNode();
  fills: ShapeNode[] = [];
  private drawn: {
    rank: number;
    shape: ShapeNode;
    rings: Rings;
  }[] = [];
  private readonly dress: Dress;
  private lastAddress = '';
  private exposure: readonly Outline[] | null = null;
  private tucked = 0;
  rise = 0;
  constructor(readonly look: SproutLook, detail: SproutDetail = 'fine') {
    this.dress = { look, cut: detail, facing: 1, item: null, make: 'wood', load: null };
    this.pose(newPose());
  }
  face(direction: number): boolean {
    if (direction === this.dress.facing) return false;
    this.dress.facing = direction;
    this.lastAddress = '';
    return true;
  }
  detail(cut: SproutDetail): void {
    if (cut === this.dress.cut)
      return;
    this.dress.cut = cut;
    this.lastAddress = '';
    this.exposure = null;
    this.registered = false;
    crowdLayers(this.root, null);
    clearCrowdFrame(this.root);
  }
  hold(item: string | null, make: SproutMake = 'wood'): void {
    if (item === this.dress.item && make === this.dress.make) return;
    this.lastAddress = '';
    this.dress.item = item;
    this.dress.make = make;
  }
  carry(loaded: boolean, timber = false): void {
    const load = loaded ? (timber ? 'logs' : 'load') : null;
    if (load !== this.dress.load) this.lastAddress = '';
    this.dress.load = load;
  }
  tuck(amount: number): void {
    this.tucked = amount;
  }
  pose(p: SproutPose): void {
    const d = this.dress, costume: Costume = { person: d.look.person, item: d.item, head: d.look.head?.part, mail: !!d.look.mail, shield: !!d.look.shield, load: d.load };
    let a = chosen(p, d, costume);
    let old: Address | undefined;
    const step = Math.round(p.blend * changeSteps);
    if (p.previous && step < changeSteps) {
      const from = chosen(p.previous, d, costume);
      if (step === 0) a = from;
      else old = from;
    }
    this.rise = this.tucked * sproutHeight * .52;
    // A held exposure belongs to this figure even after its shared cache entry expires.
    const key = (v: Address) => v.track + '/' + v.index + '/' + v.t + '/' + Number(v.opposite);
    const address = old ? key(a) + '|' + key(old) + '/' + step : key(a);
    if (address === this.lastAddress) return;
    this.lastAddress = address;
    const drawing = paintDrawing(a, d, costume, old, step);
    if (this.exposure === drawing)
      return;
    this.exposure = drawing;
    const crowd = this.dress.cut === 'crowd';
    if (crowd && !old && (a.track === 'portrait' || a.track === 'idle' || a.track.endsWith('-cloth') ||
        a.track === 'walk' || a.track === 'run' || a.track === 'carry')) {
      crowdFrame(this.root, [address,d.facing,d.item,d.make,d.load].join('|'), drawing);
    } else clearCrowdFrame(this.root);
    let changed = this.fills.length !== drawing.length;
    for (let i = drawing.length; i < this.fills.length; i++) this.drawn[i].shape.opacity(0);
    for (let i = 0; i < drawing.length; i++) {
      const next = drawing[i];
      let layer = this.drawn[i];
      if (!layer) {
        layer = { rank: next.rank, rings: next.rings, shape: new ShapeNode() };
        this.drawn.push(layer);
        this.root.add(layer.shape);
      }
      if (layer.shape.alpha !== 255) layer.shape.opacity(255);
      const recolour = !layer.shape.color || next.ink.some((v, k) => v !== layer.shape.color![k]);
      if (layer.rank !== next.rank || recolour)
        changed = true;
      layer.rank = next.rank;
      layer.rings = next.rings;
      if (recolour)
        layer.shape.fill(...next.ink);
      const shape = layer.shape;
      if (crowd) {
        const r = shape.rings;
        if (!r || r.used !== next.rings.used || r.count !== next.rings.count ||
            !r.points.every((v, k) => v === next.rings.points[k]) || !r.sizes.every((v, k) => v === next.rings.sizes[k])) {
          shape.commands = [];
          shape.outline(next.rings);
        }
      } else if (shape.rings || shape.commands.length !== next.commands.length ||
          !shape.commands.every((c, i) => c.length === next.commands[i].length && c.every((v, j) => v === next.commands[i][j]))) {
        shape.reset();
        shape.rings = undefined;
        shape.commands = next.commands;
      }
    }
    if (this.fills.length !== drawing.length)
      this.fills = this.drawn.slice(0, drawing.length).map(v => v.shape);
    if (crowd && (changed || !this.registered)) {
      crowdLayers(this.root, this.drawn.slice(0, drawing.length));
      this.registered = true;
    }
    if (!crowd)
      this.registered = false;
  }
  private registered = false;
}
/** Durations of the hit reaction and receiving an item. The making has its own hop. */
