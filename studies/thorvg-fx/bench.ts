// Micro-measures of the ThorVG techniques of thorvg.demo.fx (https://github.com/thorvg/thorvg.demo.fx, MIT), on the
// game's own binding (@thorvg/webcanvas 1.1.4, WebGL): what a frame costs when the view moves over plain outlines,
// cubics, gradients, a raster picture, masks, blend methods and scene effects; and whether a blurred layer that
// reaches past the view is cut. Run by `bench.browser.mjs`; nothing here belongs to the game.
import ThorVG from '@thorvg/webcanvas';

type TVG = Awaited<ReturnType<typeof ThorVG.init>>;
const W = 1920,
  H = 1080;
let tvg: TVG;
let canvas: InstanceType<TVG['Canvas']>;
let gl: WebGL2RenderingContext;
// A seeded walk, so every run draws the same world.
let seed = 7;
const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);

/** `n` blobs of `points` straight steps (or `cubics` curves) over a world four views wide, one shape each. */
function blobs(n: number, points: number, cubics = 0, one = false) {
  seed = 7;
  const world = new tvg.Scene(),
    merged = one ? new tvg.Shape() : null;
  for (let i = 0; i < n; i++) {
    const cx = rnd() * W * 2 - W / 2,
      cy = rnd() * H * 2 - H / 2,
      r = 20 + rnd() * 60,
      shape = merged ?? new tvg.Shape();
    if (cubics) {
      const k = 0.5523 * (2 / cubics) * 2;
      for (let j = 0; j <= cubics; j++) {
        const a = (j / cubics) * Math.PI * 2,
          x = cx + Math.cos(a) * r,
          y = cy + Math.sin(a) * r * 0.5;
        if (j === 0) shape.moveTo(x, y);
        else {
          const b = ((j - 1) / cubics) * Math.PI * 2;
          shape.cubicTo(
            cx + Math.cos(b) * r - Math.sin(b) * r * k, cy + (Math.sin(b) * r + Math.cos(b) * r * k) * 0.5,
            x + Math.sin(a) * r * k, y - Math.cos(a) * r * k * 0.5, x, y);
        }
      }
    } else
      for (let j = 0; j < points; j++) {
        const a = (j / points) * Math.PI * 2,
          wob = 1 + 0.15 * Math.sin(j * 3 + i);
        if (j === 0) shape.moveTo(cx + Math.cos(a) * r * wob, cy + Math.sin(a) * r * 0.5 * wob);
        else shape.lineTo(cx + Math.cos(a) * r * wob, cy + Math.sin(a) * r * 0.5 * wob);
      }
    shape.close();
    if (!merged) {
      shape.fill(40 + (i % 5) * 30, 90, 60, 255);
      world.add(shape);
    }
  }
  if (merged) world.add(merged.fill(30, 24, 60, 255));
  return world;
}
/** A soft disc of falloff, the fires' and the darkness's holes. */
function disc(x: number, y: number, r: number, color: [number, number, number], alpha = 255) {
  const g = new tvg.RadialGradient(0, 0, r);
  g.setStops([0, [...color, alpha]], [0.3, [...color, Math.round(alpha * 0.55)]], [0.65, [...color, Math.round(alpha * 0.18)]], [1, [...color, 0]]);
  return new tvg.Shape().appendCircle(0, 0, r, r * 0.5).fill(g).translate(x, y);
}
/** A picture of `w` by `h` texels: a 2D canvas's drawing of soft blobs, as the game's monster cards are made. */
function raster(w: number, h: number) {
  const c = new OffscreenCanvas(w, h),
    x = c.getContext('2d')!;
  seed = 7;
  for (let i = 0; i < 400; i++) {
    x.fillStyle = `rgb(${40 + (i % 5) * 30},90,60)`;
    x.beginPath();
    x.ellipse(rnd() * w, rnd() * h, 20, 10, 0, 0, Math.PI * 2);
    x.fill();
  }
  const data = x.getImageData(0, 0, w, h).data;
  return new tvg.Picture().load(new Uint8Array(data.buffer), { type: 'raw', width: w, height: h, colorSpace: tvg.ColorSpace.ABGR8888S });
}
type Step = (frame: number) => void;
interface Case {
  build(): Step | void;
}
/** The view moving the way the game's camera follows Odin: a pan of a few pixels a frame. */
const pan = (layer: { transform: (m: unknown) => unknown }, zoom = 1): Step => (f) =>
  layer.transform({ e11: zoom, e12: 0, e13: -((f * 3) % 400), e21: 0, e22: zoom, e23: -((f * 2) % 300), e31: 0, e32: 0, e33: 1 });
const zoomer = (layer: { transform: (m: unknown) => unknown }): Step => (f) => {
  const z = 1 + 0.2 * Math.sin(f / 20);
  layer.transform({ e11: z, e12: 0, e13: 0, e21: 0, e22: z, e23: 0, e31: 0, e32: 0, e33: 1 });
};
const cases: Record<string, Case> = {
  'outlines static': { build: () => void canvas.add(blobs(400, 36)) },
  'outlines pan': { build: () => { const w = blobs(400, 36); canvas.add(w); return pan(w); } },
  'outlines zoom': { build: () => { const w = blobs(400, 36); canvas.add(w); return zoomer(w); } },
  'outlines opacity only': { build: () => { const w = blobs(400, 36); canvas.add(w); return (f) => void w.opacity(200 + (f % 2) * 55); } },
  'outlines one shape pan': { build: () => { const w = blobs(400, 36, 0, true); canvas.add(w); return pan(w); } },
  'outlines one shape half alpha pan': { build: () => { const w = blobs(400, 36, 0, true); canvas.add(w.opacity(128)); return pan(w); } },
  'cubics pan': { build: () => { const w = blobs(400, 0, 12); canvas.add(w); return pan(w); } },
  'cubics static': { build: () => void canvas.add(blobs(400, 0, 12)) },
  'picture 2048 static': { build: () => void canvas.add(new tvg.Scene().add(raster(2048, 2048))) },
  'picture 2048 pan': { build: () => { const w = new tvg.Scene().add(raster(2048, 2048)); canvas.add(w); return pan(w); } },
  'picture 2048 zoom': { build: () => { const w = new tvg.Scene().add(raster(2048, 2048)); canvas.add(w); return zoomer(w); } },
  'gradient discs x60 pan': {
    build: () => {
      seed = 3;
      const w = new tvg.Scene();
      for (let i = 0; i < 60; i++) w.add(disc(rnd() * W, rnd() * H, 120, [255, 200, 120]));
      canvas.add(w);
      return pan(w);
    },
  },
  'darkness plain pan': {
    build: () => {
      const w = new tvg.Scene().add(blobs(400, 36)),
        dark = new tvg.Shape().appendRect(-W, -H, 3 * W, 3 * H).fill(4, 6, 22, 170);
      w.add(dark);
      canvas.add(w);
      return pan(w);
    },
  },
  'darkness masked by 16 discs pan': {
    build: () => {
      seed = 5;
      const w = new tvg.Scene().add(blobs(400, 36)),
        lit = new tvg.Scene();
      for (let i = 0; i < 16; i++) lit.add(disc(rnd() * W, rnd() * H, 180, [255, 255, 255], 190));
      const dark = new tvg.Shape().appendRect(-W, -H, 3 * W, 3 * H).fill(4, 6, 22, 170).mask(lit, tvg.MaskMethod.InvAlpha);
      w.add(new tvg.Scene().add(dark));
      canvas.add(w);
      return pan(w);
    },
  },
  'darkness masked by 16 discs static': {
    build: () => {
      seed = 5;
      const w = new tvg.Scene().add(blobs(400, 36)),
        lit = new tvg.Scene();
      for (let i = 0; i < 16; i++) lit.add(disc(rnd() * W, rnd() * H, 180, [255, 255, 255], 190));
      const dark = new tvg.Shape().appendRect(-W, -H, 3 * W, 3 * H).fill(4, 6, 22, 170).mask(lit, tvg.MaskMethod.InvAlpha);
      w.add(new tvg.Scene().add(dark));
      canvas.add(w);
    },
  },
  // The demo's way of shading by blend: a multiply layer of the night's tint, lights painted into it as paler discs.
  'darkness multiply with 16 discs pan': {
    build: () => {
      seed = 5;
      const w = new tvg.Scene().add(blobs(400, 36)),
        night = new tvg.Scene();
      night.add(new tvg.Shape().appendRect(-W, -H, 3 * W, 3 * H).fill(90, 96, 150, 255));
      for (let i = 0; i < 16; i++) night.add(disc(rnd() * W, rnd() * H, 180, [255, 236, 200], 255));
      night.blend(tvg.BlendMethod.Multiply);
      w.add(night);
      canvas.add(w);
      return pan(w);
    },
  },
  'blur 6 static': { build: () => void canvas.add(new tvg.Scene().add(blobs(400, 36)).gaussianBlur(6, 0, 0, 50)) },
  'blur 6 pan': { build: () => { const w = new tvg.Scene().add(new tvg.Scene().add(blobs(400, 36)).gaussianBlur(6, 0, 0, 50)); canvas.add(w); return pan(w); } },
  'drop shadow pan': { build: () => { const w = new tvg.Scene().add(new tvg.Scene().add(blobs(400, 36)).dropShadow(10, 10, 30, 128, 135, 8, 3, 50)); canvas.add(w); return pan(w); } },
  'fill effect pan': { build: () => { const w = new tvg.Scene().add(new tvg.Scene().add(blobs(400, 36)).fillEffect(30, 24, 60, 255)); canvas.add(w); return pan(w); } },
  'tint effect pan': { build: () => { const w = new tvg.Scene().add(new tvg.Scene().add(blobs(400, 36)).tint(20, 10, 40, 255, 240, 200, 60)); canvas.add(w); return pan(w); } },
  'tritone effect pan': { build: () => { const w = new tvg.Scene().add(new tvg.Scene().add(blobs(400, 36)).tritone(20, 10, 40, 120, 90, 80, 255, 240, 200, 255)); canvas.add(w); return pan(w); } },
  'particles 1500 shapes moved': {
    build: () => {
      const parts: InstanceType<TVG['Shape']>[] = [];
      const w = new tvg.Scene();
      for (let i = 0; i < 1500; i++) {
        const s = new tvg.Shape().appendCircle(0, 0, 3, 3).fill(220, 180, 120, 255);
        parts.push(s);
        w.add(s);
      }
      canvas.add(w);
      return (f) => parts.forEach((s, i) => s.translate((i * 37 + f * 2) % W, (i * 53 + f) % H));
    },
  },
  'particles 1500 in one shape rebuilt': {
    build: () => {
      const s = new tvg.Shape().fill(220, 180, 120, 255);
      canvas.add(s);
      return (f) => {
        s.reset();
        for (let i = 0; i < 1500; i++) s.appendCircle((i * 37 + f * 2) % W, (i * 53 + f) % H, 3, 3);
        s.fill(220, 180, 120, 255);
      };
    },
  },
  'particles 1500 pictures moved': {
    build: () => {
      const c = new OffscreenCanvas(8, 8),
        x = c.getContext('2d')!;
      x.fillStyle = 'rgb(220,180,120)';
      x.beginPath();
      x.arc(4, 4, 3.5, 0, Math.PI * 2);
      x.fill();
      const data = new Uint8Array(x.getImageData(0, 0, 8, 8).data.buffer),
        first = new tvg.Picture().load(data, { type: 'raw', width: 8, height: 8, colorSpace: tvg.ColorSpace.ABGR8888S }),
        parts = [first, ...Array.from({ length: 1499 }, () => first.duplicate<InstanceType<TVG['Picture']>>())],
        w = new tvg.Scene();
      for (const p of parts) w.add(p);
      canvas.add(w);
      return (f) => parts.forEach((p, i) => p.translate((i * 37 + f * 2) % W, (i * 53 + f) % H));
    },
  },
};

function median(list: number[]) {
  const s = [...list].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
async function run(name: string, frames = 120) {
  canvas.clear();
  // A background, so the view is drawn whole each frame as in the game.
  canvas.add(new tvg.Shape().appendRect(0, 0, W, H).fill(60, 70, 50, 255));
  const step = cases[name].build() ?? (() => {});
  const updates: number[] = [],
    renders: number[] = [];
  for (let f = 0; f < frames + 20; f++) {
    step(f);
    const a = performance.now();
    canvas.update();
    const b = performance.now();
    canvas.render();
    gl.finish();
    const c = performance.now();
    if (f >= 20) {
      updates.push(b - a);
      renders.push(c - b);
    }
    // Let the browser breathe now and then, as frames would.
    if (f % 30 === 29) await new Promise((r) => setTimeout(r, 0));
  }
  return { name, update: +median(updates).toFixed(2), render: +median(renders).toFixed(2), total: +median(updates.map((u, i) => u + renders[i])).toFixed(2) };
}
/**
 * The rule book's first claim: a blurred layer that reaches past the view lost most of itself. A light rectangle
 * three views wide is blurred, and the share of the view's pixels that are light is counted, beside the same rect
 * cut to the view. Returns the light shares.
 */
async function blurPastView(sigma: number, reach: number, pan = 0, iso = false, picture = false) {
  const shares: Record<string, number> = {};
  for (const [label, rect] of [
    ['inside the view', [100, 100, W - 200, H - 200]],
    ['reaching past the view', [-reach, -reach, W + 2 * reach, H + 2 * reach]],
  ] as const) {
    canvas.clear();
    canvas.add(new tvg.Shape().appendRect(0, 0, W, H).fill(0, 0, 0, 255));
    // The game's ground layers are in tiles under the isometric matrix (16, -16 / 8, 8): the same rect there.
    const m = iso ? { e11: 16, e12: -16, e13: W / 2, e21: 8, e22: 8, e23: -H / 2, e31: 0, e32: 0, e33: 1 } : null,
      toTile = (x: number, y: number) => (m ? { x: ((x - W / 2) / 16 + (y + H / 2) / 8) / 2, y: ((y + H / 2) / 8 - (x - W / 2) / 16) / 2 } : { x, y }),
      corners = [toTile(rect[0], rect[1]), toTile(rect[0] + rect[2], rect[1]), toTile(rect[0], rect[1] + rect[3]), toTile(rect[0] + rect[2], rect[1] + rect[3])],
      x0 = Math.min(...corners.map((c) => c.x)), y0 = Math.min(...corners.map((c) => c.y)),
      x1 = Math.max(...corners.map((c) => c.x)), y1 = Math.max(...corners.map((c) => c.y));
    let body;
    if (picture) {
      const n = 64, data = new Uint8Array(n * n * 4).fill(255);
      body = new tvg.Picture().load(data, { type: 'raw', width: n, height: n, colorSpace: tvg.ColorSpace.ABGR8888S });
      body.transform({ e11: (x1 - x0) / n, e12: 0, e13: x0, e21: 0, e22: (y1 - y0) / n, e23: y0, e31: 0, e32: 0, e33: 1 });
    } else body = new tvg.Shape().appendRect(x0, y0, x1 - x0, y1 - y0).fill(255, 255, 255, 255);
    const inner = new tvg.Scene().add(body).gaussianBlur(sigma, 0, 0, 50),
      outer = new tvg.Scene().add(inner);
    if (m) outer.transform({ ...m, e13: m.e13 + pan, e23: m.e23 + pan / 2 });
    else if (pan) outer.translate(pan, pan / 2);
    canvas.add(outer);
    canvas.update();
    canvas.render();
    gl.finish();
    const px = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let light = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i] > 128) light++;
    shares[label] = +(light / (W * H)).toFixed(3);
  }
  return shares;
}
async function init() {
  tvg = await ThorVG.init({ renderer: 'gl', locateFile: () => '/vendor/thorvg.wasm' });
  const el = document.getElementById('c') as HTMLCanvasElement;
  canvas = new tvg.Canvas('#c', { width: W, height: H, enableDevicePixelRatio: false });
  gl = el.getContext('webgl2', { preserveDrawingBuffer: true }) as WebGL2RenderingContext;
  return Object.keys(cases);
}
Object.assign(window, { bench: { init, run, blurPastView, cases: () => Object.keys(cases) } });
