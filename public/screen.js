// Keeps the board and the answer field in view while the keyboard of a phone is open.
// Android makes the page smaller by itself. An iPhone lays the keyboard over the page, so the height is measured here.
const view = window.visualViewport, root = document.documentElement;
let full = 0, wide = 0;
const typing = () => document.activeElement?.matches?.('#answer');
function fit() {
  if (view.scale > 1.05) return; // the student has zoomed in: leave the page alone
  if (innerWidth !== wide) { wide = innerWidth; full = 0; } // turned round
  full = Math.max(full, view.height);
  const keys = typing() && matchMedia('(pointer: coarse)').matches && view.height < full * 0.8;
  root.style.setProperty('--screen', `${Math.round(view.height)}px`);
  root.classList.toggle('keys', keys);
  if (keys) scrollTo(0, 0);
}
if (view) {
  view.addEventListener('resize', fit);
  document.addEventListener('focusin', fit);
  document.addEventListener('focusout', () => setTimeout(fit, 100));
  fit();
}
