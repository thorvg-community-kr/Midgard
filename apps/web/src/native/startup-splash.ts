import type { ThorVGNamespace } from '@thorvg/webcanvas';
import { startupPhrases } from '../../../../packages/localization/src/korean/startup';
import { storedLocale } from '../../../../packages/localization/src/locale';
import { scenePixelRatio } from './browser-presentation';
import { reducedMotionPreferred } from './motion-preference';
import { SplashPlayback } from './splash-playback';

/** A separate worker keeps the supplied animation moving during world generation. */
export function showStartupSplash(element: HTMLElement, tvgReady: Promise<ThorVGNamespace>) {
  let target = element.querySelector('canvas')!;
  const assetUrl = new URL(
    `${import.meta.env.BASE_URL}assets/branding/powered-by-thorvg.json`,
    document.baseURI,
  ).href;
  const reducedMotion = reducedMotionPreferred();
  let worker: Worker | undefined,
    closed = false;
  let disposeFallback: (() => void) | undefined;
  let resizeFallback: ((width: number, height: number) => void) | undefined;
  const dimensions = () => {
    const width = Math.max(1, target.clientWidth), height = Math.max(1, target.clientHeight);
    const ratio = scenePixelRatio(width, height, devicePixelRatio || 1);
    return {
      width: Math.max(1, Math.round(width * ratio)),
      height: Math.max(1, Math.round(height * ratio)),
    };
  };
  let size = dimensions();
  const resize = () => {
    if (closed) return;
    const next = dimensions();
    if (next.width === size.width && next.height === size.height) return;
    size = next;
    worker?.postMessage({ kind: 'resize', ...size });
    resizeFallback?.(size.width, size.height);
  };
  // Observe from the start: loading the worker/WASM must not lose a resize.
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(target);
  window.addEventListener('resize', resize);
  window.visualViewport?.addEventListener('resize', resize);
  let resolutionQuery: MediaQueryList;
  const watchResolution = () => {
    resolutionQuery?.removeEventListener('change', resolutionChanged);
    resolutionQuery = matchMedia(`(resolution: ${devicePixelRatio || 1}dppx)`);
    resolutionQuery.addEventListener('change', resolutionChanged);
  };
  function resolutionChanged() {
    watchResolution();
    resize();
  }
  watchResolution();
  let releasePlayback!: () => void;
  const playback = new Promise<void>((resolve) => {
    releasePlayback = resolve;
  });
  const input = new AbortController();
  const button = element.querySelector('button');
  const labels = storedLocale() === 'KR' ? startupPhrases : undefined;
  const skip = () => {
    if (button) {
      button.disabled = true;
      button.textContent = labels?.['Loading…'] ?? 'Loading…';
    }
    releasePlayback();
  };
  element.addEventListener('click', skip, { signal: input.signal });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') {
      // Let the browser focus Skip even after the hidden game's keyboard listener is active.
      event.stopPropagation();
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey || !['Enter', ' ', 'Escape'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    skip();
  }, { signal: input.signal });
  if (button) {
    button.textContent = labels?.Skip ?? 'Skip';
    button.hidden = false;
  }
  let releaseReady: (() => void) | undefined;
  const startFallback = async () => {
    const [tvg, response] = await Promise.all([tvgReady, fetch(assetUrl, { signal: input.signal })]);
    if (!response.ok) throw Error('Cannot load ThorVG splash.');
    const json = await response.text();
    if (closed) return;
    const animation = new tvg.Animation().load(json),
      picture = animation.picture!;
    resize();
    const canvas = new tvg.Canvas(target, { ...size, enableDevicePixelRatio: false });
    const source = picture.size();
    resizeFallback = (width, height) => {
      canvas.resize(width, height);
      const scale = Math.min(width / source.width, height / source.height);
      picture
        .size(source.width * scale, source.height * scale)
        .translate((width - source.width * scale) / 2, (height - source.height * scale) / 2);
      canvas.update().render();
    };
    canvas.add(picture);
    resizeFallback(size.width, size.height);
    const animationPlayback = new SplashPlayback(animation.info()!, reducedMotion);
    let frame = 0;
    const draw = (now = performance.now()) => {
      if (closed) return;
      try {
        if (now >= animationPlayback.nextAt) {
          if (animationPlayback.finished) {
            releasePlayback();
            return;
          }
          animationPlayback.draw((nextFrame) => {
            animation.frame(nextFrame);
            canvas.update().render();
          });
          if (reducedMotion) {
            releasePlayback();
            return;
          }
        }
      } catch (error) {
        console.warn('Splash animation is unavailable:', error);
        releasePlayback();
        return;
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    element.dataset.ready = 'true';
    disposeFallback = () => {
      cancelAnimationFrame(frame);
      canvas.remove();
      animation.dispose();
      canvas.destroy();
    };
  };
  const ready = (async () => {
    if (!target.transferControlToOffscreen || typeof Worker === 'undefined') return startFallback();
    await new Promise<void>((resolve) => {
      releaseReady = resolve;
      let recovering = false, transferred = false;
      const fail = (error: unknown) => {
        if (closed || recovering) return;
        recovering = true;
        console.warn('Splash worker is unavailable; retrying on the main thread:', error);
        worker?.terminate();
        worker = undefined;
        if (transferred) {
          const replacement = target.cloneNode(false) as HTMLCanvasElement;
          resizeObserver.unobserve(target);
          target.replaceWith(replacement);
          target = replacement;
          resizeObserver.observe(target);
        }
        // Keep playback pending: a failed worker must not silently skip the animation.
        void startFallback().catch((cause) => {
          if (!closed) console.warn('Splash animation is unavailable:', cause);
          releasePlayback();
        }).finally(resolve);
      };
      try {
        worker = new Worker(new URL('./splash-worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data }) => {
          if (closed || recovering) return;
          if (data.kind === 'ready') {
            element.dataset.ready = 'true';
            resolve();
          } else if (data.kind === 'finished') releasePlayback();
          else if (data.kind === 'error') fail(Error(data.message));
        };
        worker.onerror = (event) => {
          event.preventDefault();
          fail(event.error ?? event.message);
        };
        const canvas = target.transferControlToOffscreen();
        transferred = true;
        worker.postMessage(
          {
            kind: 'start', canvas, ...size, assetUrl,
            wasmUrl: new URL(`${import.meta.env.BASE_URL}vendor/thorvg.wasm`, document.baseURI).href,
            reducedMotion,
          },
          [canvas],
        );
      } catch (error) {
        fail(error);
      }
    });
  })().catch((error) => {
    if (!closed) console.warn('Splash animation is unavailable:', error);
    worker?.terminate();
    worker = undefined;
    releasePlayback();
  });
  function dispose() {
    if (closed) return;
    closed = true;
    input.abort();
    releaseReady?.();
    releasePlayback();
    worker?.terminate();
    disposeFallback?.();
    resizeObserver.disconnect();
    resolutionQuery.removeEventListener('change', resolutionChanged);
    window.removeEventListener('resize', resize);
    window.visualViewport?.removeEventListener('resize', resize);
    window.removeEventListener('pagehide', dispose);
    element.remove();
  }
  window.addEventListener('pagehide', dispose, { once: true });
  return {
    ready,
    async finish() {
      // Playback ends at the last authored frame unless the player has already asked to skip.
      await playback;
      if (closed) return;
      if (!element.dataset.ready) return dispose();
      element.classList.add('is-ready');
      if (!reducedMotion) await new Promise((resolve) => setTimeout(resolve, 180));
      dispose();
    },
    dispose,
  };
}
