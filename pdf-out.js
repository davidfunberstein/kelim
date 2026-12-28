// PDF out: takes laid-out HTML and writes it as real text, lines and pictures, not as a photograph of the page.
const PT = 72 / 96;
const RTL = /[\u0590-\u05FF\uFB1D-\uFB4F]/, STRONG = /[\p{L}\p{N}]/u, MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«' };
const FONTS = { arial: 'Arimo', times: 'Tinos', david: 'David', mono: 'Cousine' };
/** Which of the bundled families stands in for a font name. */
export function family(name) {
  const n = (name || '').toLowerCase();
  if (/david|דוד/.test(n)) return FONTS.david;
  if (/courier|consol|mono|menlo/.test(n)) return FONTS.mono;
  if (/times|frank|narkis|hadas|serif(?!.*sans)|cambria|georgia|garamond|book|miriam|tinos/.test(n) && !/sans/.test(n)) return FONTS.times;
  return FONTS.arial;
}
export const FACES = { Arimo: ['R', 'B', 'I', 'BI'], Tinos: ['R', 'B', 'I', 'BI'], David: ['R', 'B'], Cousine: ['R'] };
export const fontCss = () => Object.entries(FACES).flatMap(([f, v]) => v.map((x) => `@font-face{font-family:"${f}";font-weight:${x.includes('B') ? 700 : 400};font-style:${x.includes('I') ? 'italic' : 'normal'};src:url(fonts/${f}-${x}.ttf)}`)).join('\n');

export class Writer {
  static async create() {
    const w = new Writer();
    w.pdf = await PDFLib.PDFDocument.create(); w.pdf.registerFontkit(fontkit); w.fonts = {}; w.chars = {}; w.images = new Map();
    return w;
  }
  async font(fam, bold, italic) {
    const v = FACES[fam]; let k = (bold ? 'B' : '') + (italic ? 'I' : '') || 'R';
    if (!v.includes(k)) k = bold && v.includes('B') ? 'B' : 'R';
    const id = fam + '-' + k;
    if (!this.fonts[id]) this.fonts[id] = (async () => {
      const b = await (await fetch(`fonts/${id}.ttf`)).arrayBuffer(), f = await this.pdf.embedFont(b, { subset: true });
      f.has = new Set(f.getCharacterSet()); return f;
    })();
    return this.fonts[id];
  }
  async image(src) {
    if (!this.images.has(src)) this.images.set(src, (async () => {
      const blob = await (await fetch(src)).blob(), b = new Uint8Array(await blob.arrayBuffer());
      try {
        if (b[0] === 0xff && b[1] === 0xd8) return await this.pdf.embedJpg(b);
        if (b[0] === 0x89 && b[1] === 0x50) return await this.pdf.embedPng(b);
      } catch { /* drawn again below */ }
      const i = await createImageBitmap(blob), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0);
      return this.pdf.embedPng(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer());
    })().catch(() => null));
    return this.images.get(src);
  }
  save() { return this.pdf.save(); }
}
const color = (s) => { const m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+))?/.exec(s || ''); return m ? { c: PDFLib.rgb(m[1] / 255, m[2] / 255, m[3] / 255), a: m[4] == null ? 1 : +m[4] } : { a: 0 }; };

/** Everything visible inside a node, in px from the origin: text runs, boxes, lines and pictures. */
export function collect(root, ox, oy) {
  const out = [], range = document.createRange();
  const box = (r) => ({ x: r.left - ox, y: r.top - oy, w: r.width, h: r.height });
  const walk = (n) => {
    if (n.nodeType === 3) return text(n);
    if (n.nodeType !== 1 || /^(STYLE|SCRIPT)$/.test(n.tagName)) return;
    const cs = getComputedStyle(n);
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    if (n.tagName === 'IMG') { const b = box(n.getBoundingClientRect()); if (b.w > 0) out.push({ t: 'img', src: n.currentSrc || n.src, ...b }); return; }
    for (const r of cs.display === 'inline' ? n.getClientRects() : [n.getBoundingClientRect()]) {
      const b = box(r), bg = color(cs.backgroundColor);
      if (bg.a > 0 && b.w > 0 && b.h > 0 && n !== root) out.push({ t: 'box', fill: bg.c, a: bg.a, ...b });
      for (const [s, x, y, w, h] of [['Top', b.x, b.y, b.w, 0], ['Bottom', b.x, b.y + b.h, b.w, 0], ['Left', b.x, b.y, 0, b.h], ['Right', b.x + b.w, b.y, 0, b.h]]) {
        const k = parseFloat(cs[`border${s}Width`]), st = cs[`border${s}Style`], q = color(cs[`border${s}Color`]);
        if (k > 0 && !/none|hidden/.test(st) && q.a > 0 && (w || h)) out.push({ t: 'line', x, y, w, h, k, c: q.c, dash: /dash|dot/.test(st) });
      }
    }
    for (const c of n.childNodes) walk(c);
  };
  const text = (n) => {
    const s = n.data;
    if (!s.trim()) return;
    const cs = getComputedStyle(n.parentElement), col = color(cs.color), size = parseFloat(cs.fontSize), fam = family(cs.fontFamily.split(',')[0].replace(/["']/g, '')), bold = +cs.fontWeight >= 600, italic = cs.fontStyle !== 'normal';
    const deco = []; for (let e = n.parentElement; e && e !== root; e = e.parentElement) { const d = getComputedStyle(e); if (/underline/.test(d.textDecorationLine)) deco.push('u'); if (/line-through/.test(d.textDecorationLine)) deco.push('s'); if (d.display !== 'inline') break; }
    let run = null;
    const flush = () => { if (run && run.s.trim()) out.push({ t: 'text', ...run, size, fam, bold, italic, c: col.c, deco: [...new Set(deco)] }); run = null; };
    for (let i = 0; i < s.length;) {
      const ch = String.fromCodePoint(s.codePointAt(i)), len = ch.length;
      if (/[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(ch)) { if (run && /[\u0591-\u05C7]/.test(ch)) run.s += ch; i += len; continue; }   // points travel with their letter
      range.setStart(n, i); range.setEnd(n, i + len);
      const r = range.getClientRects(), q = r[r.length - 1]; i += len;
      if (!q || (!q.width && ch !== ' ')) { continue; }
      const x = q.left - ox, y = q.top - oy, e = x + q.width, same = run && Math.abs(run.y - y) < 2 && Math.abs(run.h - q.height) < 2;
      if (/\s/.test(ch)) { if (same && run) run.gap = true; flush(); continue; }
      const kind = RTL.test(ch) ? 'r' : STRONG.test(ch) ? 'l' : 'n';
      // Going left or right on the screen tells the direction, also for signs that have none of their own.
      const dir = !same ? null : Math.abs(e - run.x) < 1.5 && !(Math.abs(x - run.e) < 0.05) ? 'r' : Math.abs(x - run.e) < 1.5 ? 'l' : null;
      if (same && dir && (run.dir === dir || !run.dir) && (kind === 'n' || run.kind === 'n' || kind === run.kind) && [kind, run.kind].every((k) => k === 'n' || k === dir)) {
        run.s += ch; run.dir = dir; if (kind !== 'n') run.kind = kind; run.x = Math.min(run.x, x); run.e = Math.max(run.e, e);
      } else { flush(); run = { s: ch, x, e, y, h: q.height, kind, dir: null, base: cs.direction }; }
    }
    flush();
  };
  walk(root);
  return out;
}

/** Draws collected items on a page. top: where the page begins in the flow, px. */
export async function draw(w, page, items, top, scale = PT, dx = 0) {
  const H = page.getHeight(), X = (x) => dx + x * scale, Y = (y) => H - (y - top) * scale;
  for (const i of items) {
    if (i.t === 'box') page.drawRectangle({ x: X(i.x), y: Y(i.y + i.h), width: i.w * scale, height: i.h * scale, color: i.fill, opacity: i.a });
    else if (i.t === 'line') page.drawLine({ start: { x: X(i.x), y: Y(i.y) }, end: { x: X(i.x + i.w), y: Y(i.y + i.h) }, thickness: Math.max(0.4, i.k * scale), color: i.c, dashArray: i.dash ? [2, 2] : undefined });
    else if (i.t === 'img') { const m = await w.image(i.src); if (m) page.drawImage(m, { x: X(i.x), y: Y(i.y + i.h), width: i.w * scale, height: i.h * scale }); }
    else await word(w, page, i, X, Y, scale);
  }
}
async function word(w, page, i, X, Y, scale) {
  const rtl = i.kind === 'r' || (i.kind === 'n' && (i.dir === 'r' || (!i.dir && i.base === 'rtl')));
  let s = rtl ? [...i.s].map((c) => MIRROR[c] ?? c).join('') : i.s;
  if (rtl && i.kind === 'n') s = [...s].reverse().join('');
  let f = await w.font(i.fam, i.bold, i.italic);
  if ([...s].some((c) => !f.has.has(c.codePointAt(0)))) { const g = await w.font('Arimo', i.bold, i.italic); if ([...s].every((c) => g.has.has(c.codePointAt(0)))) f = g; else s = [...s].map((c) => (g.has.has(c.codePointAt(0)) ? c : '□')).join(''), f = g; }
  const size = i.size * scale, want = (i.e - i.x) * scale;
  // Hebrew is laid out by the font engine from right to left, so signs inside a Hebrew word must not be turned twice.
  const { ascent, descent } = metrics(f), line = (ascent - descent) * size, base = Y(i.y) - ((i.h * scale) - line) / 2 - ascent * size;
  const width = f.widthOfTextAtSize(s, size), sx = width > 0 ? want / width : 1;
  const { pushGraphicsState, popGraphicsState, concatTransformationMatrix } = PDFLib;
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(sx > 0.8 && sx < 1.25 ? sx : 1, 0, 0, 1, X(i.x), base));
  page.drawText(s, { x: 0, y: 0, size, font: f, color: i.c });
  page.pushOperators(popGraphicsState());
  for (const d of i.deco) { const y = base + (d === 'u' ? -0.12 : 0.28) * size; page.drawLine({ start: { x: X(i.x), y }, end: { x: X(i.x) + want, y }, thickness: size / 18, color: i.c }); }
}
const metrics = (f) => (f.m ??= (() => { const k = f.embedder.font, u = k.unitsPerEm; return { ascent: k.ascent / u, descent: k.descent / u }; })());
