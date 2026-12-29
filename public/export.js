// Saves the board as a PNG, and a lesson as a narrated video. All of it happens in this browser.
import { animate, drawnAt, follow, movement, parts, rest } from './board.js';
import { apply, ease } from './motion.js';
import { BREATH, captions, headRow, schedule } from './timing.js';
import { outlines } from './trace.js';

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

async function toImage(node, width, height, pad, clear = false) {
  const html = document.createElement('div');
  html.className = 'board still';
  html.setAttribute('style', `width:${width}px;height:${height}px;padding:${pad}px;box-sizing:border-box;overflow:hidden;border:0;border-radius:0;max-height:none${clear ? ';background:none' : ''}`);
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
  box.append(...blocks.map(b => { const c = b.cloneNode(true); c.classList.remove('writing'); rest(c); return c; }));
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

// One board as a small picture, for a model to look at.
export async function snapshot(block) {
  const box = still([block]), h = measure(box, 700), img = await toImage(box, 740, h + 40, 20), c = Object.assign(document.createElement('canvas'), { width: 740, height: h + 40 });
  c.getContext('2d').drawImage(img, 0, 0);
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
}

export async function savePng(blocks, name) {
  const width = 1000, pad = 48, box = still(blocks), height = measure(box, width - 2 * pad) + 2 * pad + 8;
  const k = Math.min(2, 16000 / height), img = await toImage(box, width, height, pad);
  const c = Object.assign(document.createElement('canvas'), { width: width * k, height: height * k });
  const g = c.getContext('2d');
  g.scale(k, k); g.drawImage(img, 0, 0);
  save(await new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('The picture was too large.'))), 'image/png')), name);
}

// ---- Video. Every frame is painted from the same plan the live board uses, so voice and chalk stay together.
// Nothing plays while it is made: the frames are encoded as fast as this computer can.
const FPS = 30, RATE = 48000;

// A shape as points, so any part of it can be drawn. The separate lines of one path stay separate.
function trace(e, origin) {
  const n = e.getTotalLength();
  if (!(n > 0)) return null;
  const m = e.getScreenCTM(), step = Math.max(1.5, n / 600), pts = [], many = e.matches('path') ? outlines(e.getAttribute('d')) : [];
  const lines = many.length > 1 ? many.map(d => { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); return p; }) : [e];
  for (const line of lines) {
    const long = line.getTotalLength();
    for (let d = 0, first = true; ; d = Math.min(long, d + step), first = false) {
      const p = line.getPointAtLength(d);
      pts.push([p.x * m.a + p.y * m.c + m.e - origin.left, p.x * m.b + p.y * m.d + m.f - origin.top, first]);
      if (d >= long && !first) break; // a dot has two points as well, or it would not be painted
    }
  }
  return { pts, width: parseFloat(getComputedStyle(e).strokeWidth) * Math.hypot(m.a, m.b) };
}

// The lines of a long title or sum, so the chalk writes one after the other.
function linesOf(e) {
  const whole = e.getBoundingClientRect();
  if (!(e instanceof HTMLElement) || e.matches('.math, img') || whole.height < 1.6 * parseFloat(getComputedStyle(e).lineHeight)) return [whole];
  const range = document.createRange(), out = [];
  range.selectNodeContents(e);
  for (const r of range.getClientRects()) {
    const l = out.at(-1);
    if (l && r.top < l.bottom - l.height / 2) { const x = Math.min(l.left, r.left), y = Math.min(l.top, r.top); out[out.length - 1] = new DOMRect(x, y, Math.max(l.right, r.right) - x, Math.max(l.bottom, r.bottom) - y); }
    else if (r.width) out.push(r);
  }
  return out.length ? out : [whole];
}

// On a phone the names in a drawing would be too small to read, so they are painted larger there. A name at the side grows
// towards the picture, and makes room for the ones above and below. A name beside a moving part grows away from that part.
function enlarge(scene, unit) {
  const near = (v, a, b) => Math.min(b, Math.max(a, v)), names = [...Map.groupBy(scene.inks.filter(s => s.of), s => s.of).values()].map(all => {
    const x0 = Math.min(...all.map(s => s.x)), y0 = Math.min(...all.map(s => s.y)), x1 = Math.max(...all.map(s => s.x + s.w)), y1 = Math.max(...all.map(s => s.y + s.h)), to = all[0].spot;
    return { all, of: all[0].of, x0, x1, w: x1 - x0, h: y1 - y0 - 8, mid: (y0 + y1) / 2, at: to ? [near(to[0], x0, x1), near(to[1], y0, y1)] : [x0 > scene.w / 2 ? x1 : x0, (y0 + y1) / 2], side: to ? 0 : x0 > scene.w / 2 ? 2 : 1 };
  });
  const z = [1.5, 1.4, 1.3, 1.2, 1.1].find(k => [1, 2].every(side => names.filter(n => n.side === side).reduce((sum, n) => sum + n.h * k + 5, 0) < scene.h) && names.every(n => !n.side || n.w * k < 122 * unit));
  if (!z) return;
  for (const side of [1, 2]) {
    const list = names.filter(n => n.side === side).sort((a, b) => a.mid - b.mid), room = n => n.h * z + 5;
    let y = 0;
    for (const n of list) { n.y = Math.max(y + room(n) / 2, n.mid); y = n.y + room(n) / 2; }
    y = scene.h;
    for (const n of list.reverse()) { n.y = Math.min(y - room(n) / 2, n.y); y = n.y - room(n) / 2; }
  }
  for (const n of names) {
    const dy = n.side ? n.y - n.mid : 0;
    for (const s of n.all) Object.assign(s, { z, by: n.at, dy });
    if (!n.side) continue;
    // The line to the part begins where the larger name ends.
    for (const s of scene.strokes) if (s.of === n.of) {
      const [x, y] = s.pts.at(-1), x0 = n.side === 1 ? Math.min(x, n.x0 + n.w * z + 4) : Math.max(x, n.x1 - n.w * z - 4), y0 = n.mid + dy;
      s.pts = Array.from({ length: 30 }, (_, i) => [x0 + (x - x0) * i / 29, y0 + (y - y0) * i / 29, !i]);
    }
  }
}

async function makeScene({ step, board, rest: gap = BREATH }, clip, last, width, tall) {
  const scene = { clip, gap, lines: captions(step.say ?? '', clip.duration, clip.quiet), strokes: [], inks: [], block: last };
  const data = await board;
  if (!data) return scene;
  const { block, old } = await follow(data, last);
  const box = document.createElement('div');
  box.className = 'board still measure'; box.dir = document.querySelector('#board')?.dir ?? 'ltr'; box.style.width = `${width}px`;
  box.append(block); document.body.append(box);
  try {
    animate(block, data.type, schedule(step.say ?? '', parts(block, data.type).length, clip.duration, clip.quiet, headRow(block, data.type)), clip.duration);
    const o = box.getBoundingClientRect(), when = e => ({ at: Number(e.dataset.at ?? 0), for: Number(e.dataset.for ?? 0) });
    // What moves, and from when on. If the picture is continued from an earlier step, it goes on from there.
    const moves = movement(block), at = moves && block.querySelector('svg.drawing').getScreenCTM();
    if (moves) scene.motion = { moves, at: [at.a, at.b, at.c, at.d, at.e - o.left, at.f - o.top], since: new Map([...drawnAt(block, moves)].map(([set, s]) => [set, s.at])) };
    const pic = data.type === 'drawing' && block.querySelector('svg.drawing'), k = pic ? pic.getScreenCTM() : null, leads = pic?.lastElementChild;
    for (const e of block.querySelectorAll('.stroke, .ink')) {
      let of = null; // the name this belongs to, with its line
      if (tall && leads?.contains(e)) { of = e; while (of.parentNode !== leads) of = of.parentNode; }
      const name = of && e.matches('text, .name') && { of, ...(e.matches('.name') && { spot: apply([k.a, k.b, k.c, k.d, k.e - o.left, k.f - o.top], [Number(of.dataset.tx), Number(of.dataset.ty)]) }) };
      const css = getComputedStyle(e), g = e.closest('[data-move]'), lead = e.closest('[data-goes]'), move = moves && { ...(g && { m: Number(g.dataset.move) }), ...(lead && !e.matches('text') && { tip: Number(lead.dataset.goes), to: [Number(lead.dataset.tx), Number(lead.dataset.ty)] }) };
      if (e.matches('.stroke')) { let line = null; try { line = trace(e, o); } catch { /* a path that cannot be measured */ } if (line) scene.strokes.push({ ...line, of, ...move, ...when(e), color: css.stroke, glow: css.filter !== 'none' }); }
      else if (e.matches('.flow')) { const m = e.getScreenCTM(); scene.strokes.push({ flow: new Path2D(e.getAttribute('d')), long: parseFloat(css.strokeDasharray) || 0, gap: Number(e.dataset.gap), width: parseFloat(css.strokeWidth), box: [m.a, m.b, m.c, m.d, m.e - o.left, m.f - o.top], ...move, ...when(e), color: css.stroke }); }
      else if (e.matches('.wash')) { const m = e.getScreenCTM(); scene.strokes.push({ wash: new Path2D(e.getAttribute('d')), box: [m.a, m.b, m.c, m.d, m.e - o.left, m.f - o.top], ...move, ...when(e), color: css.fill, solid: e.matches('.solid') }); }
      else {
        const all = linesOf(e).filter(r => r.width), long = all.reduce((n, r) => n + r.width, 0), one = all.length === 1, { at, for: span } = when(e);
        let from = at;
        for (const r of all) { const d = span * r.width / long; scene.inks.push({ x: r.left - o.left - 2, y: r.top - o.top - (one ? 4 : 0), w: r.width + 4, h: r.height + (one ? 8 : 0), ...move, ...name, at: from, for: d }); from += d; }
      }
    }
    scene.w = width; scene.h = Math.ceil(block.getBoundingClientRect().height) + 12;
    if (k) enlarge(scene, k.a);
    // The part that holds something, so a short equation fills the frame like a large picture does.
    const rects = [...block.querySelectorAll('svg, table, .key, .ink')].map(x => x.getBoundingClientRect()).filter(r => r.width);
    const l = Math.min(...rects.map(r => r.left)) - o.left, r = Math.max(...rects.map(r => r.right)) - o.left;
    scene.view = rects.length ? { x: (l + r) / 2, w: r - l + 24 } : { x: width / 2, w: width };
    block.classList.remove('writing');
    const layer = cls => { const c = document.createElement('div'); c.className = cls; c.append(copy.cloneNode(true)); return toImage(c, width, scene.h, 0, true).then(img => {
      const big = new OffscreenCanvas(width * 2.5, scene.h * 2.5); // painted once, in high resolution, then only copied
      big.getContext('2d').drawImage(img, 0, 0, big.width, big.height);
      return big;
    }); };
    // Made when the scene is near and forgotten when it is over: a long lesson would need gigabytes otherwise.
    const copy = block.cloneNode(true);
    scene.layers = { async load() { [this.base, this.ink] = await Promise.all([layer('only-base'), layer('only-ink')]); } };
    Object.assign(scene, { block, same: !!old });
  } finally { box.remove(); }
  return scene;
}

function paintScene(g, scene, t) {
  const { base, ink } = scene.layers;
  g.drawImage(base, 0, 0, scene.w, scene.h);
  let tip = null;
  const part = s => (s.for ? Math.min(1, Math.max(0, (t - s.at) / s.for)) : 1);
  g.lineCap = g.lineJoin = 'round';
  // Movement comes from the time in the video, never from a real clock.
  const mo = scene.motion, clock = set => ease(t + (mo.before ?? 0) - mo.since.get(set)), poses = new Map();
  const pose = i => { if (!poses.has(i)) poses.set(i, mo.moves.pose(i, clock)); return poses.get(i); };
  const back = mo && new DOMMatrix(mo.at).inverse(), toPicture = back && [back.a, back.b, back.c, back.d, back.e, back.f];
  const gone = s => { const q = apply(pose(s.tip).m, s.to), [x, y] = apply(mo.at, q), [x0, y0] = apply(mo.at, s.to); return { x, y, dx: x - x0, dy: y - y0, a: pose(s.tip).a }; }; // where the end of a label's line has gone
  for (const s of scene.strokes) {
    const p = part(s);
    if (!p) continue;
    g.save();
    const strength = g.globalAlpha * (s.m !== undefined ? pose(s.m).a : 1);
    if (s.m !== undefined) { g.transform(...mo.at); g.transform(...pose(s.m).m); g.transform(...toPicture); }
    g.globalAlpha = strength;
    if (s.flow) { g.transform(...s.box); g.globalAlpha = strength * p; g.setLineDash([s.long, s.gap - s.long]); g.lineDashOffset = mo.moves.run(s.m, clock, s.gap); g.strokeStyle = s.color; g.lineWidth = s.width; g.stroke(s.flow); g.restore(); continue; }
    if (s.wash) { g.transform(...s.box); g.globalAlpha = strength * (s.solid ? 1 : 0.2) * p; g.fillStyle = s.color; g.fill(s.wash); g.restore(); continue; }
    if (s.tip !== undefined && p === 1) { const e = gone(s), [x, y] = s.pts[0]; g.globalAlpha = strength * e.a; g.beginPath(); g.moveTo(x, y); g.lineTo(e.x, e.y); g.strokeStyle = s.color; g.lineWidth = s.width; g.stroke(); g.restore(); continue; }
    const end = Math.max(2, Math.ceil(s.pts.length * p));
    g.beginPath();
    for (let i = 0; i < end && i < s.pts.length; i++) { const [x, y, jump] = s.pts[i]; if (jump) g.moveTo(x, y); else g.lineTo(x, y); }
    g.strokeStyle = s.color; g.lineWidth = s.width;
    if (s.glow) { g.shadowColor = s.color; g.shadowBlur = 10; }
    g.stroke(); g.restore();
    if (p < 1) { tip = s.pts[Math.min(end, s.pts.length) - 1]; if (s.m !== undefined) tip = apply(mo.at, apply(pose(s.m).m, apply(toPicture, tip))); }
  }
  const kx = ink.width / scene.w, ky = ink.height / scene.h;
  for (const s of scene.inks) {
    const p = part(s), w = s.w * p, x = Math.max(0, s.x), y = Math.max(0, s.y), h = Math.min(s.h, scene.h - y);
    if (w < 0.5 || h <= 0) continue;
    const e = s.tip !== undefined && gone(s), was = g.globalAlpha, z = s.z ?? 1, X = z === 1 ? x : s.by[0] + (x - s.by[0]) * z, Y = z === 1 ? y : s.by[1] + (y - s.by[1]) * z + s.dy;
    if (e) g.globalAlpha = was * e.a;
    g.drawImage(ink, x * kx, y * ky, w * kx, h * ky, X + (e ? e.dx : 0), Y + (e ? e.dy : 0), w * z, h * z);
    g.globalAlpha = was;
    if (p < 1) tip = [X + w * z, Y + s.h * z * 0.75];
  }
  return tip;
}

// Lines that fit. Chinese, Japanese and Korean may break between any two signs, other writing between words.
const rows = (g, text, max) => (text.match(/[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]|\s+|[^\s\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]+/g) ?? []).reduce((r, w) => {
  if (r.at(-1) && w.trim() && !/^[，。、！？：；）」』]$/.test(w) && g.measureText(r.at(-1) + w).width > max) r.push(w); else r[r.length - 1] += w;
  return r;
}, ['']).map(x => x.trim()).filter(Boolean);
const breathe = () => new Promise(ok => { const c = new MessageChannel(); c.port1.onmessage = ok; c.port2.postMessage(0); }); // keeps going in a background tab

export async function saveVideo(items, { name, title, tall, speech, onProgress, signal }) {
  if (!globalThis.VideoEncoder || !globalThis.AudioEncoder) throw new Error('This browser cannot make videos. Try a current Chrome, Edge or Safari.');
  const { ArrayBufferTarget, Muxer } = await import('/vendor/mp4/mp4-muxer.mjs');
  const [W, H] = tall ? [1080, 1920] : [1920, 1080], wide = tall ? 620 : 980, foot = tall ? 420 : 226, head = tall ? 210 : 40;
  const canvas = new OffscreenCanvas(W, H), g = canvas.getContext('2d', { alpha: false });
  const look = getComputedStyle(document.documentElement), bg = look.getPropertyValue('--board').trim(), chalk = look.getPropertyValue('--chalk').trim(), gold = look.getPropertyValue('--yellow').trim();
  await document.fonts.ready;

  const stopped = new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason), { once: true })), or = p => Promise.race([p, stopped]); // Cancel works at once, whatever is being waited for
  stopped.catch(() => {});
  const scenes = [];
  let last = null, patience = 180, heard = false, lost = 0;
  // The free voice allows only so many sentences a minute. A video can wait for it, so it does.
  for (const i of items) speech(i.step).then(async c => { await c.whole; heard ||= !!c.buffer; }); // several voices are made side by side
  const voiced = async step => {
    for (let tries = 0; ; tries++) {
      const clip = await or(speech(step));
      await or(clip.whole);
      if (clip.buffer || !clip.text || patience <= 0) return clip;
      // The free limit and a broken line are worth waiting for. Other trouble is worth another try or two, unless there is no voice at all.
      const wait = clip.limited || clip.broken;
      if (!wait && (!clip.temporary || tries > 1 || (!heard && lost++))) return clip;
      const pause = clip.limited ? 10 : 5;
      for (let s = pause; s > 0; s--) { onProgress(`${clip.limited ? 'The free voice needs a short rest.' : 'The voice did not come through.'} Trying again in ${s} s`); await or(new Promise(ok => setTimeout(ok, 1000))); }
      patience -= pause;
    }
  };
  for (const [i, item] of items.entries()) {
    signal.throwIfAborted();
    onProgress(`Preparing the voice and pictures: ${i + 1} of ${items.length}`);
    const s = await or(makeScene(item, await voiced(item.step), last, wide, tall));
    last = s.block; scenes.push(s);
  }
  // A step without a picture keeps the one before it on screen.
  for (const [i, s] of scenes.entries()) if (!s.layers && i) { const p = scenes[i - 1]; Object.assign(s, { layers: p.layers, w: p.w, h: p.h, view: p.view, same: true, motion: p.motion && { ...p.motion }, strokes: p.strokes.map(x => ({ ...x, for: 0, glow: false })), inks: p.inks.map(x => ({ ...x, for: 0 })) }); }
  let total = 0.3;
  for (const [i, s] of scenes.entries()) {
    s.start = total; total += s.clip.duration + s.gap;
    const p = scenes[i - 1]; // the same picture goes on moving without a jump
    if (s.same && s.motion && p?.motion) Object.assign(s.motion, { since: p.motion.since, before: (p.motion.before ?? 0) + s.start - p.start });
  }
  total += 0.8;

  const mix = new OfflineAudioContext(1, Math.ceil(total * RATE), RATE);
  for (const s of scenes) if (s.clip.buffer) { const n = new AudioBufferSourceNode(mix, { buffer: s.clip.buffer }); n.connect(mix.destination); n.start(s.start); }
  const sound = await mix.startRendering();

  let failure = null;
  const error = e => { failure = e; };
  const aac = (await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 1, bitrate: 128_000 }).catch(() => ({}))).supported;
  const muxer = new Muxer({ target: new ArrayBufferTarget(), fastStart: 'in-memory', video: { codec: 'avc', width: W, height: H, frameRate: FPS }, audio: { codec: aac ? 'aac' : 'opus', sampleRate: RATE, numberOfChannels: 1 } });
  const video = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error }), audio = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error });
  try {
    video.configure({ codec: 'avc1.640028', width: W, height: H, framerate: FPS, bitrate: 5_000_000 });
    audio.configure({ codec: aac ? 'mp4a.40.2' : 'opus', sampleRate: RATE, numberOfChannels: 1, bitrate: 128_000 });
    const pcm = sound.getChannelData(0);
    for (let i = 0; i < pcm.length; i += RATE) {
      const data = pcm.slice(i, i + RATE), chunk = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: data.length, numberOfChannels: 1, timestamp: i / RATE * 1e6, data });
      audio.encode(chunk); chunk.close();
    }

    const area = H - foot - head, frames = Math.ceil(total * FPS);
    let now = 0, shown = -1, cam = null;
    const put = (s, t, alpha) => {
      if (!s.layers) return;
      const k = Math.min((W - (tall ? 40 : 160)) / s.view.w, (area - 40) / s.h, tall ? 2.4 : 2.6);
      g.save(); g.globalAlpha = alpha;
      g.beginPath(); g.rect(0, head, W, area); g.clip();
      // The camera leans gently towards whatever is being drawn.
      const x = W / 2, y = head + area / 2;
      g.translate(x, y); g.scale(k * cam.z, k * cam.z); g.translate(-s.view.x - cam.x, -s.h / 2 - cam.y);
      const tip = paintScene(g, s, t);
      if (tip) {
        g.save(); g.translate(tip[0], tip[1]); g.rotate(0.56); g.fillStyle = chalk; g.shadowColor = '#f4f1e666'; g.shadowBlur = 12;
        g.beginPath(); g.roundRect(-4, -28, 9, 28, 3); g.fill(); g.restore();
      }
      g.restore();
      // It never leans so far that a label leaves the frame.
      const z = tip ? Math.max(1, Math.min(1.07, (W - 30) / (k * s.view.w), area / (k * s.h))) : 1;
      const room = (want, slack) => Math.max(-slack, Math.min(slack, want)), sx = Math.max(0, ((W - 30) / (k * z) - s.view.w) / 2), sy = Math.max(0, (area / (k * z) - s.h) / 2);
      const goal = tip ? { x: room((tip[0] - s.view.x) * 0.16, sx), y: room((tip[1] - s.h / 2) * 0.16, sy), z } : { x: 0, y: 0, z: 1 };
      for (const c of ['x', 'y', 'z']) cam[c] += (goal[c] - cam[c]) * 0.035;
    };
    for (let f = 0; f < frames; f++) {
      signal.throwIfAborted();
      if (failure) throw failure;
      const t = f / FPS;
      while (scenes[now + 1] && t >= scenes[now + 1].start) now++;
      if (now !== shown) {
        const near = new Set([scenes[now - 1], scenes[now]].map(x => x?.layers));
        for (const x of scenes) if (x.layers?.base && !near.has(x.layers)) x.layers.base = x.layers.ink = null;
        for (const x of near) if (x && !x.base) await or(x.load());
        shown = now;
      }
      const s = scenes[now], local = t - s.start, prev = scenes[now - 1];
      if (!cam || (local < 1 / FPS && !s.same)) cam = { x: 0, y: 0, z: 1 };
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
      const fade = s.same || !prev ? 1 : Math.min(1, Math.max(0, local) / 0.35);
      if (fade < 1) put(prev, t - prev.start, 1 - fade);
      put(s, local, fade);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      if (tall) { g.fillStyle = gold; g.font = '700 52px Kalam, cursive'; const r = rows(g, title, W - 120).slice(0, 2); r.forEach((x, i) => g.fillText(x, W / 2, 130 + i * 62 - (r.length - 1) * 20)); }
      const n = local <= s.clip.duration + 0.8 ? s.lines.findLastIndex(l => l.at <= local + 0.05) : -1, text = s.lines[n]?.text;
      if (text) {
        g.font = `${tall ? 46 : 40}px "Atkinson Hyperlegible", sans-serif`;
        // A long sentence turns its pages while it is spoken.
        const every = rows(g, text, W - (tall ? 120 : 360)), most = tall ? 5 : 3, from = s.lines[n].at, share = (local - from) / Math.max(0.1, (s.lines[n + 1]?.at ?? s.clip.duration) - from);
        const page = Math.min(Math.ceil(every.length / most) - 1, Math.max(0, Math.floor(share * every.length / most))), r = every.slice(page * most, (page + 1) * most), lh = tall ? 60 : 52, w = Math.max(...r.map(x => g.measureText(x).width)) + 56, h = r.length * lh + 26, y = tall ? H - foot + 30 : H - 36 - h;
        g.fillStyle = '#0b151bcc'; g.beginPath(); g.roundRect((W - w) / 2, y, w, h, 16); g.fill();
        g.fillStyle = chalk; r.forEach((x, i) => g.fillText(x, W / 2, y + 13 + lh * (i + 0.5)));
      }
      const frame = new VideoFrame(canvas, { timestamp: t * 1e6, duration: 1e6 / FPS });
      video.encode(frame, { keyFrame: f % (FPS * 3) === 0 }); frame.close();
      if (f % 5 === 0) { onProgress(`Making the video: ${Math.round(f / frames * 100)}%`); do await breathe(); while (video.encodeQueueSize > 12 && !failure); }
    }
    await Promise.all([video.flush(), audio.flush()]);
    if (failure) throw failure;
    muxer.finalize();
  } finally { for (const e of [video, audio]) if (e.state !== 'closed') e.close(); }
  save(new Blob([muxer.target.buffer], { type: 'video/mp4' }), `${name}${tall ? '-tall' : ''}.mp4`);
  return { narrated: scenes.every(s => s.clip.buffer || !s.clip.text), seconds: total };
}
