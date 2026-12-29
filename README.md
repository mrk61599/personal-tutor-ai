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
- **Works the problem out.** The tutor writes itself a worked solution, the usual mistakes and a teaching order. Homework and exams wait for it; other lessons start at once and use it from the second turn.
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
| `public/export.js` | pictures and videos |
| `public/parse.js` | cleans model output before anything is drawn |
| `public/app.js` | screens and lesson player |
| `public/home.js`, `public/subjects.js`, `public/sample.js` | start screen, its subjects and questions, and the lessons to watch |
| `public/progress.js` | how far a saved lesson or course got |
| `lib/mini.js` | small chalk versions of the drawings, served at `/mini/<name>.svg` |

**To add a drawing,** put an SVG (600 x 400) in `drawings/`: one `<g id="part name">` per part from back to front, a `<circle id="part name" class="tip">` where its label should point, and `data-title` and `data-also` (other names) on the `<svg>`. Colours are plain names such as `red` or `grey`.

To add a kind of board, touch four places: a cleaner in `parse.js`, a renderer in `board.js`, a shape in `schema.js` and a line in `prompts.js`. Run `npm test` before sending a pull request.

## Credits

[KaTeX](https://katex.org), [PDF.js](https://mozilla.github.io/pdf.js/), [fflate](https://github.com/101arrowz/fflate), [SmilesDrawer](https://github.com/reymond-group/smilesDrawer), [d3-geo](https://github.com/d3/d3-geo), [TopoJSON](https://github.com/topojson/topojson-client) and [world-atlas](https://github.com/topojson/world-atlas) (map data from Natural Earth), [Tabler Icons](https://github.com/tabler/tabler-icons), [Lucide](https://github.com/lucide-icons/lucide), [Material Design Icons](https://github.com/Templarian/MaterialDesign), [undici](https://github.com/nodejs/undici), [mp4-muxer](https://github.com/Vanilagy/mp4-muxer), [Kokoro](https://github.com/hexgrad/kokoro), and the Kalam and Atkinson Hyperlegible fonts.

An independent project, not affiliated with any commercial tutoring service. [MIT licence](LICENSE).
