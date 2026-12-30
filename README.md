# Personal Tutor AI

A free, open source tutor that talks you through a problem while it draws on a chalkboard. Interrupt it whenever you like, and it changes course. Runs on your own computer, with a local model or any API key you choose. No account, no tracking.

## Start

You need [Node.js](https://nodejs.org) 22.19 or newer.

```sh
git clone https://github.com/mrk61599/personal-tutor-ai.git
cd personal-tutor-ai
npm install
npm start
```

Open http://localhost:4321. The four **Lessons to watch** work straight away. For your own lessons, connect a model.

The start screen has the question first, then your saved lessons with how far you got and a **Continue** button, and then 22 subjects. Each subject shows drawings the tutor can really make; press one to put its question on the board.

**Best free result, Google Gemini:** get a free key at [Google AI Studio](https://aistudio.google.com/apikey), copy `.env.example` to `.env`, and fill in the Gemini lines. This gives the fastest lessons and the natural teacher voice. Google sets daily limits, and may use what you send on the free tier to improve its products. When one model is busy or used up, the app moves to the next, and finally to Ollama if you have it.

**Free and private, on your computer:** install [Ollama](https://ollama.com), then run `ollama pull gemma4:e2b`. That model wants about 8 GB of *free* memory. On a computer with 8 GB in total it runs, but slowly: the first answer can take a minute or more.

**Any OpenAI-compatible service** (OpenRouter, Groq, LM Studio, vLLM and others): copy `.env.example` to `.env`, then set `LLM_PROVIDER=openai`, `LLM_BASE_URL`, `LLM_MODEL` and `LLM_API_KEY`. Some have free tiers. Your questions and files are then sent to that service.

Larger models teach noticeably better. Small ones keep to the format but sometimes draw an unhelpful picture or get a fact wrong.

## What it does

- **Explain it, Homework, Exam, Course.** Explain it is a full lecture that keeps going until the subject or your material is covered; cut in whenever you like. Homework mode gives hints and is told to hold back the answer. Course plans a series of lessons.
- **Draws in time with the voice.** The speech is the clock: each part of a picture appears as it is mentioned, and the tutor goes back to a picture to trace and label more of it.
- **Pictures that move.** 15 of the drawings show how a thing works: a beating heart, an engine's four strokes, the planets, the water cycle, an electric motor. They move in saved videos too.
- **Follows a plan.** The tutor lists what you asked for, and "Plan: 1 of 4" shows how far it has come. Steps are checked before you get them: repeats, sums that do not match the board, and homework answers told too early are taken out where the app can tell.
- **Fits a phone.** The home page has 22 subjects to browse and four lessons to watch without a key.
- **Works the problem out.** The tutor writes itself a worked solution, the usual mistakes and a teaching order. Homework waits for it, while the problem is read aloud; other lessons start at once and use it from the second turn.
- **Uses your material:** photos, PDFs, `.pptx`, `.docx`, text files and web links. Photos need a model that can see images.
- **Draws by subject:**

  | Subject | On the board |
  |---|---|
  | Maths | fractions as cut-up bars and circles, sums as dots, number lines, equations as scales, plotted functions, triangles to scale, unit circle, Pythagoras, normal curve, clocks, typeset formulas |
  | Physics, machines | atoms, waves, projectiles, ramps with forces, circuits, lenses, steam engine, car engine, electric motor, rocket, dam, wind turbine, nuclear plant, bicycle, refrigerator, jet engine, prism, pendulum |
  | Electrical, electronics | circuits with parts in series and parallel, transformer, induction motor, power grid, p-n junction, MOSFET, op-amp, battery |
  | Civil, mechanical | beams with loads and reactions, truss and suspension bridges, foundations, disc brake, hydraulic press |
  | Computing | program code, inside a computer, hard disk, how data crosses the internet, neural network |
  | Chemistry | molecule structures, reaction equations, distillation, titration, electrolysis, galvanic cell |
  | Biology | heart, lungs, brain, kidney, digestion, skin, eye, ear, tooth, cells, bacterium, leaf, flower, bee, fish, butterfly, DNA, photosynthesis, mitosis, nephron, synapse, knee, Punnett squares |
  | Earth and space | volcano, plate tectonics, water cycle, greenhouse effect, layers of the Earth, solar system, moon phases, eclipse, rock cycle, course of a river |
  | History, geography | castle, pyramid, aqueduct, explorers' ship, Bastille, First World War trench, spinning wheel, Greek temple, Taj Mahal, printing press, timelines, maps with present-day borders |
  | Economics, business, government | supply and demand, break-even, compound interest, how a bank works, candlestick chart, branches of government, courtroom, voting, bar charts, tables |
  | Small children | counting with things, telling the time, shapes, seasons, traffic light, where things are (in, on, under), animals |

  Labelled diagrams, science drawings and clear photos come from Wikimedia Commons, Wikipedia and [Bioicons](https://bioicons.com), with the author and licence shown under each one. Drawings come first, the only people shown are world-famous ones (checked with Wikidata), from their own Wikipedia article, and with a hosted model the AI looks at the choices and shows none if none helps. Everyday things are drawn in chalk from three free icon sets stored in the app. Forty detailed, labelled drawings were made for this project (`drawings/`), and a few simpler ones (`public/art.js`); they are used before anything from the internet.

  **For everything else, the tutor draws its own.** With a Gemini key, a quick model draws first, a second look finds mistakes and sends the drawing back to be corrected, and a slower, more careful model works alongside. Only good ones are shown. Those that score well are kept in `.drawings/` on your computer and come up at once next time. Live drawings are rougher than the forty checked ones, and the careful model's free daily limit is small. Graphs, arithmetic, physics, Punnett squares and maps are computed by the app.
- **Voice in and out**, in 16 languages. **Teacher** is a natural voice that needs a Gemini key. **On this device** is a good English voice after one 92 MB download. **Built-in** is whatever your browser has.
- **Recap, quiz and flashcards** after each lesson, and full replay.
- **Export** as PNG, PDF, video or a lesson file others can open. Video is Full HD, wide or tall, with captions and the Teacher or On this device voice.

## Privacy

Lessons are stored in your browser. The server keeps only the drawings it made (in `.drawings/`, named after their subject). Three things can leave your computer: whatever you send to a hosted model, if you set one up; the names of things the tutor wants a picture of, which your browser looks up on Wikimedia, Wikipedia, Wikidata and Bioicons (turn this off with **Online pictures**); and your speech when you press **Speak**, because Chrome and some other browsers use an online service to recognise it.

The server listens only on your own computer. It has no login, so do not set `HOST=0.0.0.0` on a network you do not trust: anyone who can reach it can use your model or API key.

## Known limits

- You interrupt by typing or pressing **Speak**. It does not listen while it is talking.
- The browser's built-in voice cannot be put in a video.
- The interface is in English. Lessons can be in any listed language.
- YouTube links and old `.ppt` or `.doc` files are not supported.
- It can be wrong. Check anything important.

## Code

No build step.

| Path | Job |
|---|---|
| `server.js` | web server and the API routes |
| `lib/prompts.js`, `lib/schema.js` | how the tutor teaches, and the lesson format |
| `lib/llm.js` | talks to Ollama or an OpenAI-compatible API |
| `lib/net.js` | outgoing requests, kept on HTTP/1.1 because cancelled HTTP/2 requests can hang Node 26 |
| `lib/speech.js` | the Teacher voice, with fallbacks |
| `lib/source.js` | fetches links safely, picks the relevant parts of long material |
| `public/board.js` | draws every kind of board step |
| `drawings/` | the checked drawings, one SVG each |
| `lib/illustrator.js` | turns SVG into chalk strokes, and finds the drawing for a subject |
| `public/art.js` | the older, simpler pictures |
| `public/pictures.js` | finds free teaching pictures online |
| `lib/icons.js` | finds chalk icons of everyday things |
| `public/timing.js` | matches drawing to speech |
| `public/motion.js` | how the parts of a drawing move |
| `public/export.js` | pictures and videos |
| `public/parse.js` | cleans model output before anything is drawn |
| `public/app.js` | screens and lesson player |
| `public/home.js`, `public/subjects.js`, `public/sample.js` | start screen, its subjects and questions, and the lessons to watch |
| `public/progress.js` | how far a saved lesson or course got |
| `lib/mini.js` | small chalk versions of the drawings, served at `/mini/<name>.svg` |

**To add a drawing,** put an SVG (600 x 400) in `drawings/`: one `<g id="part name">` per part from back to front, a `<circle id="part name" class="tip">` where its label should point, and `data-title` and `data-also` (other names) on the `<svg>`. Colours are plain names such as `red` or `grey`.

### To make a drawing move

Put `data-move` on a `<g>`: on a part itself, or on a `<g>` inside it when only some of its lines move. No code is needed. It starts once the chalk has drawn it, stops when the lesson is paused or the picture is out of sight, and is in the video too. One picture moves at a time: the newest, or, in a lesson opened again, the newest one in sight. After three minutes it rests until you scroll back to it. Prints and still images show the picture as drawn, which is also moment 0 of the movement.

```svg
<g id="flywheel" data-move="turn 432 234 every 8 stay">...</g>
<g id="crank" data-move="turn 432 234 every 8">...</g>
<g id="connecting rod" data-move="rod 432 234 420 217 367 234 along 1 0 every 8">...</g>
<g id="piston" data-move="piston 432 234 420 217 367 234 along 1 0 every 8">...</g>
<g id="steam pipe"><path d="..."/>
  <g data-move="flow every 0.9 gap 14"><path d="M203 118V69H287V184" fill="none" stroke="white" stroke-width="4"/></g></g>
```

The numbers right after the kind are required and come in this order. All points are in the coordinates of the `<g>`'s own contents, so a `transform` on it is respected.

| Kind | What it does |
|---|---|
| `turn X Y` | round and round about the point X Y, clockwise |
| `swing X Y by 20` | rocks about X Y: from as drawn, 20 degrees clockwise and back (`-20` the other way) |
| `slide DX DY` | from as drawn, that far and back |
| `pulse 1.06` | beats: grows to 1.06 times its size and back (less than 1 shrinks). `at X Y` sets the fixed point; without it, the middle |
| `grow 3` | grows to 3 times its size while it fades away, then begins again: ripples, sound. `at X Y` as for pulse |
| `along` | travels along the path in `data-path="M..."` on the same `<g>`, at a steady pace, starting where it is drawn, so draw it on the path. An open path fades out at its end and begins again |
| `flow` | every line in the `<g>` becomes a row of dots that runs from its start to its end. `stroke-width` is the size of a dot, `gap 16` the distance between them, `long 8` makes dashes. The line itself is not shown: draw the pipe or wire separately |
| `show A B` | there only from A to B of each cycle, as shares from 0 to 1, for things that happen in stages. A faint trace stays |
| `rod CX CY PX PY WX WY` | the rod between a crank and a piston. C is the middle of the wheel, P the crank pin and W the pin at the piston end, all as drawn. Draw the rod from P to W |
| `piston` and the same six numbers | whatever slides with W. With `rod` and `turn CX CY`, the three stay joined at every moment |

Then any of these words, in any order:

- `every 8`: seconds for one cycle (usual: 6). For `flow`, the time a dot takes to reach the place of the next. Be slow: machines 6 to 10, breathing 4, heart 2 to 3. Values that are too quick are slowed down.
- `back`: the other way round, for `turn`, `along`, `flow`, `rod` and `piston`.
- `phase 0.25`: how far through its cycle a `swing`, `slide`, `pulse`, `grow` or `show` is in the picture as drawn. For example, a `slide` drawn at its far end has `phase 0.5`.
- `during 0.2 0.5`: a `swing`, `slide` or `pulse` does its whole movement in that share of the cycle and rests in the other: valves, heart chambers.
- `along DX DY` (only `rod` and `piston`): the direction in which W slides, such as `1 0` for level or `0 1` for upright. Without it, the line from W to C.
- `link name`: parts with the same `every` start together and stay in step. Give parts with different times the same `link` when they belong together, such as a camshaft at `every 16` and its crankshaft at `every 8`.
- `stay`: the end of the label's line stays where it is. Without it, it goes along with a part that turns, slides or travels. Use it for a wheel, where every place looks the same.

A part that goes far round and round, such as a planet `along` a closed path or a moon that turns about a point outside itself, has its name written beside it instead of at the end of a line, and the name travels with it. This needs no word. The app looks for the side where the name is least in the way; where two names still meet, the older one fades until they have passed. Leave some room between the paths. With `stay` the name keeps its line and its place.

A `<g data-move>` inside another one does both: a moon that turns about a planet that travels `along` its path. The crank of an engine must be short enough to turn: the distance C to P, plus the distance from C to the line of W, must be less than the length of the rod. Up to 24 movements in one picture. Anything that is not understood or not possible leaves that part still, and `npm test` names it.

To add a kind of board, touch four places: a cleaner in `parse.js`, a renderer in `board.js`, a shape in `schema.js` and a line in `prompts.js`. Run `npm test` before sending a pull request.

## Credits

[KaTeX](https://katex.org), [PDF.js](https://mozilla.github.io/pdf.js/), [fflate](https://github.com/101arrowz/fflate), [SmilesDrawer](https://github.com/reymond-group/smilesDrawer), [d3-geo](https://github.com/d3/d3-geo), [TopoJSON](https://github.com/topojson/topojson-client) and [world-atlas](https://github.com/topojson/world-atlas) (map data from Natural Earth), [Tabler Icons](https://github.com/tabler/tabler-icons), [Lucide](https://github.com/lucide-icons/lucide), [Material Design Icons](https://github.com/Templarian/MaterialDesign), [undici](https://github.com/nodejs/undici), [mp4-muxer](https://github.com/Vanilagy/mp4-muxer), [Kokoro](https://github.com/hexgrad/kokoro), and the Kalam and Atkinson Hyperlegible fonts.

An independent project, not affiliated with any commercial tutoring service. [MIT licence](LICENSE).
