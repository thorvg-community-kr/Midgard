import { checkpointText, type PlayerCheckpoint } from '../../../../packages/engine/src/checkpoint-json';

let worker: Worker | undefined,
  unavailable = false,
  nextId = 0;
const waiting = new Map<number, { resolve: (text: string) => void; reject: (error: Error) => void }>();
/** Takes ownership of a freshly encoded save and seals it on the worker. */
export function sealSaveInBackground(payload: PlayerCheckpoint): Promise<string> {
  if (!worker && !unavailable) {
    try {
      worker = new Worker(new URL('./save-seal-worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<{ id: number; text?: string; error?: string }>) => {
        const request = waiting.get(data.id);
        waiting.delete(data.id);
        if (data.text !== undefined) request?.resolve(data.text);
        else request?.reject(new Error(data.error ?? 'Could not seal the save.'));
      };
      worker.onerror = () => {
        unavailable = true;
        worker = undefined;
        for (const request of waiting.values()) request.reject(new Error('The save worker stopped.'));
        waiting.clear();
      };
    } catch {
      unavailable = true;
    }
  }
  if (!worker) return Promise.resolve(checkpointText(payload));
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    try {
      worker!.postMessage({ id, payload }, [payload.state.buffer]);
    } catch (error) {
      waiting.delete(id);
      reject(error);
    }
  });
}
