// Teaching pictures from Wikimedia Commons, Wikipedia and Bioicons, fetched by the viewer's own browser.
// Drawings come first, pictures of people are left out, and a model looks at the choices before one is shown.
// Only freely licensed ones are used, and the author and licence always go with the picture.
const plain = s => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, ' ');
const SMALL = new Set(['the', 'and', 'for', 'with', 'from', 'diagram', 'labeled', 'labelled', 'picture', 'photo', 'image', 'structure', 'cross', 'section', 'svg', 'png', 'jpg', 'map']);
const words = s => plain(s).split(/\s+/).filter(w => w.length > 2 && !SMALL.has(w));
// How many of the wanted words the title really has. A picture of something else teaches the wrong thing.
export function match(wanted, title) {
  const need = words(wanted), have = words(title.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')); // HoneyBeeAnatomy.svg
  if (!need.length) return 0;
  return need.filter(w => have.some(h => h === w || (w.length > 4 && h.length > 4 && h.slice(0, Math.min(w.length, h.length) - 1) === w.slice(0, Math.min(w.length, h.length) - 1)))).length / need.length;
}
const text = html => new DOMParser().parseFromString(html ?? '', 'text/html').body.textContent.replace(/\s+/g, ' ').trim();

const FOREIGN = /\b(de|fr|es|ru|pl|it|pt|ar|zh|ja|cs|nl|sv|uk|tr|fa|he|ko|hu|fi|no|da|es|ca|ro|bg|hr|sr|sl|sk|el|id|vi|th|hi|ta|blank|unlabel+ed|japanese|chinese|korean|arabic|persian|hebrew|russian|ukrainian|polish|czech|german|deutsch|french|francais|spanish|espanol|italian|italiano|portuguese|portugues|dutch|nederlands|swedish|norwegian|danish|finnish|hungarian|turkish|greek|hindi|tamil|indonesian|vietnamese|thai|catalan|romanian|bulgarian|serbian|croatian)\b/i;
const OLD = /\b1[5-8]\d\d\b|\b19[0-4]\d\b|\d{9,}|image from page/i; // scans of old books are hard to read
const PEOPLE = /\b(people|persons?|m[ae]n|wom[ae]n|boys?|girls?|child(ren)?|bab(y|ies)|portraits?|selfies?|crowds?|soldiers?|rifle?men|workers?|farmers?|students?|teachers?|doctors?|nurses?|patients?|tourists?|scientists?|kings?|queens?|emperors?|presidents?|ministers?|politicians?|players?|athletes?|faces?|nudes?|nudity|births|deaths|self-portraits?|statues?|costumes?|battles?|storming|massacres?|executions?)\b/i;
export const showsPeople = (title, categories = '') => PEOPLE.test(title.replace(/_/g, ' ')) || categories.split('|').some(c => PEOPLE.test(c) && !/uploaded|user|author|made by|images by|collection/i.test(c));

const wait = ms => new Promise(ok => setTimeout(ok, ms));
async function ask(host, params, signal, again = true) {
  const url = new URL(`https://${host}/w/api.php`);
  url.search = new URLSearchParams({ action: 'query', format: 'json', formatversion: 2, origin: '*', ...params });
  const res = await fetch(url, { signal, referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new Error(`Wikipedia answered ${res.status}`);
  const data = await res.json();
  if (data.error && again) { await wait(1200); return ask(host, params, signal, false); } // its search is sometimes too busy
  return (data.query?.pages ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
}
const INFO = { prop: 'imageinfo', iiprop: 'url|extmetadata|size|mime', iiurlwidth: 960 };
const fromFile = (page, drawn, score) => {
  const i = page?.imageinfo?.[0], meta = i?.extmetadata ?? {};
  if (!i?.thumburl || !/^image\/(svg|png|jpe?g)/.test(i.mime) || (!drawn && i.width < 400) || showsPeople(page.title, meta.Categories?.value)) return null;
  const author = text(meta.Artist?.value).replace(/^(.{4,}?)\1$/, '$1').slice(0, 60) || 'unknown author';
  return { drawn, score: score - (OLD.test(page.title) ? 0.4 : 0) - (FOREIGN.test(plain(page.title)) ? 0.4 : 0) + (/diagram|label|scheme|structure/i.test(page.title) ? 0.2 : 0) - (/icon|logo|flag|stub|symbol|animat/i.test(page.title) ? 0.3 : 0),
    url: i.thumburl, credit: `${author}, ${text(meta.LicenseShortName?.value) || 'free licence'}, Wikimedia Commons`, page: i.descriptionurl };
};

async function fromCommons(search, type, signal) {
  const pages = await ask('commons.wikimedia.org', { generator: 'search', gsrnamespace: 6, gsrsearch: `${search} filetype:${type} -haswbstatement:P180=Q5`, gsrlimit: 12, ...INFO }, signal);
  return pages.map(p => fromFile(p, type === 'drawing', match(search, p.title)));
}
async function fromArticle(search, signal) {
  const pages = await ask('en.wikipedia.org', { generator: 'search', gsrsearch: search, gsrlimit: 5, prop: 'pageimages', piprop: 'name', pilicense: 'free' }, signal);
  const best = pages.filter(p => p.pageimage).map(p => ({ p, m: match(search, p.title) })).sort((a, b) => b.m - a.m)[0];
  if (!best || best.m < 0.5) return [];
  const [file] = await ask('en.wikipedia.org', { titles: `File:${best.p.pageimage}`, ...INFO }, signal);
  return [fromFile(file, /\.svg$/i.test(best.p.pageimage), best.m)];
}
let bio; // the list of about 2,800 science drawings, loaded once
async function fromBioicons(search, signal) {
  bio ??= fetch('https://bioicons.com/icons/icons.json', { referrerPolicy: 'no-referrer' }).then(r => r.json()).catch(() => { bio = undefined; return []; });
  const list = await Promise.race([bio, new Promise((_, no) => signal.addEventListener('abort', no, { once: true }))]);
  return list.filter(x => !/people|machine|graphs|safety|hardware/i.test(x.category)).map(x => ({ x, m: match(search, x.name.replace(/[_-]/g, ' ')) }))
    .filter(({ x, m }) => m === 1 && !showsPeople(x.name.replace(/[_-]/g, ' '))).sort((a, b) => a.x.name.length - b.x.name.length).slice(0, 2)
    .map(({ x, m }) => ({ drawn: true, score: m, url: `https://bioicons.com/icons/${[x.license, x.category, x.author, `${x.name}.svg`].map(encodeURIComponent).join('/')}`, credit: `${x.author.replace(/_/g, ' ')}, ${x.license.toUpperCase().replace(/^CC-(BY(-SA)?)-/, 'CC $1 ')}, Bioicons`, page: 'https://bioicons.com/' }));
}

async function load(url, signal) {
  const res = await fetch(url, { signal, referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new Error('No picture');
  const src = URL.createObjectURL(await res.blob()), img = new Image(); // an SVG in an <img> cannot run scripts
  try { img.src = src; await img.decode(); return img; } finally { setTimeout(() => URL.revokeObjectURL(src), 20_000); }
}
// On white, so that see-through diagrams stay readable.
function paint(g, img, x, y, w, h) {
  const iw = img.naturalWidth || 600, ih = img.naturalHeight || 450, k = Math.min(w / iw, h / ih);
  g.drawImage(img, x + (w - iw * k) / 2, y + (h - ih * k) / 2, iw * k, ih * k);
}
const sheet = (w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); return [c, g]; };
// Kept inside the lesson, for replays and videos.
function keepIn(img, drawn) {
  const iw = img.naturalWidth || 600, ih = img.naturalHeight || 450, k = Math.min(drawn ? 4 : 1, 900 / iw, 640 / ih), [c, g] = sheet(iw * k, ih * k);
  paint(g, img, 0, 0, c.width, c.height);
  return { img: c.toDataURL('image/jpeg', 0.85), w: c.width, h: c.height };
}

// All choices on one numbered sheet, so a model can compare them with a single small request.
async function look(found, board, say) {
  const [c, g] = sheet(1080, found.length > 3 ? 760 : 380);
  found.forEach(({ pic }, i) => {
    const x = (i % 3) * 360, y = Math.floor(i / 3) * 380;
    paint(g, pic, x + 8, y + 40, 344, 332);
    g.fillStyle = '#c00'; g.font = 'bold 30px sans-serif'; g.fillText(String(i + 1), x + 10, y + 30); g.strokeStyle = '#999'; g.strokeRect(x, y, 360, 380);
  });
  const res = await fetch('/api/pick', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(9000),
    body: JSON.stringify({ sheet: c.toDataURL('image/jpeg', 0.8).split(',')[1], count: found.length, search: board.search, caption: board.caption, say }) });
  if (!res.ok) throw new Error('Nobody could look');
  return (await res.json()).pick; // 1, 2, 3… or 0 for none of them
}

const small = url => url.replace(/\/960px-/, '/500px-');
let line = Promise.resolve(); // one picture at a time, to be a good guest
export function findPicture(board, say = '') {
  const job = line.then(async () => {
    const signal = AbortSignal.timeout(9000), search = board.search.replace(/\b(labell?ed|diagram|photo(graph)?|picture|image|illustration|drawing)s?\b/gi, ' ').replace(/\s+/g, ' ').trim() || board.search;
    const lists = await Promise.all([fromCommons(search, 'drawing', signal), fromBioicons(search, signal), fromArticle(search, signal)].map(p => p.catch(() => [])));
    let all = lists.flat().filter(x => x && x.score >= 0.5);
    if (all.length < 3) all.push(...(await fromCommons(search, 'bitmap', signal).catch(() => [])).filter(x => x && x.score >= 0.5));
    all = all.filter((x, i) => all.findIndex(y => y.url === x.url) === i).sort((a, b) => b.score + (b.drawn ? 0.3 : 0) - a.score - (a.drawn ? 0.3 : 0));
    // Keep room for a photo: some things, like a waterfall, are clearer that way.
    const photos = all.filter(x => !x.drawn).slice(0, 2), choices = [...all.filter(x => x.drawn).slice(0, 6 - photos.length), ...photos];
    const found = (await Promise.all(choices.map(x => load(small(x.url), signal).then(pic => ({ ...x, pic }), () => null)))).filter(Boolean);
    if (!found.length) return null;
    // If no model can look, only a drawing whose name fits exactly is safe to show.
    const pick = await look(found, board, say).catch(() => null), best = pick === null ? found.find(x => x.drawn && x.score >= 1) : found[pick - 1];
    if (!best) return null;
    const pic = best.url === small(best.url) ? best.pic : await load(best.url, AbortSignal.timeout(6000)).catch(() => best.pic);
    return { ...keepIn(pic, best.drawn), credit: best.credit, page: best.page };
  });
  line = job.catch(() => {});
  return job;
}
