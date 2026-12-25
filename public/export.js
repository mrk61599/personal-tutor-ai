// Saves the board as a PNG, and a lesson as a narrated video. All of it happens in this browser.
import { kokoro, audioContext, sentences, spoken, seconds } from './voice.js';
import { render } from './board.js';

const dataUrl = blob => new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });

let css;
async function inlineCss() {
  return (css ??= (async () => {
    let out = '';
    for (const link of document.querySelectorAll('link[rel=stylesheet]')) {
      let text = await (await fetch(link.href)).text();
      const urls = [...new Set([...text.matchAll(/url\(([^)]+\.woff2)\)/g)].map(m => m[1]))].filter(u => !/devanagari/.test(u));
      const fonts = await Promise.all(urls.map(async u => [u, await dataUrl(await (await fetch(new URL(u, link.href))).blob())]));
      for (const [u, d] of fonts) text = text.replaceAll(`url(${u})`, `url(${d})`);
      out += text + '\n';
    }
    return out;
  })());
}

async function toImage(node, width, height, pad) {
  const html = document.createElement('div');
  html.className = 'board still';
  html.setAttribute('style', `width:${width}px;height:${height}px;padding:${pad}px;box-sizing:border-box;overflow:hidden;border:0;border-radius:0;max-height:none`);
  html.append(node);
  const doc = new XMLSerializer().serializeToString(html);
  const style = (await inlineCss()).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml"><style>${style}</style>${doc}</div></foreignObject></svg>`);
  await img.decode();
  return img;
}

const save = (blob, name) => {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
};
export const fileName = (topic, ext) => `${topic.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 50) || 'lesson'}.${ext}`;
export const saveJson = (obj, name) => save(new Blob([JSON.stringify(obj, null, 1)], { type: 'application/json' }), name);

function still(blocks) {
  const box = document.createElement('div');
  box.append(...blocks.map(b => { const c = b.cloneNode(true); c.classList.remove('writing'); return c; }));
  return box;
}
function measure(box, width) {
  const m = document.createElement('div');
  m.className = 'board still measure';
  m.style.width = `${width}px`;
  m.append(box);
  document.body.append(m);
  const h = Math.ceil(box.getBoundingClientRect().height);
  m.remove();
  return h;
}

export async function savePng(blocks, name) {
  const width = 1000, pad = 48, box = still(blocks), height = measure(box, width - 2 * pad) + 2 * pad + 8;
  const k = Math.min(2, 16000 / height), img = await toImage(box, width, height, pad);
  const c = Object.assign(document.createElement('canvas'), { width: width * k, height: height * k });
  const g = c.getContext('2d');
  g.scale(k, k); g.drawImage(img, 0, 0);
  save(await new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('The picture was too large.'))), 'image/png')), name);
}

const FORMATS = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm'];

// Plays the lesson onto a hidden canvas and records it, so it takes as long as the lesson itself.
export async function saveVideo(steps, { name, narrated, onProgress, signal }) {
  const type = globalThis.MediaRecorder && FORMATS.find(t => MediaRecorder.isTypeSupported(t));
  if (!type) throw new Error('This browser cannot record video. Try Chrome or Edge.');
  const W = 1280, H = 720, areaH = 590, scale = 1.2;
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = canvas.getContext('2d');
  const look = getComputedStyle(document.documentElement), bg = look.getPropertyValue('--board').trim(), chalk = look.getPropertyValue('--chalk').trim();

  const scenes = [];
  for (const [i, s] of steps.entries()) {
    signal.throwIfAborted();
    onProgress(`Preparing ${i + 1} of ${steps.length}`);
    const scene = { lines: [], pic: null };
    if (s.board) {
      const box = still([await render(s.board)]), w = 940, h = measure(box, w) + 8;
      scene.pic = await toImage(box, w, h, 0);
      scene.k = Math.min(scale, (areaH - 60) / h);
    }
    for (const text of sentences(spoken(s.say))) {
      const audio = narrated ? await kokoro.make(text) : null;
      scene.lines.push({ text, audio, dur: audio ? audio.duration + 0.15 : seconds(text) });
    }
    if (!scene.lines.length) scene.lines.push({ text: '', dur: 2 });
    scenes.push(scene);
  }

  const actx = audioContext();
  await actx.resume();
  const out = actx.createMediaStreamDestination();
  const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...(narrated ? out.stream.getAudioTracks() : [])]);
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4_000_000 }), chunks = [];
  rec.ondataavailable = e => chunks.push(e.data);
  const total = scenes.reduce((t, s) => t + s.lines.reduce((a, l) => a + l.dur, 0) + 0.4, 0);

  const paint = (scene, line, p) => {
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    if (scene.pic) {
      const w = scene.pic.width * scene.k, h = scene.pic.height * scene.k, x = (W - w) / 2, y = 30 + (areaH - 60 - h) / 2;
      // Reveal in bands from the top, each one written left to right.
      const bands = Math.max(1, Math.round(h / 90)), at = p * bands, full = Math.floor(at), bh = h / bands;
      g.save(); g.beginPath();
      g.rect(x, y, w, full * bh); g.rect(x, y + full * bh, w * (at - full), bh);
      g.clip(); g.drawImage(scene.pic, x, y, w, h); g.restore();
    }
    g.fillStyle = chalk; g.font = '26px "Atkinson Hyperlegible", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const rows = [''];
    for (const word of line.text.split(' ')) {
      if (rows.at(-1) && g.measureText(rows.at(-1) + ' ' + word).width > W - 160) rows.push(word);
      else rows[rows.length - 1] += (rows.at(-1) ? ' ' : '') + word;
    }
    rows.slice(0, 3).forEach((r, i, a) => g.fillText(r, W / 2, areaH + 62 + (i - (a.length - 1) / 2) * 33));
  };

  let clock = 0;
  const run = (scene, line, before, sceneDur) => new Promise((ok, no) => {
    const start = performance.now();
    let src;
    if (line.audio) { src = new AudioBufferSourceNode(actx, { buffer: line.audio }); src.connect(out); src.start(); }
    const timer = setInterval(() => {
      if (signal.aborted) { clearInterval(timer); src?.stop(); return no(signal.reason); }
      const t = (performance.now() - start) / 1000;
      paint(scene, line, Math.min(1, (before + t) / (sceneDur * 0.8)));
      onProgress(`Recording ${Math.min(99, Math.round((clock + t) / total * 100))}%. Keep this tab open.`);
      if (t >= line.dur) { clearInterval(timer); clock += line.dur; ok(); }
    }, 1000 / 30);
  });

  paint(scenes[0], scenes[0].lines[0], 0);
  rec.start(1000);
  try {
    for (const s of scenes) {
      const dur = s.lines.reduce((a, l) => a + l.dur, 0);
      let before = 0;
      for (const l of s.lines) { await run(s, l, before, dur); before += l.dur; }
      await run(s, { text: s.lines.at(-1).text, dur: 0.4 }, dur, dur);
    }
  } finally {
    const stopped = new Promise(ok => { rec.onstop = ok; });
    rec.stop(); await stopped;
    stream.getTracks().forEach(t => t.stop());
  }
  save(new Blob(chunks, { type: type.split(';')[0] }), `${name}.${type.includes('mp4') ? 'mp4' : 'webm'}`);
}
