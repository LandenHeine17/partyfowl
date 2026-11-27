// Runs Kokoro in a worker thread: synthesis is CPU-heavy and would otherwise block
// the server's event loop (freezing game updates while the narrator talks).
// Messages in:  { id, text, voice, speed }
// Messages out: { type: 'ready', voices } | { type: 'failed', error } | { id, wav } | { id, error }

import { parentPort, workerData } from 'node:worker_threads';

const { env } = await import('@huggingface/transformers');
env.cacheDir = workerData.modelDir;
const { KokoroTTS } = await import('kokoro-js');

let tts;
try {
  tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
    dtype: 'fp32', // fastest on CPU (q8 is ~3x slower here)
    device: 'cpu',
  });
  parentPort.postMessage({ type: 'ready', voices: Object.keys(tts.voices) });
} catch (err) {
  parentPort.postMessage({ type: 'failed', error: String(err?.message ?? err) });
}

parentPort.on('message', async ({ id, text, voice, speed }) => {
  try {
    const audio = await tts.generate(text, { voice, speed });
    const wav = audio.toWav();
    parentPort.postMessage({ id, wav }, [wav]);
  } catch (err) {
    parentPort.postMessage({ id, error: String(err?.message ?? err) });
  }
});
