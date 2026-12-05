import type { ThorVGNamespace } from '@thorvg/webcanvas';

export type CanvasBackend = 'gl' | 'wg';

const locateFile = (path: string) => new URL(`${import.meta.env.BASE_URL}vendor/${path}`, document.baseURI).href;

export async function initializeWebCanvas(renderer: CanvasBackend) {
  // Let the small startup entry accept input while the WebCanvas bindings download.
  const { default: ThorVG } = await import('@thorvg/webcanvas');
  if (renderer === 'gl') {
    const probe = document.createElement('canvas'),
      gl = probe.getContext('webgl2');
    if (!gl) throw new Error('Midgard needs WebGL 2, which this browser or device does not provide.');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return ThorVG.init({ renderer, locateFile });
}

export async function initializeGameCanvas(requested?: CanvasBackend): Promise<{ backend: CanvasBackend; tvg: ThorVGNamespace }> {
  if (requested) return { backend: requested, tvg: await initializeWebCanvas(requested) };
  const { gpu } = navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ info?: { isFallbackAdapter?: boolean } } | null> } };
  const adapter = await gpu?.requestAdapter().catch(() => null);
  if (adapter && !adapter.info?.isFallbackAdapter) {
    let tvg: ThorVGNamespace | undefined;
    try {
      tvg = await initializeWebCanvas('wg');
      // Test a surface before claiming the game canvas. A canvas cannot change context type afterwards.
      new tvg.Canvas(document.createElement('canvas'), { width: 1, height: 1, enableDevicePixelRatio: false }).destroy();
      return { backend: 'wg', tvg };
    } catch (error) {
      console.warn('WebGPU is unavailable; starting with WebGL:', error);
      const { default: ThorVG } = await import('@thorvg/webcanvas');
      // WebCanvas keeps the initialized module even if setup of its GPU device threw.
      (tvg ?? await ThorVG.init({ renderer: 'gl', locateFile })).term();
    }
  }
  return { backend: 'gl', tvg: await initializeWebCanvas('gl') };
}
