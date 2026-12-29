// The lesson format as a JSON schema. Ollama uses it to stop small models from drifting off format.
const s = { type: 'string' }, n = { type: 'number' };
const list = (items, extra) => ({ type: 'array', items, ...extra });
const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required });
const board = (type, properties, required = Object.keys(properties)) => obj({ type: { const: type }, ...properties }, ['type', ...required]);

const part = obj({ kind: { enum: ['resistor', 'lamp', 'switch', 'capacitor', 'ammeter', 'voltmeter', 'motor', 'diode', 'inductor'] }, label: s }, ['kind']);
const step = obj({
  say: s,
  board: { anyOf: [
    board('photo', { search: s, kind: { enum: ['photo', 'diagram', 'person'] }, caption: s }, ['search', 'kind']),
    board('icons', { items: list(obj({ icon: s, n, label: s }, ['icon']), { minItems: 1, maxItems: 5 }), arrows: { type: 'boolean' }, note: s }, ['items']),
    board('fraction', { items: list(obj({ n, d: n, label: s }, ['n', 'd']), { minItems: 1, maxItems: 4 }), note: s }, ['items']),
    board('numberline', { from: n, to: n, jumps: list(obj({ from: n, to: n, label: s }, ['from', 'to']), { maxItems: 6 }), points: list(obj({ x: n, label: s }, ['x']), { maxItems: 6 }), note: s }, ['from', 'to']),
    board('count', { a: n, op: { enum: ['+', '-', '*', '/'] }, b: n, what: s, note: s }, ['a', 'op', 'b']),
    board('balance', { left: list(s, { minItems: 1, maxItems: 8 }), right: list(s, { minItems: 1, maxItems: 8 }), note: s }, ['left', 'right']),
    board('title', { text: s }), board('text', { text: s }), board('key', { text: s }),
    board('math', { lines: list(s, { minItems: 1, maxItems: 6 }) }),
    board('list', { items: list(s, { minItems: 1, maxItems: 6 }) }),
    board('table', { headers: list(s, { maxItems: 5 }), rows: list(list(s, { maxItems: 5 }), { minItems: 1, maxItems: 8 }) }),
    board('graph', { functions: list(obj({ expr: s, label: s }), { maxItems: 3 }), xmin: n, xmax: n, xlabel: s, ylabel: s, points: list(obj({ x: n, y: n, label: s }), { maxItems: 5 }) }),
    board('circuit', { source: s, parts: list({ anyOf: [part, list(part, { minItems: 2, maxItems: 4 })] }, { minItems: 1, maxItems: 6 }) }),
    board('beam', { length: n, unit: s, supports: list(obj({ x: n, kind: { enum: ['pin', 'roller', 'fixed'] } }), { minItems: 1, maxItems: 2 }), loads: list(obj({ size: n, x: n, from: n, to: n }, ['size']), { minItems: 1, maxItems: 5 }) }),
    board('clock', { hour: n, minute: n }),
    board('code', { lang: s, text: s }),
    board('diagram', { layout: { enum: ['flow', 'cycle', 'tree'] }, nodes: list(obj({ id: s, label: s }), { minItems: 2, maxItems: 8 }), edges: list(obj({ from: s, to: s, label: s }, ['from', 'to']), { minItems: 1, maxItems: 10 }) }),
    board('sketch', { shapes: list(obj({ kind: { enum: ['line', 'arrow', 'circle', 'rect', 'label'] }, x: n, y: n, x2: n, y2: n, w: n, h: n, r: n, text: s }, ['kind', 'x', 'y']), { minItems: 1, maxItems: 12 }) }),
    board('drawing', { ready: s, parts: list({ anyOf: [s, obj({ name: s, label: s })] }, { maxItems: 9 }) }, ['ready']),
    board('drawing', { subject: s, parts: list(s, { minItems: 2, maxItems: 7 }) }),
    board('atom', { protons: n, neutrons: n, charge: n, name: s }, ['protons']),
    board('wave', { amplitude: n, wavelength: n, unit: s }),
    board('projectile', { speed: n, angle: n, height: n }),
    board('incline', { angle: n, mass: n, friction: { type: 'boolean' } }),
    board('triangle', { a: n, b: n, c: n, labels: list(s, { maxItems: 3 }) }, ['a', 'b', 'c']),
    board('calc', { label: s, expr: s, unit: s }, ['expr']),
    board('chart', { bars: list(obj({ label: s, value: n }), { minItems: 2, maxItems: 8 }), unit: s }),
    board('molecule', { smiles: s, name: s }),
    board('punnett', { parent1: s, parent2: s, dominant: s, recessive: s }),
    board('timeline', { events: list(obj({ when: s, text: s }), { minItems: 2, maxItems: 8 }) }),
    board('map', { groups: list(obj({ label: s, countries: list(s, { minItems: 1 }) }), { minItems: 1, maxItems: 4 }) }),
  ] },
  point: { type: 'integer' }, answer: s, ask: { type: 'boolean' }, done: { type: 'boolean' },
}, ['say']);
const plan = obj({ plan: list(obj({ point: s, idea: s, picture: s }), { minItems: 1, maxItems: 8 }) });

export const turnSchema = obj({ steps: list(step, { minItems: 2, maxItems: 7 }) });
// The first part of a lesson also has the plan, after its opening sentence.
export const firstTurnSchema = obj({ steps: list({ anyOf: [step, plan] }, { minItems: 3, maxItems: 8 }) });
export const recapSchema = obj({
  notes: list(s, { minItems: 3, maxItems: 6 }),
  quiz: list(obj({ question: s, options: list(s, { minItems: 4, maxItems: 4 }), why: s, answer: { type: 'integer' } }), { minItems: 3, maxItems: 3 }),
  cards: list(obj({ front: s, back: s }), { minItems: 5, maxItems: 5 }),
});
export const courseSchema = obj({ title: s, lessons: list(obj({ title: s, goal: s }), { minItems: 5, maxItems: 8 }) });
