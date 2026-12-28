// The screens. Recordings and transcripts are kept on this phone only (IndexedDB).
import { load as loadWords, better, dress, bare } from '../suggest.js';
const VERSION = '1.5';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const time = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, z = (n) => String(n).padStart(2, '0'); return h ? `${h}:${z(m)}:${z(s % 60)}` : `${m}:${z(s % 60)}`; };
const HUE = ['#93B4FF', '#FDA47A', '#86EFAC', '#F9A8D4', '#C4B5FD', '#5EEAD4'];
const ICON = {
  list: 'M4 6h16M4 12h16M10 18h10', save: 'M12 4v11M7 10l5 5 5-5M5 20h14', share: 'M12 15V4M8 7.5L12 3.5l4 4M7 11H5v9h14v-9h-2', more: 'M12 5.5v.01M12 12v.01M12 18.5v.01',
  run: 'M4 6h16M4 11h16M12 16h8M4 16l4 2.5-4 2.5z', stop: 'M7 7h10v10H7z', set: 'M4 7h9M17 7h3M4 17h3M11 17h9M13 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M7 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  play: 'M8 5v14l11-7z', pause: 'M6 5h4v14H6zM14 5h4v14h-4z', plus: 'M12 8v8M8 12h8M4 4h16v16H4z',
};
const KIND = {
  call: ['שיחת טלפון', '#86EFAC', '#17301F', 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2'],
  voice: ['הודעה קולית', '#93B4FF', '#1B2747', 'M4 5h16v11H10l-5 4v-4H4zM9 9v3M12 8v5M15 9v3'],
  video: ['סרטון', '#F9A8D4', '#3A1C2D', 'M3 6h12v12H3zM15 10l6-3v10l-6-3'],
  mic: ['הקלטת מיקרופון', '#FDA47A', '#3B2318', 'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3'],
  file: ['קובץ שמע', '#5EEAD4', '#143230', 'M4 10v4M8 7v10M12 4v16M16 8v8M20 10v4'],
};
const svg = (d, fill, w = 24) => `<svg aria-hidden="true" width="${w}" height="${w}" viewBox="0 0 24 24" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"'}><path d="${d}"/></svg>`;

// ---- Storage ----
const db = new Promise((ok, no) => {
  const r = indexedDB.open('tamlil', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('recs', { keyPath: 'id' }); r.result.createObjectStore('audio'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const tx = async (store, mode, f) => { const d = await db; return new Promise((ok, no) => { const t = d.transaction(store, mode), q = f(t.objectStore(store)); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); }); };
const keep = (r) => (recs.includes(r) ? tx('recs', 'readwrite', (s) => s.put(r)).catch(() => note('אין מקום פנוי בטלפון לשמירה')) : null);
// Bytes and not a Blob: older iPhones lose stored Blobs.
const putAudio = async (id, blob) => { const b = await blob.arrayBuffer(); return tx('audio', 'readwrite', (s) => s.put({ b, type: blob.type }, id)); };
const getAudio = async (id) => { const a = await tx('audio', 'readonly', (s) => s.get(id)); return a && new Blob([a.b], { type: a.type }); };
const pref = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const setPref = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* the default stays */ } };
const limit = () => (pref('marks', true) ? [30, 50, 70][pref('level', 1)] : 0);

// ---- State ----
let recs = [], cur = null, ready = false, getting = null, getError = '', skipInstall = true, micro = null, query = '';
let review = false, at = 0, follow = true, said = -1, turnNow = -1, stopAt = 0;
const audio = $('audio');
const find = (id) => recs.find((r) => r.id === id);
const active = (r) => ['wait', 'work', 'people'].includes(r.st);
const doubts = (r) => { const l = limit(), o = []; r.words.forEach((w, i) => { if (w.s < l) o.push(i); }); return o; };
const people = (r) => r.words.reduce((n, w) => Math.max(n, w.w + 1), 0);
const person = (r, w) => (w < 0 ? 'לא ידוע' : r.names[w] || 'דובר ' + (w + 1));
const day = (t) => { const d = new Date(t), n = new Date(), y = new Date(n - 864e5), s = (a, b) => a.toDateString() === b.toDateString(); return s(d, n) ? 'היום' : s(d, y) ? 'אתמול' : d.toLocaleDateString('he-IL', { day: 'numeric', month: 'long', ...(d.getFullYear() !== n.getFullYear() && { year: 'numeric' }) }); };
const clock = (t) => new Date(t).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
const when = (r) => day(r.date) + ', ' + clock(r.date);
const full = (r) => new Date(r.date).toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }) + ', ' + clock(r.date);
let noteT;
const note = (s) => { $('note').textContent = s; $('note').hidden = false; clearTimeout(noteT); noteT = setTimeout(() => { $('note').hidden = true; }, 3200); };

/** Consecutive words of one speaker. */
function turns(words) {
  const out = [];
  let t = null;
  words.forEach((w, i) => {
    let cut = !t || w.b || w.w !== t.w;
    if (!cut && w.ms - t.ms > 40000) cut = /[.?!]$/.test(words[i - 1].x) || w.ms - t.ms > 75000;
    if (cut) out.push(t = { from: i, to: i, w: w.w, ms: w.ms });
    t.to = i + 1;
  });
  return out;
}

// ---- Engine ----
let engine, job = null, started = 0, startMs = 0;
function startEngine() {
  engine = new Worker(new URL('./engine.js', import.meta.url), { type: 'module' });
  engine.onmessage = ({ data: m }) => {
    const r = m.id && find(m.id);
    if (m.type === 'ready') { ready = !m.missing.length; getting = null; home(); if (cur) show(); next(); }
    else if (m.type === 'download') { getting = m.percent; const b = $('got'); if (b) { b.style.width = m.percent + '%'; $('gotN').textContent = m.percent + '%'; } }
    else if (m.type === 'error' && m.during !== 'run') { getting = null; getError = 'ההורדה נעצרה. בדוק את החיבור לאינטרנט ונסה שוב.'; home(); console.error(m.text); }
    else if (m.type === 'part' && r) { r.words = r.words.concat(m.words); r.done = m.done; keep(r); refresh(r); }
    else if (m.type === 'people' && r) { r.st = 'people'; r.pp = m.percent; if (!m.percent) r.done = r.len; refresh(r); }
    else if (m.type === 'who' && r) { r.words = r.words.map((w, i) => ({ ...w, w: m.who[i] })); }
    else if (['done', 'stopped', 'error'].includes(m.type)) {
      job = null;
      if (r) {
        if (m.type === 'done') { r.st = 'done'; r.done = r.len; }
        else if (m.type === 'stopped') r.st = r.words.length ? 'stopped' : 'new';
        else { r.st = 'failed'; r.err = /memory|allocat/i.test(m.text) ? 'לא היה מספיק זיכרון פנוי. סגור אפליקציות אחרות ונסה שוב.' : 'התמלול נכשל: ' + m.text; }
        keep(r); refresh(r); if (r === cur) propose(r);
      }
      if (m.type === 'error') { engine.terminate(); startEngine(); } else next();
    }
  };
  engine.onerror = (e) => { getError = 'הדפדפן בטלפון הזה ישן מדי. צריך iOS 16.4 ומעלה.'; home(); console.error(e.message); };
  engine.postMessage({ type: 'check' });
}
let lock = null;
const awake = async () => {
  try {
    if ((job || micro) && !document.hidden && !lock) { lock = await navigator.wakeLock.request('screen'); lock.onrelease = () => { lock = null; }; }
    else if (!job && !micro && lock) lock.release();
  } catch { lock = null; }
};
document.addEventListener('visibilitychange', awake);

async function next() {
  if (job || !ready) return awake();
  const r = recs.filter((x) => x.st === 'wait').sort((a, b) => a.asked - b.asked)[0];
  if (!r) return awake();
  job = r.id; r.st = 'work'; r.err = ''; started = Date.now(); startMs = r.done; refresh(r); awake();
  try {
    const { pcm } = await decode(await getAudio(r.id));
    if (job !== r.id || r.st !== 'work') { job = null; return next(); }   // stopped meanwhile
    engine.postMessage({ type: 'run', id: r.id, pcm, from: r.only ? 0 : r.done, words: r.words, count: r.count, onlyPeople: !!r.only, twice: pref('marks', true) && pref('twice', false) }, [pcm.buffer]);
    r.only = false; started = Date.now(); r.sent = true;
  } catch (e) { console.error(e); job = null; r.st = 'failed'; r.err = 'אי אפשר לקרוא את הקובץ הזה.'; keep(r); refresh(r); next(); }
}
function run(r, only = false) {
  if (active(r)) return;
  if (r === cur) review = false;
  r.only = only; r.sent = false; r.st = 'wait'; r.asked = Date.now(); r.err = '';
  refresh(r); next();
}
function halt(r) {
  if (job === r.id && r.sent) { engine.postMessage({ type: 'stop' }); note('עוצר בסוף הקטע הנוכחי'); return; }
  r.st = r.words.length ? (r.done >= r.len ? 'done' : 'stopped') : 'new'; keep(r); refresh(r);
}

// ---- Sound ----
/** Any sound or video file to 16 kHz, one channel. */
async function decode(blob) {
  const b = await blob.arrayBuffer(), head = String.fromCharCode(...new Uint8Array(b, 0, Math.min(64, b.byteLength)));
  let chans = null, rate = 16000;
  if (head.startsWith('OggS') && head.includes('OpusHead')) {
    // WhatsApp's own format, which older iPhones cannot open by themselves.
    const d = new window['ogg-opus-decoder'].OggOpusDecoder({ sampleRate: 16000 });
    await d.ready;
    const r = await d.decodeFile(new Uint8Array(b));
    d.free(); chans = r.channelData; rate = r.sampleRate;
  } else {
    const c = new OfflineAudioContext(1, 1, 16000), a = await new Promise((ok, no) => { const p = c.decodeAudioData(b, ok, no); if (p) p.then(ok, no); });
    chans = Array.from({ length: a.numberOfChannels }, (_, i) => a.getChannelData(i)); rate = a.sampleRate;
  }
  const n = chans[0].length, k = rate / 16000, m = Math.floor(n / k), pcm = new Int16Array(m), peaks = new Uint8Array(Math.ceil(m / 1600));
  if (!m) throw new Error('empty');
  for (let i = 0; i < m; i++) {
    let s = 0;
    for (const c of chans) {
      if (k === 1) s += c[i];
      else { const a = Math.floor(i * k), z = Math.max(a + 1, Math.floor((i + 1) * k)); let q = 0; for (let j = a; j < z; j++) q += c[j]; s += q / (z - a); }
    }
    s /= chans.length;
    pcm[i] = Math.max(-32768, Math.min(32767, Math.round(s * 32767)));
    const p = Math.min(255, Math.round(Math.sqrt(Math.abs(s)) * 255)), j = Math.floor(i / 1600);
    if (p > peaks[j]) peaks[j] = p;
  }
  return { pcm, peaks, len: Math.round(m / 16) };
}
function wav(pcm) {
  const h = new DataView(new ArrayBuffer(44)), t = (o, s) => [...s].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)));
  t(0, 'RIFF'); h.setUint32(4, 36 + pcm.byteLength, true); t(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
  h.setUint32(24, 16000, true); h.setUint32(28, 32000, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); t(36, 'data'); h.setUint32(40, pcm.byteLength, true);
  return new Blob([h, pcm], { type: 'audio/wav' });
}

// ---- Adding ----
const isCall = (n) => /^(call[ _-]*recording|record(?:ed)?[ _-]*call|הקלטת שיחה|הקלטת שיחת|שיחה|שיחת)[ _]/i.test(n);
function about(name, type) {
  const base = name.replace(/\.[a-z0-9]{2,4}$/i, '');
  if (!name) return ['mic', 'הקלטה'];
  if (/^(\d+-)?(PTT|AUDIO?|WhatsApp Audio|WhatsApp Ptt)[ -]/i.test(name)) return ['voice', 'הודעה קולית'];
  if (isCall(name)) return ['call', base.replace(/_/g, ' ')];
  if (/^video\//.test(type) || /\.(mp4|mov|m4v|webm|3gp)$/i.test(name)) return ['video', /^(\d+-)?VID/i.test(name) ? 'סרטון' : base];
  return ['file', base];
}
async function add(blob, name, date) {
  const { peaks, len } = await decode(blob), [kind, title] = about(name, blob.type);
  const r = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title, kind, name, date, len, done: 0, st: 'new', words: [], names: [], count: kind === 'voice' ? 1 : kind === 'call' ? 2 : 0, peaks, err: '' };
  await putAudio(r.id, blob);
  recs.push(r); await keep(r);
  return r;
}
async function take(files) {
  if (!files.length) return;
  note(files.length > 1 ? 'פותח ' + files.length + ' קבצים' : 'פותח את הקובץ');
  let bad = 0;
  const got = [];
  for (const f of files) { try { got.push(await add(f, f.name, f.lastModified || Date.now())); } catch (e) { console.warn(e); bad++; } home(); }
  if (bad) note(got.length ? 'חלק מהקבצים לא נפתחו' : 'לא נמצא בקובץ שמע שאפשר לפתוח');
  if (got.length === 1 && !bad) open(got[0]);
}
$('file').onchange = (e) => { take([...e.target.files]); e.target.value = ''; };

async function record() {
  let s;
  try { s = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return note('כדי להקליט צריך לאשר גישה למיקרופון בהגדרות האייפון'); }
  const m = new MediaRecorder(s), parts = [], t0 = Date.now();
  m.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  m.onstop = async () => {
    s.getTracks().forEach((t) => t.stop()); micro = null; awake(); home();
    try { open(await add(new Blob(parts, { type: m.mimeType || 'audio/mp4' }), '', t0)); } catch (e) { console.warn(e); note('ההקלטה ריקה'); }
  };
  m.start(1000);
  micro = { m, t0 }; awake(); home();
}

// ---- The list ----
const DOT = { new: '#8A8A94', wait: '#93B4FF', work: '#93B4FF', people: '#93B4FF', stopped: '#FCD34D', done: '#86EFAC', failed: '#FF8E80' };
const percent = (r) => Math.min(r.st === 'done' ? 100 : 99, Math.floor(100 * r.done / r.len));
function status(r) {
  if (r.st === 'wait') return 'ממתין בתור';
  if (r.st === 'people') return 'מזהה דוברים' + (r.pp ? ', ' + r.pp + '%' : '');
  if (r.st === 'work') {
    if (r.done === startMs) return 'מתחיל';
    const spent = Date.now() - started, got = r.done - startMs, left = got > 0 && spent > 5000 ? (r.len - r.done) * spent / got / 1000 : -1;
    return `${percent(r)}%, ${time(r.done)} מתוך ${time(r.len)}` + (left < 0 ? '' : left < 60 ? ', נשארה פחות מדקה' : left < 120 ? ', נשארו כשתי דקות' : `, נשארו כ־${Math.ceil(left / 60)} דקות`);
  }
  return { new: 'לא תומלל', stopped: `נעצר ב־${percent(r)}%`, failed: 'נכשל', done: r.words.length ? 'תומלל' : 'לא זוהה דיבור' }[r.st];
}
const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
// Safari on an iPad calls itself a Mac, but a Mac has no touch screen.
const iphone = /^(iPhone|iPad|iPod)/.test(navigator.platform) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function home() {
  const top = `<div class="top"><button class="icon" data-do="out" aria-label="חזרה לארגז הכלים">${svg('M9 5l7 7-7 7')}</button><h2 style="flex:1">תמלול</h2><button class="icon" data-do="settings" aria-label="הגדרות">${svg(ICON.set)}</button></div>`;
  if (iphone && !installed && !skipInstall && !ready) {
    $('home').innerHTML = `<div class="scroll"><div class="wrap mid"><div class="card"><h2>הוספה למסך הבית</h2><p>ככה "תמלול מקומי" נפתח כמו כל אפליקציה, ונשמר בטלפון.</p>
<ol class="how"><li>לוחצים על כפתור השיתוף של Safari ${svg(ICON.share)}</li><li>גוללים ובוחרים "הוספה למסך הבית" ${svg(ICON.plus)}</li><li>לוחצים "הוספה", ופותחים מהסמל החדש</li></ol>
<p class="small">הכפתור לא מופיע? פותחים את הקישור הזה ב־Safari. בגרסאות חדשות הוא יכול להיות בתוך תפריט שלוש הנקודות.</p></div><button class="link" data-do="skip">להמשיך בלי להוסיף</button></div></div>`;
    return;
  }
  if (!ready) {
    $('home').innerHTML = `${top}<div class="scroll"><div class="wrap mid"><div class="card"><h2>הורדת מודל התמלול</h2><p>הורדה אחת של 112 מגה, עדיף ב־Wi-Fi. אחריה הכול פועל בטלפון בלי אינטרנט, וההקלטות לא נשלחות לשום מקום.</p>
${getting === null ? '<button class="main" data-do="get">הורדת המודל</button>' : `<div class="row"><b>מוריד, לא לסגור את המסך</b><span id="gotN">${getting}%</span></div><span class="bar" style="margin:0"><i id="got" style="width:${getting}%"></i></span>`}
${getError ? `<p class="danger" role="alert">${esc(getError)}</p>` : ''}</div></div></div>`;
    return;
  }
  const dock = micro ? `<div class="dock"><div class="row"><div><b id="micT">מקליט, ${time(Date.now() - micro.t0)}</b><br><span>משאירים את המסך פתוח</span></div><button data-do="micStop" style="background:#FF8E80;color:#470B05">סיום ההקלטה</button></div></div>`
    : '<div class="dock"><div class="two"><button class="main" data-do="record">הקלטה</button><button data-do="pick">הוספת קבצים</button></div></div>';
  if (!$('rows')) $('home').innerHTML = `${top}<input id="q" type="search" aria-label="חיפוש" placeholder="חיפוש בשמות ובתוך התמלולים"><div id="rows" class="scroll"></div><div id="homeDock"></div>`;
  $('q').hidden = !recs.length;
  $('homeDock').innerHTML = dock;
  rows();
}
function rows() {
  if (!$('rows')) return;
  const q = query.toLowerCase(), all = [...recs].sort((a, b) => b.date - a.date);
  $('rows').innerHTML = all.map((r) => {
    const [kn, kc, kb, ki] = KIND[r.kind], text = q ? r.words.map((w) => w.x).join(' ') : '', hit = q ? text.toLowerCase().indexOf(q) : -1;
    if (q && hit < 0 && !(r.title + ' ' + kn).toLowerCase().includes(q)) return '';
    const on = active(r), has = r.words.length > 0, part = on || r.st === 'stopped';
    const b = (d, i, l) => `<button data-do="${d}" data-id="${r.id}" aria-label="${esc(l + ', ' + r.title)}">${svg(ICON[i], i === 'stop')}</button>`;
    const side = on ? b('halt', 'stop', 'עצירה') : has ? b('md', 'save', 'MD') + b('share', 'share', 'שיתוף') : r.st === 'done' ? '' : `<button data-do="run" data-id="${r.id}" class="go" aria-label="${esc('תמלול, ' + r.title)}">תמלול</button>`;
    const from = Math.max(0, text.lastIndexOf(' ', Math.max(0, hit - 25)) + 1);
    const line = on ? status(r) : (r.st === 'done' && has ? '' : status(r) + ', ') + time(r.len) + ', ' + when(r);
    return `<div class="rec${r === cur ? ' cur' : ''}"><button class="open" data-do="open" data-id="${r.id}"><span class="kind" role="img" aria-label="${kn}" style="color:${kc};background:${kb}">${svg(ki, 0, 20)}</span><span class="info"><span class="name">${esc(r.title)}</span><span class="state"><i style="background:${DOT[r.st]}"></i><span>${esc(line)}</span></span>${part ? `<span class="bar"><i style="width:${100 * r.done / r.len}%"></i></span>` : ''}${hit >= 0 ? `<span class="hit">${esc((from ? '… ' : '') + text.slice(from, hit + q.length + 60))}</span>` : ''}</span></button>${side}</div>`;
  }).join('') || `<p class="empty">${recs.length ? 'לא נמצאה הקלטה מתאימה.' : 'הקלט, או הוסף הקלטות וסרטונים.<br><br>להודעה מוואטסאפ: לחיצה ארוכה על ההודעה, "העברה", סמל השיתוף, "שמירה בקבצים". ואז כאן, "הוספת קבצים".'}</p>`;
}
const refresh = (r) => { rows(); if (r === cur) show(); };

// ---- One recording ----
async function open(r) {
  $('note').hidden = true;
  cur = r; review = false; follow = true; said = turnNow = -1; stopAt = 0;
  audio.pause(); audio.removeAttribute('src');
  $('rec').hidden = false; $('home').hidden = true; $('text').scrollTop = 0; show(); rows();
  const b = await getAudio(r.id);
  if (cur !== r || !b) return;
  if (audio.old) URL.revokeObjectURL(audio.old);
  audio.onerror = async () => {   // a format this iPhone cannot play: play the decoded sound instead
    audio.onerror = null;
    try { const { pcm } = await decode(b); if (cur === r) audio.src = audio.old = URL.createObjectURL(wav(pcm)); } catch { note('אי אפשר לנגן את הקובץ'); }
  };
  audio.src = audio.old = URL.createObjectURL(b);
  propose(r);
}
/** For every word in doubt, a word that fits better, when the small model finds one. */
async function propose(r) {
  if (active(r) || !pref('propose', true)) return;
  const l = limit(), w = r.words, todo = w.flatMap((x, i) => (x.g === undefined && x.s < l ? [i] : []));
  if (!todo.length) return;
  try { await loadWords(new URL('../words.bin', import.meta.url)); } catch (e) { return console.warn(e); }
  let t = performance.now(), found = 0;
  for (const i of todo) {
    if (cur !== r || r.words !== w || active(r)) return;
    const b = better(w[i - 1]?.x, w[i].x, w[i + 1]?.x, w[i].a); w[i].g = b ? dress(w[i].x, b.word) : ''; if (w[i].g) found++;
    if (performance.now() - t > 30) { await new Promise((ok) => setTimeout(ok)); t = performance.now(); }
  }
  keep(r); if (found && cur === r) { if (review) dock(); text(); }
}
const offers = (w) => [...new Set([w.g, w.a && dress(w.x, bare(w.a))])].filter((x) => x && x !== w.x);
let seen = null;   // the passages on the screen
function show() { head(); text(); dock(); }
function head() {
  const r = cur, has = r.words.length && !active(r);
  $('head').innerHTML = `<button class="icon" data-do="back" aria-label="כל ההקלטות">${svg(ICON.list)}</button><div class="t"><h1 dir="auto" style="text-align:right">${esc(r.title)}</h1><div class="meta">${when(r)}, ${KIND[r.kind][0]}</div></div>${has ? `<button class="icon" data-do="share" aria-label="שיתוף">${svg(ICON.share)}</button><button class="md" data-do="md" aria-label="שמירת קובץ MD">${svg(ICON.save, 0, 22)}MD</button>` : ''}${active(r) ? '' : `<button class="icon" data-do="menu" aria-label="אפשרויות">${svg(ICON.more).replace('1.75', '3')}</button>`}`;
}
function text() {
  const r = cur, box = $('text'), low = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const err = r.err ? `<div class="err">${esc(r.err)}</div>` : '';
  if (!r.words.length) {
    seen = null;
    box.innerHTML = err + (active(r) ? '' : r.st === 'done' ? '<p class="empty">לא זוהה דיבור.</p>'
      : `<div class="new"><p>ההקלטה עוד לא תומללה.</p><button class="main" data-do="run">תמלול</button><label class="few">מספר הדוברים: <select id="count">${['לא ידוע', 1, 2, 3, 4].map((l, i) => `<option value="${i}"${r.count === i ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>`);
    return;
  }
  const l = limit(), many = people(r) > 1;
  seen = turns(r.words);
  box.innerHTML = err + seen.map((t, k) => `<div class="turn" data-k="${k}"><div class="who">${many ? `<button data-do="names" style="color:${HUE[Math.max(0, t.w) % 6]}">${esc(person(r, t.w))}</button>` : ''}<button class="time" data-do="from" data-i="${t.ms}" aria-label="ניגון מ־${time(t.ms)}">${time(t.ms)}</button></div><div class="words" data-do="word">${r.words.slice(t.from, t.to).map((w, i) => { const n = t.from + i; return `<span data-n="${n}"${w.s < l ? ` class="d${review && n === at ? ' on' : ''}"` : ''}>${w.s < l && w.g ? `<ruby>${esc(w.x)}<rt>${esc(w.g)}</rt></ruby>` : esc(w.x)}</span>`; }).join(' ')}</div></div>`).join('')
    + (['stopped', 'failed', 'new'].includes(r.st) && !review ? `<div class="stop"><span>כאן התמלול נעצר, ב־${time(r.done)}</span><button class="main" data-do="run">המשך תמלול</button></div>` : '');
  said = turnNow = -1;
  if (active(r) && low && audio.paused) box.scrollTop = 1e7;
  follower();
}
function dock() {
  const r = cur, d = doubts(r), left = r.len - r.done;
  if (review && r.words[at]) {
    $('dock').innerHTML = `<div class="row"><span>מילה ${d.indexOf(at) + 1} מתוך ${d.length}</span><button class="link" data-do="endReview">סיום הבדיקה</button></div><button class="hear" data-do="hear">${svg(ICON.play, 1, 20)}<span id="hearL">השמעת הקטע סביב המילה</span></button>${offers(r.words[at]).length ? `<div class="offers"><span>הצעה</span>${offers(r.words[at]).map((x) => `<button data-do="offer" data-w="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : ''}<div><label for="fix">מה נאמר</label><input id="fix" class="field" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" value="${esc(r.words[at].x)}"></div><div class="two"><button class="main" data-do="accept">אישור והבאה</button><button data-do="skipWord">דילוג</button></div>`;
    return;
  }
  $('dock').innerHTML = (active(r) ? `<div class="row"><b>${esc(status(r)).replace(', נשאר', '<br>נשאר')}</b><button data-do="halt">עצירה</button></div>`
    : `<div class="row facts"><span>אורך ${time(r.len)}</span><span>תומלל ${time(r.done)}</span><span>נשאר ${time(left)}</span></div>` + (d.length ? `<button class="warn" data-do="review"><span>${d.length === 1 ? 'מילה אחת בספק' : d.length + ' מילים בספק'}</span><b>בדיקה</b></button>` : ''))
    + `<div class="player"><button class="play" id="play" data-do="play"></button><div class="track"><div class="wave" id="wave" aria-hidden="true">${'<i></i>'.repeat(48)}</div><div class="ends"><span id="now">0:00</span><span>${time(r.len)}</span></div></div></div>`;
  wave(); tick();
}
function wave() {
  const r = cur, w = $('wave');
  if (!w) return;
  const n = r.peaks.length, loud = Array.from({ length: 48 }, (_, i) => { const a = Math.floor(i * n / 48), z = Math.max(a + 1, Math.floor((i + 1) * n / 48)); let s = 0; for (let j = a; j < z; j++) s += (r.peaks[j] || 0) ** 2; return Math.sqrt(s / (z - a)); });
  const top = Math.max(40, ...loud), many = people(r) > 1;
  let k = 0;
  w.col = [...w.children].map((b, i) => {
    const t = (i + 0.5) / 48 * r.len;
    while (k + 1 < r.words.length && r.words[k + 1].ms <= t) k++;
    b.style.height = Math.max(3, Math.round(44 * (loud[i] / top) ** 1.6)) + 'px';
    const c = t < r.done || r.st === 'done' ? (many && r.words[k] && r.words[k].w >= 0 ? HUE[r.words[k].w % 6] : HUE[0]) : '#4A4A52';
    b.style.background = c;
    return c;
  });
}
let bar = -1;
function tick() {
  const r = cur, on = !audio.paused, ms = audio.currentTime * 1000, p = $('play');
  if (!r) return;
  if (stopAt && on && ms >= stopAt) { audio.pause(); stopAt = 0; }
  if (p && p.dataset.s !== String(on)) { p.dataset.s = on; p.innerHTML = svg(on ? ICON.pause : ICON.play, 1); p.setAttribute('aria-label', on ? 'השהיה' : 'ניגון'); }
  if ($('hearL')) $('hearL').textContent = on ? 'מנגן את הקטע' : 'השמעת הקטע סביב המילה';
  if ($('now')) {
    $('now').textContent = time(ms);
    const w = $('wave'), i = Math.min(47, Math.floor(ms / r.len * 48));
    if (w.children[bar]) w.children[bar].style.background = w.col[bar];
    if (w.children[i]) w.children[i].style.background = '#fff';
    bar = i;
  }
  follower();
}
/** Marks the word being said, and keeps it in sight. */
function follower() {
  const r = cur, on = !audio.paused;
  $('jump').hidden = !(on && !follow && !review && seen);
  if (!r || !seen) return;
  const ms = audio.currentTime * 1000 + 60;
  let lo = 0, hi = r.words.length;
  if (on || ms > 100) while (lo < hi) { const m = (lo + hi) >> 1; if (r.words[m].ms <= ms) lo = m + 1; else hi = m; }
  const n = lo - 1;
  if (n !== said) {
    const q = (i) => $('text').querySelector(`[data-n="${i}"]`);
    q(said)?.classList.remove('say'); q(n)?.classList.add('say'); said = n;
    if (on && follow && !review) bring(n, true);
  }
  const k = on ? seen.findIndex((t) => n >= t.from && n < t.to) : -1;
  if (k !== turnNow) { const t = $('text').querySelectorAll('.turn'); t[turnNow]?.classList.remove('now'); t[k]?.classList.add('now'); turnNow = k; }
}
function bring(n, gently) {
  const e = $('text').querySelector(`[data-n="${n}"]`), b = $('text');
  if (!e) return;
  const y = e.getBoundingClientRect().top - b.getBoundingClientRect().top;
  if (gently && y >= 0 && y < b.clientHeight * 0.66) return;
  b.scrollTo({ top: b.scrollTop + y - b.clientHeight / 3, behavior: gently && !matchMedia('(prefers-reduced-motion:reduce)').matches ? 'smooth' : 'auto' });
}
for (const n of ['touchmove', 'wheel']) $('text').addEventListener(n, () => { if (!audio.paused) { follow = false; follower(); } }, { passive: true });
setInterval(() => { if (cur && !audio.paused) tick(); if (micro && $('micT')) $('micT').textContent = 'מקליט, ' + time(Date.now() - micro.t0); }, 80);
for (const n of ['play', 'pause', 'ended', 'seeked', 'loadedmetadata']) audio.addEventListener(n, () => { if (n === 'ended') audio.currentTime = 0; if (cur) tick(); });
const start = () => audio.play().catch((e) => { if (e.name !== 'AbortError') note('אי אפשר לנגן את הקובץ'); });
const playFrom = (ms) => { stopAt = 0; follow = true; audio.currentTime = ms / 1000; start(); };

// ---- Checking the words in doubt ----
function check(from) {
  const l = limit(), w = cur.words;
  let i = -1;
  for (let k = 0; k < w.length; k++) { const j = (Math.max(0, from) + k) % w.length; if (w[j].s < l) { i = j; break; } }
  audio.pause(); review = i >= 0;
  if (review) at = i;
  text(); dock();
  if (review) bring(at, false);
}
function accept() {
  const r = cur, w = r.words[at], t = ($('fix').value.trim() || w.x).split(/\s+/), end = r.words[at + 1]?.ms ?? w.ms;
  r.words = [...r.words.slice(0, at), ...t.map((x, i) => ({ ...w, x, ms: w.ms + Math.floor((end - w.ms) * i / t.length), s: 100, b: w.b && !i })), ...r.words.slice(at + 1)];
  keep(r); check(at + t.length);
  if (!review) note('כל המילים נבדקו');
}

// ---- Dialogs ----
function dialog(html, done) {
  const d = $('ask');
  if (d.open) d.close();
  d.innerHTML = html; d.showModal();
  d.onclick = (e) => {
    const b = e.target.closest('[data-a]');
    if (e.target !== d && !b) return;
    const v = b && b.dataset.a;
    d.close();
    if (v && v !== 'no') done(v, d);
  };
}
const buttons = (yes) => `<div class="two" style="margin-top:16px"><button class="main" data-a="yes">${yes}</button><button data-a="no">ביטול</button></div>`;
const menu = (title, items, done) => dialog(`<h2>${esc(title)}</h2><div class="menu">${items.map(([k, l, c]) => `<button data-a="${k}" class="${c || ''}">${l}</button>`).join('')}</div>`, done);
function names(r) {
  if (active(r)) return;
  const n = people(r), T = turns(r.words);
  const longest = (i) => T.filter((x) => x.w === i).map((x) => r.words.slice(x.from, x.to).map((w) => w.x).join(' ')).sort((a, b) => b.length - a.length)[0] || '';
  dialog(`<h2>שמות הדוברים</h2>${Array.from({ length: n }, (_, i) => `<div class="one"><label for="n${i}" style="color:${HUE[i % 6]}">דובר ${i + 1}</label><small dir="auto">${esc(longest(i).slice(0, 90))}</small><input id="n${i}" class="field" autocomplete="off" value="${esc(r.names[i] || '')}"></div>`).join('')}${buttons('שמירה')}`,
    (_, d) => { r.names = Array.from({ length: n }, (_x, i) => d.querySelector('#n' + i).value.trim()); keep(r); refresh(r); });
}
function edit(r, k) {
  const t = seen[k], old = r.words.slice(t.from, t.to), s = old.map((w) => w.x).join(' ');
  dialog(`<label for="ed">תיקון הטקסט</label><textarea id="ed" class="field">${esc(s)}</textarea>${buttons('שמירה')}`, (_, d) => {
    const x = d.querySelector('#ed').value.trim().split(/\s+/).filter(Boolean), end = r.words[t.to]?.ms ?? r.done;
    if (x.join(' ') === s) return;
    r.words = [...r.words.slice(0, t.from), ...x.map((v, i) => ({ x: v, ms: Math.round(t.ms + Math.max(0, end - t.ms) * i / x.length), s: 100, w: t.w, b: !i && old[0].b })), ...r.words.slice(t.to)];
    keep(r); refresh(r);
  });
}

// ---- Sending and saving ----
const stamp = (r) => { const d = new Date(r.date), z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}-${z(d.getMinutes())}`; };
const fileName = (r) => r.title.replace(/[\\/:*?"<>|\u0000-\u001f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 60) + ' ' + stamp(r);
function plain(r, times) {
  const many = people(r) > 1;
  return `${r.title}\n${full(r)}\n` + (r.st === 'done' ? '' : `תומלל עד ${time(r.done)}\n`) + turns(r.words).map((t) => '\n' + (times ? `[${time(t.ms)}] ` : '') + (many ? person(r, t.w) + ': ' : '') + r.words.slice(t.from, t.to).map((w) => w.x).join(' ') + '\n').join('');
}
function md(r) {
  const e = (s) => s.replace(/[\\*_`<#]/g, '\\$&'), l = limit(), n = people(r), d = doubts(r).length;
  return `# ${e(r.title)}\n\n- תאריך: ${full(r)}\n- אורך ההקלטה: ${time(r.len)}\n` + (r.name ? `- קובץ: ${e(r.name)}\n` : '') + (r.st === 'done' ? '' : `- תומלל עד ${time(r.done)}\n`) + (n > 1 ? `- דוברים: ${Array.from({ length: n }, (_, i) => e(person(r, i))).join(', ')}\n` : '')
    + `\nתמלול אוטומטי.${d ? ' מילה בתוך [? ?] היא מילה שהמודל לא היה בטוח בה.' : ''}\n` + turns(r.words).map((t) => `\n**[${time(t.ms)}]${n > 1 ? ' ' + e(person(r, t.w)) + ':' : ''}** ${r.words.slice(t.from, t.to).map((w) => (w.s < l ? `[?${e(w.x)}?]` : e(w.x))).join(' ')}\n`).join('');
}
async function send(name, body, type) {
  const f = new File([body], name, { type });
  // On an iPhone the share sheet is also the way to save: "Save to Files".
  if (iphone && navigator.canShare && navigator.canShare({ files: [f] })) {
    try { return await navigator.share({ files: [f] }); } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(f); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  note('הקובץ ירד: ' + name);
}
const share = (r) => menu('איך לשתף את התמלול', [['text', 'כטקסט בהודעה'], ['txt', 'כקובץ טקסט (TXT)'], ['md', 'כקובץ MD'], ['copy', 'העתקת הטקסט']], async (v) => {
  if (v === 'text' && navigator.share) { try { return await navigator.share({ text: plain(r) }); } catch (e) { if (e.name === 'AbortError') return; } }
  if (v === 'txt') return send(fileName(r) + '.txt', plain(r, true), 'text/plain');
  if (v === 'md') return send(fileName(r) + '.md', md(r), 'text/markdown');
  try { await navigator.clipboard.writeText(plain(r)); note('הטקסט הועתק'); } catch { note('ההעתקה נכשלה'); }
});

// ---- Settings ----
async function settings() {
  const m = pref('marks', true), l = pref('level', 1), sw = (id, t, on) => `<label class="line set">${t}<input id="${id}" type="checkbox" role="switch" ${on ? 'checked' : ''}></label>`;
  $('settings').hidden = false; $('home').hidden = true;
  $('settings').innerHTML = `<div class="top"><button class="icon" data-do="closeSettings" aria-label="חזרה">${svg('M9 5l7 7-7 7')}</button><h2 style="flex:1">הגדרות התמלול</h2></div><div class="scroll"><div class="lines">
${sw('marks', 'סימון מילים בספק', m)}${m ? `<div class="line"><span>כמה לסמן</span><span class="seg">${['מעט', 'רגיל', 'הרבה'].map((x, i) => `<button data-do="level" data-i="${i}" aria-pressed="${l === i}">${x}</button>`).join('')}</span></div>${sw('propose', 'הצעות תיקון', pref('propose', true))}${sw('twice', 'האזנה כפולה, מדויק ואיטי יותר', pref('twice', false))}` : ''}
<button class="line" data-do="lic"><span>רישיונות</span>${svg('M15 5l-7 7 7 7')}</button></div></div>`;
  if (m) for (const k of ['propose', 'twice']) $(k).onchange = (e) => setPref(k, e.target.checked);
  $('marks').onchange = (e) => { setPref('marks', e.target.checked); settings(); if (cur) { review = false; show(); } };
}
const LICENCES = `מודל התמלול: zipformer2-he-personal-v4 מאת ttv20, על בסיס המודל של Yakov Kolani ו־ivrit.ai. רישיון CC BY 4.0, ללא שינוי. זיהוי דוברים: pyannote segmentation 3.0 (MIT), 3D-Speaker CAM++ (Apache 2.0). זיהוי דיבור: Silero VAD (MIT). מנוע: ONNX Runtime (MIT). פענוח Opus: ogg-opus-decoder (MIT). גופן: Heebo (OFL). מודל ההצעות: ספירת מילים מפרוטוקולי הכנסת 2004 עד 2005 (נחלת הכלל) ומ־FrequencyWords של Hermit Dave (CC BY-SA 4.0).`;

// ---- Buttons ----
const act = {
  skip() { skipInstall = true; home(); },
  /** Leaving this page ends its work; what was done is kept. */
  out() { if (recs.some(active) || micro) dialog(`<p>יציאה עוצרת את התמלול. מה שכבר תומלל נשמר, ואפשר להמשיך אחר כך.</p>${buttons('יציאה')}`, () => { location.href = '../index.html'; }); else location.href = '../index.html'; },
  get() { getting = 0; getError = ''; navigator.storage?.persist?.(); home(); engine.postMessage({ type: 'download' }); },
  settings, lic() { dialog(`<h2>רישיונות</h2><p class="small">${LICENCES}</p><button data-a="no" style="margin-top:12px">סגירה</button>`, () => 0); }, closeSettings() { $('settings').hidden = true; $('home').hidden = !$('rec').hidden; },
  level(r, b) { setPref('level', +b.dataset.i); settings(); if (cur) { review = false; show(); } },
  record, micStop() { micro.m.stop(); }, pick() { $('file').click(); },
  open, back() { audio.pause(); $('rec').hidden = true; $('home').hidden = false; rows(); },
  run: (r) => run(r), halt, share, md: (r) => send(fileName(r) + '.md', md(r), 'text/markdown'),
  names, from(r, b) { if (!active(r)) playFrom(+b.dataset.i); },
  play() { stopAt = 0; follow = true; if (audio.paused) start(); else audio.pause(); },
  jump() { follow = true; bring(said, false); follower(); },
  review() { check(0); }, endReview() { review = false; audio.pause(); text(); dock(); }, skipWord() { check(at + 1); }, accept,
  /** A proposal is taken only by a tap: the model does not know what was really said. */
  offer(r, b) { $('fix').value = b.dataset.w; accept(); },
  hear(r) {
    if (!audio.paused) return audio.pause();
    const w = r.words[at], n = r.words[at + 1]?.ms ?? w.ms + 800;
    playFrom(Math.max(0, w.ms - 1200)); stopAt = Math.max(w.ms + 800, Math.min(n, w.ms + 2500)) + 900;
  },
  word(r, b, e) {
    if (String(getSelection())) return;
    const s = e.target.closest('[data-n]'), n = s ? +s.dataset.n : -1;
    if (active(r)) return n >= 0 ? playFrom(r.words[n].ms) : 0;
    if (n >= 0 && !review && !audio.paused) return playFrom(r.words[n].ms);
    if (n >= 0 && r.words[n].s < limit()) return check(n);
    if (!review) edit(r, +b.closest('.turn').dataset.k);
  },
  menu(r) {
    const has = r.words.length > 0;
    menu(r.title, [...(people(r) > 1 ? [['names', 'שמות הדוברים']] : []), ['title', 'שינוי השם'], ...(has && r.st === 'done' ? [['people', 'זיהוי הדוברים מחדש']] : []), ...(has ? [['again', 'תמלול מחדש']] : []), ['del', 'מחיקה', 'danger']], (v) => {
      if (v === 'names') names(r);
      if (v === 'title') dialog(`<label for="ti">שם ההקלטה</label><input id="ti" class="field" autocomplete="off" value="${esc(r.title)}">${buttons('שמירה')}`, (_, d) => { const t = d.querySelector('#ti').value.trim(); if (t) { r.title = t; keep(r); refresh(r); } });
      if (v === 'people') menu('כמה דוברים בהקלטה', [[0, 'לא ידוע'], [2, '2'], [3, '3'], [4, '4']], (n) => { r.count = +n; run(r, true); });
      if (v === 'again') dialog(`<p>התמלול הקיים והתיקונים שלך יימחקו, וההקלטה תישאר.</p>${buttons('תמלול מחדש')}`, () => { Object.assign(r, { words: [], names: [], done: 0, st: 'new', err: '' }); keep(r); refresh(r); });
      if (v === 'del') dialog(`<p>למחוק את התמלול ואת ההקלטה?</p>${buttons('מחיקה')}`, async () => {
        recs = recs.filter((x) => x !== r); audio.pause(); cur = null; $('rec').hidden = true; $('home').hidden = false; home();
        await tx('recs', 'readwrite', (s) => s.delete(r.id)); await tx('audio', 'readwrite', (s) => s.delete(r.id));
      });
    });
  },
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-do]');
  if (b) return act[b.dataset.do]((b.dataset.id && find(b.dataset.id)) || cur, b, e);
});
const seek = (e) => {
  const w = $('wave');
  if (!w || !w.contains(e.target) || (e.type === 'pointermove' && !e.buttons)) return;
  const c = w.getBoundingClientRect();
  stopAt = 0; follow = true;
  audio.currentTime = Math.max(0, Math.min(0.999, (e.clientX - c.left) / c.width)) * cur.len / 1000;
  tick();
  if (seen && said >= 0) bring(said, true);
};
$('dock').addEventListener('pointerdown', seek);
$('dock').addEventListener('pointermove', seek);
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'fix') { e.preventDefault(); accept(); } });
document.addEventListener('change', (e) => { if (e.target.id === 'count') { cur.count = +e.target.value; keep(cur); } });
document.addEventListener('input', (e) => { if (e.target.id === 'q') { query = e.target.value.trim(); rows(); } });

/** What the toolbox asked for when it opened this page. */
async function asked() {
  const q = new URLSearchParams(location.search), r = find(q.get('open') || q.get('run') || q.get('share')); history.replaceState(null, '', location.pathname);
  if (q.has('settings')) return settings(); if (q.has('record')) return ready || !iphone ? record() : null;
  if (r) { open(r); if (q.has('run')) run(r); if (q.has('share')) share(r); return; }
  if (!q.has('take')) return;
  const d = await new Promise((ok, no) => { const o = indexedDB.open('handoff', 1); o.onupgradeneeded = () => o.result.createObjectStore('f', { autoIncrement: true }); o.onsuccess = () => ok(o.result); o.onerror = () => no(o.error); });
  const l = await new Promise((ok, no) => { const t = d.transaction('f', 'readwrite'), s = t.objectStore('f'), g = s.getAll(); s.clear(); t.oncomplete = () => ok(g.result); t.onerror = () => no(t.error); }); d.close();
  const before = new Set(recs), n = +q.get('take');
  await take(l.map((x) => new File([x.data], x.name, { type: x.type, lastModified: x.date })));
  for (const x of recs) if (!before.has(x)) { if (n) x.count = n; run(x); }
}
// ---- Start ----
(async () => {
  try { recs = await tx('recs', 'readonly', (s) => s.getAll()); } catch (e) { console.error(e); note('אין גישה לאחסון בטלפון. במצב גלישה פרטית אי אפשר לשמור.'); }
  // The app was closed in the middle; what was done is kept.
  for (const r of recs) if (active(r)) { r.st = r.words.length ? (r.done >= r.len ? 'done' : 'stopped') : 'new'; keep(r); }
  home(); startEngine();
  asked().catch((e) => { console.error(e); note('אי אפשר לפתוח את הקובץ'); });
})();
