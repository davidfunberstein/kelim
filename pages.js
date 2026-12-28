// Turns laid-out Word pages and plain HTML into PDF pages: breaks long flows between lines, repeats headers, fills page numbers.
import { Writer, collect, draw, fontCss, family } from './pdf-out.js';
import { prepare } from './docx-in.js';
const PX = 96 / 72, A4 = [595.28, 841.89];

let stage;
/** A place to lay pages out that is really rendered but out of sight. */
export function layoutRoom() {
  if (!stage) {
    const css = document.createElement('style'); css.textContent = fontCss() + `
#room{position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;visibility:visible;opacity:0;pointer-events:none;z-index:-1;direction:ltr}
#room *{animation:none!important;transition:none!important}
#room .in{position:absolute;left:0;top:0;background:#fff;color:#000;-webkit-text-size-adjust:100%;text-size-adjust:100%}
#room section.docx{box-shadow:none!important;margin:0!important;overflow:visible!important}
#room :where(section.docx td){padding:0 5.4pt}
#room .flow{font:12pt/1.5 David;padding:0;box-sizing:border-box;overflow-wrap:anywhere}
#room .flow h1{font-size:20pt;margin:0 0 10pt}#room .flow h2{font-size:16pt;margin:14pt 0 6pt}#room .flow h3{font-size:14pt;margin:12pt 0 4pt}#room .flow h4,#room .flow h5,#room .flow h6{font-size:12pt;margin:10pt 0 4pt}
#room .flow p{margin:0 0 8pt}#room .flow ul,#room .flow ol{margin:0 0 8pt;padding:0;padding-inline-start:22pt;list-style:none}
#room .flow table{border-collapse:collapse;margin:0 0 10pt;max-width:100%}#room .flow td,#room .flow th{border:1px solid #777;padding:4pt 6pt;vertical-align:top;text-align:start}#room .flow th{background:#eee}
#room .flow pre,#room .flow code{font-family:Cousine;font-size:10pt}#room .flow pre{white-space:pre-wrap;background:#f3f3f3;padding:6pt;margin:0 0 8pt;direction:ltr;text-align:left}
#room .flow blockquote{margin:0 0 8pt;padding-inline-start:10pt;border-inline-start:3px solid #bbb}#room .flow hr{border:0;border-top:1px solid #999;margin:10pt 0}#room .flow img{max-width:100%;height:auto}#room .flow a{color:#0645ad;text-decoration:underline}`;
    stage = document.createElement('div'); stage.id = 'room'; stage.setAttribute('aria-hidden', 'true');
    document.head.append(css); document.body.append(stage);
  }
  const d = document.createElement('div'); d.className = 'in'; stage.append(d);
  return d;
}
const fontsReady = async () => { await Promise.all([...document.fonts].filter((f) => /^"?(Arimo|Tinos|David|Cousine)"?$/.test(f.family)).map((f) => f.load().catch(() => {}))); await document.fonts.ready; };
const picturesReady = (n) => Promise.all([...n.querySelectorAll('img')].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; }))));

/** Where to end each page so that no line of text, row or picture is cut. */
export function breaks(items, from, to, room) {
  const solid = items.filter((i) => i.t === 'text' || i.t === 'img').map((i) => [i.y, i.y + i.h]).sort((a, b) => a[0] - b[0]), out = [from];
  let top = from;
  while (to - top > room + 1) {
    let cut = top + room;
    for (let again = true, n = 0; again && n < 50; n++) { again = false; for (const [a, b] of solid) if (a < cut - 0.5 && b > cut + 0.5 && a > top + 1 && b - a < room) { cut = a; again = true; } }
    if (cut <= top + 1) cut = top + room;
    out.push(cut); top = cut;
  }
  return out;
}
const clip = (items, a, b) => items.flatMap((i) => {
  if (i.t === 'text') return i.y + i.h / 2 >= a && i.y + i.h / 2 < b ? [i] : [];
  if (i.t === 'img') return i.y + 1 >= a && i.y + 1 < b ? [i] : [];
  if (i.h === 0) return i.y >= a - 0.5 && i.y <= b + 0.5 ? [i] : [];
  const y = Math.max(a, i.y), e = Math.min(b, i.y + i.h);
  return e > y ? [{ ...i, y, h: e - y }] : [];
});

/** Word file -> pages in the writer. */
export async function wordPages(w, data, say = () => {}) {
  const { blob, tables } = await prepare(data), room = layoutRoom();
  try {
    const css = document.createElement('div'); room.before(css);
    await DocxView.renderAsync(blob, room, css, { inWrapper: false, breakPages: true, ignoreLastRenderedPageBreak: true, useBase64URL: true, renderHeaders: true, renderFooters: true, experimental: false });
    room.querySelectorAll('table').forEach((t, i) => { if (tables[i]) t.dir = 'rtl'; });
    // Fonts that a phone does not have are swapped for open ones of the same width, on the screen and in the file alike.
    for (const e of room.querySelectorAll('*')) { const f = getComputedStyle(e).fontFamily, first = f.split(',')[0].replace(/["']/g, ''); const k = family(first); if (k !== first) e.style.fontFamily = k; }
    room.style.fontFamily = 'Arimo';
    await fontsReady(); await picturesReady(room);
    placeNumbers(room); tabs(room);
    const pages = [];
    for (const s of room.querySelectorAll('section.docx')) {
      const r = s.getBoundingClientRect(), cs = getComputedStyle(s), pad = (k) => parseFloat(cs['padding' + k]) || 0;
      const W = r.width, H = parseFloat(cs.minHeight) || A4[1] * PX, body = s.querySelector('article') || s, head = s.querySelector(':scope>header'), foot = s.querySelector(':scope>footer');
      const items = collect(body, r.left, r.top), hi = head ? collect(head, r.left, r.top) : [], fi = foot ? collect(foot, r.left, r.top) : [];
      const b = body.getBoundingClientRect(), y0 = b.top - r.top, end = Math.max(y0 + 1, ...items.map((i) => i.y + i.h));
      const fh = foot ? foot.getBoundingClientRect().height : 0, bottom = H - pad('Bottom') - (foot ? Math.max(0, fh - 0) * (parseFloat(getComputedStyle(foot).marginBottom) < 0 ? 0 : 1) : 0);
      const roomy = Math.max(100, bottom - y0), cuts = breaks(items, y0, end, roomy), fy = foot ? foot.getBoundingClientRect().top - r.top : 0;
      cuts.forEach((c, i) => pages.push({ W, H, y0, c, e: cuts[i + 1] ?? Infinity, items, hi, fi, fd: foot ? H - (r.height - fy) - fy : 0 }));
    }
    let n = 0;
    for (const p of pages) {
      n++;
      const k = 72 / 96, page = w.pdf.addPage([p.W * k, p.H * k]), num = (l) => l.map((i) => (i.t === 'text' && /[\uE001\uE002]/.test(i.s) ? { ...i, s: i.s.replace(/\uE001/g, n).replace(/\uE002/g, pages.length), num: true } : i));
      await draw(w, page, num(p.hi), 0);
      await draw(w, page, clip(p.items, p.c, p.e), p.c - p.y0);
      await draw(w, page, num(p.fi), -p.fd);
      say(n / pages.length);
    }
    css.remove();
    return pages.length;
  } finally { room.remove(); }
}
/** Hangs the paragraph number in its indent, as Word does. */
function placeNumbers(room) {
  const it = document.createTreeWalker(room, 4), found = [];
  while (it.nextNode()) if (it.currentNode.data.includes('\uE010')) found.push(it.currentNode);
  for (const t of found) {
    t.data = t.data.replace(/[\uE010\uE011]/g, '');
    const s = t.parentElement, p = s.closest('p'); if (!p) continue;
    const ind = parseFloat(getComputedStyle(p).textIndent) || 0;
    s.style.display = 'inline-block'; s.style.textIndent = '0'; s.style.whiteSpace = 'pre'; s.style.boxSizing = 'border-box';
    const w = s.getBoundingClientRect().width;
    s.style.minWidth = (ind < 0 ? (w + 3 <= -ind ? -ind : w + 8) : Math.max(w + 8, 24)) + 'px';
  }
}
/** Tab stops inside a paragraph: a fixed step is close enough for signatures and simple columns. */
function tabs(room) {
  for (const t of room.querySelectorAll('.docx-tab-stop')) { t.style.display = 'inline-block'; t.style.minWidth = '36px'; t.textContent = '\u00a0'; }
}

/** Free HTML (from Markdown or text) -> A4 pages. */
export async function htmlPages(w, html, { rtl = true, margin = 57 } = {}, say = () => {}) {
  const room = layoutRoom();
  try {
    const W = (A4[0] - 2 * margin) * PX, H = (A4[1] - 2 * margin) * PX;
    room.classList.add('flow'); room.dir = rtl ? 'rtl' : 'ltr'; room.style.width = W + 'px'; room.innerHTML = html;
    for (const p of room.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,td,th')) if (!p.dir) p.dir = 'auto';
    for (const l of room.querySelectorAll('ul,ol')) [...l.children].forEach((li, i) => {
      const n = document.createElement('span'); n.textContent = l.tagName === 'OL' ? (l.start || 1) + i + '.' : '•';
      n.style.cssText = 'display:inline-block;width:22pt;margin-inline-start:-22pt;text-align:start'; const at = li.querySelector(':scope>p') || li; at.prepend(n);
    });
    await fontsReady(); await picturesReady(room);
    const r = room.getBoundingClientRect(), items = collect(room, r.left, r.top), end = Math.max(1, ...items.map((i) => i.y + i.h)), cuts = breaks(items, 0, end, H);
    for (let i = 0; i < cuts.length; i++) { const page = w.pdf.addPage(A4); await draw(w, page, clip(items, cuts[i], cuts[i + 1] ?? Infinity), cuts[i] - margin * PX, undefined, margin); say((i + 1) / cuts.length); }
    return cuts.length;
  } finally { room.remove(); }
}
export { Writer, A4 };
