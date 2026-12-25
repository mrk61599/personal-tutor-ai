// A ready-made lesson, so the app can be tried before a model is set up.
export const sample = {
  topic: 'Why does ice float?', mode: 'topic', level: 'middle school', language: 'English', notes: '',
  history: [{ role: 'tutor', steps: [
    { say: 'Most things shrink and get heavier for their size when they freeze. Water does the opposite. Let us find out why.', board: { type: 'title', text: 'Why does ice float?' } },
    { say: 'Something floats when it is less dense than the liquid under it. Density is how much mass fits in one cubic centimetre.', board: { type: 'math', lines: ['\\text{density} = \\frac{\\text{mass}}{\\text{volume}}'] } },
    { say: 'Now look at the numbers. Ice sits just below liquid water. Olive oil floats too, and for the same reason.', board: { type: 'chart', unit: 'g/cm³', bars: [{ label: 'Liquid water', value: 1 }, { label: 'Ice', value: 0.917 }, { label: 'Olive oil', value: 0.91 }] } },
    { say: 'So why is ice less dense? As water freezes, each molecule holds on to four neighbours at fixed distances. That open pattern has gaps in it.', board: { type: 'diagram', layout: 'flow', nodes: [{ id: 'a', label: 'Water cools' }, { id: 'b', label: 'Molecules slow down' }, { id: 'c', label: 'Open crystal with gaps' }, { id: 'd', label: 'Same mass, more space' }], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c', label: 'freezes' }, { from: 'c', to: 'd' }] } },
    { say: 'Here is how much bigger it gets. One hundred grams of water fills one hundred cubic centimetres. Freeze it, and it needs about nine more.', board: { type: 'calc', label: 'volume of 100 g of ice', expr: '100 / 0.917', unit: 'cm³' } },
    { say: 'That is why about nine tenths of an iceberg hides below the surface.', board: { type: 'sketch', shapes: [{ kind: 'line', x: 5, y: 32, x2: 95, y2: 32 }, { kind: 'rect', x: 35, y: 26, w: 30, h: 60, text: 'ice' }, { kind: 'label', x: 80, y: 20, text: 'air' }, { kind: 'label', x: 80, y: 60, text: 'sea water' }, { kind: 'arrow', x: 22, y: 60, x2: 34, y2: 60 }, { kind: 'label', x: 4, y: 52, text: 'about 90% under' }] } },
    { say: 'So here is the idea to keep. Freezing spreads water out, and spreading out makes it float.', board: { type: 'key', text: 'Ice floats because freezing gives the same mass more volume, so its density drops.' }, done: true },
  ] }],
  recap: {
    notes: ['Things float when they are less dense than the liquid below them.', 'Water expands by about 9% when it freezes, because its crystal has gaps.', 'About nine tenths of an iceberg sits under the surface.'],
    quiz: [
      { question: 'A litre of water is frozen. What stays the same?', options: ['Its volume', 'Its density', 'Its mass', 'The spacing of its molecules'], answer: 2, why: 'Nothing is added or removed, so the mass stays the same. The volume grows and the density falls.' },
      { question: 'Why can a full glass bottle crack in the freezer?', options: ['Glass melts', 'The water expands as it freezes', 'Ice is heavier', 'Air leaks out'], answer: 1, why: 'Ice needs about 9% more room than the water it came from.' },
      { question: 'A block has a density of 1.2 g/cm³. In water it will:', options: ['Sink', 'Float half under', 'Float on top', 'Melt'], answer: 0, why: 'It is denser than water, which is 1.0 g/cm³.' },
    ],
    cards: [{ front: 'Density', back: 'Mass divided by volume' }, { front: 'When does an object float?', back: 'When it is less dense than the liquid' }, { front: 'What happens to the volume of water when it freezes?', back: 'It grows by about 9%' }],
  },
};
