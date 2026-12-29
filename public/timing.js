// Works out when each part of a drawing should appear, from marks such as {2} inside the spoken text.
const MARK = /\{(\d{1,2})\}/g;
export const unmark = say => say.replace(MARK, ' ').replace(/\s+([.,!?;:。，、！？；：।؟،؛])/g, '$1').replace(/\s+/g, ' ').replace(/(?<=[\u3040-\u30ff\u4e00-\u9fff]) (?=[\u3040-\u30ff\u4e00-\u9fff])/g, '').trim();

// Sentences end at . ! or ? before a space, not inside 3.14, not after a short form such as Dr. or J., and not before a small letter.
const SHORT = 'Dr|Mr|Mrs|Ms|Prof|St|vs|Fig|No|Nos|approx|e\\.g|i\\.e|a\\.m|p\\.m|ca|cf|Jr|M|MM|Mme|Mlle|Sr|Sra|Srta|Dra|EE|z\\. ?B|d\\. ?h|bzw|Nr|usw|डॉ|श्री|प्रो|पं|ص|Pág|pág|p|S|د|أ|\\p{Lu}';
const MONTH = 'Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember';
// "19. Jahrhundert" and "Der 2. Fall" are counted things, not ends.
const COUNTED = 'Jahrhundert|Jh|Fall|Schritt|Teil|Kapitel|Klasse|Stock|Weltkrieg|Gesetz|Platz|Mal';
const END = new RegExp(`(?<=[.!?…؟॥।]["'”’»)」』）]*)(?<!(?<![\\p{L}\\p{M}])(?:${SHORT})\\.)(?<!\\d\\.(?=\\s+(?:${MONTH}|${COUNTED})))\\s+(?!\\p{Ll})|(?<=[।॥])(?=\\p{L})|(?<=[。！？][”’」』）]*)(?![”’」』）。！？])\\s*`, 'u');
export const sentences = text => text.split(END).map(s => s.trim()).filter(Boolean);

// Quiet stretches in the audio, as [start, end] in seconds. They fall between sentences and clauses.
export function pauses(samples, rate, min = 0.16) {
  const hop = Math.round(rate / 100), out = [];
  let peak = 0, start = -1;
  for (let i = 0; i < samples.length; i += 7) peak = Math.max(peak, Math.abs(samples[i]));
  const level = peak * 0.035;
  for (let i = 0; i <= samples.length; i += hop) {
    let m = 0;
    for (let j = i; j < Math.min(i + hop, samples.length); j += 3) m = Math.max(m, Math.abs(samples[j]));
    const quiet = i < samples.length && m < level;
    if (quiet && start < 0) start = i;
    if (!quiet && start >= 0) { if ((i - start) / rate >= min) out.push([start / rate, i / rate]); start = -1; }
  }
  return out;
}

// Pins the end of each sentence to a real pause, and spreads the words evenly between those pins.
export function clock(say, duration, quiet = []) {
  const text = unmark(say), n = text.length || 1, pins = [[0, 0]];
  const inner = quiet.filter(([a, b]) => a > 0.1 && b < duration - 0.05);
  let end = 0;
  for (const s of sentences(text).slice(0, -1)) {
    end = text.indexOf(s, end) + s.length;
    const at = end, guess = at / n * duration;
    const best = inner.filter(q => q[0] > pins.at(-1)[1]).sort((p, q) => Math.abs(p[0] - guess) - Math.abs(q[0] - guess))[0];
    if (best && Math.abs(best[0] - guess) < Math.max(0.8, duration * 0.12)) pins.push([at, best[1]]);
  }
  pins.push([n, duration]);
  return char => {
    const i = Math.max(1, pins.findIndex(p => p[0] >= char)), [c0, t0] = pins[i - 1], [c1, t1] = pins[i];
    return t0 + (t1 - t0) * (c1 > c0 ? (char - c0) / (c1 - c0) : 0);
  };
}

// A moment to take things in, in seconds: short after each step, longer before a new idea.
export const BREATH = 0.8, NEW_IDEA = 1.8;

// The head of a table comes before what the tutor calls part 1, which is the first row.
export const headRow = (block, type) => (type === 'table' && block.querySelector('thead') ? 1 : 0);

// Start and length for every part. Parts without a mark share the time around the ones that have one.
// `lead` parts at the start have no number of their own, unless the marks count them too.
export function schedule(say, parts, duration, quiet, lead = 0) {
  const at = clock(say, duration, quiet), known = new Map();
  if (Math.max(0, ...[...say.matchAll(MARK)].map(m => Number(m[1]))) + lead > parts) lead = 0;
  for (const m of say.matchAll(MARK)) {
    const k = Number(m[1]) - 1 + lead;
    if (k >= 0 && k < parts && !known.has(k)) known.set(k, at(unmark(say.slice(0, m.index)).length));
  }
  const starts = Array.from({ length: parts }, (_, i) => known.get(i));
  if (parts) starts[0] = 0; // the chalk moves from the first word: an empty board feels broken
  for (let i = 1; i < parts; i++) {
    if (starts[i] !== undefined) { starts[i] = Math.max(starts[i], starts[i - 1]); continue; }
    let j = i; while (j < parts && starts[j] === undefined) j++;
    const end = Math.max(j < parts ? starts[j] : duration * 0.9, starts[i - 1]);
    starts[i] = starts[i - 1] + (end - starts[i - 1]) / (j - i + 1);
  }
  return starts.map((s, i) => ({ at: s, for: Math.min(5, Math.max(0.35, ((starts[i + 1] ?? duration) - s) * 0.85)) }));
}

// The sentence being spoken at each moment, for captions.
export function captions(say, duration, quiet) {
  const text = unmark(say), at = clock(say, duration, quiet);
  let from = 0;
  return sentences(text).map(s => { from = text.indexOf(s, from); const line = { text: s, at: at(from) }; from += s.length; return line; });
}
