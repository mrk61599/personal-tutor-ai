// Ready-made lessons, so the app can be tried before a model is set up. The server fills in the strokes of a checked
// drawing when its turn comes, which needs no model either.
const drawing = (key, subject, ...parts) => ({ type: 'drawing', key, subject, parts: parts.map(name => ({ name, strokes: [] })) });
const lesson = (id, about, l) => ({ id, about, mode: 'topic', language: 'English', notes: '', ...l });

const ice = lesson('ice', 'A chart, a sum and an iceberg', {
  topic: 'Why does ice float?', level: 'middle school',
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
});

const eye = lesson('eye', 'Drawings of the eye, a lens and a camera', {
  topic: 'How does the eye see?', level: 'middle school',
  history: [{ role: 'tutor', steps: [
    { say: 'You are looking at something right now. Let us follow the light from it, all the way in.', board: { type: 'title', text: 'How does the eye see?' } },
    { say: 'Here is an eye, cut from front to back. Light comes in from the front {1}.', board: drawing('eye', 'human eye', 'light rays') },
    { say: 'First it meets the cornea {1}, a clear window. The cornea does most of the bending of the light.', board: drawing('eye', 'human eye', 'cornea') },
    { say: 'Behind it sits the iris {1}, the coloured ring. The dark hole in the middle is the pupil {2}. In dim light the iris opens and the pupil gets wider.', board: drawing('eye', 'human eye', 'iris', 'pupil') },
    { say: 'Next comes the lens {1}. It changes its shape a little, so that near things and far things can both be sharp.', board: drawing('eye', 'human eye', 'lens') },
    { say: 'The light lands on the retina {1}, a thin layer at the back that senses light. The optic nerve {2} carries the message to the brain.', board: drawing('eye', 'human eye', 'retina', 'optic nerve') },
    { say: 'Now a surprise. Take a candle standing upright {1}, and send its light through a lens. The image on the other side {2} is upside down.', board: drawing('convex-lens-image', 'convex lens', 'object', 'image') },
    { say: 'The picture on your retina is upside down too. Your brain has learned what it means, so the world looks the right way up.' },
    { say: 'A camera is built the same way. It has a lens {1}, an opening that works like the pupil {2}, and a sensor where the retina would be {3}.', board: drawing('camera-cut-open', 'camera', 'lens', 'aperture', 'sensor') },
    { say: 'So here is the idea to keep. The front of the eye makes a picture, the retina senses it, and the brain makes sense of it.', board: { type: 'key', text: 'Cornea and lens make the picture. The retina senses it. The brain understands it.' }, done: true },
  ] }],
  recap: {
    notes: ['The cornea bends the light most. The lens does the fine focusing.', 'The iris makes the pupil wider in dim light and smaller in bright light.', 'The picture on the retina is upside down, and the brain makes sense of it.'],
    quiz: [
      { question: 'Which part bends the light the most?', options: ['The pupil', 'The cornea', 'The retina', 'The optic nerve'], answer: 1, why: 'Light is bent most where it passes from air into the eye, and that is at the cornea.' },
      { question: 'You walk into a dark room. What do your pupils do?', options: ['Get wider', 'Get smaller', 'Stay the same', 'Close'], answer: 0, why: 'A wider pupil lets in more of the little light there is.' },
      { question: 'What does the job of the retina in a camera?', options: ['The lens', 'The shutter button', 'The sensor', 'The aperture'], answer: 2, why: 'Both are the place where the light lands and is turned into a signal.' },
    ],
    cards: [{ front: 'Iris', back: 'The coloured ring that sets the size of the pupil' }, { front: 'Retina', back: 'The layer at the back of the eye that senses light' }, { front: 'Optic nerve', back: 'Carries the signal from the eye to the brain' }],
  },
});

const fractions = lesson('fractions', 'Bars cut into pieces, and a number line', {
  topic: 'Why is 1/2 + 1/3 not 2/5?', level: 'primary school',
  history: [{ role: 'tutor', steps: [
    { say: 'Half a chocolate bar and a third of a chocolate bar. How much is that together? Many people say two fifths. Let us look.', board: { type: 'title', text: 'Why is 1/2 + 1/3 not 2/5?' } },
    { say: 'Here is one half {1}. And here is one third {2}. Look at the pieces: they are not the same size.', board: { type: 'fraction', items: [{ n: 1, d: 2, label: '' }, { n: 1, d: 3, label: '' }] } },
    { say: 'Now test the answer two fifths. We began with a half {1}. Two fifths {2} is less than that. We added something and got less, so it cannot be right.', board: { type: 'fraction', items: [{ n: 1, d: 2, label: 'what we had' }, { n: 2, d: 5, label: 'less than a half' }] } },
    { say: 'We need pieces of one size. Sixths work for both. Cut the half {1} into smaller pieces, and it becomes three sixths {2}. It is just as much chocolate.', board: { type: 'fraction', items: [{ n: 1, d: 2, label: '' }, { n: 3, d: 6, label: 'the same amount' }] } },
    { say: 'Do the same with the third {1}. Cut in sixths, it is two sixths {2}.', board: { type: 'fraction', items: [{ n: 1, d: 3, label: '' }, { n: 2, d: 6, label: 'the same amount' }] } },
    { say: 'Now all the pieces are sixths, so we can count them. Three pieces and two more make five.', board: { type: 'count', a: 3, op: '+', b: 2, what: 'sixths' } },
    { say: 'So the answer is five sixths. Nearly a whole bar, with one piece missing.', board: { type: 'fraction', items: [{ n: 5, d: 6, label: 'one half and one third' }] } },
    { say: 'You can also walk it on a line from zero to six sixths, which is one whole. Jump three sixths {1}, then two sixths more {2}. You land on five {3}.', board: { type: 'numberline', from: 0, to: 6, jumps: [{ from: 0, to: 3, label: '1/2' }, { from: 3, to: 5, label: '1/3' }], points: [{ x: 5, label: '5 sixths' }] } },
    { say: 'So remember this. First cut everything into pieces of the same size. Then count the pieces.', board: { type: 'key', text: 'Same size pieces first, then count them.' }, done: true },
  ] }],
  recap: {
    notes: ['The bottom number tells the size of the pieces. The top number tells how many there are.', 'Pieces of different sizes cannot be counted together.', 'One half is three sixths, one third is two sixths, and together they are five sixths.'],
    quiz: [
      { question: 'How many sixths are in one half?', options: ['Two', 'Three', 'Four', 'Six'], answer: 1, why: 'Half of six pieces is three pieces.' },
      { question: 'You want to add a half and a quarter. Which pieces fit both?', options: ['Halves', 'Thirds', 'Quarters', 'Fifths'], answer: 2, why: 'A half is two quarters, so everything can be counted in quarters.' },
      { question: 'What is a half and a quarter together?', options: ['Two sixths', 'Three quarters', 'One whole', 'Two quarters'], answer: 1, why: 'Two quarters and one more quarter make three quarters.' },
    ],
    cards: [{ front: 'What does the bottom number of a fraction tell you?', back: 'Into how many equal pieces the whole is cut' }, { front: 'One third, in sixths', back: 'Two sixths' }, { front: 'What comes first when you add fractions?', back: 'Cut them into pieces of the same size' }],
  },
});

// The numbers: 20 m/s at 45 degrees gives 14.1 m/s each way. Without air it is up for 2.9 s, 10.2 m high, and lands 40.8 m away.
const ball = lesson('ball', 'The path of a ball, and its graphs', {
  topic: 'Why does a thrown ball fly in a curve?', level: 'high school',
  history: [{ role: 'tutor', steps: [
    { say: 'Throw a ball across a field and it draws a smooth curve in the air. Why that shape?', board: { type: 'title', text: 'Why does a thrown ball fly in a curve?' } },
    { say: 'Here is a throw at twenty metres per second, halfway between flat and straight up. We leave out the air, to keep it simple.', board: { type: 'projectile', speed: 20, angle: 45, height: 0 } },
    { say: 'The secret is that two things happen at once. Look at sideways first. Nothing pushes the ball sideways, so it covers the same distance every second. That is a straight line {1}.', board: { type: 'graph', functions: [{ expr: '14.14*x', label: 'distance sideways' }], points: [], xmin: 0, xmax: 2.88, xlabel: 'time (s)', ylabel: 'distance (m)' } },
    { say: 'Now up and down. Gravity pulls the whole time. So the speed upwards shrinks steadily {1}, is zero at the top {2}, and then the ball comes down faster and faster.', board: { type: 'graph', functions: [{ expr: '14.14 - 9.81*x', label: 'speed upwards' }], points: [{ x: 1.44, y: 0, label: 'the top' }], xmin: 0, xmax: 2.88, xlabel: 'time (s)', ylabel: 'speed (m/s)' } },
    { say: 'That makes the height rise, slow down, and fall again {1}. Steady sideways, and up and down like this: together they give the curve. It is called a parabola.', board: { type: 'graph', functions: [{ expr: '14.14*x - 4.905*x^2', label: 'height' }], points: [], xmin: 0, xmax: 2.88, xlabel: 'time (s)', ylabel: 'height (m)' } },
    { say: 'Does the angle matter? Same speed, three throws. Thirty degrees {1}, forty five {2} and sixty {3}. The middle one goes furthest, and the other two land at the same distance.', board: { type: 'chart', unit: 'm', bars: [{ label: '30°', value: 35.3 }, { label: '45°', value: 40.8 }, { label: '60°', value: 35.3 }] } },
    { say: 'A flat throw is fast sideways but lands too soon. A steep one stays up long but hardly moves along. Forty five degrees is the best mix, when the ball lands at the height it left.' },
    { say: 'So keep this. Sideways the ball just keeps going. Up and down, gravity is in charge. The curve is both at once.', board: { type: 'key', text: 'Steady motion sideways, and gravity downwards: together they make a parabola.' }, done: true },
  ] }],
  recap: {
    notes: ['Sideways, no force acts on the ball (without air), so that speed stays the same.', 'Gravity changes only the up and down speed, by 9.8 metres per second every second.', 'At the top the ball still moves sideways. Only its upward speed is zero.'],
    quiz: [
      { question: 'What is true at the top of the curve?', options: ['The ball stands still', 'Gravity is zero', 'The upward speed is zero', 'The sideways speed is zero'], answer: 2, why: 'It stops rising for an instant, but it keeps moving sideways, and gravity never lets go.' },
      { question: 'Without air, what happens to the sideways speed?', options: ['It grows', 'It stays the same', 'It shrinks', 'It turns around'], answer: 1, why: 'No force acts sideways, so nothing changes it.' },
      { question: 'A throw at 30° lands 35 m away. At which angle does the same throw land there too?', options: ['15°', '45°', '60°', '90°'], answer: 2, why: 'Angles that are equally far from 45° land at the same distance.' },
    ],
    cards: [{ front: 'Parabola', back: 'The shape of the path when only gravity acts' }, { front: 'What gravity changes', back: 'The up and down speed, never the sideways one' }, { front: 'Best angle on flat ground, without air', back: '45°' }],
  },
});

export const samples = [eye, fractions, ball, ice];
