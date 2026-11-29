import ThorVG, { type ThorVGNamespace } from '@thorvg/webcanvas';
import { AnimationNode, SceneNode, ShapeNode } from '../../packages/native-renderer/src/paint';
import { batchSprouts } from '../../packages/native-renderer/src/sprout-batches';
import { mapped } from '../../packages/native-renderer/src/sprout-curves';
import type { SproutLook } from '../../packages/native-renderer/src/sprout-appearance';
import { SproutFigure, sproutHeight, sproutViewCut } from '../../packages/native-renderer/src/sprout-figure';
import { sproutCapeSeam, sproutModules } from '../../packages/native-renderer/src/sprout-modular-art';
import { ModularSproutFigure } from '../../packages/native-renderer/src/sprout-modular-figure';
import { ModularSproutMotion, sproutBones } from '../../packages/native-renderer/src/sprout-modular-motion';
import { newPose, sampleClip } from '../../packages/native-renderer/src/sprout-skeleton';
import { WebCanvasAdapter } from '../../packages/native-renderer/src/webcanvas-adapter';
import { benchmarkSettings, comparisonModes, mixedCount, type BenchmarkMode, type BenchmarkReport, type FrameTiming } from './benchmark-settings';
import { lottieStage, reviewClips, reviewFps, reviewPose, type ReviewClip } from './clips';
import type { RosterLoadout } from './roster';

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const asset = JSON.parse(element<HTMLScriptElement>('assets').textContent!) as {
  wasm: string;
  clips: Record<'cape' | 'plain', Record<string, object>>;
  measurements: BenchmarkReport | null;
  mixedRoster: RosterLoadout[];
};
const canvasElement = element<HTMLCanvasElement>('stage');
const status = element('status');
const slider = element<HTMLInputElement>('playhead');
const play = element<HTMLButtonElement>('play');
const skeleton = element<HTMLInputElement>('skeleton');
const shoulderCape = element<HTMLInputElement>('cape');
const comparison = element<HTMLSelectElement>('comparison');
const handLoadout = element<HTMLSelectElement>('hand-loadout');
const measure = element<HTMLButtonElement>('measure-performance');
const performanceSource = element('performance-source');
const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-clip]'));
const look = { person: 0, tree: 0 };
const run = reviewClips.find(clip => clip.id === 'run')!;
const capeInk = sproutModules(look, null, 'wood', null).find(part => part.name === 'shoulder-cape')!.ink;
const handKits = [
  { id: 'axe', item: 'axe', label: 'Wooden axe', type: 'worker', action: 'axe', motion: 'Chop' },
  { id: 'axe-shield', item: 'axe', label: 'Axe and shield', type: 'warrior', action: 'axe', motion: 'Chop' },
  { id: 'spear', item: 'spear', label: 'Spear and shield', type: 'warrior', action: 'thrust', motion: 'Thrust' },
  { id: 'sword', item: 'sword', label: 'Sword and shield', type: 'warrior', action: 'cut', motion: 'Cut' },
  { id: 'staff', item: 'staff', label: 'Staff', type: 'mage', action: 'cast', motion: 'Cast' },
  { id: 'club', item: 'club', label: 'Club', type: 'breaker', action: 'maul', motion: 'Strike' },
  { id: 'pick', item: 'pick', label: 'Pick', type: 'worker', action: 'pick', motion: 'Mine' },
  { id: 'hammer', item: 'hammer', label: 'Mallet', type: 'worker', action: 'hammer', motion: 'Hammer' },
  { id: 'shovel', item: 'shovel', label: 'Shovel', type: 'worker', action: 'dig', motion: 'Dig' },
] as const;

function pairedRigs(kit: typeof handKits[number], cape: boolean) {
  const style: SproutLook = { ...look, type: kit.type, shield: kit.type === 'warrior' ? 'wood' : null };
  return {
    kit,
    right: new ModularSproutFigure(style, 'fine', cape, 'right'),
    left: new ModularSproutFigure(style, 'fine', cape, 'left'),
    smallRight: new ModularSproutFigure(style, 'coarse', cape, 'right'),
    smallLeft: new ModularSproutFigure(style, 'coarse', cape, 'left'),
  };
}

function lottie(clip: ReviewClip, cape = true): AnimationNode {
  return new AnimationNode(JSON.stringify(asset.clips[cape ? 'cape' : 'plain'][clip.id]));
}
function place(paint: SceneNode | AnimationNode, x: number, y: number, zoom: number): void {
  const scale = paint instanceof AnimationNode ? zoom * sproutHeight / 177 : zoom;
  if (paint instanceof AnimationNode) {
    x -= lottieStage.x * scale;
    y -= lottieStage.y * scale;
  }
  paint.transform([scale, 0, x, 0, scale, y, 0, 0, 1]);
}

function showPerformance(report: BenchmarkReport | null): void {
  const results = report?.timings.filter(row => row.mode === 'rig' || row.mode === 'lottie') ?? [];
  const scale = Math.max(1, ...results.map(row => row.p95));
  for (const { count, mode, mean, p95 } of results) {
    const row = document.querySelector(`#performance-rows [data-units="${count}"]`);
    if (!row) continue;
    row.querySelector(`[data-mean="${mode}"]`)!.textContent = mean.toFixed(2);
    row.querySelector(`[data-p95="${mode}"]`)!.textContent = p95.toFixed(2);
    row.querySelector<HTMLElement>(`[data-mode="${mode}"] .time-bar`)!.style.setProperty('--share', `${100 * p95 / scale}%`);
  }
  const mixed = report?.timings.find(row => row.mode === 'mixed');
  const mixedOutput = element('mixed-performance');
  mixedOutput.hidden = !mixed;
  if (mixed) mixedOutput.textContent = `Mixed rig crowd · ${mixed.count} units · ${mixed.mean.toFixed(2)} ms average · ${mixed.p95.toFixed(2)} ms p95`;
  performanceSource.textContent = report?.source ?? 'Ready to measure';
}

function benchmark(tvg: ThorVGNamespace, mode: BenchmarkMode, count: number) {
  const surface = document.createElement('canvas');
  const canvas = new tvg.Canvas(surface, { width: 900, height: 410, enableDevicePixelRatio: false });
  const adapter = new WebCanvasAdapter(tvg), scene = new SceneNode();
  const { zoom, warmup, samples } = benchmarkSettings;
  const pose = newPose(), cut = sproutViewCut(zoom, count);
  const figures = Array.from({ length: count }, (_, i) => {
    if (mode === 'cels') return new SproutFigure(look, cut);
    if (mode === 'lottie') return lottie(run);
    const loadout = mode === 'mixed' ? asset.mixedRoster[i] : undefined;
    const figure = new ModularSproutFigure(loadout?.look ?? look, cut);
    if (loadout) figure.hold(loadout.item, loadout.make);
    return figure;
  });
  const paints = figures.map((figure, i) => {
    const paint = figure instanceof AnimationNode ? figure : figure.root;
    place(paint, 22 + i % 20 * 43, 33 + Math.floor(i / 20) * 44, zoom);
    return paint;
  });
  const timings: number[] = [];
  try {
    canvas.add(adapter.sync(scene));
    for (let frame = -warmup; frame < samples; frame++) {
      const start = performance.now();
      figures.forEach((figure, i) => {
        const phase = ((frame + warmup + i * 7) % run.frames) / run.frames;
        if (figure instanceof AnimationNode) figure.frame(phase * run.frames);
        else figure.pose(reviewPose(pose, run, phase));
      });
      scene.children = mode === 'lottie' ? paints : batchSprouts(paints, zoom);
      adapter.sync(scene);
      canvas.update().render();
      if (frame >= 0) timings.push(performance.now() - start);
    }
    timings.sort((a, b) => a - b);
    const mean = timings.reduce((total, time) => total + time, 0) / timings.length;
    const p95 = timings[Math.ceil(timings.length * .95) - 1];
    return { mode, count, cut, mean, p95, paints: adapter.retainedPaintCount };
  } finally {
    canvas.remove();
    adapter.dispose();
    canvas.destroy();
  }
}

function capeContinuity(pixels: Uint8Array, span: number, xOffset: number, yFrom: number, yTo: number): number {
  const inked = new Set<number>();
  for (let y = yFrom; y < yTo; y++)
    for (let x = 0; x < span; x++) {
      const at = (y * span * 2 + xOffset + x) * 4;
      if (pixels[at + 3] > 244 && Math.abs(pixels[at] - capeInk[0]) < 6 &&
          Math.abs(pixels[at + 1] - capeInk[1]) < 6 && Math.abs(pixels[at + 2] - capeInk[2]) < 6)
        inked.add(y * span + x);
    }
  const total = inked.size;
  let largest = 0;
  for (const start of inked) {
    const region = [start];
    inked.delete(start);
    for (const at of region) {
      const col = at % span;
      for (const next of [col > 0 ? at - 1 : -1, col < span - 1 ? at + 1 : -1, at - span, at + span])
        if (inked.delete(next)) region.push(next);
    }
    largest = Math.max(largest, region.length);
  }
  return total > 0 ? largest / total : 0;
}

function inspectFrames(tvg: ThorVGNamespace) {
  const surface = document.createElement('canvas'), span = 224, height = 224, floor = 179;
  const canvas = new tvg.Canvas(surface, { width: span * 2, height, enableDevicePixelRatio: false });
  const adapter = new WebCanvasAdapter(tvg), scene = new SceneNode();
  const gl = surface.getContext('webgl2');
  const pixels = new Uint8Array(span * 2 * height * 4);
  const figure = new ModularSproutFigure(look), pose = newPose(), zoom = 135 / sproutHeight;
  const report: { clip: string; cape: boolean; frames: number; silhouette: number; lower: number; paintOrder: number; capeContinuity?: number }[] = [];
  try {
    if (!gl) throw new Error('The frame check needs a readable WebGL 2 surface.');
    place(figure.root, span / 2, floor, zoom);
    canvas.add(adapter.sync(scene));
    for (const { clip, cape } of [true, false].flatMap(cape => reviewClips.map(clip => ({ clip, cape })))) {
      const animation = lottie(clip, cape);
      place(animation, span * 1.5, floor, zoom);
      scene.children = [figure.root, animation];
      figure.hold(clip.item);
      figure.showCape(cape);
      let silhouette = 1, lower = 1, paintOrder = 1;
      let connectedCape = 1;
      const checkCape = cape && clip.id === 'run';
      for (let frame = 0; frame < clip.frames; frame++) {
        figure.pose(reviewPose(pose, clip, frame / clip.frames));
        animation.frame(frame);
        adapter.sync(scene);
        canvas.update().render();
        gl.readPixels(0, 0, span * 2, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        let union = 0, intersection = 0, lowerUnion = 0, lowerIntersection = 0, changedInk = 0;
        const groundRow = height - floor;
        if (checkCape) {
          const from = groundRow + Math.floor(49 * 135 / 177);
          const to = groundRow + Math.ceil(135 * 135 / 177);
          connectedCape = Math.min(connectedCape,
            capeContinuity(pixels, span, 0, from, to),
            capeContinuity(pixels, span, span, from, to));
        }
        for (let y = 0; y < height; y++)
          for (let x = 0; x < span; x++) {
            const left = (y * span * 2 + x) * 4 + 3;
            const right = left + span * 4, a = pixels[left] > 127, b = pixels[right] > 127;
            union += Number(a || b);
            intersection += Number(a && b);
            if (a && b && (
              Math.abs(pixels[left - 1] - pixels[right - 1]) > 18 ||
              Math.abs(pixels[left - 2] - pixels[right - 2]) > 18 ||
              Math.abs(pixels[left - 3] - pixels[right - 3]) > 18
            ))
              changedInk++;
            if (y >= groundRow - 3 && y <= groundRow + 57) {
              lowerUnion += Number(a || b);
              lowerIntersection += Number(a && b);
            }
          }
        if (intersection < 500 || lowerIntersection < 150)
          throw new Error(`Missing artwork in frame ${frame + 1} of ${clip.label}.`);
        silhouette = Math.min(silhouette, intersection / union);
        lower = Math.min(lower, lowerIntersection / lowerUnion);
        paintOrder = Math.min(paintOrder, 1 - changedInk / intersection);
      }
      report.push({ clip: clip.id, cape, frames: clip.frames, silhouette, lower, paintOrder,
        capeContinuity: checkCape ? connectedCape : undefined });
    }
    return report;
  } finally {
    canvas.remove();
    adapter.dispose();
    canvas.destroy();
  }
}

async function start(): Promise<void> {
  if (!document.createElement('canvas').getContext('webgl2'))
    throw new Error('WebGL 2 is needed for the live motion comparison.');
  const tvg = await ThorVG.init({ renderer: 'gl', locateFile: () => asset.wasm });
  const canvas = new tvg.Canvas(canvasElement, { width: 1, height: 292, enableDevicePixelRatio: false });
  const adapter = new WebCanvasAdapter(tvg);
  const figure = new ModularSproutFigure(look, 'fine', shoulderCape.checked);
  const small = new ModularSproutFigure(look, 'coarse', shoulderCape.checked);
  const pose = newPose(), joints = new ModularSproutMotion(), rightJoints = new ModularSproutMotion('right');
  const guide = new ShapeNode().strokeWidth(1.5).strokeFill(47, 71, 48, 154).fill(253, 212, 132);
  const capeGuide = new ShapeNode().strokeWidth(2.5).strokeFill(234, 159, 55).opacity(0);
  const torso = sproutBones.bone('torso');
  const ground = new ShapeNode().fill(92, 115, 64, 37);
  const root = new SceneNode();
  const options = new URL(location.href).searchParams;
  const defaultView = document.querySelector('main')!.dataset.defaultView;
  const hands = (options.get('compare') ?? defaultView) === 'hands';
  const firstClip = options.get('clip') ?? (hands ? 'idle' : 'run');
  let clip: ReviewClip = reviewClips.find(candidate => candidate.id === firstClip) ?? run;
  comparison.value = hands ? 'hands' : 'lottie';
  for (const kit of handKits) handLoadout.add(new Option(kit.label, kit.id));
  handLoadout.value = handKits.find(kit => kit.id === options.get('gear'))?.id ?? (defaultView === 'hands' ? 'axe-shield' : 'axe');
  let pair: ReturnType<typeof pairedRigs> | null = null;
  let animation = lottie(clip, shoulderCape.checked);
  let running = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let phase = 0, last = 0, request = 0;
  const arrange = () => root.children = pair
    ? [ground, pair.right.root, pair.left.root, pair.smallRight.root, pair.smallLeft.root, guide, capeGuide]
    : [ground, figure.root, animation, small.root, guide, capeGuide];
  arrange();
  canvas.add(adapter.sync(root));

  function render(): void {
    const width = canvasElement.width, middle = Math.round(width / 4), floor = 214;
    const zoom = Math.min(14, width / (pair ? 46 : 36)), paper = zoom * sproutHeight / 177;
    const frame = Math.min(clip.frames - 1, Math.floor(phase * clip.frames + 1e-6));
    const time = frame / clip.frames;
    const item = pair?.kit.item ?? clip.item;
    if (pair && clip.id === 'axe' && pair.kit.action !== 'axe') sampleClip(pose, pair.kit.action, time);
    else reviewPose(pose, clip, time);
    const rig = (actor: ModularSproutFigure, x: number, y: number, scale: number) => {
      actor.hold(item);
      actor.pose(pose);
      place(actor.root, x, y, scale);
    };
    ground.reset().appendCircle(middle, floor, 53 * paper, 7 * paper)
      .appendCircle(middle * 3, floor, 53 * paper, 7 * paper);
    if (pair) {
      rig(pair.right, middle, floor, zoom);
      rig(pair.left, middle * 3, floor, zoom);
      rig(pair.smallRight, middle, 274, 16 / sproutHeight);
      rig(pair.smallLeft, middle * 3, 274, 16 / sproutHeight);
    } else {
      rig(figure, middle, floor, zoom);
      animation.frame(frame);
      place(animation, middle * 3, floor, zoom);
      rig(small, Math.round(width / 2), 274, 16 / sproutHeight);
    }
    if (skeleton.checked) {
      guide.reset().opacity(255);
      capeGuide.reset();
      const overlays = pair ? [[middle, rightJoints], [middle * 3, joints]] as const : [[middle, joints]] as const;
      for (const [center, motion] of overlays) {
        motion.sample(pose, item, pair?.kit.type === 'warrior');
        const { jointX: x, jointY: y } = motion.frame;
        for (let i = 0; i < sproutBones.count - 1; i++) {
          const parent = sproutBones.parents[i];
          if (parent >= 0)
            guide.moveTo(center + x[parent] * paper, floor + y[parent] * paper)
              .lineTo(center + x[i] * paper, floor + y[i] * paper);
          guide.appendCircle(center + x[i] * paper, floor + y[i] * paper, 2.6, 2.6);
        }
        if (shoulderCape.checked) {
          const edge = mapped(sproutCapeSeam, (x, y) => {
            const at = motion.frame.carry(torso, x, y);
            return [center + at.x * paper, floor + at.y * paper];
          });
          capeGuide.moveTo(edge[0], edge[1]);
          for (let i = 2; i < edge.length; i += 6)
            capeGuide.cubicTo(edge[i], edge[i + 1], edge[i + 2], edge[i + 3], edge[i + 4], edge[i + 5]);
        }
      }
    } else if (guide.alpha) guide.opacity(0);
    const capeAlpha = skeleton.checked && shoulderCape.checked ? 255 : 0;
    if (capeGuide.alpha !== capeAlpha) capeGuide.opacity(capeAlpha);
    slider.value = String(frame);
    element('frame').textContent = `Frame ${frame + 1} / ${clip.frames}`;
    element('position').textContent = `${(frame / reviewFps).toFixed(2)} s`;
    adapter.sync(root);
    canvas.update().render();
  }

  function tick(now: number): void {
    request = 0;
    if (!running) return;
    if (last) phase = (phase + Math.min(50, now - last) * reviewFps / (clip.frames * 1000)) % 1;
    last = now;
    render();
    request = requestAnimationFrame(tick);
  }
  function playing(value: boolean): void {
    running = value;
    last = 0;
    play.textContent = value ? 'Pause' : 'Play';
    if (value && !request) request = requestAnimationFrame(tick);
    if (!value && request) {
      cancelAnimationFrame(request);
      request = 0;
    }
  }
  function seek(id: string, value: number): void {
    const next = reviewClips.find(item => item.id === id);
    if (!next) throw new Error(`Unknown clip ${id}`);
    if (next !== clip) {
      clip = next;
      animation = lottie(clip, shoulderCape.checked);
      arrange();
    }
    phase = value;
    slider.max = String(clip.frames - 1);
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.clip === id));
    status.textContent = pair ? 'Both figures use the same frame, outfit, and equipment.' :
      clip.id === 'hop' ? 'The front hem lifts at takeoff. The cloth follows through at the apex and settles after landing.' :
      clip.id === 'run' ? 'The belt and top of the tunic share the waistband. The hem follows the step.' :
      clip.id === 'axe' ? 'The axe edge leads into contact. The cape rises with the arm and follows through.' :
      clip.id === 'walk' ? 'The planted foot stays on the floor through each step.' : 'The shoulders and head follow a small breath.';
    render();
  }
  function chooseComparison(): void {
    const hands = comparison.value === 'hands';
    const kit = handKits.find(kit => kit.id === handLoadout.value) ?? handKits[0];
    pair = hands ? pairedRigs(kit, shoulderCape.checked) : null;
    element('hand-gear').hidden = !hands;
    element('comparison-first').textContent = hands ? 'Right hand · Reference' : 'Game rig';
    element('comparison-second').textContent = hands ? 'Left hand · Game rig' : 'Lottie · 24 fps';
    element('game-scale').classList.toggle('both', hands);
    buttons.find(button => button.dataset.clip === 'axe')!.textContent = hands ? kit.motion : 'Chop';
    arrange();
    seek(clip.id, phase);
  }
  const fit = () => {
    const width = Math.round(canvasElement.parentElement!.clientWidth / 4) * 4;
    if (width > 0 && width !== canvasElement.width) canvas.resize(width, 292);
    render();
  };
  const observer = new ResizeObserver(fit);
  observer.observe(canvasElement.parentElement!);
  for (const button of buttons) button.addEventListener('click', () => seek(button.dataset.clip!, 0));
  slider.addEventListener('input', () => {
    playing(false);
    seek(clip.id, Number(slider.value) / clip.frames);
  });
  play.addEventListener('click', () => playing(!running));
  measure.addEventListener('click', async () => {
    const wasPlaying = running;
    playing(false);
    play.disabled = measure.disabled = true;
    const timings: FrameTiming[] = [];
    try {
      for (const count of benchmarkSettings.counts) {
        performanceSource.textContent = `Measuring ${count} ${count === 1 ? 'unit' : 'units'}…`;
        await new Promise<void>(done => requestAnimationFrame(() => setTimeout(done, 0)));
        for (const mode of comparisonModes) timings.push(benchmark(tvg, mode, count));
      }
      timings.push(benchmark(tvg, 'mixed', mixedCount));
      showPerformance({ source: 'Measured in this browser', timings });
    } catch (error) {
      console.error(error);
      performanceSource.textContent = 'Benchmark failed. Try again.';
    } finally {
      play.disabled = measure.disabled = false;
      playing(wasPlaying);
    }
  });
  measure.disabled = false;
  comparison.addEventListener('change', chooseComparison);
  handLoadout.addEventListener('change', chooseComparison);
  skeleton.addEventListener('change', render);
  shoulderCape.addEventListener('change', () => {
    figure.showCape(shoulderCape.checked);
    small.showCape(shoulderCape.checked);
    if (pair) for (const actor of [pair.right, pair.left, pair.smallRight, pair.smallLeft]) actor.showCape(shoulderCape.checked);
    animation = lottie(clip, shoulderCape.checked);
    arrange();
    render();
  });
  fit();
  chooseComparison();
  playing(running);
  Object.assign(window, {
    sproutReview: {
      seek: (id: string, value: number) => { playing(false); seek(id, value); },
      benchmark: (mode: Parameters<typeof benchmark>[1], count: number) => benchmark(tvg, mode, count),
      inspectFrames: () => inspectFrames(tvg),
    },
  });
  window.addEventListener('pagehide', () => {
    playing(false);
    observer.disconnect();
    canvas.remove();
    adapter.dispose();
    canvas.destroy();
    tvg.term();
  }, { once: true });
}
showPerformance(asset.measurements);
void start().catch((error: unknown) => {
  status.textContent = String(error);
  status.dataset.error = 'true';
});
