import { RigidSproutMount, SproutRigRoot } from './sprout-rig-pictures';
import { Rings } from './outline-rings';
import { SceneNode, ShapeNode, type Matrix, type Rgb } from './paint';
import { crowdLayers } from './sprout-batches';
import { clearCrowdFrame, crowdFrame } from './sprout-crowd-picture';
import { distantContour, type Cubic } from './sprout-curves';
import { sproutHeight, sproutLookKey, type SproutDetail, type SproutLook, type SproutMake } from './sprout-appearance';
import {
  showSproutModule,
  sproutCubicCommands,
  sproutCrowdInks,
  sproutModuleMatrix,
  sproutModuleNode,
  sproutModulePath,
  sproutModules,
  sproutWearsCape,
  type SproutCargo,
  type SproutModule,
} from './sprout-modular-art';
import { gameSproutHand, ModularSproutMotion, sproutFeetLift, type SproutHand } from './sprout-modular-motion';
import { sproutPortraits } from './sprout-modular-portrait';
import { cuePhase, isSproutTravel, newPose, sampleTravel, sproutFrameRate, sproutTravelFrames, type Exposure, type SproutPose } from './sprout-skeleton';

const unit = sproutHeight / 177;
const poseKey = (p: Exposure) => `${p.clip}/${p.phase}/${+p.loop}/${+p.opposite}`;
interface Packed {
  rank: number;
  rings: Rings;
  ink: Rgb;
}
const crowdPoses = new Map<string, readonly Packed[]>();
const heldCrowdPoses = 64;
/** The reviewed impact divides a stroke into two sets of exposures. Its wind-up never shows the release early. */
function crowdStrokePhase(phase: number, cue: number, drawings: number): number {
  if (phase === 1 || phase === cue) return phase;
  const winding = phase < cue, start = winding ? 0 : cue, span = winding ? cue : 1 - cue;
  const steps = Math.max(1, Math.round(span * drawings));
  const index = Math.round((phase - start) * steps / span);
  return start + span * Math.min(winding ? steps - 1 : steps, index) / steps;
}

/** Outlines are drawn into these and only what was drawn is kept: a fight repacks dozens of figures a frame. */
const scratch: Rings[] = [];
function packModules(modules: readonly SproutModule[], motion: ModularSproutMotion, inks: readonly Rgb[]): Packed[] {
  const layers: (Packed | undefined)[] = Array(inks.length);
  for (const part of modules) {
    if (part.detail || !showSproutModule(part, motion)) continue;
    const rank = part.rank;
    const layer = layers[rank] ??= { rank, rings: (scratch[rank] ??= new Rings()).clear(), ink: inks[rank] };
    const m = sproutModuleMatrix(part.binding, motion, part.pins);
    const path = sproutModulePath(part, motion);
    const points = path === part.path ? part.contour : distantContour(path);
    for (let i = 0; i < points.length - 2; i += 2) {
      const x = points[i], y = points[i + 1];
      layer.rings.corner((m[0] * x + m[1] * y + m[2]) * unit, (m[3] * x + m[4] * y + m[5]) * unit);
    }
    layer.rings.close();
  }
  return layers.flatMap(layer => (layer?.rings.used ? [{ rank: layer.rank, rings: layer.rings.kept(), ink: layer.ink }] : []));
}

interface Mount {
  part: SproutModule;
  node: SceneNode;
}
interface DrapeMount {
  part: SproutModule;
  shape: ShapeNode;
  path: Cubic;
}
/** A mount's matrix in world pixels, written into one kept array: a crowd poses a thousand mounts a frame. */
const mountMatrix: [number, number, number, number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0, 0, 0, 1];
function worldMatrix(part: SproutModule, motion: ModularSproutMotion): Matrix {
  const out = mountMatrix;
  if (typeof part.binding === 'number') {
    const m = motion.frame.matrices, at = part.binding * 6;
    for (let i = 0; i < 6; ++i) out[i] = m[at + i] * unit;
  } else {
    const m = sproutModuleMatrix(part.binding, motion, part.pins);
    for (let i = 0; i < 6; ++i) out[i] = m[i] * unit;
  }
  return out;
}

/** Hand-drawn modules in painter order. Only the wide crowd cut folds them into colour layers. */
export class ModularSproutFigure {
  readonly root = new SproutRigRoot();
  private readonly motion: ModularSproutMotion;
  rise = 0;
  /** Both feet's height off the ground in world pixels (before the tier's scale). */
  air = 0;
  private size: SproutDetail;
  private facing = 1;
  private item: string | null = null;
  private make: SproutMake = 'wood';
  private load: SproutCargo = null;
  private tucked = 0;
  private last = '';
  private modules?: readonly SproutModule[];
  private inks: readonly Rgb[] = [];
  private mounts?: { list: Mount[]; nodes: SceneNode[]; drapes: DrapeMount[] };
  private packed?: readonly Packed[];
  private readonly cardPoses = new Map<string, readonly Packed[]>();
  private readonly slots: { rank: number; shape: ShapeNode; rings: Rings }[] = [];
  private readonly lookKey: string;

  constructor(
    readonly look: SproutLook,
    detail: SproutDetail = 'fine',
    private cape = sproutWearsCape(look),
    readonly primary: SproutHand = gameSproutHand,
  ) {
    this.size = detail;
    this.lookKey = `${sproutLookKey(look)}|${primary}`;
    this.motion = new ModularSproutMotion(primary, sproutPortraits[look.person].presentation);
    this.pose(newPose());
  }
  face(direction: number): boolean {
    if (this.facing === direction) return false;
    this.facing = direction;
    return true;
  }
  detail(size: SproutDetail): boolean {
    if (this.size === size) return false;
    this.size = size;
    this.last = '';
    if (size !== 'crowd') {
      crowdLayers(this.root, null);
      clearCrowdFrame(this.root);
      this.packed = undefined;
    }
    return true;
  }
  hold(item: string | null, make: SproutMake = 'wood'): void {
    if (item === this.item && make === this.make) return;
    this.item = item;
    this.make = make;
    this.modules = undefined;
  }
  carry(loaded: boolean, timber = false): boolean {
    const load = loaded ? (timber ? 'logs' : 'load') : null;
    if (load === this.load) return false;
    this.load = load;
    this.modules = undefined;
    return true;
  }
  showCape(cape: boolean): boolean {
    if (cape === this.cape) return false;
    this.cape = cape;
    this.modules = undefined;
    return true;
  }
  tuck(amount: number): void {
    this.tucked = amount;
  }
  pose(p: SproutPose, crowded = false, strokeDrawings = 48): void {
    this.rise = this.tucked * sproutHeight * .52;
    this.air = isSproutTravel(p.clip) || p.clip.startsWith('idle') || p.clip === 'sit' || p.clip === 'breathe' ? 0
      : sproutFeetLift(p, this.item, this.primary === 'left', !!this.look.shield) * unit;
    const crowd = this.size === 'crowd';
    const cue = crowd && crowded && !p.previous && !isSproutTravel(p.clip) ? cuePhase(p.clip) : -1;
    const stroke = cue > 0 && cue < 1;
    const card = crowd && !p.previous && (isSproutTravel(p.clip) || p.clip.startsWith('idle') || p.clip === 'sit' || stroke);
    if (card && isSproutTravel(p.clip)) {
      const frames = sproutTravelFrames[p.clip];
      const cycle = (p.phase + Number(p.opposite)) / 2;
      p = sampleTravel(newPose(), p.clip, Math.min(frames - 1, Math.floor(cycle * frames + 1e-6)) / frames);
    } else if (stroke) p = { ...p, phase: crowdStrokePhase(p.phase, cue, strokeDrawings) };
    else if (card && p.clip === 'sit') p = { ...p, phase: Math.round(p.phase * sproutFrameRate) / sproutFrameRate };
    const key = (stroke ? 'stroke:' : '') + poseKey(p) + (p.previous ? `|${poseKey(p.previous)}/${p.blend}` : '');
    const cycle = this.root.canShareCycle && (isSproutTravel(p.clip) || p.clip === 'idle' || p.clip === 'breathe');
    const shareDrawing = !crowd && crowded && !p.previous && this.root.canShareDrawing &&
      (cycle || p.phase === 0 || p.phase === 1 || p.phase === cuePhase(p.clip));
    const drawingKey = shareDrawing ? `${this.lookKey}|${this.item}/${this.make}/${this.load}/${+this.cape}|${key}` : undefined;
    if (key === this.last && this.modules) {
      if (!crowd && this.mounts) this.root.showDrawing(this.mounts.nodes, drawingKey);
      return;
    }
    this.last = key;
    if (!this.modules) {
      this.modules = sproutModules(this.look, this.item, this.make, this.load, this.cape, this.primary);
      this.inks = sproutCrowdInks(this.look, this.item, this.make, this.primary);
      this.mounts = undefined;
    }
    if (crowd) this.drawCrowd(p, card ? `${this.lookKey}|${this.item}/${this.make}/${this.load}/${+this.cape}|${key}` : '');
    else {
      this.drawRig(p);
      this.root.showDrawing(this.mounts!.nodes, drawingKey);
    }
  }

  private drawRig(p: SproutPose): void {
    if (!this.mounts) {
      const list: Mount[] = [];
      const drapes: DrapeMount[] = [];
      for (const part of this.modules!) {
        let mount = list.at(-1);
        // The hem can deform independently of the rigid artwork on the same bone.
        if (!mount || mount.part.binding !== part.binding || mount.part.visibility !== part.visibility ||
            !!mount.part.drape !== !!part.drape) {
          mount = { part, node: new SceneNode() };
          list.push(mount);
        }
        const shape = sproutModuleNode(part);
        mount.node.add(shape);
        if (part.drape) drapes.push({ part, shape, path: part.path });
      }
      const rigid: RigidSproutMount[] = [];
      for (const mount of list) {
        const shapes = mount.node.children as ShapeNode[];
        if (shapes.length < 3 || mount.part.drape) continue;
        const fixed = new RigidSproutMount(shapes);
        rigid.push(fixed);
        mount.node = fixed;
      }
      this.root.setMounts(rigid);
      this.mounts = { list, drapes, nodes: list.map(mount => mount.node) };
    }
    this.motion.sample(p, this.item, !!this.look.shield);
    for (const { part, node } of this.mounts.list) {
      const alpha = showSproutModule(part, this.motion) ? 255 : 0;
      if (node.alpha !== alpha) node.opacity(alpha);
      if (alpha === 0) continue;
      // `transform` sends nothing for the matrix it already has.
      node.transform(worldMatrix(part, this.motion));
    }
    for (const drape of this.mounts.drapes) {
      const { part, shape } = drape;
      const path = sproutModulePath(part, this.motion);
      if (path === drape.path) continue;
      drape.path = path;
      shape.reset().commands = path === part.path ? part.commands : sproutCubicCommands(path);
    }
  }

  private drawCrowd(p: SproutPose, card: string): void {
    const retained = card ? this.cardPoses.get(card) : undefined;
    let inks = retained ?? (card ? crowdPoses.get(card) : undefined);
    if (!inks) {
      this.motion.sample(p, this.item, !!this.look.shield);
      inks = packModules(this.modules!, this.motion, this.inks);
      if (card) {
        if (crowdPoses.size >= 512) crowdPoses.delete(crowdPoses.keys().next().value!);
        crowdPoses.set(card, inks);
      }
    }
    if (card) {
      // Keep a stride warm even when the shared cache is busy with other outfits.
      if (!retained) {
        if (this.cardPoses.size >= heldCrowdPoses) this.cardPoses.delete(this.cardPoses.keys().next().value!);
        this.cardPoses.set(card, inks);
      }
      crowdFrame(this.root, card, inks);
    } else clearCrowdFrame(this.root);
    if (inks === this.packed) return;
    const before = this.packed;
    this.packed = inks;
    let changed = before?.length !== inks.length;
    for (const { rank, rings, ink } of inks) {
      const layer = this.slots[rank] ??= { rank, shape: new ShapeNode(), rings };
      if (!layer.shape.color || ink.some((value, i) => layer.shape.color![i] !== value)) {
        layer.shape.fill(...ink);
        changed = true;
      }
      if (layer.rings !== rings || !layer.shape.rings) {
        layer.rings = rings;
        layer.shape.outline(rings);
      }
    }
    if (changed || inks.some((layer, i) => before?.[i]?.rank !== layer.rank)) {
      const layers = inks.map(({ rank }) => this.slots[rank]);
      this.root.children = layers.map(layer => layer.shape);
      crowdLayers(this.root, layers);
    }
  }
}
