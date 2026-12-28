// The transcription part, behind one door. On Android it is the phone's own engine; on an iPhone it is the pages in talk/.
const P = window.Phone;
const onPhone = {
  list: async (q) => JSON.parse(P.recordings(q)), state: () => JSON.parse(P.model()), download: () => P.download(),
  run: (id) => P.act('run', id), stop: (id) => P.act('stop', id), open: (id) => P.act('open', id), share: (id) => P.act('share', id), md: (id) => P.act('md', id), remove: async (id) => P.act('delete', id),
  text: async (id) => P.markdown(id), settings: () => P.act('settings', ''), record: () => P.act('record', ''),
  /** The phone reads the files itself where it can; what only the page holds is handed over. */
  async take(files, people, pass, note) {
    const miss = JSON.parse(P.transcribe(JSON.stringify(files.map((f) => ({ id: f.native || '', name: f.name, size: f.size }))), people));
    if (miss.length) note('מכין את ההקלטה');
    for (const i of miss) { if (!await pass(files[i].name, files[i])) return note('אין מספיק מקום פנוי בטלפון'); P.done('talk' + people, ''); }
  },
};
const base = () => new Promise((r, j) => { const q = indexedDB.open('tamlil', 1); q.onupgradeneeded = () => { q.result.createObjectStore('recs', { keyPath: 'id' }); q.result.createObjectStore('audio'); }; q.onsuccess = () => r(q.result); q.onerror = () => j(q.error); });
const tx = async (names, mode, fn) => { const d = await base(); try { const t = d.transaction(names, mode), q = fn(t); return await new Promise((r, j) => { t.oncomplete = () => r(q && q.result); t.onerror = t.onabort = () => j(t.error); }); } finally { d.close(); } };
const len = (ms) => { const s = Math.round(ms / 1000), h = Math.floor(s / 3600), z = (n) => String(n).padStart(2, '0'); return (h ? h + ':' + z(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + z(s % 60); };
const go = (q) => { location.href = 'talk/index.html' + q; };
const onWeb = {
  async list(q) {
    const l = await tx(['recs'], 'readonly', (t) => t.objectStore('recs').getAll()), s = q.toLowerCase();
    return l.map((r) => { const text = r.words.map((w) => w.x).join(' '), has = r.words.length > 0, i = s ? text.toLowerCase().indexOf(s) : -1; return { id: r.id, title: r.title, kind: r.kind, at: r.date, has, active: false, stopped: r.st === 'stopped', fresh: false, empty: r.st === 'done' && !has, p: r.len ? (100 * r.done) / r.len : 0, dot: r.st === 'done' && has ? '#86EFAC' : r.st === 'failed' ? '#FF8E80' : r.st === 'stopped' ? '#FCD34D' : '#8A8A94', status: (r.st === 'done' ? (has ? '' : 'לא זוהה דיבור, ') : r.st === 'failed' ? 'נכשל, ' : has ? 'נעצר באמצע, ' : 'לא תומלל, ') + len(r.len), snip: i < 0 ? '' : '…' + text.slice(Math.max(0, i - 25), i + 60) + '…', hit: !s || i >= 0 || r.title.toLowerCase().includes(s) }; }).filter((r) => r.hit);
  },
  state: () => ({ ready: true }), run: (id) => go('?run=' + id), open: (id) => go('?open=' + id), share: (id) => go('?share=' + id), stop() {},
  remove: (id) => tx(['recs', 'audio'], 'readwrite', (t) => { t.objectStore('recs').delete(id); t.objectStore('audio').delete(id); }),
  async text(id) { const r = await tx(['recs'], 'readonly', (t) => t.objectStore('recs').get(id)); let s = `# ${r.title}\n`, w = null; for (const x of r.words) { if (w === null || x.b || x.w !== w) { s += '\n\n' + (r.count !== 1 && x.w >= 0 ? `**${r.names[x.w] || 'דובר ' + (x.w + 1)}:** ` : ''); w = x.w; } s += x.x + ' '; } return s.replace(/ +\n/g, '\n').trim() + '\n'; },
  settings: () => go('?settings=1'), record: () => go('?record=1'),
  async take(files, people) {
    const d = await new Promise((r, j) => { const q = indexedDB.open('handoff', 1); q.onupgradeneeded = () => q.result.createObjectStore('f', { autoIncrement: true }); q.onsuccess = () => r(q.result); q.onerror = () => j(q.error); });
    const l = await Promise.all(files.map(async (f) => ({ name: f.name, type: f.type, date: f.lastModified, data: await f.arrayBuffer() })));
    await new Promise((r, j) => { const t = d.transaction('f', 'readwrite'); l.forEach((x) => t.objectStore('f').add(x)); t.oncomplete = r; t.onerror = () => j(t.error); }); d.close(); go('?take=' + people);
  },
};
export const talk = P ? onPhone : onWeb;
