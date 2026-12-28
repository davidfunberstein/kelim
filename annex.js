// A pleading with its annexes: a cover, the pleading, an index and the annexes, numbered and joined into one PDF.
// This file is the screens and what is kept; the PDF itself is made by lib/annex.js, which is loaded only when it is needed.
import { kindOf, asPdf, arrange, range } from './convert.js';
import { words } from './pick-pages.js';
import { editPages } from './edit-pages.js';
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
/** One without a name is called after its first annex. */
export const list = async () => (await all()).sort((a, b) => b.at - a.at).map((x) => ({ id: x.id, title: x.title.trim() || x.annexes.find((a) => a.title.trim())?.title || 'כתב טענות', at: x.at, annexes: x.annexes.length, main: x.main.files.length }));
async function save() { clearTimeout(saving); saving = 0; if (p) { p.at = Date.now(); const q = structuredClone(p); await tx('projects', 'readwrite', (t) => t.objectStore('projects').put(q)).catch(() => note('אין מקום לשמור בטלפון')); } }
const soon = () => { clearTimeout(saving); saving = setTimeout(save, 400); };
/** Files that no project uses any more are deleted. */
async function sweep() { const used = new Set((await all()).flatMap((x) => [x.main, ...x.annexes].flatMap((a) => a.files.flatMap((f) => [f.id, f.src])))); await tx('files', 'readwrite', (t) => { const s = t.objectStore('files'), q = s.getAllKeys(); q.onsuccess = () => q.result.forEach((k) => used.has(k) || s.delete(k)); }); }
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
  const bad = [], mine = p; for (const f of files) { reading = f.name; at == null ? draw() : detail(at); try { const r = await take(f); if (p !== mine) return; put(r); } catch (e) { console.warn(e); bad.push(`${f.name}: ${BAD[e.code] || (e.message === 'locked' ? BAD.encrypted : BAD.unreadable)}`); } }
  reading = ''; await save(); at == null ? draw() : detail(at); if (bad.length) menu(bad.length === 1 ? 'קובץ אחד לא נוסף' : `${bad.length} קבצים לא נוספו`, [], 0, bad);
}
async function turnImage(bytes, r) { const i = await bitmap(new File([bytes], 'a')), t = r % 180, c = document.createElement('canvas'); c.width = t ? i.height : i.width; c.height = t ? i.width : i.height; const x = c.getContext('2d'); x.translate(c.width / 2, c.height / 2); x.rotate((r * Math.PI) / 180); x.drawImage(i, -i.width / 2, -i.height / 2); return new Uint8Array(await (await new Promise((q) => c.toBlob(q, 'image/jpeg', 0.92))).arrayBuffer()); }
const toMain = (l) => takeAll(l, (r) => { p.main.files.push(r); p.title ||= A.title(r.name, 'keep'); });
const toAnnexes = (l) => takeAll(l, (r) => p.annexes.push(annexOf(r)));
/** All of them as one annex, one after the other. */
const toOne = (l) => { let a = null; return takeAll(l, (r) => { if (a) a.files.push(r); else p.annexes.push(a = annexOf(r)); }); };
const askHow = (l) => (l.length < 2 ? toAnnexes(l) : menu(`נבחרו ${l.length} קבצים`, [['many', `${l.length} נספחים נפרדים`], ['one', 'נספח אחד, הקבצים בזה אחר זה']], (v) => (v === 'one' ? toOne(l) : toAnnexes(l))));

/** The door: an existing one, or a new one from files that were chosen. */
export async function open(host, id, files = [], first = true) {
  api = host; await engine(); if (saving) await save();
  const had = id && await tx('projects', 'readonly', (t) => t.objectStore('projects').get(id)); p = had || fresh(); p.settings = defaults(); at = null; reading = '';
  draw(); show('annex'); $('asc').scrollTop = 0;
  if (!files.length) return; const l = [...files];
  if (!had && first) await toMain([l.shift()]); if (l.length) await toAnnexes(l);
}
export const current = () => p && p.id;
/** One that was opened and left empty is not kept. */
export const leave = async () => { if (!p) return; const q = p; if (saving) await save(); if (!q.title.trim() && !q.main.files.length && !q.annexes.length && !q.cover.some((c) => c.text.trim()) && !reading) await remove(q.id); };

// ---- everything that was made here before ----
export async function history(host) {
  api = host; await leave(); p = null; at = null; $('part').hidden = true; const l = await list(); if (!l.length) return false;
  $('annex').innerHTML = `<header class="nav"><button class="bk" data-x="home">${ico('back')}חזרה</button></header>
<div class="scroll" id="asc"><div class="gl"><h1 class="big1">מחולל כתבי טענות</h1><div class="g" style="margin-top:10px"><button class="add" data-x="hnew">${ico('plus', 22, 2)}כתב טענות חדש</button></div>
<h2 class="gh">היסטוריה</h2><div class="g" id="hist">${l.map((x) => `<div class="part"><button class="pbody" data-x="hopen" data-id="${x.id}"><span class="node">${ico('pdf', 20)}</span><span class="info"><span class="name">${esc(x.title)}</span><span class="psub">${x.annexes ? (x.annexes === 1 ? 'נספח אחד' : x.annexes + ' נספחים') : 'בלי נספחים'}, ${api.when(x.at)}</span></span></button><button class="grip" style="touch-action:auto;cursor:pointer;color:var(--accent)" data-x="hmenu" data-id="${x.id}" aria-label="אפשרויות: ${esc(x.title)}">${ico('more', 22, 3)}</button></div>`).join('')}</div>
<p class="gf">הכול נשמר לבד. לוחצים כדי להמשיך או לתקן.</p></div></div>`;
  show('annex'); return true;
}
// ---- the screen ----
const pagesOf = (a) => a.files.reduce((n, f) => n + (f.kind === 'image' ? 1 : (A.pages(f.pages, f.pageCount) || []).length), 0);
const plan = () => A.plan({ mainPages: pagesOf(p.main), annexes: p.annexes.map((a) => ({ ...a, pageCount: pagesOf(a) })), settings: p.settings, cover: p.cover });
const labelOf = (i) => p.annexes[i].label.trim() || A.label(i + 1, p.settings.labels);
const pp = (a, b) => (b > a ? `${a}\u2013${b}` : `${a}`);
const go = () => ico('go', 18, 2), grp = (head, rows, under = '') => `${head ? `<h2 class="gh">${head}</h2>` : ''}<div class="g">${rows}</div>${under ? `<p class="gf">${under}</p>` : ''}`;
const add = (act, text) => `<button class="add" data-x="${act}">${ico('plus', 22, 2)}${text}</button>`, load = () => `<div class="wait2"><span class="spin"></span><span>פותח את ${esc(reading)}</span></div>`;
const more = (act, t, small, v) => `<button class="line" data-x="${act}"><span class="tx"><b>${t}</b>${small ? `<small>${small}</small>` : ''}</span><span class="val"><span>${esc(v)}</span>${go()}</span></button>`;
const filesText = (a) => (a.files.length > 1 ? `, ${a.files.length} קבצים` : '') + (a.signature ? ', עם חתימה' : '');
const at_ = (a, b) => (b > a ? `עמודים <bdi dir="ltr">${pp(a, b)}</bdi>` : `עמוד ${a}`);
function draw() {
  const g = plan(), s = p.settings, y = $('asc')?.scrollTop || 0, n = p.annexes.length, m = p.main.files, cov = p.cover.find((x) => x.text.trim());
  const main = m.length ? `<div class="part"><button class="pbody" data-x="main"><span class="node">${ico('pdf', 20)}</span><span class="info"><span class="name">${esc(m[0].name.replace(/\.[^.]+$/, ''))}</span><span class="psub">${words(g.mainPages)}${filesText(p.main)}</span></span>${go()}</button></div>` : reading && !n ? load() : add('addmain', 'בחירת קובץ');
  const rows = p.annexes.map((a, i) => { const q = g.parts[i]; return `<div class="part ${a.files.length ? '' : 'none'}" data-i="${i}"><button class="pbody" data-x="annex" data-i="${i}"><span class="node"><b>${esc(labelOf(i))}</b></span><span class="info"><span class="name">${esc(a.title || 'בלי שם')}</span><span class="psub">${a.files.length ? at_(q.start, q.end) + filesText(a) : 'עוד לא נבחר קובץ'}</span></span></button><button class="grip" data-i="${i}" aria-label="שינוי המקום של נספח ${esc(labelOf(i))}: חצים למעלה ולמטה">${ico('grip', 22)}</button></div>`; }).join('');
  $('annex').innerHTML = `<header class="nav"><button class="bk" data-x="home">${ico('back')}חזרה</button><span class="acts"><button class="icon" data-x="settings" aria-label="הגדרות">${ico('gear')}</button><button class="icon" data-x="more" aria-label="אפשרויות">${ico('more', 24, 3)}</button></span></header>
<div class="scroll" id="asc"><div class="gl"><h1 class="big1">מחולל כתבי טענות</h1>
${grp('כתב הטענות', main, m.length ? '' : 'תביעה, הגנה, בקשה או ערעור.')}
${grp('נספחים', `<div id="annexes">${rows}</div>${reading && (n || m.length) ? load() : add('add', 'הוספת נספחים')}`, n > 1 ? 'כדי לשנות את הסדר, גוררים את הידית שמשמאל.' : n ? '' : 'אפשר לבחור כמה קבצים יחד. כל קובץ יהיה נספח נפרד, והמספור נעשה לבד.')}
${grp('הקובץ שייווצר', `<div class="in"><span>שם</span><input id="ptitle" value="${esc(p.title)}" placeholder="למשל: כתב הגנה" aria-label="שם הקובץ" autocomplete="off"></div>` + more('cover', 'עמוד פתיחה', 'בית המשפט, מספר התיק והצדדים. לא חובה.', cov ? 'יש' : 'אין'))}</div></div>
<div class="foot">${foot(g)}</div>`;
  $('asc').scrollTop = y;
}
function foot(g) {
  if (making && (!making.opts || making.opts.id === p.id)) return `<div class="run"><div class="sum"><b>${esc(making.said || 'יוצר את הקובץ')}</b><span class="bar"><i style="width:${Math.max(3, making.p * 100)}%"></i></span></div><button class="icon" data-x="halt" aria-label="עצירה">${ico('stop')}</button></div>`;
  const n = p.annexes.length, ok = p.main.files.length || p.annexes.some((a) => a.files.length); return `<div class="sum">${ok ? words(g.total) + (n ? (n === 1 ? ', נספח אחד' : `, ${n} נספחים`) : '') : ''}</div><button class="pill main" data-x="make" ${ok && !reading ? '' : 'disabled'}>יצירת PDF</button>`;
}
/** The work is done in the same queue as everything else; here only how far it got. */
export function progress(j) { making = j; if ($('annex').hidden || !p) return; const f = $('annex').querySelector('.foot'); if (f) f.innerHTML = foot(plan()); }

// ---- one part ----
const line = (t, x) => `<label class="line">${t}${x}</label>`, sw = (k, t, on, small = '') => `<label class="line set"><span class="tx"><b>${t}</b>${small ? `<small>${small}</small>` : ''}</span><input type="checkbox" role="switch" data-k="${k}" ${on ? 'checked' : ''}></label>`;
const sel = (k, t, v, l) => line(t, `<select data-k="${k}">${l.map(([a, b]) => `<option value="${a}" ${String(v) === String(a) ? 'selected' : ''}>${b}</option>`).join('')}</select>`), num = (k, t, v, a, b) => line(t, `<input class="num" type="number" inputmode="numeric" data-k="${k}" min="${a}" max="${b}" value="${v}">`);
const seg = (k, t, v, l) => `<div class="line"><span>${t}</span><span class="seg">${l.map(([a, b]) => `<button data-x="seg" data-k="${k}" data-v="${a}" aria-pressed="${v === a}">${b}</button>`).join('')}</span></div>`;
const top = (t, extra = '') => `<header><button class="icon" data-x="close" aria-label="חזרה">${ico('back')}</button><div class="t"><h1>${t}</h1></div>${extra}</header>`, page = (h) => `<div class="scroll"><div class="gl">${h}</div></div>`;
const field = (attr, v, hint, label) => `<div class="in"><input ${attr} value="${esc(v)}" placeholder="${esc(hint)}" aria-label="${esc(label)}" autocomplete="off"></div>`;
let shot = '', styled = -1, foldOpen = false;
const COVER = ['בית המשפט, למשל: שלום תל אביב', 'מספר התיק', 'הצדדים, למשל: ישראלי נגד כהן'];
function coverPage() {
  return grp('', p.cover.map((c, i) => `<div><div class="in"><input data-c="${i}" value="${esc(c.text)}" placeholder="${COVER[i] || 'טקסט'}" aria-label="שורה ${i + 1}" autocomplete="off"><button class="mini" data-x="style" data-i="${i}" aria-expanded="${styled === i}" aria-label="עיצוב השורה">Aa</button></div>${styled === i ? `<div class="covtools"><span class="seg">${[[16, 'קטן'], [20, 'רגיל'], [28, 'גדול']].map(([v, n]) => `<button data-x="size" data-i="${i}" data-v="${v}" aria-pressed="${c.size === v}">${n}</button>`).join('')}</span><button class="mini" data-x="bold" data-i="${i}" aria-pressed="${c.bold}" aria-label="מודגש"><b>B</b></button><button class="mini" data-x="align" data-i="${i}" aria-label="יישור: ${{ center: 'מרכז', right: 'ימין', left: 'שמאל' }[c.align]}">${svg({ center: 'M4 6h16M7 12h10M5 18h14', right: 'M4 6h16M10 12h10M6 18h14', left: 'M4 6h16M4 12h10M4 18h14' }[c.align], 20)}</button><button class="mini" data-x="offline" data-i="${i}" aria-label="מחיקת השורה" style="color:#FF6961">${ico('trash', 20)}</button></div>` : ''}</div>`).join('') + add('newline', 'עוד שורה'), 'העמוד הראשון בקובץ. אם הפרטים כבר כתובים בכתב הטענות, אין בו צורך. כשכל השורות ריקות, הוא לא נוסף.');
}
function partPage(k) {
  const m = k === 'main', a = m ? p.main : p.annexes[k], s = a.signature;
  const files = a.files.map((f, i) => `<div class="rec"><div>${badge(f.kind === 'image' ? 'jpg' : 'pdf')}<span class="info"><span class="name">${esc(f.name)}</span>${words(f.kind === 'image' ? 1 : (A.pages(f.pages, f.pageCount) || []).length)}</span></div><button class="cut" data-x="edit" data-i="${i}" aria-label="עריכה: ${esc(f.name)}">עריכה</button>${i ? `<button data-x="fup" data-i="${i}" aria-label="למעלה: ${esc(f.name)}">${ico('up', 20)}</button>` : ''}<button data-x="foff" data-i="${i}" aria-label="הסרה: ${esc(f.name)}">${ico('x', 20)}</button></div>`).join('');
  return (m ? '' : grp('שם הנספח', field('data-t="title"', a.title, 'למשל: חוזה השכירות', 'שם הנספח')))
    + grp(m ? 'הקבצים' : 'הקבצים בנספח', (files ? `<div class="files">${files}</div>` : '') + (reading ? load() : add('addfile', a.files.length ? 'עוד קובץ' : 'בחירת קובץ')), a.files.length > 1 ? 'הקבצים יופיעו בזה אחר זה, לפי הסדר הזה.' : m ? '' : 'אפשר לצרף כמה קבצים לאותו נספח. הם יופיעו בזה אחר זה.')
    + (!m && k && a.files.length ? grp('', `<button class="add" data-x="join">איחוד עם נספח ${esc(labelOf(k - 1))}</button>`).replace('class="g"', 'class="g" style="margin-top:22px"') : '')
    + (!m && !s ? '' : grp('חתימה', sw('sign', 'הוספת תמונה של החתימה', !!s) + (s ? `<div class="line"><span class="sigbox">${shot ? `<img src="${shot}" alt="החתימה">` : ''}</span><button class="link" data-x="sigpic" style="font-weight:400">החלפה</button></div>${sel('sig.page', 'באיזה עמוד', /^\d+$/.test(s.page) ? 'n' : s.page, [['last', 'האחרון'], ['first', 'הראשון'], ['n', 'אחר']])}${/^\d+$/.test(s.page) ? num('sig.page', 'מספר העמוד', s.page, 1, 9999) : ''}${seg('sig.corner', 'צד', s.corner, [['right', 'ימין'], ['center', 'מרכז'], ['left', 'שמאל']])}${num('sig.width', 'רוחב במ״מ', s.width, 10, 120)}${num('sig.offset', 'גובה מתחתית הדף, במ״מ', s.offset, 5, 150)}` : ''), s ? '' : 'בוחרים צילום של החתימה שלך, והיא מודפסת על כתב הטענות.'))
    + (m ? '' : `<div class="g" style="margin-top:22px"><details class="fold" ${foldOpen ? 'open' : ''}><summary>אפשרויות נוספות${ico('fold', 20)}</summary><div class="in"><span>מספר הנספח</span><input data-t="label" value="${esc(a.label)}" placeholder="${esc(A.label(k + 1, p.settings.labels))}" aria-label="מספר הנספח" autocomplete="off"></div>${field('data-t="shortTitle" maxlength="60"', a.shortTitle, 'שם קצר יותר, למפתח הנספחים', 'שם קצר למפתח הנספחים')}<div class="in"><textarea data-t="description" rows="3" placeholder="הסבר שיודפס בדף שלפני הנספח" aria-label="הסבר שיודפס בדף שלפני הנספח">${esc(a.description)}</textarea></div></details></div>`);
}
function detail(k) {
  if (k !== 'cover' && k !== 'settings' && k !== 'main' && !p.annexes[k]) return close();
  const same = at === k, el = $('part'), y = same ? el.querySelector('.scroll')?.scrollTop || 0 : 0; at = k;
  el.innerHTML = k === 'settings' ? top('הגדרות') + page(settings()) : k === 'cover' ? top('עמוד פתיחה') + page(coverPage())
    : top(k === 'main' ? 'כתב הטענות' : `נספח ${esc(labelOf(k))}`, k === 'main' ? '' : `<button class="icon" data-x="del" aria-label="מחיקת הנספח" style="color:#FF6961">${ico('trash')}</button>`) + page(partPage(k));
  el.hidden = false; el.querySelector('.scroll').scrollTop = y;
}
function settings() {
  const s = p.settings, n = s.numbering, on = n.scope !== 'none';
  return '<p class="gf" style="padding-top:4px">ההגדרות חלות על כל כתבי הטענות.</p>' + grp('נספחים', sw('index', 'מפתח נספחים', s.index, 'רשימה של הנספחים, עם מספרי העמודים') + sw('separators', 'דף לפני כל נספח', s.separators, 'עם מספר הנספח ושמו') + seg('labels', 'סימון הנספחים', s.labels, [['numeric', '1, 2'], ['hebrew', 'א, ב'], ['roman', 'i, ii']]))
    + grp('מספרי עמודים', sel('n.scope', 'על אילו עמודים', n.scope, [['all', 'כל העמודים'], ['except_main', 'רק הנספחים'], ['none', 'בלי מספרים']]) + (on ? seg('n.position', 'מקום בדף', n.position, [['right', 'ימין'], ['center', 'מרכז'], ['left', 'שמאל']]) + seg('n.style', 'איך זה ייראה', n.style, [['number', '7'], ['of_total', '7 מתוך 17']]) : ''))
    + grp('גופן', seg('font', 'גופן', s.font, [['david', 'David'], ['frank', 'Frank Ruhl']]), 'לעמוד הפתיחה, למפתח ולדפים שלפני הנספחים. הקבצים שלך לא משתנים.')
    + grp('גודל הקובץ', sel('compression', 'הקטנת סריקות', s.compression, [['none', 'בלי'], ['light', 'מעט'], ['recommended', 'בינוני'], ['high', 'הרבה']]), 'סריקות ותמונות יתפסו פחות מקום. ככל שמקטינים יותר, הן פחות חדות.')
    + grp('', `<details class="fold" ${foldOpen ? 'open' : ''}><summary>אפשרויות נוספות${ico('fold', 20)}</summary>${sel('filenameDate', 'תאריך שמופיע בשם קובץ', s.filenameDate, [['dd.mm.yyyy', '05.10.2026'], ['d.m.yyyy', '5.10.2026'], ['long', '5 באוקטובר 2026'], ['keep', 'כמו שהוא'], ['remove', 'להסיר']])}${sel('orientation', 'עמודים לרוחב', s.orientation, [['uniform', 'על דף לאורך'], ['match', 'על דף לרוחב']])}${sel('oversize', 'עמודים גדולים מ־A4', s.oversize, [['fit', 'להקטין'], ['keep', 'להשאיר']])}${on ? num('n.size', 'גודל המספר', n.size, 6, 36) + num('n.offset', 'מרחק מתחתית הדף, במ״מ', n.offset, 4, 40) + (n.position !== 'center' ? num('n.side', 'מרחק מצד הדף, במ״מ', n.side, 5, 50) : '') + sw('n.whiteBox', 'רקע לבן מאחורי המספר', n.whiteBox) : ''}</details>`).replace('class="g"', 'class="g" style="margin-top:22px"') + grp('', '<button class="add" data-x="reset">חזרה לברירת המחדל</button>').replace('class="g"', 'class="g" style="margin-top:22px"');
}
function set(k, v) {
  if (k === 'sign') { const a = at === 'main' ? p.main : p.annexes[at]; if (!v) a.signature = null; else if (p.signatureImage) a.signature = { page: 'last', corner: 'right', width: 40, offset: 20 }; else { detail(at); return sigPic(); } }
  else if (k.startsWith('sig.')) { const a = at === 'main' ? p.main : p.annexes[at]; a.signature[k.slice(4)] = k === 'sig.page' ? (v === 'n' ? '1' : String(v)) : v; }
  else { if (k.startsWith('n.')) p.settings.numbering[k.slice(2)] = v; else p.settings[k] = v; api.setPref('annex', p.settings); }
  soon(); at == null ? draw() : detail(at);
}
const sigPic = () => api.choose('image/*', false, async ([f]) => { try { const i = await bitmap(f), c = document.createElement('canvas'), z = Math.min(1, 1200 / i.width); c.width = Math.round(i.width * z); c.height = Math.round(i.height * z); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); p.signatureImage = await A.sign(new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer())); const a = at === 'main' ? p.main : p.annexes[at]; a.signature ||= { page: 'last', corner: 'right', width: 40, offset: 20 }; look(); soon(); detail(at); } catch (e) { console.error(e); note(BAD.image); } });
function look() { if (shot) URL.revokeObjectURL(shot); shot = p.signatureImage ? URL.createObjectURL(new Blob([p.signatureImage.bytes], { type: 'image/png' })) : ''; }
function close() { at = null; $('part').hidden = true; $('part').textContent = ''; p.cover = p.cover.filter((c) => c.text.trim()); soon(); draw(); }
/** Android's back button. */
export const back = () => { if (at != null) { close(); return true; } if (p) { ACT.home(); return true; } return false; };

const ACCEPT = '.pdf,.docx,image/*,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ACT = {
  home: async () => { if (!p || !await history(api)) api.home(); }, hnew: () => open(api, null), hopen: (d) => open(api, d.id),
  hmenu: (d) => menu('כתב הטענות', [['open', 'פתיחה'], ['del', 'מחיקה', 'danger']], (v) => (v === 'open' ? open(api, d.id) : menu('למחוק את כתב הטענות ואת הנספחים מהאפליקציה?', [['y', 'מחיקה', 'danger']], async () => { await remove(d.id); note('נמחק'); if (!await history(api)) api.home(); }))),
  settings: () => detail('settings'), close,
  more: () => menu(p.title || 'כתב טענות', [['new', 'כתב טענות חדש'], ['blank', 'נספח בלי קובץ'], ['del', 'מחיקת כתב הטענות', 'danger']], async (v) => {
    if (v === 'new') { await save(); open(api, null); } if (v === 'blank') { p.annexes.push(annexOf(null)); soon(); draw(); detail(p.annexes.length - 1); }
    if (v === 'del') menu('למחוק את כתב הטענות ואת הנספחים מהאפליקציה?', [['y', 'מחיקה', 'danger']], async () => { await remove(p.id); note('נמחק'); if (!await history(api)) api.home(); });
  }),
  style: (d) => { styled = styled === +d.i ? -1 : +d.i; detail(at); }, cover: () => { styled = -1; if (!p.cover.length) p.cover = [28, 20, 20].map((size, i) => ({ text: '', size, bold: !i, align: 'center' })); detail('cover'); },
  main: () => { look(); detail('main'); }, annex: (d) => { look(); detail(+d.i); },
  addmain: () => api.choose(ACCEPT, true, toMain), add: () => api.choose(ACCEPT, true, askHow),
  addfile: () => { const a = at === 'main' ? p.main : p.annexes[at]; api.choose(ACCEPT, true, (l) => takeAll(l, (r) => { a.files.push(r); if (a !== p.main) a.title ||= A.title(r.name, p.settings.filenameDate); })); },
  del: () => { const i = at; menu(`למחוק את נספח ${labelOf(i)}?`, [['y', 'מחיקה', 'danger']], () => { p.annexes.splice(i, 1); close(); }); },
  /** The edited file is made again from the one that was attached, so every edit can be taken back. */
  async edit(d) {
    const a = at === 'main' ? p.main : p.annexes[at], f = a.files[+d.i], image = f.kind === 'image', src = f.src || f.id, b = await tx('files', 'readonly', (t) => t.objectStore('files').get(src)); if (!b) return note(BAD.lost);
    try {
      const bytes = new Uint8Array(b), now = f.edit || (f.pages ? range(f.pages, f.pageCount).map((i) => ({ n: i + 1, r: 0 })) : null);
      const v = await editPages({ bytes: bytes.slice(), image, list: now, name: f.name }, { svg, ICON: api.ICONS, esc, note }); if (!v) return;
      const full = f.srcPages || f.pageCount, same = v.length === full && v.every((x, i) => x.n === i + 1 && !x.r); let n = { ...f, pages: '' };
      if (same) { n.id = src; n.pageCount = full; delete n.src; delete n.edit; delete n.srcPages; }
      else { const o = image ? await turnImage(bytes, v[0].r) : await arrange(bytes.slice(), v); n.id = uid(); await tx('files', 'readwrite', (t) => t.objectStore('files').put(o.buffer.byteLength === o.length ? o.buffer : o.slice().buffer, n.id)); Object.assign(n, { src, edit: v, srcPages: full, pageCount: v.length }); }
      a.files[a.files.indexOf(f)] = n; await save(); await sweep(); detail(at);
    } catch (e) { console.error(e); note(e.code ? BAD[e.code] : 'העריכה לא נשמרה'); }
  },
  join: () => { const k = at, a = p.annexes[k - 1], b = p.annexes[k]; menu(`הקבצים יעברו לסוף של נספח ${labelOf(k - 1)}`, [['y', 'איחוד']], () => { a.files.push(...b.files); a.signature ||= b.signature; p.annexes.splice(k, 1); soon(); draw(); detail(k - 1); }); },
  fup: (d) => { const l = (at === 'main' ? p.main : p.annexes[at]).files, i = +d.i; [l[i - 1], l[i]] = [l[i], l[i - 1]]; soon(); detail(at); }, foff: (d) => { (at === 'main' ? p.main : p.annexes[at]).files.splice(+d.i, 1); soon(); detail(at); },
  sigpic: sigPic, seg: (d) => set(d.k, d.v), reset: () => { p.settings = structuredClone(A.defaults); api.setPref('annex', null); soon(); detail(at); },
  size: (d) => { p.cover[d.i].size = +d.v; soon(); detail(at); }, bold: (d) => { p.cover[d.i].bold = !p.cover[d.i].bold; soon(); detail(at); }, align: (d) => { const c = p.cover[d.i]; c.align = { center: 'right', right: 'left', left: 'center' }[c.align]; soon(); detail(at); },
  offline: (d) => { p.cover.splice(+d.i, 1); styled = -1; soon(); detail(at); }, newline: () => { p.cover.push({ text: '', size: 20, bold: false, align: 'center' }); detail(at); [...$('part').querySelectorAll('[data-c]')].at(-1)?.focus(); },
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
  const g = e.target.closest('.grip'); if (!g || !g.dataset.i || e.button) return; e.preventDefault();
  const from = +g.dataset.i, rows = [...$('annexes').children], me = rows[from], sc = $('asc'), gap = 0, h = me.offsetHeight + gap, mid = rows.map((r) => r.offsetTop + r.offsetHeight / 2), y0 = e.clientY, s0 = sc.scrollTop; let to = from, y = y0, raf;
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
  api = host; await engine(); const q = await tx('projects', 'readonly', (t) => t.objectStore('projects').get(id)); if (!q) throw new Error('gone'); q.settings = defaults();
  const font = async (w) => new Uint8Array(await (await fetch(`lib/annex-fonts/${q.settings.font}-${w}.ttf`)).arrayBuffer());
  const with_ = (a) => ({ ...a, files: a.files.map((f) => ({ ...f, bytes: async () => { const b = await tx('files', 'readonly', (t) => t.objectStore('files').get(f.id)); if (!b) throw Object.assign(new Error('lost'), { code: 'lost' }); return new Uint8Array(b).slice(); } })) });
  try {
    const { bytes, plan: g } = await A.build({ title: q.title, cover: q.cover, settings: q.settings, signatureImage: q.signatureImage, main: q.main.files.length ? with_(q.main) : null, annexes: q.annexes.map(with_) },
      { fonts: { regular: await font('regular'), bold: await font('bold') }, decodeImage: A.image, recodeJpeg: A.recode, progress: async ({ done, steps }) => { ctx.say((done / (steps || 1)) * 0.95); await wait(0); if (!ctx.alive()) throw new Error('stopped'); } });
    const name = (q.title || 'כתב טענות').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim(), n = q.annexes.length;
    return [{ name: `${name} עם נספחים.pdf`, blob: new Blob([bytes], { type: 'application/pdf' }), note: `${words(g.total)}${n ? (n === 1 ? ', נספח אחד' : `, ${n} נספחים`) : ''}` }];
  } catch (e) { if (e.ctx && e.ctx.file) e.say = `${e.ctx.file}: ${BAD[e.code] || BAD.unreadable}`; throw e; }
}
