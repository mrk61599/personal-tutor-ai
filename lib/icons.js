// Finds simple line drawings of everyday things: Tabler (MIT) first, then Lucide (ISC), then Material Design Icons (Apache 2.0).
import { createRequire } from 'node:module';

const load = createRequire(import.meta.url), nodes = load('@tabler/icons/tabler-nodes-outline.json');
// The other two sets are SVG text. Only shapes the app can draw are taken from it, never the markup itself.
const shapes = body => [...body.matchAll(/<(path|circle|line|rect)\b([^>]*)>/g)].map(([, tag, rest]) => [tag, Object.fromEntries([...rest.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]))]);
const more = ['lucide', 'mdi'].map(set => load(`@iconify-json/${set}/icons.json`).icons);
const SKIP = /(^|-)(off|bong|cannabis)(-|$)|^(brand|chart|body|logic|letter|number|square|circle|hexagon|octagon|pentagon|rosette|chevron|chevrons|arrow|arrows|align|border|layout|file|filter|device|devices|message|folder|zodiac|sort|axis|braille|badge|badges|box|code|column|columns|row|table|text|input|cursor)-/;
// Everyday words for icons that go by another name.
const ALIAS = {
  water: 'droplet', drop: 'droplet', liquid: 'droplet', blood: 'droplet', river: 'ripple', sea: 'ripple', ocean: 'ripple', waterfall: 'droplets', rain: 'cloud-rain', storm: 'cloud-storm', ice: 'snowflake', cold: 'snowflake', heat: 'flame', fire: 'flame', hot: 'flame', energy: 'bolt', electricity: 'bolt', charge: 'bolt', lightning: 'bolt', light: 'bulb', lamp: 'bulb', idea: 'bulb',
  person: 'user', student: 'user', teacher: 'school', worker: 'user', farmer: 'user', people: 'users', crowd: 'users', family: 'users', friend: 'user', money: 'coin', cash: 'cash', price: 'tag', bank: 'building-bank', house: 'home', factory: 'building-factory', castle: 'building-castle', church: 'building-church', hospital: 'building-hospital', bridge: 'building-bridge', shop: 'building-store', store: 'building-store', market: 'building-store', skyscraper: 'building-skyscraper', city: 'building-skyscraper', village: 'building-community', government: 'building-bank',
  king: 'crown', queen: 'crown', emperor: 'crown', ruler: 'ruler', law: 'gavel', court: 'gavel', war: 'swords', battle: 'swords', army: 'swords', bread: 'bread', food: 'soup', grain: 'wheat', corn: 'wheat', crop: 'wheat', plant: 'plant', forest: 'trees', tree: 'trees', earth: 'world', globe: 'world', planet: 'planet', country: 'map', road: 'road', car: 'car', lorry: 'truck', boat: 'sailboat', aeroplane: 'plane', airplane: 'plane', bicycle: 'bike', computer: 'device-desktop', phone: 'device-mobile', internet: 'world', data: 'database', time: 'clock', germ: 'virus', bacteria: 'bacteria', medicine: 'pill', doctor: 'stethoscope', gene: 'dna', weight: 'weight', scales: 'scale', chemical: 'flask', acid: 'flask', experiment: 'flask', atom: 'atom', letter: 'mail', music: 'music', dog: 'dog', ball: 'ball-football', cricket: 'cricket', wheel: 'wheel', gear: 'settings', machine: 'engine', engine: 'engine', pipe: 'pipeline', glass: 'glass-full', cup: 'cup', box: 'box', bag: 'shopping-bag', rock: 'mountain', hill: 'mountain', gold: 'coins', oil: 'droplet', gas: 'cloud', soldier: 'shield', peasant: 'user', body: 'man', human: 'man', rod: 'ruler-2', crank: 'wheel', empire: 'crown', kingdom: 'crown', company: 'building', temple: 'building-bank', oxygen: 'bubble', artery: 'route', vein: 'route', treasury: 'coins', tax: 'coins', revenue: 'coins', wealth: 'coins', cost: 'coins', trade: 'ship', furnace: 'flame', steam: 'cloud', boiler: 'flame', piston: 'engine', motion: 'wheel', movement: 'wheel', governor: 'user-star', leader: 'crown', rebellion: 'flag', revolution: 'flag', freedom: 'feather', vote: 'ballot', disease: 'virus', death: 'skull', birth: 'baby', growth: 'plant', sound: 'volume', signal: 'antenna', brain: 'brain', memory: 'brain', cell: 'cell', gun: 'pistol', hose: 'pipeline', spring: 'wave-sine', parliament: 'building-bank', slave: 'user', merchant: 'building-store', air: 'wind', smoke: 'cloud',
};
// Words that an icon of the same name would show wrongly: "spring" is a coil there, "mouse" one with a wire.
const FIRST = {
  'check mark': 'check', checkmark: 'check', tick: 'check', correct: 'check', mouse: 'rodent', 'computer mouse': 'mouse', hail: 'weather-hail', spring: 'flower', springtime: 'flower', 'coil spring': 'wave-sine', summer: 'sun', autumn: 'leaf', fall: 'leaf', winter: 'snowflake', sunlight: 'sun', sunshine: 'sun',
  pound: 'currency-pound', dollar: 'currency-dollar', euro: 'currency-euro', rupee: 'currency-rupee', penny: 'coin', cent: 'coin', rights: 'scale', justice: 'scale', judge: 'gavel', voter: 'ballot', voting: 'ballot', election: 'ballot', constitution: 'file-certificate',
  'percent sign': 'percentage', percent: 'percentage', 'magnifying glass': 'search', 'money bag': 'coins', 'bull market': 'trending-up', 'bear market': 'trending-down', envelope: 'mail', debt: 'credit-card', manager: 'briefcase', customer: 'user', supplier: 'truck-delivery', president: 'user-star', jury: 'users', poison: 'skull', police: 'police-badge', veto: 'ban', brick: 'wall', bricks: 'wall', pylon: 'transmission-tower', arrow: 'arrow-right',
  'steel bolt': 'screw-machine-flat-top', 'nut and bolt': 'screw-machine-flat-top', 'power plant': 'factory', 'power station': 'factory', 'traffic light': 'traffic-light', corn: 'corn', maize: 'corn', 'teddy bear': 'teddy-bear', 'hot dog': 'food-hot-dog', half: 'circle-half', pear: 'fruit-pear', watermelon: 'fruit-watermelon', lamb: 'sheep', calf: 'cow', gas: 'cloud', burner: 'flame', 'bunsen burner': 'flame',
  thread: 'spool', yarn: 'spool', solid: 'cube', yeast: 'bacteria', hen: 'bird', chicken: 'bird', rooster: 'bird', ant: 'bug', lion: 'paw', tiger: 'paw', bear: 'paw', monkey: 'paw',
};
// No icon shows these, and one with a like name would show something else: then the name alone is written.
const NONE = new Set(['black hole', 'cold front', 'warm front', 'full moon', 'new moon', 'column', 'load', 'core', 'compression', 'tension', 'press', 'steel bar', 'bar', 'beam', 'cannon', 'harp', 'flute', 'camel', 'silk', 'kidney', 'liver', 'skin', 'nerve', 'metal', 'rust', 'frog', 'goat', 'giraffe', 'whale', 'octopus', 'orange', 'strawberry', 'chick']);
const names = Object.keys(nodes).filter(k => !SKIP.test(k)), tokens = new Map(names.map(k => [k, k.split('-')]));
const BANNED = /(^|-)(bong|cannabis)(-|$)|^brand-|^(slack|github|gitlab|google|facebook|twitter|instagram|youtube|linkedin|figma|dribbble|chrome|firefox|android|windows|microsoft|spotify|trello|codepen|framer|twitch|pocket|steam|discord|reddit|whatsapp|telegram|snapchat|pinterest|skype|dropbox|netflix|paypal|bitcoin|docker|kubernetes|react|angular|vuejs|nodejs|git|npm|ubuntu|linux|xbox|nintendo|playstation)(-|$)/;
const ODD = { leaves: 'leaf', loaves: 'loaf', knives: 'knife', wolves: 'wolf', shelves: 'shelf', halves: 'half', mice: 'mouse', men: 'man', women: 'woman', children: 'child', feet: 'foot', teeth: 'tooth', geese: 'goose' };
const stem = w => ODD[w] ?? w.replace(/(ies)$/, 'y').replace(/(ch|sh|ss|x|bus)es$/, '$1').replace(/([^s])s$/, '$1');

export function findIcon(wanted, loose = true) {
  const words = String(wanted).toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z ]/g, ' ').split(' ').filter(Boolean), last = stem(words.at(-1) ?? '');
  if (!last || NONE.has(words.map(stem).join(' '))) return null;
  const joined = words.map(stem).join('-'), first = FIRST[words.join(' ')] ?? FIRST[words.at(-1)] ?? (words.length === 1 ? FIRST[last] : undefined);
  if (first) { if (Object.hasOwn(nodes, first)) return first; for (const icons of more) if (Object.hasOwn(icons, first)) { nodes[first] = shapes(icons[first].body); return first; } }
  // The whole name first, in every set: a piggy bank is not a bank.
  if (words.length > 1) for (const icons of [nodes, ...more]) { const k = [words.join('-'), joined].find(x => Object.hasOwn(icons, x) && !BANNED.test(x)); if (k) { nodes[k] ??= shapes(icons[k].body); return k; } }
  if (words.length === 1 && words[0] !== last && Object.hasOwn(nodes, words[0])) return words[0]; // users, trees
  for (const k of [joined, ALIAS[joined.replaceAll('-', ' ')], words.join('-'), ALIAS[last], last, `${last}s`]) if (k && Object.hasOwn(nodes, k) && !BANNED.test(k)) return k;
  for (const icons of more) for (const k of [joined, words.join('-'), last, ALIAS[last]]) if (k && Object.hasOwn(icons, k) && !BANNED.test(k)) {
    nodes[`${k}`] ??= shapes(icons[k].body);
    return k;
  }
  if (!loose) return null;
  // Otherwise the plainest icon with the word in its own name. Tags are too loose: "cow" would give a milk carton.
  return names.filter(k => tokens.get(k).some(t => stem(t) === last)).sort((a, b) => a.length - b.length)[0] ?? null;
}

// "label|icon": the tutor's own choice, then what the label names, and only then a looser match. "Third Estate" is not a block of flats.
// A few icons are picked for almost anything ("Food|flame"): there a label that names a thing itself is better.
const VAGUE = new Set(['flame', 'bug', 'circle', 'square', 'point', 'star', 'box', 'cube', 'x']);
// Models put a figure of a person beside almost anything ("Blood flowing|user"). Where the label names a thing, that thing is shown.
const FIGURE = /^(user|users|man|woman|person)(-|$)/;
export function chooseIcon(both) {
  const [label, icon] = both.split('|'), named = findIcon(label, false);
  let own = icon === undefined ? null : findIcon(icon, false);
  if (own && FIGURE.test(own)) {
    const things = label.split(/\s+/).map(x => findIcon(x, false)).filter(Boolean);
    if (things.length && !things.some(k => FIGURE.test(k))) own = things[0];
  }
  if (own && !(VAGUE.has(own) && named && label.trim().split(/\s+/).length === 1)) return own;
  return named ?? own ?? [icon, label].filter(Boolean).map(x => findIcon(x)).find(Boolean) ?? null;
}

const n = v => Number(v) || 0;
const toPath = ([tag, a]) => (tag === 'path' ? a.d
  : tag === 'circle' ? `M${n(a.cx) - n(a.r)} ${n(a.cy)}a${n(a.r)} ${n(a.r)} 0 1 0 ${2 * n(a.r)} 0a${n(a.r)} ${n(a.r)} 0 1 0 ${-2 * n(a.r)} 0`
  : tag === 'line' ? `M${n(a.x1)} ${n(a.y1)}L${n(a.x2)} ${n(a.y2)}`
  : tag === 'rect' ? `M${n(a.x)} ${n(a.y)}h${n(a.width)}v${n(a.height)}h${-n(a.width)}z` : null);
export const iconPaths = name => (name && Object.hasOwn(nodes, name) ? nodes[name].map(toPath).filter(Boolean) : []);
