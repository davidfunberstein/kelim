// The screens: one list of everything, choosing what to do with a file, the result, settings.
import { DO, targets, kindOf, base, b64, pageCount, range, rest, Stopped } from './convert.js';
import { RUN, probe, guess, targetOf } from './media.js';
import { talk } from './talk.js';
const VERSION = '3.0', $ = (i) => document.getElementById(i), phone = window.Phone || null;
const iphone = /^(iPhone|iPad|iPod)/.test(navigator.platform) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const svg = (d, size = 24, w = 1.75) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = { back: 'M9 5l7 7-7 7', save: 'M12 4v11M7 10l5 5 5-5M5 20h14', share: 'M12 15V4M8 7.5L12 3.5l4 4M7 11H5v9h14v-9h-2', more: 'M12 5.5v.01M12 12v.01M12 18.5v.01', stop: 'M7 7h10v10H7z', x: 'M6 6l12 12M18 6L6 18', up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', plus: 'M12 5v14M5 12h14', fold: 'M7 10l5 5 5-5',
  cam: 'M4 8h3.5L9 5.5h6L16.5 8H20v11H4zM12 10a3.2 3.2 0 1 0 0 6.4a3.2 3.2 0 1 0 0-6.4', mic: 'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3', conv: 'M7 4L3.5 7.5L7 11M3.5 7.5H17a3.5 3.5 0 0 1 3.5 3.5M17 20l3.5-3.5L17 13M20.5 16.5H7A3.5 3.5 0 0 1 3.5 13', small: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5', talk: 'M4 5h16v11H10l-5 4v-4H4zM8 9h8M8 12h5' };
const RED = ['#43201F', '#FF9C8F'], BLUE = ['#1C2C4E', '#9DBBFF'], VIOLET = ['#30264A', '#C6AEFF'], GREY = ['#2C2C33', '#C4C4CC'], GREEN = ['#173A2C', '#7FDDB0'], TEAL = ['#143230', '#5EEAD4'], PINK = ['#3A1C2D', '#F9A8D4'], GOLD = ['#3B2F13', '#FCD34D'];
const COLOR = { pdf: RED, docx: BLUE, md: VIOLET, txt: GREY, html: GREY, csv: GREEN, xlsx: GREEN, pptx: ['#432A18', '#FDA47A'], zip: GOLD };
for (const e of ['jpg', 'png', 'webp', 'gif', 'bmp', 'tiff', 'heic', 'heif', 'avif']) COLOR[e] = GREEN;
for (const e of ['mp3', 'm4a', 'wav', 'ogg', 'opus', 'flac', 'aac', 'amr', 'wma', '3ga', 'oga', 'caf', 'aif', 'aiff']) COLOR[e] = TEAL;
for (const e of ['mp4', 'mov', 'mkv', 'webm', 'avi', '3gp', 'm4v', 'wmv', 'mpg', 'mpeg', 'flv', 'ts', 'mts']) COLOR[e] = PINK;
const ext = (n) => { const e = (/\.([^.]+)$/.exec(n) || [])[1]?.toLowerCase(); return { jpeg: 'jpg', jfif: 'jpg', tif: 'tiff', markdown: 'md', htm: 'html' }[e] || e || ''; };
const tile = (t, [bg, c]) => `<span class="kind" style="background:${bg};color:${c}">${t}</span>`;
const badge = (e) => tile(`<b>${esc(e === 'docx' ? 'DOC' : e.slice(0, 4).toUpperCase() || '?')}</b>`, COLOR[e] || GREY);
const REC = { call: ['#17301F', '#86EFAC', 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2'], voice: ['#1B2747', '#93B4FF', 'M4 5h16v11H10l-5 4v-4H4zM9 9v3M12 8v5M15 9v3'], group: ['#2C2442', '#C4B5FD', 'M9 6a3 3 0 1 0 0 6a3 3 0 1 0 0-6M3.5 19a5.5 5.5 0 0 1 11 0M16 7a2.5 2.5 0 0 1 0 5M17 14.5a5 5 0 0 1 3.5 4.5'], video: ['#3A1C2D', '#F9A8D4', 'M3 6h12v12H3zM15 10l6-3v10l-6-3'], mic: ['#3B2318', '#FDA47A', ICON.mic], file: ['#143230', '#5EEAD4', 'M4 10v4M8 7v10M12 4v16M16 8v8M20 10v4'] };
const mb = (n) => (n < 1000 ? n + ' בתים' : n < 1e6 ? Math.round(n / 1e3) + ' ק״ב' : n < 1e9 ? (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + ' מגה' : (n / 1e9).toFixed(2) + ' ג׳יגה');
const when = (t) => { const d = new Date(t), n = new Date(), h = d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }); return d.toDateString() === n.toDateString() ? h : d.toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', year: d.getFullYear() === n.getFullYear() ? undefined : 'numeric' }) + ', ' + h; };
const long = (s) => { const m = Math.floor(s / 60); return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
const LABEL = { docx: 'Word', txt: 'טקסט', md: 'Markdown', search: 'סריקה לחיפוש', pages: 'חלק מהעמודים' };
const HINT = { pdf: 'לשליחה', docx: 'לעריכה', txt: 'רק הטקסט', md: 'Markdown', jpg: 'לכל מקום', png: 'הכי חדה', webp: 'קלה', gif: 'מונפש', bmp: 'ישן', tiff: 'לדפוס', mp4: 'לכל מכשיר', mov: 'לאייפון', mkv: 'למחשב', webm: 'לאתרים', avi: 'ישן', mp3: 'לכל נגן', m4a: 'לאייפון', wav: 'איכות מלאה', ogg: 'קוד פתוח', opus: 'וואטסאפ', flac: 'בלי איבוד', aac: 'קול בלבד', search: 'סריקה לחיפוש', pages: 'חלק מהעמודים' };
const label = (k) => LABEL[k] || k.toUpperCase(), outExt = (k) => (k === 'search' || k === 'pages' ? 'pdf' : k);
const GROUP = [['מסמך', ['pdf', 'docx', 'txt', 'md']], ['תמונה', ['jpg', 'png', 'webp', 'gif', 'bmp', 'tiff']], ['וידאו', ['mp4', 'mov', 'mkv', 'webm', 'avi']], ['קול', ['mp3', 'm4a', 'wav', 'ogg', 'opus', 'flac', 'aac']], ['עוד', ['search', 'pages']]];
const WRONG = {
  locked: 'הקובץ נעול בסיסמה. צריך לשמור עותק בלי סיסמה.', 'bad-pdf': 'קובץ ה־PDF פגום.', 'bad-word': 'קובץ ה־Word פגום, או שהוא מסוג DOC ישן. אפשר לשמור אותו ב־Word כ־DOCX.', 'bad-image': 'הטלפון לא הצליח לפתוח את התמונה.',
  'no-text': 'לא נמצא טקסט בקובץ.', 'has-text': 'בקובץ הזה כבר אפשר לחפש.', 'already-small': 'הקובץ כבר דחוס היטב, אין מה להקטין בו.', fits: 'הקובץ כבר קטן מהגודל שביקשת.', packed: 'קובץ ארכיון כבר דחוס, אי אפשר להקטין אותו עוד.', signed: 'המסמך חתום דיגיטלית, והקטנה תבטל את החתימה. לכן הוא לא שונה.',
  'bad-range': 'מספרי העמודים לא מתאימים לקובץ.', memory: 'הקובץ גדול מדי לזיכרון של הטלפון.', full: 'אין מספיק מקום פנוי בטלפון.', 'no-sound': 'אין קול בקובץ הזה.', 'no-video': 'אין וידאו בקובץ הזה.',
};
// ---- what is kept on the phone ----
const db = new Promise((r, j) => { const q = indexedDB.open('conversions', 2); q.onupgradeneeded = () => { const d = q.result; if (d.objectStoreNames.contains('done')) d.deleteObjectStore('done'); d.createObjectStore('meta', { keyPath: 'id' }); d.createObjectStore('data'); }; q.onsuccess = () => r(q.result); q.onerror = () => j(q.error); });
const store = async (names, mode, fn) => { const t = (await db).transaction(names, mode), q = fn(t); return new Promise((r, j) => { t.oncomplete = () => r(q && q.result); t.onerror = t.onabort = () => j(t.error || new Error('full')); }); };
const meta = ({ id, name, note, at, size, type, from }) => ({ id, name, note, at, size, type, from });
// Some iPhones lose blobs kept in the database, so there small files are kept as bytes.
async function keep(r, blob) { const d = iphone && blob.size < 6e7 ? await blob.arrayBuffer() : blob; await store(['meta', 'data'], 'readwrite', (t) => { t.objectStore('meta').put(meta(r)); t.objectStore('data').put(d, r.id); }); }
/** The file itself is read only when it is needed. */
async function blobOf(r) { const d = await store('data', 'readonly', (t) => t.objectStore('data').get(r.id)); if (!d) throw new Error('gone'); return new Blob([d], { type: r.type }); }
const fileOf = async (r) => new File([await blobOf(r)], r.name, { type: r.type });
const pref = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, setPref = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* the default stays */ } };

let items = [], recs = [], jobs = [], busy = false, chosen = [], mode = '', pick = '', query = '', count = 0, facts = [], sizes = {}, people = 0;
const START = { one: true, a4: true, range: '', level: 'mid', mb: 10, max_side: 'auto', drop_audio: false, gray: false, sample: false };
let opts = { ...START };
let noteT;
function note(s) { const n = $('note'); n.textContent = s; n.className = $('make').hidden ? '' : 'top-note'; n.hidden = false; clearTimeout(noteT); noteT = setTimeout(() => { n.hidden = true; }, 3800); }
function show(id) { if (id === 'home' && !$('make').hidden) $('note').hidden = true; for (const s of ['home', 'make', 'view', 'settings']) $(s).hidden = s !== id; if (id !== 'view') stopView(); }
function menu(title, list, fn) {
  const d = $('ask'); d.innerHTML = `<h2 dir="auto">${esc(title)}</h2><div class="menu">${list.map(([v, t, c]) => `<button data-v="${v}" class="${c || ''}">${esc(t)}</button>`).join('')}<button data-v="">ביטול</button></div>`;
  d.onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b && e.target !== d) return; d.close(); if (b && b.dataset.v) fn(b.dataset.v); }; d.showModal();
}
// ---- the list ----
const btn = (act, icon, name, id) => `<button data-do="${act}" data-id="${esc(id)}" aria-label="${esc(name)}">${svg(ICON[icon], 22, icon === 'more' ? 3 : 1.75)}</button>`;
const progress = (j) => (j.err ? `<span class="state"><i style="background:#FF8E80"></i><span style="white-space:normal">${esc(j.err)}</span></span>` : j.p == null ? '<span class="state"><span>ממתין בתור</span></span>' : `<span class="state"><span>${esc(line(j))}</span></span><span class="bar" role="progressbar" aria-valuenow="${Math.round(j.p * 100)}" aria-label="התקדמות"><i style="width:${Math.max(3, j.p * 100)}%"></i></span>`);
function line(j) {
  const s = (performance.now() - j.t0) / 1000, left = j.p > 0.04 && s > 6 ? s / j.p - s : 0;
  return `${j.p ? Math.round(j.p * 100) + '%, ' : ''}${j.said || j.doing}${left > 5 ? left < 60 ? ', נשארה פחות מדקה' : left < 120 ? ', נשארו כשתי דקות' : `, נשארו כ־${Math.round(left / 60)} דקות` : ''}`;
}
function rowDone(r) {
  const saved = r.from ? `<span class="good">קטן ב־${Math.round(100 - (100 * r.size) / r.from)}%</span>, ${mb(r.size)}` : mb(r.size);
  return `<div class="rec"><button class="open" data-do="open" data-id="${r.id}">${badge(ext(r.name))}<span class="info"><span class="name">${esc(base(r.name))}</span><span class="state"><span>${r.note && !r.from ? esc(r.note) + ', ' : ''}${saved}, ${when(r.at)}</span></span></span></button>${iphone ? '' : btn('save', 'save', 'שמירה: ' + r.name, r.id)}${btn('share', 'share', (iphone ? 'שיתוף או שמירה: ' : 'שיתוף: ') + r.name, r.id)}</div>`;
}
function rowRec(r) {
  const k = REC[r.kind] || REC.file, bar = r.p > 0 && (r.active || r.stopped) ? `<span class="bar"><i style="width:${r.p}%"></i></span>` : '';
  const side = r.active ? btn('tstop', 'stop', 'עצירה: ' + r.title, r.id) : r.has ? btn('tmenu', 'more', 'אפשרויות: ' + r.title, r.id) : r.empty ? btn('tmenu', 'more', 'אפשרויות: ' + r.title, r.id) : `<button data-do="trun" data-id="${esc(r.id)}" class="go">תמלול</button>`;
  return `<div class="rec"><button class="open" data-do="topen" data-id="${esc(r.id)}">${tile(svg(k[2], 20), k)}<span class="info"><span class="name">${esc(r.title)}</span><span class="state">${r.dot ? `<i style="background:${esc(r.dot)}"></i>` : ''}<span>${esc(r.status)}</span></span>${r.snip ? `<span class="hit">${esc(r.snip)}</span>` : ''}${bar}</span></button>${side}</div>`;
}
function home() {
  const q = query.trim().toLowerCase(), all = items.length + recs.length, l = [...items.filter((r) => !q || r.name.toLowerCase().includes(q)), ...recs].sort((a, b) => b.at - a.at), fresh = recs.filter((r) => r.fresh).length;
  const rows = (q ? '' : [...jobs].reverse().map((j) => `<div class="rec" id="j${j.id}"><div class="open">${j.to === 'small' ? tile(svg(ICON.small, 20), BLUE) : badge(outExt(j.to))}<span class="info"><span class="name">${esc(j.title)}</span>${progress(j)}</span></div>${btn(j.err ? 'drop' : 'halt', j.err ? 'x' : 'stop', (j.err ? 'סגירה: ' : 'עצירה: ') + j.title, j.id)}</div>`).join('')) + l.map((r) => (r.kind ? rowRec(r) : rowDone(r))).join('');
  const add = iphone && !installed ? `<div class="card" style="margin-bottom:8px"><h3>כדי שתעבוד בלי אינטרנט</h3><ol class="how"><li>לוחצים על כפתור השיתוף של Safari <span>${svg(ICON.share, 20)}</span></li><li>בוחרים "הוספה למסך הבית"</li><li>פותחים מהסמל החדש</li></ol></div>` : !phone && !iphone && !installed ? '<a class="link" href="android/">יש לי אנדרואיד</a>' : '';
  const none = q ? '<p class="empty">לא נמצא קובץ מתאים</p>' : `<p class="empty">בוחרים קובץ, ואז מה לעשות איתו: לתמלל, להקטין או להמיר.<br>הקבצים לא יוצאים מהטלפון.</p>`;
  if (!$('rows')) $('home').innerHTML = `<div class="top"><h2>ארגז כלים</h2><button class="icon" data-do="settings" aria-label="הגדרות">${svg(ICON.gear)}</button></div><input id="q" type="search" placeholder="חיפוש בשמות ובתמלולים" aria-label="חיפוש" autocomplete="off"><div id="rows" class="scroll"></div><div class="float"><button class="round" data-do="cam" aria-label="צילום מסמך">${svg(ICON.cam)}</button><button class="pill main" data-do="pick">${svg(ICON.plus, 22, 2)}בחירת קבצים</button>${talk.record ? `<button class="round" data-do="mic" aria-label="הקלטה">${svg(ICON.mic)}</button>` : ''}</div>`;
  $('q').hidden = all < 6 && !query;
  $('rows').innerHTML = add + (fresh > 1 && !q ? `<button class="link" data-do="tall" style="align-self:start">תמלול כל ${fresh} ההקלטות החדשות</button>` : '') + (rows || none);
}
function tick(j) { const e = $('j' + j.id), i = e && e.querySelector('.bar i'); if (!i) return; i.style.width = Math.max(3, j.p * 100) + '%'; e.querySelector('.state span').textContent = line(j); i.parentNode.setAttribute('aria-valuenow', Math.round(j.p * 100)); }
/** Recordings live apart, in the transcription part; it says when something changed. */
window.recordings = async () => { try { recs = await talk.list(query.trim()); } catch (e) { console.error(e); } if (!$('home').hidden) home(); if (mode === 'talk' && !$('make').hidden) make(); };
// ---- choosing ----
const KINDNAME = { video: 'סרטון', audio: 'הקלטה', image: 'תמונה', pdf: 'PDF', word: 'מסמך', office: 'מסמך', text: 'טקסט', packed: 'ארכיון', other: 'קובץ' };
const kinds = () => chosen.map(kindOf), some = (...k) => kinds().some((x) => k.includes(x)), every = (...k) => kinds().every((x) => k.includes(x));
function modes() {
  const m = [], t = every('audio', 'video') || (phone && (some('audio', 'video') || (chosen.length === 1 && ext(chosen[0].name) === 'zip')));
  if (t) m.push('talk'); if (!every('packed')) m.push('small'); if (targets(chosen).length) m.push('conv');
  return m;
}
async function add(list) { chosen.push(...list); await setup(true); }
async function setup(fresh) {
  const m = modes(); if (!m.includes(mode)) mode = every('audio') || (some('audio') && m[0] === 'talk') || !m.includes('small') ? m[0] : every('video') || !m.includes('conv') ? 'small' : 'conv';
  if (!targets(chosen).includes(pick)) pick = '';
  if (fresh) { count = 0; facts = []; sizes = {}; }
  make(); show('make'); $('make').querySelector('#msc').scrollTop = 0;
  if (!fresh) return;
  const mine = chosen, n = chosen.length;
  if (n === 1 && kindOf(chosen[0]) === 'pdf') count = await pageCount(chosen[0]);
  facts = await Promise.all(chosen.map((f) => (['audio', 'video'].includes(kindOf(f)) ? probe(f) : null)));
  if (mine !== chosen || n !== chosen.length || $('make').hidden) return;
  make(); if (every('image')) weigh();
}
/** Pictures: the first one is really made smaller, to know what to expect. */
async function weigh() {
  const f = chosen[0], n = chosen.length, r = {}; if (f.size > 4e7) return;
  try { for (const level of ['light', 'mid', 'strong']) r[level] = Math.min(1, (await RUN.image({ name: f.name, stops: new Set() }, f, { ...S(), level, mode: 'quality' }, () => 0)).blob.size / f.size); } catch (e) { return console.warn(e); }
  if (f !== chosen[0] || n !== chosen.length) return;
  sizes = r; if (!$('make').hidden && mode === 'small') make();
}
/** The settings in the words of the engines. */
const S = () => ({ mode: opts.level === 'size' ? 'target' : 'quality', level: opts.level === 'size' ? 'mid' : opts.level, target_mb: opts.mb, max_side: opts.max_side, fps_max: '30', vcodec: 'avc', engine: 'hw', v_akbps: '64', drop_audio: opts.drop_audio, afmt: 'mp3', mono: true, ifmt: 'auto', exif: true, gray: opts.gray, signed: false, sample: opts.sample && canTry() ? 60 : 0 });
const canTry = () => chosen.length === 1 && facts[0] && facts[0].dur > 90;
function expected(level) {
  if (level === 'size') return 0; let sum = 0; const s = { ...S(), level, mode: 'quality' };
  for (let i = 0; i < chosen.length; i++) { const f = chosen[i], k = kindOf(f), g = k === 'image' ? (sizes[level] || 0) * f.size : guess(f, k, s, facts[i]); if (!g) return 0; sum += g; }
  return sum;
}
const LEVELS = {
  light: ['איכות גבוהה', { video: 'כמעט אין הבדל, עד 1080p', audio: 'מתאים גם למוזיקה', image: 'מתאים גם להדפסה', doc: 'מתאים להדפסה', mix: 'כמעט אין הבדל' }],
  mid: ['מאוזן', { video: 'נראה טוב בטלפון, עד 720p', audio: 'דיבור ברור', image: 'חד על המסך', doc: 'ברור לקריאה ולשליחה', mix: 'מתאים לרוב המקרים' }],
  strong: ['הכי קטן', { video: 'פחות חד, עד 480p', audio: 'דיבור מובן, איכות נמוכה', image: 'לצפייה בטלפון בלבד', doc: 'לקריאה על מסך בלבד', mix: 'רואים ירידה באיכות' }],
};
const total = () => chosen.reduce((n, f) => n + f.size, 0);
function smallBody() {
  if (every('other', 'text')) return '<p class="say">הקובץ ייארז ל־ZIP. התוכן לא משתנה, ואפשר לפתוח אותו בכל טלפון ומחשב.</p>';
  const k = every('video') ? 'video' : every('audio') ? 'audio' : every('image') ? 'image' : every('pdf', 'word', 'office') ? 'doc' : 'mix', all = total();
  const cards = Object.entries(LEVELS).map(([v, [n, d]]) => { const e = expected(v); return `<button class="lvl" data-do="level" data-id="${v}" aria-pressed="${opts.level === v}"><span class="dot"></span><span class="t"><b>${n}</b><small>${d[k]}</small></span>${e ? `<span class="to">${e < all * 0.97 ? `כ־${mb(e)}<small>קטן ב־${Math.round(100 - (100 * e) / all)}%</small>` : '<small style="color:var(--dim)">בלי שינוי</small>'}</span>` : ''}</button>`; }).join('');
  const size = `<button class="lvl" data-do="level" data-id="size" aria-pressed="${opts.level === 'size'}"><span class="dot"></span><span class="t"><b>עד גודל מסוים</b><small>למשל כשיש הגבלה באתר או במייל</small></span></button>${opts.level === 'size' ? `<div class="chips">${[5, 10, 16, 25].map((n) => `<button data-do="mb" data-id="${n}" aria-pressed="${+opts.mb === n}">${n} מגה</button>`).join('')}<label>אחר<input type="number" id="mb" inputmode="decimal" min="0.1" step="0.1" value="${esc(opts.mb)}" aria-label="גודל מרבי במגה"></label></div>` : ''}`;
  const more = (some('video') ? `<label class="set">רזולוציה<select data-sel="max_side">${[['auto', 'אוטומטית'], ['0', 'כמו במקור'], ['1920', '1080p'], ['1280', '720p'], ['854', '480p']].map(([v, n]) => `<option value="${v}" ${opts.max_side === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>${sw('drop_audio', 'בלי הקול')}` : '') + (some('pdf') ? sw('gray', 'שחור לבן') : '');
  return `<p class="say">הקובץ ייקח פחות מקום ויישלח מהר יותר. המקור נשאר כמו שהוא.</p><div class="levels">${cards}${size}</div>${canTry() ? `<div class="opts">${sw('sample', 'לנסות קודם רק על הדקה הראשונה')}</div>` : ''}${more ? `<details ${opts.open ? 'open' : ''}><summary>עוד אפשרויות${svg(ICON.fold, 20)}</summary>${more}</details>` : ''}`;
}
const sw = (k, t) => `<label class="set">${t}<input type="checkbox" data-opt="${k}" ${opts[k] ? 'checked' : ''}></label>`;
function convBody() {
  const t = targets(chosen), many = chosen.length > 1; let o = '';
  if (many && ['pdf', 'docx', 'txt', 'md'].includes(pick)) o += sw('one', 'לחבר הכול לקובץ אחד');
  if (pick === 'pdf' && some('image', 'pdf')) o += sw('a4', 'להתאים את העמודים ל־A4');
  if (pick === 'pages') o += `<label>אילו עמודים${count ? `, מתוך ${count}` : ''}<input class="field" id="range" dir="ltr" style="text-align:left" placeholder="1-3, 5" value="${esc(opts.range)}" autocomplete="off"></label>`;
  const tip = pick === 'search' || (['docx', 'txt', 'md'].includes(pick) && some('image')) ? 'הטקסט נקרא מהתמונה בטלפון עצמו. כדאי לבדוק אותו מול המקור. בכתב יד הזיהוי חלש.' : pick === 'docx' && some('pdf') ? 'עוברים הטקסט, הכותרות והטבלאות הפשוטות. תמונות ועיצוב מדויק לא עוברים.' : pick === 'gif' && some('video') ? 'מתאים לקטע קצר. קובץ GIF של סרטון ארוך יוצא גדול מאוד.' : ['wav', 'flac'].includes(pick) ? 'קובץ גדול, בלי דחיסה שפוגעת בקול.' : pick === 'opus' ? 'הפורמט של הודעות קוליות בוואטסאפ.' : '';
  const own = every('video') ? 'וידאו' : every('audio') ? 'קול' : every('image') ? 'תמונה' : 'מסמך';
  return [...GROUP].sort((a, b) => (b[0] === own) - (a[0] === own)).map(([n, l]) => { const g = l.filter((x) => t.includes(x)); return g.length ? `<div class="lab">${n}</div><div class="kinds">${g.map((k) => `<button data-do="to" data-id="${k}" aria-label="${label(k)}, ${HINT[k]}" aria-pressed="${pick === k}">${k === 'search' || k === 'pages' ? tile(svg(k === 'search' ? 'M11 5a6 6 0 1 0 0 12a6 6 0 1 0 0-12M15.5 15.5L20 20' : 'M8 4h10v13H8zM5 8v12h10', 22), RED) : badge(k)}<span>${k === 'gif' && !some('video') && !some('image') ? '' : k === 'gif' && some('image') ? 'תמונה' : HINT[k]}</span></button>`).join('')}</div>` : ''; }).join('') + `<div class="opts">${o}${tip ? `<p class="say">${tip}</p>` : ''}</div>`;
}
function talkBody() {
  const s = talk.state(); let model = '';
  if (s.busy) model = `<div class="card"><h3>${s.tuning ? 'בודק מה הכי מהיר בטלפון' : 'מוריד את מודל התמלול'}</h3><p>${s.tuning ? 'זה לוקח עד דקה.' : `${s.percent}%. אפשר להמשיך להשתמש בשאר האפליקציה.`}</p><span class="bar"><i style="width:${s.tuning ? 100 : s.percent}%"></i></span></div>`;
  else if (!s.ready) model = `<div class="card"><h3>הורדה חד־פעמית</h3><p>התמלול צריך מודל של 112 מגה. אחרי ההורדה הוא עובד בלי אינטרנט.</p>${s.error ? `<p class="err">${esc(s.error)}</p>` : ''}<button data-do="model" style="justify-self:start;border-radius:24px">הורדת המודל</button></div>`;
  else if (s.voices) model = `<div class="card"><h3>זיהוי דוברים</h3><p>כדי לדעת מי אמר מה צריך להוריד עוד 34 מגה, פעם אחת. אפשר גם לתמלל בלי.</p>${s.error ? `<p class="err">${esc(s.error)}</p>` : ''}<button data-do="model" style="justify-self:start;border-radius:24px">הורדה</button></div>`;
  return `<p class="say">הקול הופך לטקסט, בעברית ובאנגלית. התמלול נעשה בטלפון.</p>${model}<div class="lab">כמה אנשים מדברים</div><div class="chips">${[[0, 'לא ידוע'], [1, '1'], [2, '2'], [3, '3'], [4, '4']].map(([v, n]) => `<button data-do="people" data-id="${v}" aria-pressed="${people === v}">${n}</button>`).join('')}</div>`;
}
const MODE = { talk: ['תמלול', 'talk'], small: ['הקטנה', 'small'], conv: ['המרה', 'conv'] };
function foot() {
  const n = chosen.length, what = n > 1 ? `${n} קבצים` : KINDNAME[kindOf(chosen[0])]; let a = '', b = '', ok = true;
  if (mode === 'conv') { ok = !!pick; a = pick === 'pages' ? 'הוצאת עמודים' : pick === 'search' ? 'הוספת טקסט לסריקה' : pick ? `${what} ל־${label(pick)}` : 'לאיזה סוג להמיר?'; b = pick ? '' : 'בוחרים סוג מהרשימה'; }
  else if (mode === 'small') { const e = opts.sample && canTry() ? 0 : expected(opts.level); a = every('other', 'text') ? `${what} ל־ZIP` : opts.level === 'size' ? `עד ${opts.mb || '?'} מגה${n > 1 ? ' לכל קובץ' : ''}` : LEVELS[opts.level][0]; b = e && e < total() * 0.97 ? `${mb(total())} ← כ־${mb(e)}` : mb(total()); }
  else { ok = talk.state().ready; a = ok ? 'מוכן לתמלול' : 'צריך להוריד את המודל'; b = facts[0] && facts[0].dur ? `אורך ${long(facts.reduce((s, f) => s + (f ? f.dur : 0), 0))}` : ''; }
  return `<div class="sum"><b>${esc(a)}</b>${esc(b)}</div><button class="pill main" data-do="go" ${ok ? '' : 'disabled'}>${svg(ICON[MODE[mode][1]], 20, 2)}${MODE[mode][0]}</button>`;
}
function make() {
  if (!chosen.length) return; const many = chosen.length > 1, y = $('msc')?.scrollTop || 0, m = modes(), more = many && pick === 'pdf' && mode === 'conv' && opts.one;
  $('make').innerHTML = `<header><button class="icon" data-do="home" aria-label="חזרה">${svg(ICON.back)}</button><div class="t"><h1>${many ? chosen.length + ' קבצים' : 'מה לעשות עם הקובץ?'}</h1></div></header>
<div class="scroll" id="msc"><div class="wrap"><div class="files">${chosen.map((f, i) => `<div class="rec"><div>${badge(ext(f.name))}<span class="info"><span class="name">${esc(f.name)}</span>${mb(f.size)}${count && !many ? `, ${count === 1 ? 'עמוד אחד' : count + ' עמודים'}` : ''}${facts[i] && facts[i].dur ? ', ' + long(facts[i].dur) : ''}</span></div>${more ? `<button data-do="up" data-id="${i}" aria-label="למעלה: ${esc(f.name)}" ${i ? '' : 'disabled'}>${svg(ICON.up, 20)}</button><button data-do="down" data-id="${i}" aria-label="למטה: ${esc(f.name)}" ${i < chosen.length - 1 ? '' : 'disabled'}>${svg(ICON.down, 20)}</button>` : ''}<button data-do="off" data-id="${i}" aria-label="הסרה: ${esc(f.name)}">${svg(ICON.x, 20)}</button></div>`).join('')}</div>
<button class="addmore" data-do="pick">${svg(ICON.plus, 18, 2)}עוד קבצים</button>
${m.length > 1 ? `<div class="tabs" role="tablist">${m.map((k) => `<button role="tab" data-do="mode" data-id="${k}" aria-selected="${mode === k}">${svg(ICON[MODE[k][1]], 22)}${MODE[k][0]}</button>`).join('')}</div>` : ''}
${!mode ? '<p class="say">קובץ ארכיון כבר דחוס, ואין לו סוג אחר להמיר אליו. אפשר לחלץ אותו ולבחור את הקבצים שבתוכו.</p>' : mode === 'talk' ? talkBody() : mode === 'small' ? smallBody() : convBody()}</div></div>
${mode ? `<div class="foot">${foot()}</div>` : ''}`;
  $('msc').scrollTop = y;
}
const refoot = () => { const f = $('make').querySelector('.foot'); if (f) f.innerHTML = foot(); };
// ---- working, one at a time ----
let lock = null;
async function work() {
  if (busy) return; busy = true;
  try { lock = await navigator.wakeLock?.request('screen'); } catch { lock = null; }
  for (let j; (j = jobs.find((x) => !x.err && !x.off));) {
    j.p = 0; j.t0 = performance.now(); j.stops = new Set(); home(); let t = 0, told = 0;
    const ctx = {
      alive: () => !j.off, job: (name) => ({ name, stops: j.stops, get cancelled() { return !!j.off; }, say: (s) => { j.said = s; tick(j); } }),
      say: (p) => { j.p = Math.max(j.p, Math.min(1, p || 0)); const n = performance.now(); if (n - t > 200) { t = n; tick(j); } if (phone && n - told > 1500) { told = n; phone.working(j.title, Math.round(j.p * 100)); } },
    };
    phone?.working(j.title, 0);
    try {
      await new Promise((r) => setTimeout(r, 30));
      const out = await DO[j.to](j.files, j.opts, ctx); if (j.off) throw new Stopped();
      for (const o of [...out].reverse()) { const r = { ...o, id: crypto.randomUUID(), at: Date.now(), size: o.blob.size, type: o.blob.type }; delete r.blob; try { await keep(r, o.blob); } catch (e) { console.error(e); throw new Error('full'); } items.unshift(r); }
      if (j.opts.sample) items[0].note = tell(j, out[0]), await store('meta', 'readwrite', (t) => t.objectStore('meta').put(meta(items[0])));
      jobs = jobs.filter((x) => x !== j);
      if (out.left?.length) note(out.left.length === 1 ? `"${out.left[0]}" נשאר כמו שהוא` : `${out.left.length} קבצים נשארו כמו שהם`);
    } catch (e) {
      if (e instanceof Stopped || j.off) jobs = jobs.filter((x) => x !== j);
      else { console.error(e); j.err = WRONG[e.message] || (/memory|allocation|Invalid array|Out of/i.test(e.message) ? WRONG.memory : 'זה לא הצליח. אפשר לנסות סוג אחר.'); }
    }
    j.files = null; home();
  }
  busy = false; phone?.working('', 0); lock?.release?.().catch(() => 0); await rest();
}
/** After a sample: what the whole file will take. */
function tell(j, o) { const k = j.opts.dur / 60, m = ((performance.now() - j.t0) / 60000) * k; return `הקובץ המלא: כ־${mb(o.blob.size * k)}, ${m < 1 ? 'פחות מדקה' : `כ־${Math.ceil(m)} דקות`}`; }
// ---- out of the app ----
const MIMES = { md: 'text/markdown' };
/** Hands bytes to the phone's side of the app, piece by piece. */
async function pass(name, blob) { if (!phone.begin(name)) return false; for (let i = 0; i < blob.size; i += 1572864) if (!phone.chunk(await b64(blob.slice(i, i + 1572864)))) return false; return true; }
async function hand(r, way) { const b = await blobOf(r); if (b.size > 3e7) note('מכין את הקובץ'); if (!await pass(r.name, b)) return note(WRONG.full); phone.done(way, MIMES[ext(r.name)] || r.type); }
function download(r, b) { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = r.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
async function share(r) {
  if (phone) return hand(r, 'share'); const b = await blobOf(r);
  for (const type of [r.type, 'text/plain']) {
    const f = new File([b], r.name, { type });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { try { return await navigator.share({ files: [f] }); } catch (e) { if (e.name === 'AbortError') return; } }
    if (!/^text\//.test(r.type)) break;
  }
  download(r, b);
}
const save = async (r) => (phone ? hand(r, 'save') : iphone ? share(r) : download(r, await blobOf(r)));
// ---- the result ----
let seen = 0, urls = [];
function stopView() { seen++; urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; const p = $('page'); if (p) p.textContent = ''; }
async function open(r) {
  show('view'); stopView(); const my = seen, e = ext(r.name), live = () => my === seen;
  $('view').innerHTML = `<header><button class="icon" data-do="home" aria-label="חזרה">${svg(ICON.back)}</button><div class="t"><h1 dir="auto" style="text-align:right">${esc(base(r.name))}</h1><div class="meta">${label(ext(r.name))}, ${mb(r.size)}, ${when(r.at)}</div></div><button class="icon" data-do="menu" data-id="${r.id}" aria-label="אפשרויות">${svg(ICON.more, 24, 3)}</button></header><main id="page" class="scroll"></main><div class="foot" style="justify-content:center"><button class="pill main" data-do="share" data-id="${r.id}">${svg(ICON.share, 20, 2)}${iphone ? 'שיתוף או שמירה' : 'שיתוף'}</button>${iphone ? '' : `<button class="pill" data-do="save" data-id="${r.id}">${svg(ICON.save, 20, 2)}שמירה בהורדות</button>`}</div>`;
  const page = $('page'), say = (t, look) => { const p = document.createElement('p'); p.className = 'hint' + (look ? ' look' : ''); p.textContent = t; page.append(p); }, put = (tag, b) => { const u = URL.createObjectURL(b), i = document.createElement(tag); urls.push(u); if (tag !== 'img') i.controls = true; else i.alt = r.name; i.playsInline = true; i.src = u; i.onerror = () => { i.remove(); say('אי אפשר לנגן את הסוג הזה כאן. אפשר לשתף או לשמור אותו.'); }; page.append(i); };
  if (r.from) page.insertAdjacentHTML('beforeend', `<div class="cmp"><b>קטן ב־${Math.round(100 - (100 * r.size) / r.from)}%</b><div><span>לפני</span><i style="width:100%"></i><span>${mb(r.from)}</span></div><div><span>אחרי</span><i style="width:${Math.max(2, (100 * r.size) / r.from)}%"></i><span>${mb(r.size)}</span></div></div>`);
  if (r.note) say(r.note, /לבדוק|זוהה/.test(r.note));
  try {
    const b = await blobOf(r); if (!live()) return;
    if (/^image\//.test(r.type) && e !== 'tiff') put('img', b);
    else if (/^video\//.test(r.type)) put('video', b);
    else if (/^audio\//.test(r.type)) put('audio', b);
    else if (e === 'md' || e === 'txt') { const t = await b.text(); if (!live()) return; const p = document.createElement('pre'); p.dir = 'auto'; p.textContent = t.slice(0, 200000); page.append(p); if (t.length > 200000) say('מוצגת רק ההתחלה. הקובץ עצמו שלם.'); }
    else if (e === 'zip') { const z = await JSZip.loadAsync(b); if (!live()) return; for (const n of Object.keys(z.files)) say(n); }
    else if (e !== 'pdf' && e !== 'docx') say('אי אפשר להציג את הסוג הזה כאן. אפשר לשתף או לשמור אותו.');
    else {
      const P = await import('./pdf-in.js'); let data;
      if (e === 'docx') { say('כך הקובץ ייראה, בערך.'); const { Writer, wordPages } = await import('./pages.js'); if (busy) { say('התצוגה תופיע כשהעבודה הנוכחית תסתיים.'); return; } const w = await Writer.create(); await wordPages(w, new Uint8Array(await b.arrayBuffer()), () => 0); data = await w.save(); } else data = new Uint8Array(await b.arrayBuffer());
      if (!live()) return; const pdf = await P.open(data);
      try { for (let i = 1; i <= Math.min(pdf.numPages, 15) && live(); i++) { const c = await P.picture(await pdf.getPage(i), Math.min(1100, innerWidth * devicePixelRatio)); if (live()) page.append(c); } if (live() && pdf.numPages > 15) say(`מוצגים 15 עמודים מתוך ${pdf.numPages}. הקובץ עצמו שלם.`); } finally { pdf.destroy(); }
    }
  } catch (x) { console.error(x); if (live()) say('אי אפשר להציג את הקובץ כאן. אפשר לשתף או לשמור אותו.'); }
}
const gone = async (r) => { await store(['meta', 'data'], 'readwrite', (t) => { t.objectStore('meta').delete(r.id); t.objectStore('data').delete(r.id); }); items = items.filter((x) => x !== r); home(); show('home'); note('נמחק'); };
const begin = (files, m = '') => { chosen = []; pick = ''; mode = m; opts = { ...START, level: pref('level', 'mid') }; people = 0; return add(files); };
function options(r) {
  menu(r.name, [['again', 'פעולה נוספת על הקובץ'], ['name', 'שינוי שם'], ...(phone ? [['view', 'פתיחה באפליקציה אחרת']] : []), ['del', 'מחיקה', 'danger']], async (v) => {
    if (v === 'again') begin([await fileOf(r)]);
    if (v === 'view') hand(r, 'view');
    if (v === 'del') menu('למחוק את הקובץ מהאפליקציה?', [['y', 'מחיקה', 'danger']], () => gone(r));
    if (v === 'name') { const d = $('ask'); d.innerHTML = `<h2>שם הקובץ</h2><div class="one"><input class="field" id="nm" value="${esc(base(r.name))}" aria-label="שם הקובץ"></div><div class="two"><button class="main" data-v="ok">שמירה</button><button data-v="">ביטול</button></div>`; d.onclick = async (e) => { const b = e.target.closest('[data-v]'); if (!b) return; const n = $('nm').value.replace(/[\\/:*?"<>|\x00-\x1f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 80); d.close(); if (b.dataset.v && n) { r.name = n + '.' + ext(r.name); await store('meta', 'readwrite', (t) => t.objectStore('meta').put(meta(r))); home(); open(r); } }; d.showModal(); }
  });
}
function recMenu(id) {
  const r = recs.find((x) => x.id === id); if (!r) return;
  menu(r.title, [['open', 'פתיחה'], ...(r.has ? [['share', 'שיתוף'], ...(talk.md ? [['md', 'שמירה כקובץ MD']] : []), ['conv', 'המרה ל־Word או PDF']] : []), ['del', 'מחיקה', 'danger']], async (v) => {
    if (v === 'open') talk.open(id); if (v === 'share') talk.share(id); if (v === 'md') talk.md(id);
    if (v === 'conv') { const t = await talk.text(id); begin([new File([t], r.title.replace(/[\\/:*?"<>|]/g, ' ') + '.md', { type: 'text/markdown' })], 'conv'); }
    if (v === 'del') menu('למחוק את התמלול ואת ההקלטה?', [['y', 'מחיקה', 'danger']], async () => { await talk.remove(id); window.recordings(); });
  });
}
// ---- settings ----
function settings() {
  const used = items.reduce((n, r) => n + r.size, 0);
  $('settings').innerHTML = `<header><button class="icon" data-do="home" aria-label="חזרה">${svg(ICON.back)}</button><div class="t"><h1>הגדרות</h1></div></header><div class="scroll"><div class="wrap">
${talk.settings ? `<div class="card"><h3>תמלול</h3><p>דוברים, מילים בספק, תיקוני מילים, והוספת הקלטות מוואטסאפ ומשיחות.</p><button data-do="tset" style="justify-self:start;border-radius:24px">הגדרות התמלול</button></div>` : ''}
<div class="card"><h3>קבצים שמורים</h3><p>${items.length ? `${items.length} קבצים, ${mb(used)} בתוך האפליקציה` : 'אין קבצים שמורים'}</p>${items.length ? '<button data-do="clear" class="danger" style="justify-self:start;border-radius:24px">מחיקת הקבצים</button>' : ''}</div>
<div class="card"><h3>פרטיות</h3><p>הכול נעשה בטלפון, והקבצים לא נשלחים לשום מקום. האינטרנט משמש רק להורדה אחת של מודל התמלול.</p></div>
<div class="card"><h3>המפתח</h3><p>דוד פונברשטיין<br>מפתח פתרונות AI מורכבים ומשפטיים</p><a href="tel:0504458854">050-4458854</a></div>
<div class="card"><h3>רישיונות</h3><p class="small">FFmpeg core (GPL 2.0), Ghostscript (AGPL 3.0), Mediabunny (MPL 2.0), pdf-lib, fontkit, fflate, JSZip, docx, docx-preview, mammoth, turndown, marked (MIT ו־BSD), PDF.js ו־Tesseract.js (Apache 2.0). הגופנים Heebo, Arimo, Tinos, Cousine ו־David Libre ברישיון OFL. רישיונות התמלול מופיעים בהגדרות התמלול.</p></div>
<p class="small" style="color:var(--dim);text-align:center">גרסה ${VERSION}</p></div></div>`;
  show('settings');
}
const byId = (id) => items.find((r) => r.id === id), move = (i, d) => { [chosen[i], chosen[i + d]] = [chosen[i + d], chosen[i]];[facts[i], facts[i + d]] = [facts[i + d], facts[i]]; make(); };
const ACT = {
  pick: () => { $('file').value = ''; $('file').click(); }, cam: () => { $('cam').value = ''; $('cam').click(); }, mic: () => talk.record(),
  home: () => { chosen = []; pick = mode = ''; home(); show('home'); }, settings, open: (id) => open(byId(id)), share: (id) => share(byId(id)), save: (id) => save(byId(id)), menu: (id) => options(byId(id)),
  topen: (id) => talk.open(id), trun: (id) => (talk.state().ready ? talk.run(id) : askModel()), tstop: (id) => talk.stop(id), tmenu: recMenu, tall: () => (talk.state().ready ? recs.filter((r) => r.fresh).reverse().forEach((r) => talk.run(r.id)) : askModel()), tset: () => talk.settings(), model: () => { talk.download(); setTimeout(make, 100); },
  up: (i) => move(+i, -1), down: (i) => move(+i, 1), off: (i) => { chosen.splice(+i, 1); chosen.length ? setup(true) : ACT.home(); },
  mode: (k) => { mode = k; make(); }, people: (n) => { people = +n; make(); }, mb: (n) => { opts.mb = +n; make(); },
  to: (k) => { pick = k; make(); const o = $('make').querySelector('.opts'); if (o && o.childElementCount) o.scrollIntoView({ block: 'nearest' }); }, level: (v) => { opts.level = v; if (v !== 'size') setPref('level', v); make(); },
  async go() {
    if (mode === 'talk') { const f = chosen; ACT.home(); return talk.take(f, people, pass, note); }
    const to = mode === 'small' ? 'small' : pick; if (!to) return;
    if (to === 'pages') { opts.range = $('range').value; if (!range(opts.range, count || 1e4)) { $('range').focus(); return note(count ? `כותבים מספרים בין 1 ל־${count}, למשל \u20661-3, 5\u2069` : 'כותבים מספרי עמודים, למשל \u20661-3, 5\u2069'); } }
    if (to === 'small' && opts.level === 'size' && !(+opts.mb > 0)) return note('כותבים גודל במגה, למשל 10');
    navigator.storage?.persist?.();
    const o = to === 'small' ? { ...S(), dur: facts[0]?.dur || 0 } : { ...opts, one: opts.one && ['pdf', 'docx', 'txt', 'md'].includes(to) };
    jobs.push({ id: Date.now().toString(36) + jobs.length, to, files: chosen, opts: o, title: base(chosen[0].name) + (chosen.length > 1 ? ` ועוד ${chosen.length - 1}` : ''), doing: to === 'small' ? 'מקטין' : to === 'search' ? 'קורא את הסריקה' : 'ממיר ל־' + label(to) });
    ACT.home(); work();
  },
  halt: (id) => { const j = jobs.find((x) => x.id === id); if (!j) return; j.off = true; if (j.p == null) jobs = jobs.filter((x) => x !== j); else { j.said = 'עוצר'; for (const s of [...j.stops]) s(); } home(); },
  drop: (id) => { jobs = jobs.filter((x) => x.id !== id); home(); },
  clear: () => menu('למחוק את כל הקבצים השמורים? התמלולים יישארו.', [['y', 'מחיקת הקבצים', 'danger']], async () => { await store(['meta', 'data'], 'readwrite', (t) => { t.objectStore('meta').clear(); t.objectStore('data').clear(); }); items = []; home(); settings(); }),
};
const askModel = () => menu('התמלול צריך הורדה אחת של 112 מגה. אחריה הוא עובד בלי אינטרנט.', [['y', 'הורדת המודל']], () => { talk.download(); note('ההורדה התחילה'); });
document.addEventListener('click', (e) => { const b = e.target.closest('[data-do]'); if (b && !b.disabled) ACT[b.dataset.do](b.dataset.id); });
document.addEventListener('change', (e) => { const d = e.target.dataset; if (d.opt) opts[d.opt] = e.target.checked; else if (d.sel) opts[d.sel] = e.target.value; else return; opts.open = !!e.target.closest('details') || opts.open; make(); });
document.addEventListener('input', (e) => { const i = e.target.id; if (i === 'range') opts.range = e.target.value; if (i === 'mb') { opts.mb = e.target.value; refoot(); } if (i === 'q') { query = e.target.value; window.recordings(); home(); } });
for (const i of ['file', 'cam']) $(i).addEventListener('change', () => { const f = [...$(i).files].map((x) => (i === 'cam' ? new File([x], `צילום ${new Date().toLocaleDateString('he-IL').replace(/[./]/g, '-')}.jpg`, { type: x.type || 'image/jpeg' }) : x)); if (!f.length) return; $('make').hidden ? begin(f) : add(f); });
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files.length) $('make').hidden ? begin([...e.dataTransfer.files]) : add(e.dataTransfer.files); });
/** Android's back button: true when there was somewhere to go back to. */
window.goBack = () => { if ($('ask').open) { $('ask').close(); return true; } if ($('home').hidden) { ACT.home(); return true; } return false; };
/** Files that another app shared to this one. */
window.received = async () => {
  if (!phone) return; const l = JSON.parse(phone.incoming()), f = [];
  for (const x of l) { try { const r = await fetch('in/' + x.id); if (r.ok) f.push(Object.assign(new File([await r.blob()], x.name, { type: x.type }), { native: x.id })); } catch (e) { console.error(e); } }
  if (l.length && !f.length) note('לא הצלחתי לקרוא את הקובץ ששותף');
  if (f.length) begin(f);
};
const script = (n, then) => new Promise((r, j) => { const s = document.createElement('script'); s.src = 'lib/' + n + '.js'; s.onload = () => { then && then(); r(); }; s.onerror = j; document.head.append(s); });
(async () => {
  home(); show('home'); window.started = true;
  try { items = (await store('meta', 'readonly', (t) => t.objectStore('meta').getAll())).sort((a, b) => b.at - a.at); } catch (e) { console.error(e); note('ההיסטוריה לא נפתחה'); }
  await window.recordings(); home();
  if (!phone && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.error(e));
  // Two of the parts use the same name, so the first is put aside before the second arrives.
  await script('jszip.min'); await script('docx-preview.min', () => { window.DocxView = window.docx; });
  await Promise.all(['pdf-lib.min', 'fontkit.umd.min', 'docx.min', 'mammoth.browser.min', 'turndown', 'marked.min', 'pdf.min', 'tesseract.min'].map((n) => script(n)));
  window.ready = true; window.received();
  // The big parts are kept for use without the internet only after the screen is up.
  if (!phone && 'serviceWorker' in navigator) navigator.serviceWorker.ready.then((r) => r.active && r.active.postMessage('rest'));
})().catch((e) => { console.error(e); note('חלק מהאפליקציה לא נטען. סוגרים ופותחים שוב.'); });
