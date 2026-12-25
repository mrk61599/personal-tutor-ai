// Turns what the student adds (photos, PDFs, slides, documents, links) into text and pictures, inside the browser.
const LIMIT = 400_000;

async function photo(blob) {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
}

async function pdf(buf) {
  const lib = await import('/vendor/pdfjs/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
  const doc = await lib.getDocument({ data: buf, isEvalSupported: false }).promise;
  let text = '';
  for (let p = 1; p <= doc.numPages && text.length < LIMIT; p++) {
    const { items } = await (await doc.getPage(p)).getTextContent();
    text += `\n[page ${p}]\n` + items.map(i => i.str + (i.hasEOL ? '\n' : '')).join('');
  }
  if (text.replace(/\[page \d+\]|\s/g, '').length > 40) return { text };
  // A scan has no text layer, so hand over pictures of the first pages.
  const images = [];
  for (let p = 1; p <= Math.min(3, doc.numPages); p++) {
    const page = await doc.getPage(p), base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 1280 / Math.max(base.width, base.height) });
    const canvas = Object.assign(document.createElement('canvas'), { width: viewport.width, height: viewport.height });
    await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
    images.push(canvas.toDataURL('image/jpeg', 0.85).split(',')[1]);
  }
  return { images, note: doc.numPages > 3 ? 'Scanned PDF: only the first 3 pages were read.' : '' };
}

async function office(buf, kind) {
  const { unzipSync, strFromU8 } = await import('/vendor/fflate/browser.js');
  const want = kind === 'pptx' ? /^ppt\/slides\/slide(\d+)\.xml$/ : /^word\/document\.xml$/;
  let total = 0;
  const files = unzipSync(new Uint8Array(buf), { filter: f => want.test(f.name) && (total += f.originalSize) < 60_000_000 });
  return {
    text: Object.entries(files).sort((a, b) => (want.exec(a[0])[1] ?? 0) - (want.exec(b[0])[1] ?? 0)).map(([name, data]) => {
      const xml = new DOMParser().parseFromString(strFromU8(data), 'application/xml');
      const paras = [...xml.getElementsByTagName(kind === 'pptx' ? 'a:p' : 'w:p')]
        .map(p => [...p.getElementsByTagName(kind === 'pptx' ? 'a:t' : 'w:t')].map(t => t.textContent).join('')).filter(Boolean);
      return (kind === 'pptx' ? `[slide ${want.exec(name)[1]}]\n` : '') + paras.join('\n');
    }).join('\n\n'),
  };
}

export async function readFile(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  let out;
  if (file.type.startsWith('image/')) out = { images: [await photo(file)] };
  else if (file.type === 'application/pdf' || ext === 'pdf') out = await pdf(await file.arrayBuffer());
  else if (ext === 'pptx' || ext === 'docx') out = await office(await file.arrayBuffer(), ext);
  else if (file.type.startsWith('text/') || ['md', 'txt', 'csv', 'tex'].includes(ext)) out = { text: await file.text() };
  else throw new Error(`${file.name}: use a photo, PDF, .pptx, .docx or text file.`);
  if (!out.images?.length && !out.text?.trim()) throw new Error(`${file.name}: no readable text found.`);
  return { name: file.name, text: (out.text ?? '').slice(0, LIMIT), images: out.images ?? [], note: out.note };
}

export async function readLink(url, post) {
  const r = await post('/api/fetch', { url });
  if (r.kind === 'text') {
    if (!r.text.trim()) throw new Error('No readable text on that page.');
    return { name: r.title || url, text: r.text.slice(0, LIMIT), images: [] };
  }
  const bytes = Uint8Array.from(atob(r.data), c => c.charCodeAt(0));
  return readFile(new File([bytes], r.name, { type: r.type }));
}
