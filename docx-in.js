// Word in: prepares a .docx so that the renderer shows Hebrew the way Word does, and reads it as pages of HTML.
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const HEB = /[\u0590-\u05FF\uFB1D-\uFB4F]/;
const kids = (e, n) => (e ? [...e.children].filter((c) => c.namespaceURI === W && c.localName === n) : []);
const kid = (e, n) => kids(e, n)[0];
const all = (e, n) => [...e.getElementsByTagNameNS(W, n)];
const val = (e, a = 'val') => (e ? e.getAttributeNS(W, a) ?? e.getAttribute('w:' + a) : null);
const on = (e) => !!e && !/^(0|false|off|none)$/i.test(val(e) ?? '1');
const make = (doc, n, attrs = {}) => { const e = doc.createElementNS(W, 'w:' + n); for (const k in attrs) e.setAttributeNS(W, 'w:' + k, attrs[k]); return e; };
/** The schema fixes the order of properties; the renderer does not care, so new ones simply go last. */
const put = (parent, n, attrs) => { kids(parent, n).forEach((x) => x.remove()); const e = make(parent.ownerDocument, n, attrs); parent.append(e); return e; };

const LETTERS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'], TENS = ['י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'], HUND = ['ק', 'ר', 'ש', 'ת'];
export function hebrewNumber(n) {
  let s = '';
  while (n >= 500) { s += 'ת'; n -= 400; }
  if (n >= 100) { s += HUND[Math.floor(n / 100) - 1]; n %= 100; }
  if (n === 15) return s + 'טו';
  if (n === 16) return s + 'טז';
  if (n >= 10) { s += TENS[Math.floor(n / 10) - 1]; n %= 10; }
  return s + (n ? LETTERS[n - 1] : '');
}
const roman = (n) => [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']].reduce((s, [v, t]) => { while (n >= v) { s += t; n -= v; } return s; }, '');
const latin = (n) => String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.ceil(n / 26));
export function numeral(n, fmt) {
  switch (fmt) {
    case 'hebrew1': case 'hebrew2': return hebrewNumber(n);
    case 'lowerLetter': return latin(n);
    case 'upperLetter': return latin(n).toUpperCase();
    case 'lowerRoman': return roman(n).toLowerCase();
    case 'upperRoman': return roman(n);
    case 'decimalZero': return String(n).padStart(2, '0');
    case 'none': return '';
    default: return String(n);
  }
}
/** Word's bullets sit in symbol fonts, on private code points. */
const BULLET = { '\uF0B7': '•', '\uF0A7': '▪', '\uF0D8': '◄', '\uF0FC': '✓', '\uF076': '•', '\uF0A8': '□', o: '○', '§': '▪', 'ü': '✓' };

export async function prepare(data) {
  const zip = await JSZip.loadAsync(data);
  if (!zip.file('word/document.xml')) throw new Error('not-docx');
  const P = new DOMParser(), S = new XMLSerializer(), parts = {};
  const read = async (n) => { const f = zip.file(n); return f ? (parts[n] = P.parseFromString(await f.async('string'), 'application/xml')) : null; };
  const doc = await read('word/document.xml'), styles = await read('word/styles.xml'), numbering = await read('word/numbering.xml');
  const extra = [];
  for (const n of Object.keys(zip.files)) if (/^word\/(header|footer|footnotes|endnotes)\d*\.xml$/.test(n)) extra.push([n, await read(n)]);
  const text = all(doc, 't').map((t) => t.textContent).join('');
  const letters = (text.match(/\p{L}/gu) || []).length, hebrew = letters > 0 && (text.match(/[\u05D0-\u05EA]/g) || []).length / letters > 0.4;

  // Hebrew takes its font, size and weight from the "complex script" attributes, which the renderer ignores.
  const themeFont = (t) => (/major|minor/.test(t || '') ? 'Arial' : t);
  const cs = (rPr, style) => {
    const f = kid(rPr, 'rFonts');
    if (f) {
      const name = val(f, 'cs') || (val(f, 'cstheme') ? themeFont(val(f, 'cstheme')) : null);
      if (name) { for (const a of ['asciiTheme', 'hAnsiTheme']) f.removeAttributeNS(W, a); f.setAttributeNS(W, 'w:ascii', name); f.setAttributeNS(W, 'w:hAnsi', name); }
    }
    const z = kid(rPr, 'szCs');
    if (z) put(rPr, 'sz', { val: val(z) }); else if (!style) kids(rPr, 'sz').forEach((x) => x.remove());
    for (const [c, l] of [['bCs', 'b'], ['iCs', 'i']]) {
      const v = kid(rPr, c);
      if (v) put(rPr, l, { val: on(v) ? '1' : '0' }); else if (!style) kids(rPr, l).forEach((x) => x.remove());
    }
  };
  if (hebrew && styles) all(styles, 'rPr').forEach((r) => cs(r, true));

  // Styles, followed up their chain.
  const byId = new Map(styles ? all(styles, 'style').map((s) => [val(s, 'styleId'), s]) : []);
  const normal = styles && all(styles, 'style').find((s) => val(s, 'type') === 'paragraph' && val(s, 'default') === '1');
  const chain = (p) => {
    const out = [kid(p, 'pPr')];
    let s = byId.get(val(kid(kid(p, 'pPr'), 'pStyle'))) || normal;
    for (let i = 0; s && i < 12; i++) { out.push(kid(s, 'pPr')); s = byId.get(val(kid(s, 'basedOn'))); }
    if (styles) out.push(kid(kid(kid(styles.documentElement, 'docDefaults'), 'pPrDefault'), 'pPr'));
    return out.filter(Boolean);
  };
  const eff = (c, n) => c.map((x) => kid(x, n)).find(Boolean);

  // Numbers of paragraphs, written out: the renderer leaves them to the style sheet, where they cannot be read.
  const abs = new Map(numbering ? all(numbering, 'abstractNum').map((a) => [val(a, 'abstractNumId'), a]) : []), nums = new Map(), count = {};
  if (numbering) for (const n of all(numbering, 'num')) {
    const a = abs.get(val(kid(n, 'abstractNumId'))), lv = {};
    if (!a) continue;
    kids(a, 'lvl').forEach((l) => { lv[val(l, 'ilvl')] = l; });
    const start = {};
    kids(n, 'lvlOverride').forEach((o) => { const i = val(o, 'ilvl'); if (kid(o, 'lvl')) lv[i] = kid(o, 'lvl'); if (kid(o, 'startOverride')) start[i] = +val(kid(o, 'startOverride')); });
    nums.set(val(n, 'numId'), { lv, start, key: Object.keys(start).length ? 'n' + val(n, 'numId') : 'a' + val(kid(n, 'abstractNumId')) });
  }
  const numberOf = (c) => {
    const np = c.map((x) => kid(x, 'numPr')).find((x) => x && kid(x, 'numId')), id = val(kid(np, 'numId'));
    if (!np || id === '0' || !nums.has(id)) return null;
    const { lv, start, key } = nums.get(id);
    const own = c.map((x) => kid(x, 'numPr')).map((x) => val(kid(x, 'ilvl'))).find((x) => x != null), i = +(own ?? 0), l = lv[i];
    if (!l) return null;
    const cnt = count[key] ??= {}, first = (k) => start[k] ?? +(val(kid(lv[k], 'start')) ?? 1);
    cnt[i] = (cnt[i] ?? first(i) - 1) + 1;
    for (const k in cnt) if (+k > i) delete cnt[k];
    const fmt = val(kid(l, 'numFmt')) || 'decimal', t = val(kid(l, 'lvlText')) ?? '';
    const label = fmt === 'bullet' ? (BULLET[t] ?? (/[\uE000-\uF8FF]/.test(t) || !t ? '•' : t))
      : t.replace(/%(\d)/g, (_, d) => numeral(cnt[d - 1] ??= first(d - 1), kid(l, 'isLgl') ? 'decimal' : val(kid(lv[d - 1], 'numFmt')) || 'decimal'));
    return { label, l };
  };

  for (const [name, x] of [['word/document.xml', doc], ...extra]) {
    if (!x) continue;
    for (const p of all(x, 'p')) {
      const c = chain(p), bidi = on(eff(c, 'bidi')), n = name === 'word/document.xml' ? numberOf(c) : null;
      let pPr = kid(p, 'pPr');
      const ensure = () => { if (!pPr) { pPr = make(x, 'pPr'); p.prepend(pPr); } return pPr; };
      // In a right-to-left paragraph "left" means the side where lines begin, which is the right.
      const jc = val(eff(c, 'jc'));
      if (bidi) put(ensure(), 'jc', { val: /^(right|end)$/.test(jc) ? 'left' : /^(center|both|distribute)$/.test(jc) ? (jc === 'center' ? 'center' : 'both') : 'right' });
      if (n) {
        ensure();
        const lp = kid(n.l, 'pPr'), ind = kid(pPr, 'ind') || c.slice(1).map((q) => kid(q, 'ind')).find(Boolean) || kid(lp, 'ind');
        const own = kid(lp, 'ind');
        if (ind || own) { const m = {}; for (const e of [own, ind]) if (e) for (const a of e.attributes) m[a.localName] = a.value; put(pPr, 'ind', m); }
        kids(pPr, 'numPr').forEach((q) => q.remove());
        put(pPr, 'numPr', {}).append(make(x, 'numId', { val: '0' }));
        const r = make(x, 'r'), rp = make(x, 'rPr'), t = make(x, 't'), first = kid(p, 'r') && kid(kid(p, 'r'), 'rPr');
        if (first) for (const e of first.children) if (/^(rFonts|sz|szCs|b|bCs|color)$/.test(e.localName)) rp.append(e.cloneNode(true));
        const lr = kid(n.l, 'rPr');
        if (lr) for (const e of lr.children) if (/^(b|bCs|color|sz|szCs)$/.test(e.localName)) { kids(rp, e.localName).forEach((q) => q.remove()); rp.append(e.cloneNode(true)); }
        if (bidi) rp.append(make(x, 'rtl'));
        t.textContent = '\uE010' + n.label + '\uE011'; t.setAttribute('xml:space', 'preserve');   // the mark lets the page builder place it
        r.append(rp, t);
        const after = kid(p, 'pPr');
        after.after(r);
        if ((val(kid(n.l, 'suff')) || 'tab') === 'space') { const s = make(x, 't'); s.setAttribute('xml:space', 'preserve'); s.textContent = ' '; r.append(s); }
      }
    }
    for (const r of all(x, 'r')) {
      const t = kids(r, 't').map((q) => q.textContent).join('');
      let rPr = kid(r, 'rPr');
      const rtl = on(kid(rPr, 'rtl')) || on(kid(rPr, 'cs'));
      if (rPr && (rtl || (hebrew && HEB.test(t)))) cs(rPr, !rtl);
      if (hebrew && rPr && !rtl && !HEB.test(t)) { const f = kid(rPr, 'rFonts'); if (f && val(f, 'cs') && !val(f, 'ascii')) cs(rPr, true); }
    }
    // Page numbers: a mark that is filled in when the pages are known.
    if (/header|footer/.test(name)) {
      const mark = (ins) => (/^\s*NUMPAGES|^\s*SECTIONPAGES/.test(ins) ? '\uE002' : /^\s*PAGE\b/.test(ins) ? '\uE001' : null);
      for (const f of all(x, 'fldSimple')) { const m = mark(val(f, 'instr') || ''); if (m) { const t = all(f, 't'); t.forEach((q, i) => { q.textContent = i ? '' : m; }); } }
      for (const p of all(x, 'p')) {
        let ins = '', st = 0, m = null, done = false, old = [];
        for (const r of all(p, 'r')) for (const e of [...r.children]) {
          if (e.localName === 'fldChar') { const k = val(e, 'fldCharType'); if (k === 'begin') { ins = ''; st = 1; done = false; m = null; old = [e]; } else if (k === 'separate') { st = 2; m = mark(ins); old.push(e); } else {
              m ??= mark(ins);
              if (m && !done) { const t = make(x, 't'); t.textContent = m; e.after(t); }
              if (m) [...old, e].forEach((q) => q.remove());   // plain text from here on: a field would hide it
              st = 0; m = null;
            } }
          else if (e.localName === 'instrText' && st === 1) { ins += e.textContent; old.push(e); }
          else if (e.localName === 't' && st === 2 && m) { e.textContent = done ? '' : m; done = true; }
        }
      }
    }
  }
  for (const n in parts) if (parts[n]) zip.file(n, S.serializeToString(parts[n]));
  return { blob: await zip.generateAsync({ type: 'blob' }), hebrew, tables: all(doc, 'tbl').map((t) => on(kid(kid(t, 'tblPr'), 'bidiVisual'))) };
}
