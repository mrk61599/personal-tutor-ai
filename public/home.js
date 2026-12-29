// The start screen below the question: subjects to browse, lessons to go on with, and samples to watch.
import { SUBJECTS } from './subjects.js';
import { samples } from './sample.js';
import { shelf } from './progress.js';
import * as store from './store.js';

const $ = s => document.querySelector(s);
const make = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };

/* ---------- subjects ---------- */
// One panel shows the drawings of the subject that is open. On a wide screen it lies under the whole list,
// on a phone right under the name that was pressed. The pictures of the other subjects are never asked for.
export function drawSubjects(onPick) {
  const list = $('#subjects'), panel = $('#subject'), narrow = matchMedia('(max-width: 560px)');
  let open = null;
  const place = () => {
    if (narrow.matches && open) document.getElementById(`s-${open}`).after(panel); else list.after(panel);
  };
  const show = id => {
    open = id;
    for (const b of list.querySelectorAll('button[data-id]')) b.setAttribute('aria-expanded', b.dataset.id === id);
    panel.hidden = !id;
    place();
    const s = SUBJECTS.find(x => x.id === id);
    if (!s) return;
    const pick = q => () => onPick(q, s);
    const shown = s.show.map(([key, question]) => {
      const b = make('button', undefined, 'picture'), img = make('img');
      b.type = 'button';
      img.src = `/mini/${key}.svg`; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
      b.append(img, make('span', question));
      b.addEventListener('click', pick(question));
      return b;
    });
    const pictures = make('div', undefined, `pictures n${shown.length}`), more = make('div', undefined, 'more');
    pictures.append(...shown);
    more.append(...s.ask.map(q => { const b = make('button', q); b.type = 'button'; b.addEventListener('click', pick(q)); return b; }));
    panel.setAttribute('aria-label', s.name);
    panel.replaceChildren(pictures, more);
  };
  for (const group of new Set(SUBJECTS.map(s => s.group))) {
    const box = make('section');
    box.append(make('h3', group), ...SUBJECTS.filter(s => s.group === group).map(s => {
      const b = make('button', s.name);
      b.type = 'button'; b.id = `s-${s.id}`; b.dataset.id = s.id;
      b.setAttribute('aria-controls', 'subject');
      b.addEventListener('click', () => {
        const top = b.getBoundingClientRect().top;
        show(open === s.id ? null : s.id);
        scrollBy({ top: b.getBoundingClientRect().top - top, behavior: 'instant' }); // the name stays under the finger when a panel above it closes
      });
      return b;
    }));
    list.append(box);
  }
  narrow.addEventListener('change', place);
  show('human-body');
}

/* ---------- samples ---------- */
export function drawSamples() {
  $('#samples').replaceChildren(...samples.map(s => {
    const li = make('li'), a = make('a');
    a.href = `#/sample/${s.id}`;
    a.append(make('b', s.topic), make('small', s.about));
    li.append(a);
    return li;
  }));
}

/* ---------- saved lessons ---------- */
const FEW = 4;
let whole = false; // whether the long list is open
const day = t => (t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '');

function row(item, now) {
  const li = make('li', undefined, now ? 'now' : undefined), a = make('a'), x = make('button', 'Delete', 'plain');
  a.href = item.href;
  a.append(make('b', item.name.length > 90 ? `${item.name.slice(0, 88)}…` : item.name), make('small', [item.about, day(item.used)].filter(Boolean).join(', ')));
  if (item.total) a.append(bar(item.done, item.total));
  x.setAttribute('aria-label', `Delete ${item.name}`);
  // The first press arms the button, the second deletes.
  x.addEventListener('click', async () => {
    if (x.textContent === 'Delete') {
      x.textContent = 'Sure?'; x.setAttribute('aria-label', `Press again to delete ${item.name}`);
      setTimeout(() => { x.textContent = 'Delete'; x.setAttribute('aria-label', `Delete ${item.name}`); }, 3000);
      return;
    }
    const at = [...li.parentNode.children].indexOf(li);
    await store.remove(item.kind === 'course' ? 'courses' : 'lessons', item.id); await drawShelf();
    ($('#lessons').children[at]?.querySelector('a, button') ?? $('#import')).focus(); // the keyboard goes on from the same place
  });
  li.append(a);
  if (now) { const go = make('a', 'Continue', 'button'); go.href = item.go ?? item.href; go.setAttribute('aria-label', `Continue ${item.name}`); li.append(go); }
  li.append(x);
  return li;
}
// One mark for each lesson of a course, as a teacher ticks them off.
export function bar(done, total) {
  const b = make('span', undefined, 'marks');
  b.setAttribute('aria-hidden', 'true'); // the text next to it says the same
  b.append(...Array.from({ length: total }, (_, i) => make('i', undefined, i < done ? 'full' : undefined)));
  return b;
}

export async function drawShelf() {
  const { now, rest } = shelf(await store.all('lessons'), await store.all('courses'));
  const few = whole || rest.length <= FEW + 1 ? rest : rest.slice(0, FEW), list = $('#lessons');
  list.replaceChildren(...(now ? [row(now, true)] : []), ...few.map(i => row(i)));
  if (!now && !rest.length) list.append(make('li', 'Lessons you start are kept here, in this browser only.', 'empty'));
  if (few.length < rest.length) {
    const li = make('li'), b = make('button', `Show all ${rest.length + (now ? 1 : 0)}`, 'plain');
    b.addEventListener('click', async () => { whole = true; await drawShelf(); list.children[FEW + (now ? 1 : 0)]?.querySelector('a').focus(); });
    li.append(b); list.append(li);
  }
}
