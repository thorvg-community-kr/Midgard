import ThorVG, { type Canvas, type ThorVGNamespace } from '@thorvg/webcanvas';
import type { BuildingPictureRequest, BuildingPixels } from './building-pictures';

let tvg: ThorVGNamespace | undefined, canvas: Canvas | undefined, surface: OffscreenCanvas | undefined;

self.onmessage = async ({ data }: MessageEvent<BuildingPictureRequest>) => {
  try {
    const { density, json } = data, width = Math.ceil(data.width * density), height = Math.ceil(data.height * density);
    tvg ??= await ThorVG.init({ renderer: 'gl', locateFile: () => data.wasmUrl });
    if (!surface || !canvas) {
      surface = new OffscreenCanvas(width, height);
      canvas = new tvg.Canvas(surface, { width, height, enableDevicePixelRatio: false });
    } else if (surface.width !== width || surface.height !== height) canvas.resize(width, height);
    const gl = surface.getContext('webgl2');
    if (!gl || gl.isContextLost()) throw Error('Building texture context unavailable.');
    const animation = new tvg.Animation().load(json), paint = animation.picture;
    try {
      if (!paint) throw Error('Cannot load the standing building.');
      canvas.add(paint.scale(density));
      canvas.update().render();
      const rgba = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      if (gl.isContextLost()) throw Error('Building texture context lost.');
      // WebGL returns premultiplied RGBA, bottom row first. The world picture and its hit mask read from the top.
      const stride = width * 4, row = new Uint8Array(stride);
      for (let top = 0, bottom = rgba.length - stride; top < bottom; top += stride, bottom -= stride) {
        row.set(rgba.subarray(top, top + stride));
        rgba.copyWithin(top, bottom, bottom + stride);
        rgba.set(row, bottom);
      }
      self.postMessage({ width, height, rgba } satisfies BuildingPixels, { transfer: [rgba.buffer] });
    } finally {
      if (paint) canvas.remove(paint);
      animation.dispose();
    }
  } catch {
    self.postMessage(null);
  }
};
