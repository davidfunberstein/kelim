// PDF in: opens a file, reads its lines in reading order, and tells paragraphs, headings and page furniture apart.
const HEB = /[\u05D0-\u05EA]/, FINAL = /[םןץףך]/;
const at = (f) => new URL(f, document.baseURI).href;
export async function open(data) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = at('lib/pdf.worker.min.js');
  try {
    return await pdfjsLib.getDocument({ data: data.slice(0), isEvalSupported: false, standardFontDataUrl: at('lib/stdfonts/'), useSystemFonts: false }).promise;
  } catch (e) { throw new Error(e && e.name === 'PasswordException' ? 'locked' : 'bad-pdf'); }
}
export async function picture(page, width) {
  const v1 = page.getViewport({ scale: 1 }), v = page.getViewport({ scale: width / v1.width }), c = document.createElement('canvas');
  c.width = Math.round(v.width); c.height = Math.round(v.height);
  const x = c.getContext('2d', { alpha: false }); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: x, viewport: v }).promise;
  return c;
}
/** Hebrew stored back to front shows itself: letters that only end a word begin it. */
export function unreverse(words) {
  let first = 0, last = 0;
  for (const w of words) { const h = w.replace(/[^\u05D0-\u05EA]/g, ''); if (h.length > 1) { if (FINAL.test(h[0])) first++; if (FINAL.test(h[h.length - 1])) last++; } }
  return first > 3 && first > last * 2;
}
const turn = (s) => [...s].reverse().join('');
/** Brackets in Hebrew lines often come out facing the wrong way. */
export function brackets(s) {
  if (!HEB.test(s) || !/[()]/.test(s)) return s;
  const wrong = (t) => { let d = 0, n = 0; for (const c of t) if (c === '(') d++; else if (c === ')') { if (d) d--; else n++; } return n + d + 2 * (t.match(/\(\s|\s\)|\($|^\)/g) || []).length; };
  const o = s.replace(/[()]/g, (c) => (c === '(' ? ')' : '('));
  return wrong(o) < wrong(s) ? o : s;
}
/** A sign alone, or a number with its sign on the wrong side, as Hebrew lines keep them. */
const sign = (s) => (/^[^\p{L}\p{N}]+$/u.test(s) ? turn(s) : s.replace(/^\s*([.,:;)]+)(\d[\d.,/-]*)$/, (_, a, b) => b + turn(a)));
/** A mixed line that was read from the left: its parts change places, each part stays as it is. */
const swap = (s) => (s.match(/[\u0590-\u05FF][^A-Za-z]*[\u0590-\u05FF.,:;!?־]|[\u0590-\u05FF]+|[^\u0590-\u05FF]+/g) || [s]).map((x) => x.trim()).filter(Boolean).reverse().join(' ').replace(/־ /g, '־');
function flow(items, size, rtl) {
  let l = [...items].sort((a, b) => a.x - b.x);
  if (rtl) {
    l.reverse(); l = l.map((i) => ({ ...i, s: !HEB.test(i.s) ? sign(i.s) : i.dir === 'ltr' ? swap(i.s) : i.s }));
    const out = []; let run = [];
    const own = (i) => !HEB.test(i.s) && /[A-Za-z0-9]/.test(i.s);
    // Signs that hang after a number belong to the Hebrew that follows it.
    const flush = () => { const tail = []; while (run.length && !own(run[run.length - 1])) tail.unshift(run.pop()); out.push(...run.reverse(), ...tail); run = []; };
    for (const i of l) { if (own(i) || (run.length && !HEB.test(i.s))) run.push(i); else { flush(); out.push(i); } }
    flush(); l = out;
  }
  let s = '';
  l.forEach((i, k) => { const p = l[k - 1]; if (p) { const gap = Math.max(p.x, i.x) - Math.min(p.x + p.w, i.x + i.w); if (gap > size * 0.12 && !/\s$/.test(s) && !/^\s/.test(i.s)) s += ' '; } s += i.s; });
  return s.replace(/\s+/g, ' ').trim();
}
/** Does the line run from the right? One Hebrew word in an English line does not turn it round. */
function hebrew(items, pageRtl) {
  const t = items.map((i) => i.s).join(''), h = (t.match(/[\u05D0-\u05EA]/g) || []).length, l = (t.match(/[A-Za-z]/g) || []).length;
  const first = items.reduce((a, b) => (b.x + b.w > a.x + a.w ? b : a)), begins = first.dir === 'rtl' || !/[A-Za-z]/.test(first.s);
  return h > l * 0.4 || (pageRtl && h > (begins ? 0 : l * 0.25));
}
/** Pieces of one line -> the line as it is read, and its cells when it is a row of a table. */
export function join(items, size, pageRtl = false) {
  const heb = hebrew(items, pageRtl), side = (q) => (q.some((i) => HEB.test(i.s)) && hebrew(q, pageRtl)) || ((heb || pageRtl) && !q.some((i) => /[A-Za-z]/.test(i.s))), l = [...items].sort((a, b) => a.x - b.x), cells = [[]];
  l.forEach((i, k) => { if (k && i.x - Math.max(...l.slice(0, k).map((q) => q.x + q.w)) > size * 1.6) cells.push([]); cells[cells.length - 1].push(i); });
  const rtl = heb || pageRtl;
  if (rtl) cells.reverse();
  const c = cells.map((q) => flow(q, size, side(q))).filter(Boolean);
  return { s: c.length > 1 ? c.join(' ') : flow(items, size, side(items)), rtl: c.length > 1 ? rtl : side(items), cells: c };
}
/** The lines of a page: text, place, size and weight. */
export async function lines(page) {
  const vp = page.getViewport({ scale: 1 }), tc = await page.getTextContent(), bold = {};
  let ops = false;
  const isBold = async (f) => {
    if (!(f in bold)) { if (!ops) { ops = true; await page.getOperatorList().catch(() => 0); } try { bold[f] = /bold|black|heavy|semib/i.test(page.commonObjs.get(f).name || ''); } catch { bold[f] = false; } }
    return bold[f];
  };
  const its = [];
  for (const i of tc.items) if (i.str && i.str.trim()) { const [x, y] = vp.convertToViewportPoint(i.transform[4], i.transform[5]); its.push({ s: i.str, x: i.width < 0 ? x + i.width : x, y, w: Math.abs(i.width), size: Math.hypot(i.transform[2], i.transform[3]) || i.height || 10, b: await isBold(i.fontName), dir: i.dir }); }
  if (unreverse(its.flatMap((i) => i.s.split(/\s+/)))) for (const i of its) if (HEB.test(i.s)) i.s = turn(i.s);
  its.sort((a, b) => a.y - b.y || a.x - b.x);
  const rows = [];
  for (const i of its) { const r = rows.find((q) => Math.abs(q.y - i.y) < Math.min(q.size, i.size) * 0.45); if (r) { r.items.push(i); r.size = Math.max(r.size, i.size); } else rows.push({ y: i.y, size: i.size, items: [i] }); }
  const all = its.map((i) => i.s).join(''), right = (all.match(/[\u05D0-\u05EA]/g) || []).length > (all.match(/[A-Za-z]/g) || []).length;
  return rows.sort((a, b) => a.y - b.y).map((r) => {
    const { s, rtl, cells } = join(r.items, r.size, right), n = r.items.reduce((k, i) => k + i.s.length, 0);
    return { s, rtl, cells, y: r.y, size: r.size, x: Math.min(...r.items.map((i) => i.x)), e: Math.max(...r.items.map((i) => i.x + i.w)), b: r.items.reduce((k, i) => k + (i.b ? i.s.length : 0), 0) > n * 0.6, H: vp.height, W: vp.width };
  }).filter((l) => l.s);
}
const NUMBERED = /^(\(?\d{1,3}(\.\d{1,3})*[.)]|[א-ת]{1,2}[.)]|[•▪○●\-–])\s/;
/** All pages' lines -> paragraphs with kind. */
export function paragraphs(pages) {
  const sizes = {}; let body = 11, most = 0;
  for (const p of pages) for (const l of p) { const k = Math.round(l.size * 2) / 2; sizes[k] = (sizes[k] || 0) + l.s.length; if (sizes[k] > most) { most = sizes[k]; body = k; } }
  // The same line at the same height on most pages is a header or a footer; a lone number at the edge is a page number.
  const seen = {}, key = (l) => Math.round(l.y / 6) + '|' + l.s.replace(/\d+/g, '#');
  if (pages.length > 2) for (const p of pages) for (const k of new Set(p.map(key))) seen[k] = (seen[k] || 0) + 1;
  const edge = (l) => l.y < l.H * 0.09 || l.y > l.H * 0.91;
  const out = [];
  pages.forEach((p, n) => {
    const keep = p.filter((l) => !(edge(l) && (seen[key(l)] > pages.length * 0.6 || /^[-–\s]*(עמוד\s*)?\d{1,4}(\s*(מתוך|\/|of)\s*\d{1,4})?[-–\s]*$/.test(l.s))));
    if (!keep.length) return;
    const long = keep.filter((l) => l.size <= body * 1.15), L = Math.min(...(long.length ? long : keep).map((l) => l.x)), R = Math.max(...(long.length ? long : keep).map((l) => l.e)), span = R - L || 1;
    let q = null;
    const row = (l, o) => l && o && !NUMBERED.test(l.cells[0] + ' ') && !NUMBERED.test(o.cells[0] + ' ') && l.cells.length > 1 && l.cells.length === o.cells.length && Math.abs(l.y - o.y) < Math.max(l.size, o.size) * 4;
    keep.forEach((l, i) => {
      if (row(l, keep[i - 1])) { q.table.push(l.cells); return; }
      if (row(l, keep[i + 1])) { out.push(q = { s: '', table: [l.cells], rtl: l.rtl, page: n }); return; }
      if (q && q.table) q = null;
      const prev = keep[i - 1], full = prev && (prev.rtl ? prev.x - L : R - prev.e) < span * 0.12, gap = prev ? l.y - prev.y : 0;
      const same = q && prev && Math.abs(prev.size - l.size) < 1 && prev.b === l.b && prev.rtl === l.rtl && full && gap < l.size * 2.4 && !NUMBERED.test(l.s);
      const h = l.size > body * 1.45 ? 1 : l.size > body * 1.15 ? 2 : 0;
      if (same) q.s += (/[-־]$/.test(q.s) && !/\s[-]$/.test(q.s) ? '' : ' ') + l.s;
      else out.push(q = { s: l.s, rtl: l.rtl, b: l.b, h: l.s.length < 120 ? h : 0, page: n, center: Math.abs((l.x + l.e) / 2 - (L + R) / 2) < span * 0.04 && l.e - l.x < span * 0.75 });
    });
    // A paragraph that runs over the page is one paragraph.
  });
  for (let i = out.length - 1; i > 0; i--) { const a = out[i - 1], b = out[i]; if (!a.table && !b.table && a.page !== b.page && !a.h && !b.h && a.b === b.b && a.s.length > 60 && !/[.:;!?״"]$/.test(a.s) && !NUMBERED.test(b.s) && !b.center) { a.s += ' ' + b.s; out.splice(i, 1); } }
  for (const p of out) { p.s = brackets(p.s); if (p.table) p.table = p.table.map((r) => r.map(brackets)); }
  return out;
}
