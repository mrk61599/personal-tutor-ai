// Runs the Kokoro voice model (Apache-2.0) on this device. Text never leaves the browser.
let tts;
try {
  const { KokoroTTS } = await import('https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js');
  tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
    dtype: 'q8', device: 'wasm',
    progress_callback: p => { if (p.status === 'progress' && p.total > 5e6) postMessage({ progress: p.progress }); },
  });
  postMessage({ ready: true });
} catch (e) { postMessage({ fatal: `The natural voice could not load: ${e.message}` }); }

let queue = Promise.resolve();
onmessage = ({ data: { id, text } }) => {
  queue = queue.then(async () => {
    try {
      const out = await tts.generate(text, { voice: 'af_heart' });
      const audio = new Float32Array(out.audio);
      postMessage({ id, audio, rate: out.sampling_rate }, [audio.buffer]);
    } catch (e) { postMessage({ id, error: e.message }); }
  });
};
