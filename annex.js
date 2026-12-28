// A pleading with its annexes: a cover, the pleading, an index and the annexes, numbered and joined into one PDF.
// This file is the screens and what is kept; the PDF itself is made by lib/annex.js, which is loaded only when it is needed.
import { kindOf, asPdf } from './convert.js';
import { pickPages, words } from './pick-pages.js';
import { bitmap } from './img.js';
const $ = (i) => document.getElementById(i), uid = () => crypto.randomUUID(), wait = (t) => new Promise((r) => setTimeout(r, t));
let A, p = null, at = null, making = null, reading = '', saving, api;
const { esc, svg, ICON, badge, note, menu, show } = new Proxy({}, { get: (_, k) => (...a) => api[k](...a) });
const I = { grip: 'M5 9h14M5 15h14', sign: 'M4 17c3-8 6-11 7-9s-3 8-1 8 3-4 5-4 0 4 2 4 2-1 3-2M4 21h16', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', go: 'M15 5l-7 7 7 7' };
const ico = (k, s = 24, w = 1.75) => svg(I[k] || api.ICONS[k], s, w);

// ---- what is kept on the phone ----
const db = new Promise((r, j) => { const q = indexedDB.open('annexes', 1); q.onupgradeneeded = () => { q.result.createObjectStore('projects', { keyPath: 'id' }); q.result.createObjectStore('files'); }; q.onsuccess = () => r(q.result); q.onerror = () => j(q.error); });
const tx = async (names, mode, fn) => { const t = (await db).transaction(names, mode), q = fn(t); return new Promise((r, j) => { t.oncomplete = () => r(q && q.result); t.onerror = t.onabort = () => j(t.error || new Error('full')); }); };
const all = () => tx('projects', 'readonly', (t) => t.objectStore('projects').getAll());
export const list = async () => (await all()).map((x) => ({ id: x.id, title: x.title, at: x.at, annexes: x.annexes.length, main: x.main.files.length }));
async function save() { clearTimeout(saving); saving = 0; if (p) { p.at = Date.now(); const q = structuredClone(p); await tx('projects', 'readwrite', (t) => t.objectStore('projects').put(q)).catch(() => note('אין מקום לשמור בטלפון')); } }
const soon = () => { clearTimeout(saving); saving = setTimeout(save, 400); };
/** Files that no project uses any more are deleted. */
async function sweep() { const used = new Set((await all()).flatMap((x) => [x.main, ...x.annexes].flatMap((a) => a.files.map((f) => f.id)))); await tx('files', 'readwrite', (t) => { const s = t.objectStore('files'), q = s.getAllKeys(); q.onsuccess = () => q.result.forEach((k) => used.has(k) || s.delete(k)); }); }
export async function remove(id) { await tx('projects', 'readwrite', (t) => t.objectStore('projects').delete(id)); if (p && p.id === id) { clearTimeout(saving); saving = 0; p = null; } await sweep(); }
document.addEventListener('visibilitychange', () => { if (document.hidden && saving) save(); });

const engine = async () => { if (!window.Annex) await api.script('annex'); return (A = window.Annex); };
const defaults = () => { const d = structuredClone(A.defaults), k = api.pref('annex', null); return k ? { ...d, ...k, numbering: { ...d.numbering, ...k.numbering } } : d; };
const fresh = () => ({ id: uid(), title: '', at: Date.now(), cover: [], main: { files: [], signature: null }, annexes: [], signatureImage: null, settings: defaults() });
const annexOf = (f) => ({ id: uid(), label: '', title: f ? A.title(f.name, p.settings.filenameDate) : '', shortTitle: '', description: '', files: f ? [f] : [], signature: null });

// ---- files in ----
const BAD = { encrypted: 'נעול בסיסמה', unreadable: 'קובץ פגום', empty: 'אין בו עמודים', image: 'התמונה לא נפתחת', type: 'אפשר לצרף PDF, Word ותמונות', lost: 'הקובץ כבר לא שמור', pages: 'טווח העמודים לא מתאים' };
async function take(f) {
  const k = f.cut ? kindOf({ name: f.name, type: f.type }) : kindOf(f), r = { id: uid(), name: f.name, size: f.size, pages: '', kind: 'pdf', pageCount: 1 }; let b;
  if (k === 'image') { r.kind = 'image'; b = new Uint8Array(await f.arrayBuffer()); try { await A.image(b); } catch { const i = await bitmap(f).catch(() => { throw { code: 'image' }; }), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0); b = new Uint8Array(await (await new Promise((q) => c.toBlob(q, 'image/jpeg', 0.92))).arrayBuffer()); } }
  else if (k === 'pdf' || k === 'word' || k === 'text') {
    if (k !== 'pdf') while (api.busy()) await wait(300);
    b = f.laid || await asPdf(f); r.pageCount = (await A.open(b.slice())).getPageCount(); if (f.cut) r.pages = f.cut;
  } else throw { code: 'type' };
  await tx('files', 'readwrite', (t) => t.objectStore('files').put(b.buffer.byteLength === b.length ? b.buffer : b.slice().buffer, r.id)); return r;
}
async function takeAll(files, put) {
  const bad = [], mine = p; for (const f of files) { reading = f.name; if (!at) draw(); try { const r = await take(f); if (p !== mine) return; put(r); } catch (e) { console.warn(e); bad.push(`${f.name}: ${BAD[e.code] || (e.message === 'locked' ? BAD.encrypted : BAD.unreadable)}`); } }
  reading = ''; await save(); at ? detail(at) : draw(); if (bad.length) menu(bad.length === 1 ? 'קובץ אחד לא נוסף' : `${bad.length} קבצים לא נוספו`, [], 0, bad);
}
const toMain = (l) => takeAll(l, (r) => { p.main.files.push(r); p.title ||= A.title(r.name, 'keep'); });
const toAnnexes = (l) => takeAll(l, (r) => p.annexes.push(annexOf(r)));

/** The door: an existing one, or a new one from files that were chosen. */
export async function open(host, id, files = [], first = true) {
  api = host; await engine(); if (saving) await save();
  const had = id && await tx('projects', 'readonly', (t) => t.objectStore('projects').get(id)); p = had || fresh(); at = null; reading = '';
  draw(); show('annex'); $('asc').scrollTop = 0;
  if (!files.length) return; const l = [...files];
  if (!had && first) await toMain([l.shift()]); if (l.length) await toAnnexes(l);
}
export const leave = async () => { if (saving) await save(); };

// ---- the screen ----
const pagesOf = (a) => a.files.reduce((n, f) => n + (f.kind === 'image' ? 1 : (A.pages(f.pages, f.pageCount) || []).length), 0);
const plan = () => A.plan({ mainPages: pagesOf(p.main), annexes: p.annexes.map((a) => ({ ...a, pageCount: pagesOf(a) })), settings: p.settings, cover: p.cover });
const labelOf = (i) => p.annexes[i].label.trim() || A.label(i + 1, p.settings.labels);
const pp = (a, b) => (b > a ? `${a}\u2013${b}` : `${a}`);
const part = (o) => `<div class="part ${o.cls || ''}" ${o.i == null ? '' : `data-i="${o.i}"`}><button class="pbody" data-x="${o.act}" ${o.i == null ? '' : `data-i="${o.i}"`}><span class="node">${o.node}</span><span class="info"><span class="name">${esc(o.name)}</span>${o.sub ? `<span class="psub">${o.sub}</span>` : ''}</span>${o.pg ? `<bdi class="pg">${o.pg}</bdi>` : ''}</button>${o.i == null ? '' : `<button class="grip" data-i="${o.i}" aria-label="סידור נספח ${esc(labelOf(o.i))}: חצים למעלה ולמטה">${ico('grip', 22)}</button>`}</div>`;
const adder = (act, text) => `<button class="part adder" data-x="${act}"><span class="node">${ico('plus', 20, 2)}</span><span>${text}</span></button>`;
const filesText = (a) => (a.files.length > 1 ? `${a.files.length} קבצים` : '') + (a.signature ? (a.files.length > 1 ? ', ' : '') + 'עם חתימה' : '');
function draw() {
  const g = plan(), s = p.settings, y = $('asc')?.scrollTop || 0, n = p.annexes.length; let c = 1; const step = (k) => { const r = k ? pp(c, c + k - 1) : ''; c += k; return r; };
  const cover = g.coverPages ? part({ act: 'cover', cls: 'soft', node: ico('cover', 20), name: p.cover.find((x) => x.text.trim()).text, sub: 'שער', pg: step(1) }) : adder('cover', 'שער');
  const main = p.main.files.length ? part({ act: 'main', cls: 'lead', node: ico('pdf', 20), name: 'כתב הטענות', sub: esc(p.main.files.length > 1 ? filesText(p.main) : p.main.files[0].name), pg: step(g.mainPages) }) : adder('addmain', 'כתב הטענות');
  const index = n ? (s.index ? part({ act: 'index', cls: 'soft', node: ico('list', 20), name: 'מפתח נספחים', pg: step(g.indexPages) }) : adder('index', 'מפתח נספחים')) : '';
  $('annex').innerHTML = `<header><button class="icon" data-x="home" aria-label="חזרה">${ico('back')}</button><input class="ptitle" id="ptitle" value="${esc(p.title)}" placeholder="שם כתב הטענות" aria-label="שם כתב הטענות" autocomplete="off"><button class="icon" data-x="settings" aria-label="הגדרות המסמך">${ico('gear')}</button><button class="icon" data-x="more" aria-label="אפשרויות">${ico('more', 24, 3)}</button></header>
<div class="scroll" id="asc"><div class="spine">${cover}${main}${index}<div id="annexes">${p.annexes.map((a, i) => { const q = g.parts[i], t = filesText(a); return part({ act: 'annex', i, cls: a.files.length ? '' : 'none', node: `<b>${esc(labelOf(i))}</b>`, name: a.title || 'בלי שם', sub: a.files.length ? t : 'בלי קובץ', pg: a.files.length || s.separators ? pp(q.start, q.end) : '' }); }).join('')}</div>${reading ? `<div class="part adder"><span class="node"><span class="spin"></span></span><span class="name">קורא את ${esc(reading)}</span></div>` : adder('add', n ? 'נספחים' : 'נספחים, אפשר כמה יחד')}</div></div>
<div class="foot">${foot(g)}</div>`;
  $('asc').scrollTop = y;
}
function foot(g) {
  if (making) return `<div class="sum" style="flex:1"><b>${esc(making.said || 'יוצר את הקובץ')}</b><span class="bar"><i style="width:${Math.max(3, making.p * 100)}%"></i></span></div><button class="icon" data-x="halt" aria-label="עצירה">${ico('stop')}</button>`;
  const n = p.annexes.length; return `<div class="sum"><b>${g.total ? words(g.total) : 'עוד אין מסמכים'}</b>${n ? (n === 1 ? 'נספח אחד' : n + ' נספחים') : ''}</div><button class="pill main" data-x="make" ${g.total && !reading ? '' : 'disabled'}>${ico('pdf', 20, 2)}יצירת PDF</button>`;
}
/** The work is done in the same queue as everything else; here only how far it got. */
export function progress(j) { making = j; if ($('annex').hidden || !p) return; const f = $('annex').querySelector('.foot'); if (f) f.innerHTML = foot(plan()); }

// ---- one part ----
const line = (t, x) => `<label class="line">${t}${x}</label>`, sw = (k, t, on) => `<label class="line set">${t}<input type="checkbox" role="switch" data-k="${k}" ${on ? 'checked' : ''}></label>`;
const sel = (k, t, v, l) => line(t, `<select data-k="${k}">${l.map(([a, b]) => `<option value="${a}" ${String(v) === String(a) ? 'selected' : ''}>${b}</option>`).join('')}</select>`), num = (k, t, v, a, b) => line(t, `<input class="num" type="number" inputmode="numeric" data-k="${k}" min="${a}" max="${b}" value="${v}">`);
const seg = (k, t, v, l) => `<div class="line"><span>${t}</span><span class="seg">${l.map(([a, b]) => `<button data-x="seg" data-k="${k}" data-v="${a}" aria-pressed="${v === a}">${b}</button>`).join('')}</span></div>`;
const top = (t, extra = '') => `<header><button class="icon" data-x="close" aria-label="חזרה">${ico('back')}</button><div class="t"><h1>${t}</h1></div>${extra}</header>`;
let shot = '';
function detail(k) {
  at = k; const el = $('part'), y = el.querySelector('.scroll')?.scrollTop || 0; let h;
  if (k === 'settings') h = top('הגדרות המסמך') + `<div class="scroll"><div class="lines">${settings()}</div></div>`;
  else if (k === 'cover') h = top('שער') + `<div class="scroll"><div class="lines" style="padding-top:8px">${p.cover.map((c, i) => `<div class="cov"><input class="field" data-c="${i}" value="${esc(c.text)}" placeholder="${['בית המשפט לענייני משפחה', 'פלוני נגד אלמוני', 'מספר התיק'][i] || 'טקסט'}" aria-label="שורה ${i + 1}" autocomplete="off"><div class="covtools"><span class="seg">${[[16, 'קטן'], [20, 'רגיל'], [28, 'גדול']].map(([v, n]) => `<button data-x="size" data-i="${i}" data-v="${v}" aria-pressed="${c.size === v}">${n}</button>`).join('')}</span><button class="mini" data-x="bold" data-i="${i}" aria-pressed="${c.bold}" aria-label="מודגש"><b>B</b></button><button class="mini" data-x="align" data-i="${i}" aria-label="יישור: ${{ center: 'מרכז', right: 'ימין', left: 'שמאל' }[c.align]}">${svg({ center: 'M4 6h16M7 12h10M5 18h14', right: 'M4 6h16M10 12h10M6 18h14', left: 'M4 6h16M4 12h10M4 18h14' }[c.align], 20)}</button><button class="mini" data-x="offline" data-i="${i}" aria-label="מחיקת השורה">${ico('x', 18)}</button></div></div>`).join('')}<button class="addmore" data-x="newline" style="margin:8px 0">${ico('plus', 18, 2)}שורה</button></div></div>`;
  else {
    const m = k === 'main', a = m ? p.main : p.annexes[k]; if (!a) return close(); const s = a.signature;
    h = top(m ? 'כתב הטענות' : `נספח ${esc(labelOf(k))}`, m ? '' : `<button class="icon" data-x="del" aria-label="מחיקת הנספח" style="color:#FF8E80">${ico('trash')}</button>`) + `<div class="scroll"><div class="lines">
${m ? '' : `<label class="big">שם הנספח<input class="field" data-t="title" value="${esc(a.title)}" autocomplete="off"></label>`}
<div class="files" style="margin:14px 0 6px">${a.files.map((f, i) => `<div class="rec"><div>${badge(f.kind === 'image' ? 'jpg' : 'pdf')}<span class="info"><span class="name">${esc(f.name)}</span>${words(f.kind === 'image' ? 1 : (A.pages(f.pages, f.pageCount) || []).length)}</span></div>${f.pageCount > 1 ? `<button class="cut" data-x="pages" data-i="${i}">${f.pages ? `<bdi>${esc(f.pages)}</bdi>` : 'עמודים'}</button>` : ''}${i ? `<button data-x="fup" data-i="${i}" aria-label="למעלה: ${esc(f.name)}">${ico('up', 20)}</button>` : ''}<button data-x="foff" data-i="${i}" aria-label="הסרה: ${esc(f.name)}">${ico('x', 20)}</button></div>`).join('')}</div>
${reading ? `<p class="say">קורא את ${esc(reading)}</p>` : `<button class="addmore" data-x="addfile" style="margin:0 0 8px">${ico('plus', 18, 2)}${a.files.length ? 'עוד קובץ' : 'צירוף קובץ'}</button>`}
${m ? '' : `${line('סימון', `<input class="num" data-t="label" value="${esc(a.label)}" placeholder="${esc(A.label(k + 1, p.settings.labels))}" autocomplete="off">`)}<label class="big">שם קצר במפתח<input class="field" data-t="shortTitle" maxlength="60" value="${esc(a.shortTitle)}" placeholder="${esc(a.title)}" autocomplete="off"></label><label class="big">תיאור בדף הנספח<textarea class="field" data-t="description" rows="3" style="height:104px">${esc(a.description)}</textarea></label>`}
${sw('sign', 'חתימה', !!s)}${s ? `<div class="line"><span class="sigbox">${shot ? `<img src="${shot}" alt="החתימה">` : ''}</span><button class="link" data-x="sigpic">החלפה</button></div>${sel('sig.page', 'עמוד', /^\d+$/.test(s.page) ? 'n' : s.page, [['last', 'האחרון'], ['first', 'הראשון'], ['n', 'אחר']])}${/^\d+$/.test(s.page) ? num('sig.page', 'מספר העמוד', s.page, 1, 9999) : ''}${seg('sig.corner', 'מיקום', s.corner, [['right', 'ימין'], ['center', 'מרכז'], ['left', 'שמאל']])}${num('sig.width', 'רוחב, במ״מ', s.width, 10, 120)}${num('sig.offset', 'מרחק מהתחתית, במ״מ', s.offset, 5, 150)}` : ''}</div></div>`;
  }
  el.innerHTML = h; el.hidden = false; el.querySelector('.scroll').scrollTop = y;
}
function settings() {
  const s = p.settings, n = s.numbering, on = n.scope !== 'none';
  return seg('labels', 'סימון נספחים', s.labels, [['numeric', '1'], ['hebrew', 'א'], ['roman', 'i']]) + sw('index', 'מפתח נספחים', s.index) + sw('separators', 'דף לפני כל נספח', s.separators)
    + sel('n.scope', 'מספור עמודים', n.scope, [['all', 'כל העמודים'], ['except_main', 'רק הנספחים'], ['none', 'בלי']]) + (on ? seg('n.position', 'מקום המספר', n.position, [['right', 'ימין'], ['center', 'מרכז'], ['left', 'שמאל']]) + seg('n.style', 'צורה', n.style, [['number', '7'], ['of_total', 'דף 7 מתוך 17']]) : '')
    + seg('font', 'גופן', s.font, [['david', 'דוד'], ['frank', 'פרנק רוהל']]) + sel('compression', 'הקטנת סריקות', s.compression, [['none', 'בלי'], ['light', 'קלה'], ['recommended', 'בינונית'], ['high', 'חזקה']])
    + `<details class="fold" ${foldOpen ? 'open' : ''}><summary>עוד${ico('fold', 20)}</summary>${sel('filenameDate', 'תאריך משם הקובץ', s.filenameDate, [['dd.mm.yyyy', '05.10.2026'], ['d.m.yyyy', '5.10.2026'], ['long', '5 באוקטובר 2026'], ['keep', 'כמו בקובץ'], ['remove', 'בלי']])}${sel('orientation', 'עמודים רחבים', s.orientation, [['uniform', 'הכול לאורך'], ['match', 'לרוחב']])}${sel('oversize', 'עמודים גדולים מ־A4', s.oversize, [['fit', 'להקטין'], ['keep', 'להשאיר']])}${on ? num('n.size', 'גודל המספר', n.size, 6, 36) + num('n.offset', 'מרחק מהתחתית, במ״מ', n.offset, 4, 40) + (n.position !== 'center' ? num('n.side', 'מרחק מהצד, במ״מ', n.side, 5, 50) : '') + sw('n.whiteBox', 'רקע לבן למספר', n.whiteBox) : ''}<button class="line" data-x="reset"><span>חזרה לברירת המחדל</span></button></details>`;
}
let foldOpen = false;
function set(k, v) {
  if (k === 'sign') { const a = at === 'main' ? p.main : p.annexes[at]; if (!v) a.signature = null; else if (p.signatureImage) a.signature = { page: 'last', corner: 'right', width: 40, offset: 20 }; else { detail(at); return sigPic(); } }
  else if (k.startsWith('sig.')) { const a = at === 'main' ? p.main : p.annexes[at]; a.signature[k.slice(4)] = k === 'sig.page' ? (v === 'n' ? '1' : String(v)) : v; }
  else { if (k.startsWith('n.')) p.settings.numbering[k.slice(2)] = v; else p.settings[k] = v; api.setPref('annex', p.settings); }
  soon(); detail(at);
}
const sigPic = () => api.choose('image/*', false, async ([f]) => { try { const i = await bitmap(f), c = document.createElement('canvas'), z = Math.min(1, 1200 / i.width); c.width = Math.round(i.width * z); c.height = Math.round(i.height * z); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); p.signatureImage = await A.sign(new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer())); const a = at === 'main' ? p.main : p.annexes[at]; a.signature ||= { page: 'last', corner: 'right', width: 40, offset: 20 }; look(); soon(); detail(at); } catch (e) { console.error(e); note(BAD.image); } });
function look() { if (shot) URL.revokeObjectURL(shot); shot = p.signatureImage ? URL.createObjectURL(new Blob([p.signatureImage.bytes], { type: 'image/png' })) : ''; }
function close() { at = null; $('part').hidden = true; $('part').textContent = ''; p.cover = p.cover.filter((c) => c.text.trim()); soon(); draw(); }
/** Android's back button. */
export const back = () => { if (at != null) { close(); return true; } return false; };

const ACCEPT = '.pdf,.docx,image/*,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ACT = {
  home: () => api.home(), settings: () => detail('settings'), close,
  more: () => menu(p.title || 'כתב טענות', [['new', 'כתב טענות חדש'], ['blank', 'נספח בלי קובץ'], ['del', 'מחיקה', 'danger']], async (v) => {
    if (v === 'new') { await save(); open(api, null); } if (v === 'blank') { p.annexes.push(annexOf(null)); soon(); draw(); detail(p.annexes.length - 1); }
    if (v === 'del') menu('למחוק את כתב הטענות ואת הנספחים מהאפליקציה?', [['y', 'מחיקה', 'danger']], async () => { await remove(p.id); api.home(); note('נמחק'); });
  }),
  cover: () => { if (!p.cover.length) p.cover = [28, 20, 20].map((size, i) => ({ text: '', size, bold: !i, align: 'center' })); detail('cover'); },
  main: () => { look(); detail('main'); }, annex: (d) => { look(); detail(+d.i); }, index: () => { if (p.settings.index) return detail('settings'); p.settings.index = true; soon(); draw(); },
  addmain: () => api.choose(ACCEPT, true, toMain), add: () => api.choose(ACCEPT, true, toAnnexes),
  addfile: () => { const a = at === 'main' ? p.main : p.annexes[at]; api.choose(ACCEPT, true, (l) => takeAll(l, (r) => { a.files.push(r); if (a !== p.main) a.title ||= A.title(r.name, p.settings.filenameDate); })); },
  del: () => { const i = at; menu(`למחוק את נספח ${labelOf(i)}?`, [['y', 'מחיקה', 'danger']], () => { p.annexes.splice(i, 1); close(); }); },
  async pages(d) { const a = at === 'main' ? p.main : p.annexes[at], f = a.files[+d.i], b = await tx('files', 'readonly', (t) => t.objectStore('files').get(f.id)); if (!b) return note(BAD.lost); const v = await pickPages(new Uint8Array(b).slice(), f.pages, f.name, { svg, ICON: api.ICONS, esc }).catch(() => (note(BAD.unreadable), null)); if (v != null) { f.pages = v; soon(); detail(at); } },
  fup: (d) => { const l = (at === 'main' ? p.main : p.annexes[at]).files, i = +d.i; [l[i - 1], l[i]] = [l[i], l[i - 1]]; soon(); detail(at); }, foff: (d) => { (at === 'main' ? p.main : p.annexes[at]).files.splice(+d.i, 1); soon(); detail(at); },
  sigpic: sigPic, seg: (d) => set(d.k, d.v), reset: () => { p.settings = structuredClone(A.defaults); api.setPref('annex', null); soon(); detail(at); },
  size: (d) => { p.cover[d.i].size = +d.v; soon(); detail(at); }, bold: (d) => { p.cover[d.i].bold = !p.cover[d.i].bold; soon(); detail(at); }, align: (d) => { const c = p.cover[d.i]; c.align = { center: 'right', right: 'left', left: 'center' }[c.align]; soon(); detail(at); },
  offline: (d) => { p.cover.splice(+d.i, 1); soon(); detail(at); }, newline: () => { p.cover.push({ text: '', size: 20, bold: false, align: 'center' }); detail(at); $('part').querySelector('.cov:last-of-type input')?.focus(); },
  async make() { const none = p.annexes.filter((a) => !a.files.length).length; await save(); if (none) note(none === 1 ? 'לנספח אחד אין קובץ' : `ל־${none} נספחים אין קובץ`); making = { p: 0 }; progress(making); api.queue(p.id, p.title || 'כתב טענות'); }, halt: () => making && api.halt(making.id),
};
for (const id of ['annex', 'part']) {
  const el = $(id);
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-x]'); if (b && !b.disabled) ACT[b.dataset.x](b.dataset); });
  el.addEventListener('input', (e) => { const d = e.target.dataset; if (e.target.id === 'ptitle') p.title = e.target.value; else if (d.t) p.annexes[at][d.t] = e.target.value; else if (d.c) p.cover[d.c].text = e.target.value; else return; soon(); });
  el.addEventListener('change', (e) => { const t = e.target, k = t.dataset.k; if (!k) return; set(k, t.type === 'checkbox' ? t.checked : t.type === 'number' ? Math.min(+t.max, Math.max(+t.min, Math.round(+t.value) || +t.min)) : t.value); });
  el.addEventListener('toggle', (e) => { if (e.target.matches('.fold')) foldOpen = e.target.open; }, true);
}
// ---- changing the order: by the handle, with a finger or with the arrow keys ----
const shift = (i, to) => { if (to < 0 || to >= p.annexes.length || i === to) return false; p.annexes.splice(to, 0, ...p.annexes.splice(i, 1)); soon(); return true; };
$('annex').addEventListener('keydown', (e) => { const g = e.target.closest('.grip'), d = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!g || !d) return; e.preventDefault(); const i = +g.dataset.i; if (shift(i, i + d)) { draw(); $('annexes').querySelectorAll('.grip')[i + d].focus(); } });
$('annex').addEventListener('pointerdown', (e) => {
  const g = e.target.closest('.grip'); if (!g || e.button) return; e.preventDefault();
  const from = +g.dataset.i, rows = [...$('annexes').children], me = rows[from], sc = $('asc'), gap = 8, h = me.offsetHeight + gap, mid = rows.map((r) => r.offsetTop + r.offsetHeight / 2), y0 = e.clientY, s0 = sc.scrollTop; let to = from, y = y0, raf;
  g.setPointerCapture(e.pointerId); me.classList.add('lift');
  const place = () => {
    const box = sc.getBoundingClientRect(), edge = y < box.top + 70 ? -1 : y > box.bottom - 70 ? 1 : 0; if (edge) sc.scrollTop += edge * 7;
    const d = y - y0 + sc.scrollTop - s0, c = mid[from] + d; me.style.transform = `translateY(${d}px)`;
    to = 0; for (let i = 0; i < rows.length; i++) if (i !== from && mid[i] < c) to++;
    rows.forEach((r, i) => { if (i !== from) r.style.transform = i > from && i <= to ? `translateY(${-h}px)` : i < from && i >= to ? `translateY(${h}px)` : ''; });
    raf = requestAnimationFrame(place);
  };
  raf = requestAnimationFrame(place);
  const move = (x) => { y = x.clientY; }, end = (x) => { cancelAnimationFrame(raf); g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', end); g.removeEventListener('pointercancel', end); if (x.type === 'pointerup') shift(from, to); draw(); };
  g.addEventListener('pointermove', move); g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
});

// ---- the PDF ----
export async function build(host, id, ctx) {
  api = host; await engine(); const q = await tx('projects', 'readonly', (t) => t.objectStore('projects').get(id)); if (!q) throw new Error('gone');
  const font = async (w) => new Uint8Array(await (await fetch(`lib/annex-fonts/${q.settings.font}-${w}.ttf`)).arrayBuffer());
  const with_ = (a) => ({ ...a, files: a.files.map((f) => ({ ...f, bytes: async () => { const b = await tx('files', 'readonly', (t) => t.objectStore('files').get(f.id)); if (!b) throw Object.assign(new Error('lost'), { code: 'lost' }); return new Uint8Array(b).slice(); } })) });
  try {
    const { bytes, plan: g } = await A.build({ title: q.title, cover: q.cover, settings: q.settings, signatureImage: q.signatureImage, main: q.main.files.length ? with_(q.main) : null, annexes: q.annexes.map(with_) },
      { fonts: { regular: await font('regular'), bold: await font('bold') }, decodeImage: A.image, recodeJpeg: A.recode, progress: async ({ done, steps }) => { ctx.say((done / (steps || 1)) * 0.95); await wait(0); if (!ctx.alive()) throw new Error('stopped'); } });
    const name = (q.title || 'כתב טענות').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim(), n = q.annexes.length;
    return [{ name: `${name} עם נספחים.pdf`, blob: new Blob([bytes], { type: 'application/pdf' }), note: `${words(g.total)}${n ? (n === 1 ? ', נספח אחד' : `, ${n} נספחים`) : ''}` }];
  } catch (e) { if (e.ctx && e.ctx.file) e.say = `${e.ctx.file}: ${BAD[e.code] || BAD.unreadable}`; throw e; }
}
