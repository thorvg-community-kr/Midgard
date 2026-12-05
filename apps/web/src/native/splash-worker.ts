import ThorVG, { type Animation, type Canvas, type ThorVGNamespace } from '@thorvg/webcanvas';
import { SplashPlayback } from './splash-playback';

let tvg: ThorVGNamespace | undefined, animation: Animation | undefined, canvas: Canvas | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let viewport = { width: 1, height: 1 }, sourceSize = { width: 1, height: 1 };
let playback: SplashPlayback;
function render(frame: number) {
  animation!.frame(frame);
  canvas!.update().render();
}
function resize(width: number, height: number) {
  canvas!.resize(width, height);
  const scale = Math.min(width / sourceSize.width, height / sourceSize.height);
  animation!
    .picture!.size(sourceSize.width * scale, sourceSize.height * scale)
    .translate((width - sourceSize.width * scale) / 2, (height - sourceSize.height * scale) / 2);
}
function tick() {
  if (playback.finished) {
    self.postMessage({ kind: 'finished' });
    return;
  }
  playback.draw(render);
  timer = setTimeout(tick, Math.max(0, playback.nextAt - performance.now()));
}
self.onmessage = async ({ data }) => {
  try {
    if (data.kind === 'start') {
      viewport = { width: data.width, height: data.height };
      const [namespace, json] = await Promise.all([
        ThorVG.init({ renderer: 'gl', locateFile: () => data.wasmUrl }),
        fetch(data.assetUrl).then(async (response) => {
          if (!response.ok) throw Error('Cannot load ThorVG splash.');
          return response.text();
        }),
      ]);
      tvg = namespace;
      animation = new tvg.Animation().load(json);
      if (!animation.picture) throw Error('Cannot decode ThorVG splash.');
      sourceSize = animation.picture.size();
      canvas = new tvg.Canvas(data.canvas, {
        ...viewport,
        enableDevicePixelRatio: false,
      });
      canvas.add(animation.picture);
      resize(viewport.width, viewport.height);
      playback = new SplashPlayback(animation.info()!, data.reducedMotion);
      tick();
      self.postMessage({ kind: 'ready' });
    } else if (data.kind === 'resize') {
      viewport = { width: data.width, height: data.height };
      if (canvas) {
        resize(viewport.width, viewport.height);
        render(playback.displayedFrame);
      }
    }
  } catch (error) {
    clearTimeout(timer);
    self.postMessage({ kind: 'error', message: String(error) });
  }
};
