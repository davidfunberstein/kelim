// Reads text from pictures and scans, inside the phone.
const HEB = /[\u05D0-\u05EA]/;
let worker, tell = () => {};
export async function reader(say) {
  tell = say || (() => {});
  const at = (f) => new URL(f, document.baseURI).href;
  return worker ??= await Tesseract.createWorker('heb+eng', 1, { workerPath: at('lib/tess-worker.min.js'), corePath: at('lib/ocr'), langPath: at('lib/ocr'), workerBlobURL: false, gzip: true, cacheMethod: 'none', logger: (m) => { if (m.status === 'recognizing text') tell(m.progress); } });
}
/** canvas -> { paragraphs: [{ s, rtl, sure }], words: [{ s, x, y, e, b }] } */
export async function read(canvas, say) {
  const w = await reader(say), { data } = await w.recognize(canvas, {}, { text: true, blocks: true });
  const ps = [], words = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) {
    let s = '', c = 0, n = 0, last = null;
    const end = () => { if (s) ps.push({ s, rtl: HEB.test(s), b: false, h: 0, sure: c / n }); s = ''; c = n = 0; };
    const w = p.bbox.x1 - p.bbox.x0;
    for (const l of p.lines || []) {
      // A line that stopped early closed its paragraph.
      if (last && (HEB.test(s) ? last.x0 - p.bbox.x0 : p.bbox.x1 - last.x1) > w * 0.25) end();
      for (const x of l.words || []) { const t = x.text.replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim(); if (!t || x.confidence < 15) continue; s += (s ? ' ' : '') + t; c += x.confidence; n++; words.push({ s: t, x: x.bbox.x0, y: x.bbox.y0, e: x.bbox.x1, b: x.bbox.y1 }); }
      last = l.bbox;
    }
    end();
  }
  return { paragraphs: ps, words };
}
export async function rest() { const w = worker; worker = null; if (w) await w.terminate(); }
