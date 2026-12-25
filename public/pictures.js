// Real pictures and diagrams from Wikipedia and Wikimedia Commons, fetched by the viewer's own browser.
// Only freely licensed ones are used, and the author and licence always go with the picture.
const plain = s => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, ' ');
const SMALL = new Set(['the', 'and', 'for', 'with', 'from', 'diagram', 'labeled', 'labelled', 'picture', 'photo', 'image', 'structure', 'cross', 'section', 'svg', 'png', 'jpg', 'map']);
const words = s => plain(s).split(/\s+/).filter(w => w.length > 2 && !SMALL.has(w));
// How many of the wanted words the title really has. A picture of something else teaches the wrong thing.
export function match(wanted, title) {
  const need = words(wanted), have = words(title);
  if (!need.length) return 0;
  return need.filter(w => have.some(h => h === w || (w.length > 4 && h.length > 4 && h.slice(0, Math.min(w.length, h.length) - 1) === w.slice(0, Math.min(w.length, h.length) - 1)))).length / need.length;
}
const text = html => new DOMParser().parseFromString(html ?? '', 'text/html').body.textContent.replace(/\s+/g, ' ').trim();

async function ask(host, params, signal) {
  const url = new URL(`https://${host}/w/api.php`);
  url.search = new URLSearchParams({ action: 'query', format: 'json', formatversion: 2, origin: '*', ...params });
  const res = await fetch(url, { signal, referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new Error(`Wikipedia answered ${res.status}`);
  return ((await res.json()).query?.pages ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
}
const INFO = { prop: 'imageinfo', iiprop: 'url|extmetadata|size|mime', iiurlwidth: 960 };

async function fromArticle(search, signal) {
  const pages = await ask('en.wikipedia.org', { generator: 'search', gsrsearch: search, gsrlimit: 5, prop: 'pageimages', piprop: 'name', pilicense: 'free' }, signal);
  const best = pages.filter(p => p.pageimage).map(p => ({ p, m: match(search, p.title) })).filter(x => x.m >= 0.5).sort((a, b) => b.m - a.m)[0]?.p;
  if (!best) return null;
  const [file] = await ask('en.wikipedia.org', { titles: `File:${best.pageimage}`, ...INFO }, signal);
  return file?.imageinfo?.[0] ?? null;
}
async function fromCommons(search, signal) {
  const pages = await ask('commons.wikimedia.org', { generator: 'search', gsrnamespace: 6, gsrsearch: `${search} filetype:drawing|bitmap`, gsrlimit: 10, ...INFO }, signal);
  const good = pages.filter(p => /^image\/(svg|png|jpe?g)/.test(p.imageinfo?.[0]?.mime ?? '') && p.imageinfo[0].width >= 400)
    .map(p => ({ i: p.imageinfo[0], m: match(search, p.title) - (/\b1[5-8]\d\d\b|\b19[0-4]\d\b|\d{9,}|image from page/i.test(p.title) ? 0.4 : 0) /* scans of old books are hard to read */ + (/diagram|label|scheme|svg/i.test(p.title) ? 0.2 : 0) - (/\b(de|fr|es|ru|pl|it|pt|ar|zh|ja|cs|nl|sv|uk|tr|fa|he|ko|hu|fi|no|da|es|ca|ro|bg|hr|sr|sl|sk|el|id|vi|th|hi|ta|blank|unlabel+ed|japanese|chinese|korean|arabic|persian|hebrew|russian|ukrainian|polish|czech|german|deutsch|french|francais|spanish|espanol|italian|italiano|portuguese|portugues|dutch|nederlands|swedish|norwegian|danish|finnish|hungarian|turkish|greek|hindi|tamil|indonesian|vietnamese|thai|catalan|romanian|bulgarian|serbian|croatian)\b/i.test(plain(p.title)) ? 0.4 : 0) })).filter(x => x.m >= 0.7).sort((a, b) => b.m - a.m);
  return good[0]?.i ?? null;
}

// Made smaller, on white so that see-through diagrams stay readable, and kept inside the lesson for replays and videos.
async function shrink(blob) {
  const bmp = await createImageBitmap(blob), k = Math.min(1, 900 / bmp.width, 640 / bmp.height), c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  return { img: c.toDataURL('image/jpeg', 0.82), w: c.width, h: c.height };
}

let line = Promise.resolve(); // one search at a time, to be a good guest
export function findPicture(board) {
  const job = line.then(async () => {
    const signal = AbortSignal.timeout(9000);
    const order = board.kind === 'diagram' ? [fromCommons, fromArticle] : [fromArticle, fromCommons];
    for (const from of order) {
      const info = await from(board.search, signal);
      if (!info?.thumburl) continue;
      const res = await fetch(info.thumburl, { signal, referrerPolicy: 'no-referrer' });
      if (!res.ok) continue;
      const meta = info.extmetadata ?? {}, author = text(meta.Artist?.value).replace(/^(.{4,}?)\1$/, '$1').slice(0, 60) || 'unknown author', licence = text(meta.LicenseShortName?.value) || 'free licence';
      return { ...await shrink(await res.blob()), credit: `${author}, ${licence}, Wikimedia Commons`, page: info.descriptionurl };
    }
    return null;
  });
  line = job.catch(() => {});
  return job;
}
