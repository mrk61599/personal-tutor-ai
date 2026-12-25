// A small calculator for formulas such as "2x^2 - sin(x)". Never uses eval.
const FN = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  ln: Math.log, log: Math.log10, sqrt: Math.sqrt, cbrt: Math.cbrt, exp: Math.exp, abs: Math.abs, floor: Math.floor, ceil: Math.ceil,
};
const CONST = { pi: Math.PI, e: Math.E };
const NAMES = [...Object.keys(FN), ...Object.keys(CONST), 'x'].sort((a, b) => b.length - a.length);

function tokenize(src) {
  const s = src.toLowerCase().replace(/^\s*(y|f\(x\))\s*=/, '').replace(/\*\*/g, '^').replace(/[×·]/g, '*').replace(/÷/g, '/')
    .replace(/[−–]/g, '-').replace(/²/g, '^2').replace(/³/g, '^3').replace(/π/g, 'pi').replace(/√/g, 'sqrt');
  const out = [];
  for (let i = 0; i < s.length;) {
    if (/\s/.test(s[i])) { i++; continue; }
    const n = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/.exec(s.slice(i));
    if (n) { out.push({ n: Number(n[0]) }); i += n[0].length; continue; }
    if ('+-*/^()|'.includes(s[i])) { out.push({ op: s[i++] }); continue; }
    const name = NAMES.find(k => s.startsWith(k, i));
    if (!name) throw new Error(`Unexpected "${s[i]}" in formula`);
    out.push({ name }); i += name.length;
  }
  return out;
}

export function compile(src) {
  const t = tokenize(src);
  let i = 0;
  const op = o => t[i]?.op === o && ++i;
  const starts = () => t[i] && (t[i].op === undefined || t[i].op === '(');
  function sum() {
    let a = product();
    for (;;) {
      if (op('+')) { const l = a, r = product(); a = x => l(x) + r(x); }
      else if (op('-')) { const l = a, r = product(); a = x => l(x) - r(x); }
      else return a;
    }
  }
  function product() {
    let a = unary();
    for (;;) {
      if (op('*')) { const l = a, r = unary(); a = x => l(x) * r(x); }
      else if (op('/')) { const l = a, r = unary(); a = x => l(x) / r(x); }
      else if (starts()) { const l = a, r = power(); a = x => l(x) * r(x); } // 2x, 3(x+1)
      else return a;
    }
  }
  function unary() {
    if (op('-')) { const a = unary(); return x => -a(x); }
    if (op('+')) return unary();
    return power();
  }
  function power() {
    const a = atom();
    if (!op('^')) return a;
    const b = unary();
    return x => a(x) ** b(x);
  }
  function atom() {
    const k = t[i++];
    if (!k) throw new Error('The formula ends too early');
    if (k.n !== undefined) return () => k.n;
    if (k.name === 'x') return x => x;
    if (k.name in CONST) return () => CONST[k.name];
    if (k.name) { const f = FN[k.name]; const a = t[i]?.op === '(' ? atom() : power(); return x => f(a(x)); }
    if (k.op === '(' || k.op === '|') {
      const a = sum();
      if (!op(k.op === '(' ? ')' : '|')) throw new Error('A bracket is not closed');
      return k.op === '|' ? x => Math.abs(a(x)) : a;
    }
    throw new Error(`Unexpected "${k.op}"`);
  }
  const f = sum();
  if (i < t.length) throw new Error('The formula has extra parts');
  return f;
}

export function evaluate(src) {
  if (tokenize(src).some(k => k.name === 'x')) throw new Error('There is no number for x');
  return compile(src)(0);
}

export const pretty = n => (Number.isFinite(n) ? String(Number(n.toPrecision(6))) : 'undefined');
