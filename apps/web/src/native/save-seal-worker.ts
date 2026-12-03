import { checkpointText, type PlayerCheckpoint } from '../../../../packages/engine/src/checkpoint-json';

self.onmessage = ({ data }: MessageEvent<{ id: number; payload: PlayerCheckpoint }>) => {
  try {
    self.postMessage({ id: data.id, text: checkpointText(data.payload) });
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error) });
  }
};
