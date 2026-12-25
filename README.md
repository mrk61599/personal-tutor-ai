# Personal Tutor AI

A free, open source tutor that talks you through a problem while it draws on a chalkboard. Interrupt it whenever you like, and it changes course. Runs on your own computer, with a local model or any API key you choose. No account, no limits, no tracking.

## Start

You need [Node.js](https://nodejs.org) 20.12 or newer.

```sh
git clone https://github.com/mrk61599/personal-tutor-ai.git
cd personal-tutor-ai
npm install
npm start
```

Open http://localhost:4321. **Watch a sample** works straight away. For your own lessons, connect a model.

**Free and private, on your computer:** install [Ollama](https://ollama.com), then run `ollama pull gemma4:e2b`. That model wants about 8 GB of *free* memory. On a computer with 8 GB in total it runs, but slowly: the first answer can take a minute or more.

**Any OpenAI-compatible service** (OpenRouter, Groq, Gemini, LM Studio, vLLM and others): copy `.env.example` to `.env`, then set `LLM_PROVIDER=openai`, `LLM_BASE_URL`, `LLM_MODEL` and `LLM_API_KEY`. Some have free tiers. Your questions and files are then sent to that service.

Larger models teach noticeably better. Small ones keep to the format but sometimes draw an unhelpful picture or get a fact wrong.

## What it does

- **Explain it, Homework, Exam, Course.** Homework mode gives hints and is told to hold back the answer. Course plans a series of lessons.
- **Works the problem out first.** Before speaking, the tutor writes itself a worked solution, the usual mistakes and a teaching order.
- **Uses your material:** photos, PDFs, `.pptx`, `.docx`, text files and web links. Photos need a model that can see images.
- **Draws by subject:**

  | Subject | On the board |
  |---|---|
  | Maths | typeset formulas, plotted functions, worked arithmetic |
  | Physics | labelled sketches and force arrows |
  | Chemistry | molecule structures |
  | Biology | Punnett squares, cycles, trees |
  | History, geography | timelines, maps with present-day borders |
  | Economics, statistics | bar charts, tables |

  Graphs, arithmetic, Punnett squares and maps are computed by the app. The model only says what to draw.
- **Voice in and out**, in 16 languages where your browser has a voice for them. **Natural** is a better English voice that runs on your device after one 92 MB download.
- **Recap, quiz and flashcards** after each lesson, and full replay.
- **Export** as PNG, PDF, video or a lesson file others can open. Video is narrated with the Natural voice and has captions only otherwise.

## Privacy

Lessons are stored in your browser. The server keeps nothing. Two things can leave your computer: whatever you send to a hosted model, if you set one up, and your speech when you press **Speak**, because Chrome and some other browsers use an online service to recognise it.

The server listens only on your own computer. It has no login, so do not set `HOST=0.0.0.0` on a network you do not trust: anyone who can reach it can use your model or API key.

## Known limits

- You interrupt by typing or pressing **Speak**. It does not listen while it is talking.
- Video is recorded in real time, so it takes as long as the lesson, and the tab must stay open.
- The interface is in English. Lessons can be in any listed language.
- YouTube links and old `.ppt` or `.doc` files are not supported.
- It can be wrong. Check anything important.

## Code

No build step.

| Path | Job |
|---|---|
| `server.js` | web server and the five API routes |
| `lib/prompts.js`, `lib/schema.js` | how the tutor teaches, and the lesson format |
| `lib/llm.js` | talks to Ollama or an OpenAI-compatible API |
| `lib/source.js` | fetches links safely, picks the relevant parts of long material |
| `public/board.js` | draws every kind of board step |
| `public/parse.js` | cleans model output before anything is drawn |
| `public/app.js` | screens and lesson player |

To add a kind of drawing, touch four places: a cleaner in `parse.js`, a renderer in `board.js`, a shape in `schema.js` and a line in `prompts.js`. Run `npm test` before sending a pull request.

## Credits

[KaTeX](https://katex.org), [PDF.js](https://mozilla.github.io/pdf.js/), [fflate](https://github.com/101arrowz/fflate), [SmilesDrawer](https://github.com/reymond-group/smilesDrawer), [d3-geo](https://github.com/d3/d3-geo), [TopoJSON](https://github.com/topojson/topojson-client) and [world-atlas](https://github.com/topojson/world-atlas) (map data from Natural Earth), [Kokoro](https://github.com/hexgrad/kokoro), and the Kalam and Atkinson Hyperlegible fonts.

An independent project, not affiliated with any commercial tutoring service. [MIT licence](LICENSE).
