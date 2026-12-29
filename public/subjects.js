// The subjects on the start screen. "show" pairs a checked drawing from drawings/ with a question that leads to it.
// "ask" holds questions for things the app draws in other ways: graphs, dots, circuits, maps, or drawings not shown here.
export const SUBJECTS = [
  { id: 'school-maths', group: 'Maths', name: 'School maths', show: [
    ['pythagoras-theorem', 'Why does the Pythagoras theorem work?'],
    ['parts-of-a-circle', 'What are the parts of a circle, and where does pi come from?'],
    ['angles-in-parallel-lines', 'Which angles are equal when a line crosses parallel lines?'],
    ['solid-shapes', 'How do I find the volume of solid shapes like cones and cylinders?'],
  ], ask: ['Why can I not add 1/2 and 1/3 straight away?', 'How do I solve 2x + 3 = 11?', 'Why is a minus times a minus a plus?'] },
  { id: 'higher-maths', group: 'Maths', name: 'Higher maths', show: [
    ['riemann-sum', 'How do rectangles give the area under a curve?'],
    ['unit-circle', 'Where do sine and cosine come from on the unit circle?'],
    ['normal-distribution', 'What does the normal distribution tell me?'],
  ], ask: ['What does a derivative mean on a graph?', 'What does a matrix do to a shape?', 'Why does e turn up in growth?'] },

  { id: 'mechanics', group: 'Science', name: 'Motion and forces', show: [
    ['bicycle', 'How do the gears of a bicycle change the force you need?'],
    ['lever', 'How does a lever make a heavy load easy to lift?'],
    ['simple-pendulum', 'What decides how fast a pendulum swings?'],
    ['block-and-tackle', 'Why do more pulleys in a block and tackle make lifting easier?'],
    ['hydraulic-press', 'How does a hydraulic press turn a small push into a big one?'],
  ], ask: ['How far does a ball fly if I throw it at 45 degrees?', 'Which forces act on a block on a ramp?', 'Why do heavy and light things fall equally fast when there is no air?'] },
  { id: 'light-electricity', group: 'Science', name: 'Light, electricity, magnetism', show: [
    ['prism-white-light', 'Why does a prism split white light into colours?'],
    ['bar-magnet-field', 'What do the field lines around a bar magnet show?'],
    ['convex-lens-image', 'How does a convex lens make an image?'],
    ['electric-motor', 'What makes an electric motor turn?'],
    ['battery-switch-lamp-circuit', 'What happens in a circuit when I close the switch and the lamp lights?'],
  ], ask: ['How do two resistors in parallel share the current?', 'What are wavelength and frequency?', 'Why is the sky blue?'] },
  { id: 'chemistry', group: 'Science', name: 'Chemistry', show: [
    ['distillation', 'How does distillation separate a mixture?'],
    ['galvanic-cell', 'How does a galvanic cell of zinc and copper make electricity?'],
    ['titration', 'How does a titration find an unknown concentration?'],
    ['electrolysis-of-water', 'How does electrolysis split water into two gases?'],
    ['lithium-ion-battery', 'What moves inside a lithium-ion battery?'],
  ], ask: ['How are the electrons of carbon arranged?', 'How do I balance the burning of methane?', 'What makes an acid strong?'] },
  { id: 'biology', group: 'Science', name: 'Biology', show: [
    ['plant-cell', 'What is inside a plant cell?'],
    ['dna-double-helix', 'How does the DNA double helix hold a code?'],
    ['photosynthesis', 'How does photosynthesis turn light into sugar?'],
    ['mitosis', 'What happens in each stage of mitosis?'],
    ['bacteriophage', 'How does a bacteriophage attack a bacterium?'],
  ], ask: ['Two brown-eyed parents have a blue-eyed child. How?', 'What does each layer of a leaf do?', 'How does a flower make seeds?'] },
  { id: 'human-body', group: 'Science', name: 'Human body', show: [
    ['heart', 'How does the heart keep blood moving one way?'],
    ['eye', 'How does the eye turn light into a picture?'],
    ['lungs', 'How do the lungs get oxygen into the blood?'],
    ['brain', 'What does each part of the brain do?'],
    ['digestive-system', 'What happens to food in the digestive system?'],
  ], ask: ['How does the ear turn sound into a signal?', 'How does a kidney clean the blood?', 'How does a signal cross a synapse?'] },
  { id: 'earth-space', group: 'Science', name: 'Earth and space', show: [
    ['volcano', 'Why does a volcano erupt?'],
    ['moon-phases', 'Why do we see phases of the Moon?'],
    ['solar-system', 'What is in the solar system, from the Sun outwards?'],
    ['plate-tectonics', 'What happens where two plates of the Earth meet?'],
    ['rocket', 'How does a rocket push itself in empty space?'],
  ], ask: ['How does the greenhouse effect warm the Earth?', 'How does a solar eclipse happen?', 'How does a rock turn into another rock?'] },

  { id: 'electrical', group: 'Engineering', name: 'Electrical', show: [
    ['power-grid', 'How does the power grid bring electricity to my home?'],
    ['transformer', 'How does a transformer change the voltage?'],
    ['induction-motor', 'Why does the rotor of an induction motor turn?'],
    ['wind-turbine', 'How does a wind turbine make electricity?'],
    ['hydroelectric-dam', 'How does a hydroelectric dam make electricity?'],
  ], ask: ['Why is power sent at high voltage?', 'How does a nuclear power plant work?', 'What is the difference between AC and DC?'] },
  { id: 'electronics', group: 'Engineering', name: 'Electronics', show: [
    ['p-n-junction', 'What happens at a p-n junction?'],
    ['mosfet', 'How does the gate of a MOSFET switch the current?'],
    ['inverting-amplifier', 'How do two resistors set the gain of an inverting amplifier?'],
    ['am-and-fm', 'How do AM and FM radio carry a message on a wave?'],
  ], ask: ['How does a diode let current through one way only?', 'How does a capacitor charge through a resistor?'] },
  { id: 'civil', group: 'Engineering', name: 'Civil', show: [
    ['suspension-bridge', 'How does a suspension bridge carry its load?'],
    ['truss-bridge', 'Why is a truss bridge made of triangles?'],
    ['reinforced-concrete-beam', 'Why is there steel in a reinforced concrete beam?'],
    ['strip-foundation', 'What does a strip foundation do for a house?'],
    ['roman-aqueduct', 'How did a Roman aqueduct move water without pumps?'],
  ], ask: ['A 6 m beam carries 10 kN in the middle. What are the reactions?', 'Why does an arch stand up?'] },
  { id: 'mechanical', group: 'Engineering', name: 'Mechanical', show: [
    ['jet-engine', 'How does a jet engine push a plane?'],
    ['four-stroke-engine', 'What happens in each stroke of a four-stroke engine?'],
    ['steam-engine', 'How does a steam engine turn heat into motion?'],
    ['refrigerator', 'How does a refrigerator move heat out?'],
    ['disc-brake', 'How does a disc brake stop a wheel?'],
  ], ask: ['How do the control surfaces steer an aeroplane?', 'How do two gears trade speed for turning force?'] },
  { id: 'computer-science', group: 'Engineering', name: 'Computer science', show: [
    ['inside-a-computer', 'What does each part inside a computer do?'],
    ['internet-data-route', 'How does data find its way through the internet?'],
    ['neural-network', 'How does a neural network make a prediction?'],
    ['hard-disk-drive', 'How does a hard disk drive store data?'],
  ], ask: ['How does a for loop work in Python?', 'Why is binary search so fast?', 'How do ones and zeros make a number?'] },

  { id: 'economics', group: 'Money and society', name: 'Economics', show: [
    ['supply-and-demand', 'How do supply and demand set a price?'],
    ['circular-flow-of-income', 'How does money go round in the circular flow of income?'],
    ['production-possibility-curve', 'What does a production possibility curve show about choices?'],
  ], ask: ['What causes inflation?', 'Why do countries trade?'] },
  { id: 'finance', group: 'Money and society', name: 'Finance', show: [
    ['how-a-bank-works', 'How does a bank work and earn money?'],
    ['compound-interest-stacks', 'Why does compound interest grow faster and faster?'],
    ['candlestick-chart', 'How do I read a candlestick chart?'],
  ], ask: ['What is the difference between a share and a bond?', 'How is a monthly loan payment worked out?'] },
  { id: 'business', group: 'Money and society', name: 'Business', show: [
    ['supply-chain', 'What is a supply chain, from raw materials to the shop?'],
    ['break-even-chart', 'How many units must I sell to break even?'],
    ['product-life-cycle', 'What are the stages of a product life cycle?'],
  ], ask: ['What is the difference between profit and cash?', 'How do I set a price for something I make?'] },
  { id: 'government', group: 'Money and society', name: 'Government', show: [
    ['three-branches-of-government', 'How do the three branches of government keep each other in check?'],
    ['courtroom', 'Who sits where in a courtroom, and why?'],
    ['voting-at-a-polling-station', 'How is voting at a polling station kept secret and fair?'],
  ], ask: ['How does a bill become a law?', 'What is a constitution for?'] },
  { id: 'history-geography', group: 'Money and society', name: 'History and geography', show: [
    ['medieval-castle', 'How did a medieval castle keep attackers out?'],
    ['egyptian-pyramid', 'What is inside the Great Pyramid?'],
    ['printing-press', 'How did the printing press change Europe?'],
    ['first-world-war-trench', 'How was a First World War trench built?'],
    ['river-course', 'How does a river change on its course to the sea?'],
  ], ask: ['Why was the Bastille attacked in 1789?', 'Why did India spin its own cotton with a spinning wheel?', 'Which six countries founded the European Community?'] },

  { id: 'languages', group: 'Language and arts', name: 'Languages', show: [
    ['prepositions-of-place', 'Prepositions of place: when do I say in, on, under or beside?'],
    ['speech-organs', 'How do the tongue and lips make the sounds of speech?'],
  ], ask: ['When do I use ser and when estar in Spanish?', 'What is the difference between "I did" and "I have done"?', 'How do I order food in French?'] },
  { id: 'arts-sport', group: 'Language and arts', name: 'Arts and sport', show: [
    ['greek-temple', 'What are the parts of a Greek temple?'],
    ['piano-keyboard', 'How do I find the notes on a piano keyboard?'],
    ['colour-wheel', 'How do I mix paints with a colour wheel?'],
    ['football-pitch', 'What do the lines on a football pitch mean?'],
    ['camera-cut-open', 'How do aperture and shutter change a photo in a camera?'],
  ], ask: ['How does perspective make a drawing look deep?', 'What makes a chord sound happy or sad?'] },

  { id: 'first-steps', group: 'For small children', name: 'First steps', level: 'primary school', show: [
    ['clock-face', 'How do I tell the time on a clock face?'],
    ['four-seasons', 'What happens to a tree in the four seasons?'],
    ['traffic-light', 'What do the colours of a traffic light mean?'],
    ['solid-shapes', 'Which solid shapes can roll: a ball, a box or a cone?'],
  ], ask: ['What is 3 + 4? Show me with apples.', 'How do I share 12 sweets between 3 friends?'] },
  { id: 'nature', group: 'For small children', name: 'Nature', level: 'primary school', show: [
    ['butterfly-life-cycle', 'How does a caterpillar become a butterfly?'],
    ['honey-bee', 'How does a honey bee carry pollen?'],
    ['triceratops', 'What did Triceratops use its horns for?'],
    ['spider-and-web', 'How does a spider make its web?'],
    ['frog-life-cycle', 'How does a tadpole turn into a frog?'],
  ], ask: ['How do fish breathe under water?', 'Where does rain come from?', 'How do birds fly?'] },
];
