// A small chalk version of a checked drawing, as one SVG picture for the start screen.
import { flatten } from './illustrator.js';

// The same chalk colours as in public/style.css: a picture on its own cannot read them from the page.
const BOARD = '#1d2f3a', CHALK = { chalk: '#f4f1e6', yellow: '#ffd479', blue: '#8fd0ee', pink: '#ff9d7a', green: '#a8dba0', orange: '#f4ad62', red: '#ee7a68', brown: '#c0936a', purple: '#c3aeea', grey: '#a3b1b8', dark: '#0f1c24' };
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (name, part) => `#${rgb(CHALK[name] ?? CHALK.chalk).map((v, i) => Math.round(v * part + rgb(BOARD)[i] * (1 - part)).toString(16).padStart(2, '0')).join('')}`;

export function mini(art) {
  const box = [Infinity, Infinity, -Infinity, -Infinity], paths = [];
  for (const s of art.layers.flatMap(l => l.strokes)) {
    const b = flatten(s.d).box;
    for (let i = 0; i < 4; i++) box[i] = (i < 2 ? Math.min : Math.max)(box[i], b[i]);
    const fill = s.solid ? mix(s.solid, s.solid === 'dark' ? 1 : 0.74) : s.wash ? mix(s.wash, 1) : 'none';
    // The lines are thicker than on the big board, or they would vanish at this size.
    paths.push(`<path d="${s.d}" fill="${fill}"${s.wash && !s.solid ? ' fill-opacity=".2"' : ''}${s.color ? ` stroke="${mix(s.color, 1)}" stroke-width="${Math.max(3, (s.w ?? 2) * 1.4).toFixed(1)}"` : ''}/>`);
  }
  if (!paths.length) return null;
  const x = Math.max(0, box[0]) - 6, y = Math.max(0, box[1]) - 6, w = Math.min(600, box[2]) - x + 6, h = Math.min(400, box[3]) - y + 6;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${[x, y, w, h].map(v => +v.toFixed(1)).join(' ')}" width="${Math.round(w)}" height="${Math.round(h)}" stroke-linecap="round" stroke-linejoin="round">${paths.join('')}</svg>`;
}
