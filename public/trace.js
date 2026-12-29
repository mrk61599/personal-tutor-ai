// Splits the d of an SVG path into its separate lines, each one starting with its own absolute M.
// Rings that lie close together must not be joined, and a dot written as "h.1" is a line of its own.
const SIZE = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
export function outlines(d) {
  const out = [];
  let x = 0, y = 0, sx = 0, sy = 0, now = '';
  const end = () => { if (/[^M\d\s.eE+-]/.test(now)) out.push(now); now = ''; }; // a move alone draws nothing
  for (const [, c, rest] of String(d).matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
    const C = c.toUpperCase(), near = c !== C, n = SIZE[C];
    if (C === 'Z') { now += 'Z'; x = sx; y = sy; continue; }
    // The two flags of an arc may be written without a space: a5 5 0 01 3 4
    const v = [], number = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/iy, flag = /[01]/y;
    for (let i = 0; i < rest.length;) {
      if (/[\s,]/.test(rest[i])) { i++; continue; }
      const how = C === 'A' && [3, 4].includes(v.length % 7) ? flag : number;
      how.lastIndex = i;
      const m = how.exec(rest);
      if (!m) break;
      v.push(Number(m[0])); i = how.lastIndex;
    }
    for (let k = 0; k + n <= v.length; k += n) {
      const a = v.slice(k, k + n);
      if (C === 'M' && !k) { end(); x = near ? x + a[0] : a[0]; y = near ? y + a[1] : a[1]; sx = x; sy = y; now = `M${x} ${y}`; continue; }
      if (!now || now.endsWith('Z')) { end(); now = `M${x} ${y}`; } // goes on after a Z
      now += `${C === 'M' ? (near ? 'l' : 'L') : c}${a.join(' ')}`;
      if (C === 'H') x = near ? x + a[0] : a[0];
      else if (C === 'V') y = near ? y + a[0] : a[0];
      else { x = near ? x + a[n - 2] : a[n - 2]; y = near ? y + a[n - 1] : a[n - 1]; }
    }
  }
  end();
  return out;
}
