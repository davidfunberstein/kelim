// The conversions. Each takes files and gives back finished files; everything happens on the phone.
import { Writer, wordPages, htmlPages, A4 } from './pages.js';
import { prepare } from './docx-in.js';
import * as P from './pdf-in.js';
import * as O from './ocr.js';
import * as M from './media.js';
import { bitmap, b64 } from './img.js';
export { b64 };

const HEB = /[\u05D0-\u05EA]/;
const KINDS = { pdf: /\.pdf$/, word: /\.docx$/, image: /\.(jpe?g|jfif|png|webp|gif|bmp|heic|heif|avif|tiff?)$/, text: /\.(md|markdown|txt|html?|csv)$/,
  video: /\.(mp4|mov|m4v|avi|mkv|webm|3gp|wmv|mts|m2ts|ts|mpe?g|flv)$/, audio: /\.(mp3|m4a|aac|wav|og[ga]|opus|amr|flac|wma|3ga|caf|aiff?)$/, office: /\.(xlsx|pptx|docm|xlsm|pptm|od[tsp]|epub)$/, packed: /\.(zip|rar|7z|gz|xz|bz2|apk)$/ };
/** A document whose pages were chosen is treated as the PDF that it will become. */
export const kindOf = (f) => (f.cut ? 'pdf' : ownKind(f));
const ownKind = (f) => {
  const n = f.name.toLowerCase(), t = f.type || '';
  if (/^audio\//.test(t) && /\.(webm|mp4|3gp)$/.test(n)) return 'audio';
  for (const k in KINDS) if (KINDS[k].test(n)) return k;
  return t === 'application/pdf' ? 'pdf' : /wordprocessingml/.test(t) ? 'word' : (/^(image|video|audio|text)\//.exec(t) || [, 'other'])[1];
};
export const base = (n) => n.replace(/\.[^.]+$/, '');
const MIME = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', md: 'text/markdown', txt: 'text/plain', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', zip: 'application/zip' };
const out = (name, ext, parts, note = '') => ({ name: `${name}.${ext}`, blob: new Blob([].concat(parts), { type: MIME[ext] }), note });
const buf = (f) => f.arrayBuffer().then((b) => new Uint8Array(b));

const many = (n) => (n === 1 ? 'עמוד אחד' : `${n} עמודים`);
export class Stopped extends Error {}
/** ctx: { say(fraction), alive() } */
const step = (ctx, i, n) => (f) => { if (!ctx.alive()) throw new Stopped(); ctx.say((i + Math.min(1, f)) / n); };
const breathe = () => new Promise((r) => setTimeout(r));

// ---- pictures ----
async function canvasOf(f, max = 4096) {
  const i = await bitmap(f), k = Math.min(1, max / Math.max(i.width, i.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(i.width * k)); c.height = Math.max(1, Math.round(i.height * k));
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(i, 0, 0, c.width, c.height); i.close?.();
  return c;
}
const pack = (c, ext, q = 0.88) => new Promise((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error('memory'))), MIME[ext], q));

// ---- text of anything ----
const isHtml = (f) => /\.html?$/i.test(f.name) || f.type === 'text/html';
const clean = (h) => { const d = new DOMParser().parseFromString(h, 'text/html'); d.querySelectorAll('script,style,iframe,object,embed,link,meta,base,form').forEach((e) => e.remove()); for (const e of d.querySelectorAll('*')) for (const a of [...e.attributes]) if (/^on/i.test(a.name) || (/^(src|href|srcset|poster|background|action)$/i.test(a.name) && !/^(data:image\/|#)/i.test(a.value) && !(a.name === 'href' && /^https?:/i.test(a.value)))) e.removeAttribute(a.name); return d.body.innerHTML; };
const esc = (s) => s.replace(/[&<>]/g, (c) => '&#' + c.charCodeAt(0) + ';');
async function textOf(f) { const b = await buf(f); try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder(b[0] === 0xff || b[0] === 0xfe ? 'utf-16' : 'windows-1255').decode(b); } }
const isMd = (f) => /\.(md|markdown)$/i.test(f.name) || f.type === 'text/markdown';
async function htmlOf(f) {
  const t = await textOf(f);
  if (isHtml(f)) return clean(t);
  if (/\.csv$/i.test(f.name)) return '<table>' + csv(t).map((r, i) => '<tr>' + r.map((c) => (i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join('') + '</tr>').join('') + '</table>';
  if (isMd(f)) return clean(marked.parse(t));
  return t.split(/\r?\n/).map((l) => `<p>${esc(l) || '&nbsp;'}</p>`).join('');
}
export function csv(t) {
  const rows = [[]]; let c = '', q = false; const sep = (t.split('\n')[0].match(/;/g) || []).length > (t.split('\n')[0].match(/,/g) || []).length ? ';' : t.split('\n')[0].includes('\t') ? '\t' : ',';
  for (let i = 0; i < t.length; i++) { const x = t[i]; if (q) { if (x === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += x; } else if (x === '"' && !c) q = true; else if (x === sep) { rows.at(-1).push(c); c = ''; } else if (x === '\n') { rows.at(-1).push(c.replace(/\r$/, '')); c = ''; rows.push([]); } else c += x; }
  rows.at(-1).push(c); return rows.filter((r) => r.some((x) => x.trim()));
}
/** A PDF or picture as paragraphs. Pages without text are read from their picture. */
async function parasOf(f, say) {
  if (kindOf(f) === 'image') { const r = await O.read(await canvasOf(f, 3000), say); if (!r.paragraphs.length) throw new Error('no-text'); return { paras: r.paragraphs, read: 1 }; }
  const pdf = await P.open(await buf(f)), pages = [], scans = {};
  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      const pg = await pdf.getPage(i), l = await P.lines(pg), n = l.reduce((k, x) => k + x.s.replace(/[^\p{L}\p{N}]/gu, '').length, 0);
      if (n >= 12) pages.push(l); else { pages.push([]); scans[i - 1] = (await O.read(await P.picture(pg, 2480), (q) => say((i - 1 + q) / pdf.numPages))).paragraphs; }
      pg.cleanup(); say(i / pdf.numPages); await breathe();
    }
    const paras = P.paragraphs(pages);
    for (const i in scans) paras.push(...scans[i].map((p) => ({ ...p, page: +i })));
    if (!paras.length) throw new Error('no-text');
    return { paras: paras.map((p, i) => [p, i]).sort((a, b) => a[0].page - b[0].page || a[1] - b[1]).map((x) => x[0]), read: Object.keys(scans).length };
  } finally { pdf.destroy(); }
}
const ocrNote = (n) => (n ? 'טקסט מסריקה, כדאי לבדוק מול המקור' : '');

// ---- Word out ----
const run = (s, o = {}) => new docx.TextRun({ text: s, font: { ascii: 'David', hAnsi: 'David', cs: 'David', eastAsia: 'David' }, ...o, ...(o.bold ? { boldComplexScript: true } : {}), ...(o.italics ? { italicsComplexScript: true } : {}), ...(HEB.test(s) ? { rightToLeft: true } : {}) });
/** Hebrew and English in one line go to separate runs, as Word itself writes them. */
const runs = (s, o) => (HEB.test(s) ? s.split(/([A-Za-z][A-Za-z0-9 .,&'()/:@_-]*[A-Za-z0-9])/).filter(Boolean) : [s]).map((x) => run(x, o));
const para = (kids, rtl, o = {}) => new docx.Paragraph({ children: kids, bidirectional: rtl, spacing: { after: 120, line: 320 }, ...o });
const H = () => [docx.HeadingLevel.HEADING_1, docx.HeadingLevel.HEADING_2, docx.HeadingLevel.HEADING_3, docx.HeadingLevel.HEADING_4, docx.HeadingLevel.HEADING_5, docx.HeadingLevel.HEADING_6];
async function docxOf(children) {
  const st = (size) => ({ run: { size, sizeComplexScript: size, bold: true, boldComplexScript: true, color: '000000', font: 'David' }, paragraph: { spacing: { before: 240, after: 120 }, keepNext: true } });
  const d = new docx.Document({ creator: '', styles: { default: { document: { run: { font: 'David', size: 24, sizeComplexScript: 24 } }, heading1: st(32), heading2: st(28), heading3: st(26), heading4: st(24), heading5: st(24), heading6: st(24) } }, sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } }, children }] });
  return docx.Packer.toBlob(d);
}
const wordParas = (ps) => ps.flatMap((p) => p.table ? [grid(p.table.map((r) => r.map((c) => runs(c))), p.rtl), para([], p.rtl)] : para(runs(p.s, { bold: p.b || !!p.h }), p.rtl, { ...(p.h ? { heading: H()[p.h - 1] } : {}), ...(p.center ? { alignment: docx.AlignmentType.CENTER } : {}) }));
function grid(rows, R) {
  const w = Math.max(...rows.map((r) => r.length)), cw = Math.floor(9600 / w);
  return new docx.Table({ visuallyRightToLeft: R, width: { size: cw * w, type: docx.WidthType.DXA }, columnWidths: Array(w).fill(cw), rows: rows.map((r) => new docx.TableRow({ children: Array.from({ length: w }, (_, i) => new docx.TableCell({ width: { size: cw, type: docx.WidthType.DXA }, margins: { top: 60, bottom: 60, left: 100, right: 100 }, children: [para(r[i] || [], R, { spacing: { after: 0 } })] })) })) });
}
/** HTML (from Markdown, a text file or a web page) -> Word paragraphs and tables. */
function wordHtml(html) {
  const root = new DOMParser().parseFromString(html, 'text/html').body, res = [];
  const inl = (n, o = {}) => [...n.childNodes].flatMap((c) => {
    if (c.nodeType === 3) { const s = c.data.replace(/\s+/g, ' '); return s ? runs(s, o) : []; }
    if (c.nodeType !== 1 || /^(UL|OL|TABLE|IMG)$/.test(c.tagName)) return [];
    if (c.tagName === 'BR') return [new docx.TextRun({ break: 1 })];
    const k = { ...o }; if (/^(STRONG|B)$/.test(c.tagName)) k.bold = true; if (/^(EM|I)$/.test(c.tagName)) k.italics = true; if (/^(DEL|S)$/.test(c.tagName)) k.strike = true; if (/^(U|A)$/.test(c.tagName)) k.underline = {}; if (c.tagName === 'CODE') k.font = 'Courier New';
    return inl(c, k);
  });
  const rtl = (n) => { const m = n.textContent.match(/\p{L}/u); return !!m && HEB.test(m[0]); };
  const walk = (n, lvl = 0) => { for (const c of n.children) {
    const t = c.tagName, h = /^H([1-6])$/.exec(t);
    if (h) res.push(para(inl(c), rtl(c), { heading: H()[h[1] - 1] }));
    else if (/^(UL|OL)$/.test(t)) [...c.children].forEach((li, i) => { const r = rtl(li); res.push(para([run(t === 'OL' ? `${(c.start || 1) + i}.\t` : '•\t'), ...(li.querySelector(':scope>p') ? [...li.querySelectorAll(':scope>p')].flatMap((p) => inl(p)) : inl(li))], r, { indent: { start: 400 * (lvl + 1), hanging: 400 }, spacing: { after: 60, line: 320 } })); walk({ children: [...li.children].filter((x) => /^(UL|OL)$/.test(x.tagName)) }, lvl + 1); });
    else if (t === 'TABLE') { const R = rtl(c); res.push(grid([...c.rows].map((r) => [...r.cells].map((d) => inl(d, d.tagName === 'TH' ? { bold: true } : {}))), R), para([], true)); }
    else if (t === 'PRE') c.textContent.replace(/\n$/, '').split('\n').forEach((l) => res.push(new docx.Paragraph({ children: [new docx.TextRun({ text: l, font: 'Courier New', size: 20 })], spacing: { after: 0 } })));
    else if (t === 'HR') res.push(new docx.Paragraph({ thematicBreak: true }));
    else if (/^(P|DIV|SECTION|ARTICLE|MAIN|HEADER|FOOTER|BLOCKQUOTE)$/.test(t) && [...c.children].some((x) => /^(P|DIV|UL|OL|TABLE|H[1-6]|SECTION|ARTICLE|PRE|BLOCKQUOTE)$/.test(x.tagName))) walk(c, lvl);
    else res.push(para(inl(c), rtl(c)));
  } };
  if (!root.children.length && root.textContent.trim()) root.innerHTML = `<p>${root.innerHTML}</p>`;
  walk(root); return res;
}
// ---- Markdown and text out ----
const mdRow = (r) => '| ' + r.map((c) => c.replace(/\|/g, '\\|')).join(' | ') + ' |';
const mdPara = (p) => (p.table ? [mdRow(p.table[0]), '|' + ' --- |'.repeat(p.table[0].length), ...p.table.slice(1).map(mdRow)].join('\n') : p.h ? '#'.repeat(p.h) + ' ' + p.s : p.b && p.s.length < 200 ? `**${p.s}**` : p.s.replace(/^([#>*+-])(?=\s)/, '\\$1'));
let td;
function markdown(html) {
  if (!td) {
    td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced', emDelimiter: '*' });
    td.addRule('table', { filter: 'table', replacement: (_, n) => { const r = [...n.rows].map((x) => '| ' + [...x.cells].map((c) => c.textContent.trim().replace(/\|/g, '\\|').replace(/\s+/g, ' ')).join(' | ') + ' |'); if (!r.length) return ''; r.splice(1, 0, '|' + ' --- |'.repeat(n.rows[0].cells.length)); return '\n\n' + r.join('\n') + '\n\n'; } });
    td.addRule('img', { filter: 'img', replacement: () => '' });
  }
  return td.turndown(html).replace(/^(\s*\d+)\\\./gm, '$1.').trim();
}
async function wordHtmlOf(f) { const { blob } = await prepare(await buf(f)).catch(() => { throw new Error('bad-word'); }), { value } = await mammoth.convertToHtml({ arrayBuffer: await blob.arrayBuffer() }); return value.replace(/\uE010([^\uE011]*)\uE011/g, '$1 '); }
async function wordTextOf(f) { const { blob } = await prepare(await buf(f)).catch(() => { throw new Error('bad-word'); }), { value } = await mammoth.extractRawText({ arrayBuffer: await blob.arrayBuffer() }); return value.replace(/\uE010([^\uE011]*)\uE011/g, '$1 ').replace(/ {2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim(); }
const plain = (html) => { const d = new DOMParser().parseFromString(html.replace(/<\/(p|div|h\d|li|tr)>|<br\s*\/?>/gi, (m) => m + '\n').replace(/<\/t[dh]>/gi, (m) => m + '\t'), 'text/html'); return d.body.textContent.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(); };

// ---- PDF out ----
async function addToPdf(w, f, o, say) {
  const k = kindOf(f), pdf = w.pdf;
  if (k === 'word') { try { await wordPages(w, await buf(f), say); } catch (e) { throw e instanceof Stopped ? e : new Error(/not-docx|central|zip/i.test(e.message) ? 'bad-word' : e.message); } return; }
  if (k === 'text') { const h = await htmlOf(f), m = (h.replace(/<[^>]*>/g, '').match(/\p{L}/u) || [''])[0]; await htmlPages(w, h, { rtl: HEB.test(m) || !m }, say); return; }
  if (k === 'image') {
    const c = await canvasOf(f, 3000), i = await pdf.embedJpg(await (await pack(c, 'jpg', 0.9)).arrayBuffer());
    const land = c.width > c.height, [a, b] = land ? [A4[1], A4[0]] : A4, m = o.a4 ? 28 : 0, s = Math.min((a - 2 * m) / c.width, (b - 2 * m) / c.height);
    const pg = pdf.addPage(o.a4 ? [a, b] : [c.width * s, c.height * s]), W = c.width * s, Hh = c.height * s;
    pg.drawImage(i, { x: o.a4 ? (a - W) / 2 : 0, y: o.a4 ? (b - Hh) / 2 : 0, width: W, height: Hh }); say(1); return;
  }
  let src; try { src = await PDFLib.PDFDocument.load(await buf(f)); } catch (e) { throw new Error(/encrypt/i.test(e.message) ? 'locked' : 'bad-pdf'); }
  if (!o.a4) { (await pdf.copyPages(src, src.getPageIndices())).forEach((p) => pdf.addPage(p)); say(1); return; }
  const ps = src.getPages();
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i], turnBy = ((p.getRotation().angle % 360) + 360) % 360;
    const { width, height } = p.getSize(), side = turnBy % 180 !== 0, vw = side ? height : width, vh = side ? width : height, [a, b] = vw > vh ? [A4[1], A4[0]] : A4;
    if (turnBy === 0 && Math.abs(width - a) < 3 && Math.abs(height - b) < 3) { const [q] = await pdf.copyPages(src, [i]); pdf.addPage(q); } else {
      const e = await pdf.embedPage(p), s = Math.min(a / vw, b / vh), pg = pdf.addPage([a, b]), W = vw * s, Hh = vh * s, x = (a - W) / 2, y = (b - Hh) / 2;
      const at = { 0: [x, y], 90: [x, y + Hh], 180: [x + W, y + Hh], 270: [x + W, y] }[turnBy];
      pg.drawPage(e, { x: at[0], y: at[1], width: width * s, height: height * s, rotate: PDFLib.degrees(-turnBy) });
    }
    say((i + 1) / ps.length);
  }
}
/** "1-3, 5" -> [0,1,2,4] */
export function range(s, n) {
  const o = [];
  for (const p of s.split(/[,\s]+/).filter(Boolean)) { const m = /^(\d+)(?:[-–](\d+)?)?$/.exec(p); if (!m) return null; const a = +m[1], b = /[-–]/.test(p) ? +(m[2] || n) : a; if (a < 1 || b > n || a > b) return null; for (let i = a; i <= b; i++) o.push(i - 1); }
  return o.length ? o : null;
}
/** A document as PDF bytes: a PDF as it is, a Word file after it was laid out. */
export async function asPdf(f, say = () => {}) { if (ownKind(f) === 'pdf') return buf(f); const w = await Writer.create(); await addToPdf(w, new File([f], f.name, { type: f.type }), { a4: true }, say); return w.save(); }
/** Only the chosen pages, as a file of its own. */
export async function cut(bytes, name, spec) {
  let src; try { src = await PDFLib.PDFDocument.load(bytes); } catch (e) { throw new Error(/encrypt/i.test(e.message) ? 'locked' : 'bad-pdf'); }
  const l = range(spec, src.getPageCount()); if (!l) throw new Error('bad-range');
  const d = await PDFLib.PDFDocument.create(); (await d.copyPages(src, l)).forEach((p) => d.addPage(p));
  return new File([await d.save()], `${base(name)} ${/^\d+$/.test(spec.trim()) ? 'עמוד' : 'עמודים'} ${spec.trim().replace(/[,\s]+/g, ' ')}.pdf`, { type: MIME.pdf });
}
/** The pages in the order of the list, some of them turned. */
export async function arrange(bytes, list) {
  const src = await PDFLib.PDFDocument.load(bytes), d = await PDFLib.PDFDocument.create(), l = await d.copyPages(src, list.map((x) => x.n - 1));
  l.forEach((p, i) => { if (list[i].r) p.setRotation(PDFLib.degrees((p.getRotation().angle + list[i].r) % 360)); d.addPage(p); });
  return d.save();
}
/** How big pictures become in each format: the first one is really made. */
export async function pictureSizes(files, to) {
  const f = files[0], c = await canvasOf(f, 8000), r = {}, all = files.reduce((n, x) => n + x.size, 0); if (f.size > 4e7) return r;
  for (const t of ['jpg', 'png', 'webp']) if (to.includes(t)) { const b = await pack(c, t, 0.92); if (b.type === MIME[t]) r[t] = (b.size / f.size) * all; }
  c.width = 0; return r;
}
export async function pageCount(f) { try { return (await PDFLib.PDFDocument.load(await buf(f), { updateMetadata: false })).getPageCount(); } catch { return 0; } }

const each = async (files, ctx, fn) => { const r = []; for (let i = 0; i < files.length; i++) { r.push(await fn(files[i], step(ctx, i, files.length), i)); await breathe(); } return r; };
const joined = (files, o) => o.one && files.length > 1;
const title = (files) => base(files[0].name) + (files.length > 1 ? ` ועוד ${files.length - 1}` : '');

export const DO = {
  async pdf(files, o, ctx) {
    if (joined(files, o)) { const w = await Writer.create(); await each(files, ctx, (f, s) => addToPdf(w, f, o, s)); return [out(title(files), 'pdf', await w.save(), many(w.pdf.getPageCount()))]; }
    return each(files, ctx, async (f, s) => { const w = await Writer.create(); await addToPdf(w, f, o, s); return out(base(f.name), 'pdf', await w.save(), many(w.pdf.getPageCount())); });
  },
  async docx(files, o, ctx) {
    let scanned = 0;
    const made = await each(files, ctx, async (f, s) => {
      if (kindOf(f) === 'text') return wordHtml(await htmlOf(f));
      if (kindOf(f) === 'word') return wordHtml(await wordHtmlOf(f));
      const { paras, read } = await parasOf(f, s); scanned += read; return wordParas(paras);
    });
    if (joined(files, o)) return [out(title(files), 'docx', await docxOf(made.flatMap((m, i) => (i ? [new docx.Paragraph({ children: [new docx.PageBreak()] }), ...m] : m))), ocrNote(scanned))];
    return Promise.all(made.map(async (m, i) => out(base(files[i].name), 'docx', await docxOf(m), ocrNote(scanned))));
  },
  async md(files, o, ctx) {
    let scanned = 0;
    const made = await each(files, ctx, async (f, s) => {
      const k = kindOf(f); if (k === 'word') return markdown(await wordHtmlOf(f)); if (k === 'text') return isMd(f) ? textOf(f) : markdown(await htmlOf(f));
      const { paras, read } = await parasOf(f, s); scanned += read; return paras.map(mdPara).join('\n\n');
    });
    if (joined(files, o)) return [out(title(files), 'md', made.map((m, i) => `# ${base(files[i].name)}\n\n${m}`).join('\n\n---\n\n') + '\n', ocrNote(scanned))];
    return made.map((m, i) => out(base(files[i].name), 'md', m + '\n', ocrNote(scanned)));
  },
  async txt(files, o, ctx) {
    let scanned = 0;
    const made = await each(files, ctx, async (f, s) => {
      const k = kindOf(f); if (k === 'word') return wordTextOf(f); if (k === 'text') return isHtml(f) || isMd(f) ? plain(await htmlOf(f)) : textOf(f);
      const { paras, read } = await parasOf(f, s); scanned += read; return paras.map((p) => (p.table ? p.table.map((r) => r.join('\t')).join('\n') : p.s)).join('\n\n');
    });
    if (joined(files, o)) return [out(title(files), 'txt', made.join('\n\n----------\n\n') + '\n', ocrNote(scanned))];
    return made.map((m, i) => out(base(files[i].name), 'txt', m + '\n', ocrNote(scanned)));
  },
  ...Object.fromEntries(['mp3', 'm4a', 'wav', 'ogg', 'opus', 'flac', 'aac', 'mp4', 'mov', 'mkv', 'webm', 'avi'].map((to) => [to, (files, o, ctx) => each(files, ctx, async (f, say) => ({ name: `${base(f.name)}.${to}`, note: '', blob: (await M.media(ctx.job(f.name), f, to, say)).blob }))])),
  gif: async (files, o, ctx) => (files.every((f) => kindOf(f) === 'video') ? each(files, ctx, async (f, say) => ({ name: `${base(f.name)}.gif`, note: '', blob: (await M.media(ctx.job(f.name), f, 'gif', say)).blob })) : pictures(files, o, ctx, 'gif')),
  bmp: (f, o, c) => pictures(f, o, c, 'bmp'), tiff: (f, o, c) => pictures(f, o, c, 'tiff'),
  jpg: (f, o, c) => pictures(f, o, c, 'jpg'), png: (f, o, c) => pictures(f, o, c, 'png'), webp: (f, o, c) => pictures(f, o, c, 'webp'),
  /** The scan stays as it is; the words it holds are laid over it, unseen, so that they can be searched and copied. */
  async search(files, o, ctx) {
    return each(files, ctx, async (f, say) => {
      const w = await Writer.create(); await addToPdf(w, f, { a4: false }, () => {});
      const bytes = await w.save(), pdf = await P.open(bytes), d = await PDFLib.PDFDocument.load(bytes); d.registerFontkit(fontkit); w.pdf = d; w.fonts = {};
      const font = await w.font('Arimo', false, false), pages = d.getPages(); let had = 0;
      for (let i = 0; i < pages.length; i++) {
        const pg = await pdf.getPage(i + 1);
        if ((await P.lines(pg)).reduce((n, l) => n + l.s.length, 0) >= 12) { had++; say((i + 1) / pages.length); continue; }
        const c = await P.picture(pg, 2480), v = pg.getViewport({ scale: 2480 / pg.getViewport({ scale: 1 }).width }), { words } = await O.read(c, (q) => say((i + q) / pages.length));
        for (const x of words) {
          const s = [...x.s].filter((ch) => font.has.has(ch.codePointAt(0))).join(''); if (!s) continue;
          const [ax, ay] = v.convertToPdfPoint(x.x, x.b), [bx, by] = v.convertToPdfPoint(x.e, x.b), [tx, ty] = v.convertToPdfPoint(x.x, x.y), len = Math.hypot(bx - ax, by - ay), h = Math.hypot(tx - ax, ty - ay), size = Math.max(4, h * 0.9), sx = len / (font.widthOfTextAtSize(s, size) || 1), a = Math.atan2(by - ay, bx - ax), { pushGraphicsState: q0, popGraphicsState: q1, concatTransformationMatrix: cm } = PDFLib;
          pages[i].pushOperators(q0(), cm(Math.cos(a) * sx, Math.sin(a) * sx, -Math.sin(a), Math.cos(a), ax, ay)); pages[i].drawText(s, { x: 0, y: size * 0.18, size, font, opacity: 0 }); pages[i].pushOperators(q1());
        }
        await breathe();
      }
      pdf.destroy();
      if (had === pages.length) throw new Error('has-text');
      return out(base(f.name) + ' לחיפוש', 'pdf', await d.save(), 'אפשר לחפש ולהעתיק. הטקסט זוהה מהסריקה');
    });
  },
  /** Smaller, in the same kind of file. A file that has nothing to gain is left out, and said so. */
  async small(files, o, ctx) {
    const left = [], done = await each(files, ctx, async (f, say) => {
      const k = { word: 'office', text: 'other' }[kindOf(f)] || kindOf(f), job = ctx.job(f.name);
      let r; try { r = M.targetOf(f, o) && f.size <= M.targetOf(f, o) ? { keep: true, why: 'fits' } : await M.RUN[k](job, f, o, say); } catch (e) { if (!ctx.alive()) throw new Stopped(); if (files.length === 1) throw e; console.error(e); left.push(f.name); return null; }
      if (r.keep || r.blob.size > f.size * 0.97) { if (files.length === 1) throw new Error(r.why || (r.note ? 'signed' : k === 'packed' ? 'packed' : 'already-small')); left.push(f.name); return null; }
      return { name: `${r.append ? f.name : base(f.name)} ${o.sample ? 'דוגמה' : 'מוקטן'}.${r.ext}`, blob: r.blob, note: r.note || '', from: o.sample ? 0 : f.size };
    });
    const l = done.filter(Boolean); if (!l.length) throw new Error('already-small');
    l.left = left; return l;
  },
};
async function pictures(files, o, ctx, ext) {
  const res = await each(files, ctx, async (f, say) => {
    const k = kindOf(f);
    if (k === 'image' && /gif|bmp|tiff/.test(ext)) return [{ name: `${base(f.name)}.${ext}`, note: '', blob: await M.picture(ctx.job(f.name), await pack(await canvasOf(f, ext === 'gif' ? 1600 : 6000), 'png'), ext) }];
    if (k === 'image') { const b = await pack(await canvasOf(f, 8000), ext, 0.92); say(1); if (b.type !== MIME[ext]) throw new Error('no-webp'); return [out(base(f.name), ext, b)]; }
    let b; if (k === 'pdf') b = await buf(f); else { const w = await Writer.create(); await addToPdf(w, f, { a4: true }, (q) => say(q * 0.3)); b = await w.save(); }
    const pdf = await P.open(b), l = [];
    try { for (let i = 1; i <= pdf.numPages; i++) { const pg = await pdf.getPage(i), c = await P.picture(pg, 1654); l.push(out(pdf.numPages > 1 ? `${base(f.name)} ${String(i).padStart(2, '0')}` : base(f.name), ext, await pack(c, ext, 0.9))); c.width = 0; pg.cleanup(); say(i / pdf.numPages); await breathe(); } } finally { pdf.destroy(); }
    return l;
  });
  const l = res.flat();
  if (l.length <= 5) return l;
  const z = new JSZip(), used = {}; for (const x of l) { used[x.name] = (used[x.name] || 0) + 1; z.file(used[x.name] > 1 ? x.name.replace(/(\.\w+)$/, ` (${used[x.name]})$1`) : x.name, x.blob); }
  return [out(title(files) + ' תמונות', 'zip', await z.generateAsync({ type: 'blob' }), `${l.length} תמונות`)];
}
const SOUND = ['mp3', 'm4a', 'wav', 'ogg', 'opus', 'flac', 'aac'], FILM = ['mp4', 'mov', 'mkv', 'webm', 'avi', 'gif'], DOC = ['pdf', 'docx', 'txt', 'md'];
/** What the chosen files can become, best first. */
export function targets(files) {
  const k = files.map(kindOf), all = (...x) => k.every((q) => x.includes(q)), e = new Set(files.map((f) => (f.cut ? 'pdf' : (/\.([^.]+)$/.exec(f.name.toLowerCase()) || [])[1]))), same = e.size === 1 && { jpeg: 'jpg', tif: 'tiff', markdown: 'md' }[[...e][0]] || [...e][0];
  if (!k.length) return [];
  let t = [];
  if (all('audio')) t = SOUND;
  else if (all('video')) t = [...FILM, ...SOUND];
  else if (all('audio', 'video')) t = SOUND;
  else if (all('image')) t = ['jpg', 'png', 'webp', 'pdf', 'docx', 'txt', 'gif', 'bmp', 'tiff', 'md', ...(same === 'gif' ? ['mp4', 'webm'] : [])];
  else if (all('pdf', 'word', 'image', 'text')) t = [...DOC, 'jpg', 'png'];
  if (e.size === 1) t = t.filter((x) => x !== same || (x === 'pdf' && (k.length > 1 || files[0].cut)));
  if (all('pdf', 'image')) t = [...t, 'search'];
  return t;
}
export const rest = O.rest;
