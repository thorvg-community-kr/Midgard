import { PictureNode } from './paint';

/** The projected last frame on its authored canvas, including the transparent area used by selection geometry. */
export interface BuildingPixels {
  width: number;
  height: number;
  rgba: Uint8Array<ArrayBuffer>;
}
export interface BuildingPictureRequest {
  json: string;
  density: number;
  width: number;
  height: number;
  wasmUrl: string;
}
interface BuildingPicture {
  source: PictureNode;
  density: number;
}

const maxPixels = 1024 * 1024, cacheBytes = 16 * 1024 * 1024;

/** One asynchronous WebGL bake at a time. Each building can draw its vector still immediately, including on failure. */
export class BuildingPictures {
  private entries = new Map<string, BuildingPicture>();
  private bytes = 0;
  private worker?: Worker;
  private pending?: { json: string; density: number };
  private idle?: ReturnType<typeof setTimeout>;
  private disabled = typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined';

  get(json: string, width: number, height: number, pixels: number): BuildingPicture | undefined {
    const density = pixels <= 4 ? 4 : 8;
    if (pixels <= 0 || pixels > density || width * height * density * density > maxPixels) return;
    const kept = this.entries.get(json);
    if (kept && kept.density >= density) return kept;
    if (this.disabled || this.pending) return;
    try {
      if (!this.worker) {
        this.worker = new Worker(new URL('./building-picture-worker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = ({ data }: MessageEvent<BuildingPixels | null>) => this.receive(data);
        this.worker.onerror = () => this.stop(true);
        this.worker.onmessageerror = () => this.stop(true);
      }
      clearTimeout(this.idle);
      this.pending = { json, density };
      const wasmUrl = new URL(import.meta.env.BASE_URL + 'vendor/thorvg.wasm', document.baseURI).href;
      this.worker.postMessage({ json, density, width, height, wasmUrl } satisfies BuildingPictureRequest);
    } catch {
      this.stop(true);
    }
  }

  private receive(pixels: BuildingPixels | null): void {
    if (!this.pending) return;
    if (!pixels) return this.stop(true);
    const { json, density } = this.pending, { rgba, width, height } = pixels;
    this.pending = undefined;
    const previous = this.entries.get(json);
    if (previous) {
      this.bytes -= previous.source.data.byteLength;
      this.entries.delete(json);
    }
    while (this.bytes + rgba.byteLength > cacheBytes && this.entries.size) {
      const [oldest, entry] = this.entries.entries().next().value!;
      this.bytes -= entry.source.data.byteLength;
      this.entries.delete(oldest);
    }
    const source = new PictureNode(rgba, width, height).size(width / density, height / density);
    this.entries.set(json, { source, density });
    this.bytes += rgba.byteLength;
    this.idle = setTimeout(() => this.stop(false), 30_000);
  }

  private stop(disable: boolean): void {
    clearTimeout(this.idle);
    if (this.worker) {
      this.worker.onmessage = this.worker.onerror = this.worker.onmessageerror = null;
      this.worker.terminate();
    }
    this.worker = undefined;
    this.pending = undefined;
    this.disabled ||= disable;
  }

  dispose(): void {
    this.stop(true);
    this.entries.clear();
    this.bytes = 0;
  }
}
