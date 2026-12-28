// Editing the pages of one file: leaving pages out, turning them, changing their order. The words on the page stay as they are.
// Works on a list of { n: page in the source, r: added turn }, and gives that list back, or null.
import * as P from './pdf-in.js';
import { words } from './pick-pages.js';
const T = { prev: ['M5 12h14M13 6l6 6-6 6', 'הקדמה'], next: ['M19 12H5M11 6l-6 6 6 6', 'איחור'], turn: ['M19 12a7 7 0 1 1-2.5-5.4M17 3v4h-4', 'סיבוב'], zoom: ['M11 5a6 6 0 1 0 0 12a6 6 0 1 0 0-12M15.5 15.5L20 20M11 8.5v5M8.5 11h5', 'הגדלה'], del: ['M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', 'מחיקה'] };

export async function editPages({ bytes, image, list, name }, { svg, ICON, esc, note }) {
  const el = document.getElementById('pages'), pdf = image ? null : await P.open(bytes), n = pdf ? pdf.numPages : 1, start = JSON.stringify(list || []);
  const all = () => Array.from({ length: n }, (_, i) => ({ n: i + 1, r: 0 }));
  let l = (list && list.length ? list : all()).map((x) => ({ ...x })), on = new Set(), live = true, chain = Promise.resolve(), url = '';
  el.innerHTML = `<header><button class="link" data-p="back" style="padding:0 12px;font-weight:400;font-size:17px">ביטול</button><div class="t"><h1>${image ? 'עריכת התמונה' : 'עריכת עמודים'}</h1><div class="meta">${esc(name)}</div></div><button class="link" data-p="ok" style="padding:0 12px;font-size:17px;font-weight:600">שמירה</button></header>
<div class="scroll"><p class="gf ehint"></p><div class="thumbs edit"></div><button class="link" data-p="all" style="display:block;margin:4px auto 20px;font-weight:400">חזרה לקובץ המקורי</button></div>
<div class="etools">${Object.entries(T).filter(([k]) => !image || k === 'turn' || k === 'zoom').map(([k, [d, t]]) => `<button data-p="${k}">${svg(d, 23)}<span>${t}</span></button>`).join('')}</div>`;
  const grid = el.querySelector('.thumbs'), cells = new Map(), hint = el.querySelector('.ehint');
  const draw = async (x, width) => { if (image) { url ||= URL.createObjectURL(new Blob([bytes])); const i = new Image(); i.src = url; await i.decode(); return i; } const g = await pdf.getPage(x.n), c = await P.picture(g, width); g.cleanup(); return c; };
  const see = new IntersectionObserver((q) => { for (const e of q) if (e.isIntersecting) { see.unobserve(e.target); chain = chain.then(async () => { if (live && e.target.isConnected) e.target.querySelector('.turned').replaceChildren(await draw(e.target.item, 240)); }).catch((x) => console.warn(x)); } }, { root: el.querySelector('.scroll'), rootMargin: '300px' });
  const paint = () => {
    for (const [x, c] of cells) if (!l.includes(x)) { c.remove(); cells.delete(x); }
    l.forEach((x, i) => {
      let c = cells.get(x); if (!c) { c = document.createElement('button'); c.item = x; c.innerHTML = '<span class="sheetlet"><span class="turned"></span></span><b></b>'; cells.set(x, c); see.observe(c); }
      if (grid.children[i] !== c) grid.insertBefore(c, grid.children[i] || null);
      c.setAttribute('aria-pressed', on.has(x)); c.setAttribute('aria-label', `עמוד ${i + 1}`); c.lastChild.textContent = i + 1; const q = c.querySelector('.turned'); q.style.transform = x.r ? `rotate(${x.r}deg)${x.r % 180 ? ' scale(.7)' : ''}` : '';
    });
    const at = l.map((x, i) => (on.has(x) ? i : -1)).filter((i) => i >= 0), off = { prev: !at.length || at[0] === 0, next: !at.length || at.at(-1) === l.length - 1, turn: !at.length, zoom: at.length !== 1, del: !at.length || at.length === l.length };
    for (const k in off) { const b = el.querySelector(`[data-p=${k}]`); if (b) b.disabled = off[k]; }
    hint.textContent = image ? '' : on.size ? `${on.size === 1 ? 'נבחר' : 'נבחרו'} ${words(on.size)}` : 'נוגעים בעמודים שרוצים לשנות.';
    el.querySelector('[data-p=all]').hidden = l.length === n && l.every((x, i) => x.n === i + 1 && !x.r);
  };
  if (image) on.add(l[0]); paint(); el.hidden = false;
  const zoom = async (x) => { const d = document.createElement('div'); d.className = 'zoomed'; d.setAttribute('role', 'dialog'); d.innerHTML = `<button class="icon" aria-label="סגירה">${svg(ICON.x)}</button><div class="zin"></div>`; el.append(d); d.onclick = (e) => { e.stopPropagation(); if (e.target.closest('button')) d.remove(); }; try { const c = await draw(x, 1400), k = document.createElement('canvas'), w = c.width || c.naturalWidth, h = c.height || c.naturalHeight, W = image ? c.naturalWidth : w, H = image ? c.naturalHeight : h, s = Math.min(1, 1600 / Math.max(W, H)), t = x.r % 180; k.width = (t ? H : W) * s; k.height = (t ? W : H) * s; const g = k.getContext('2d'); g.translate(k.width / 2, k.height / 2); g.rotate((x.r * Math.PI) / 180); g.drawImage(c, (-W * s) / 2, (-H * s) / 2, W * s, H * s); d.querySelector('.zin').append(k); } catch (e) { console.warn(e); d.remove(); } };
  return new Promise((done) => {
    const end = (v) => { live = false; see.disconnect(); el.hidden = true; el.onclick = null; el.back = null; el.textContent = ''; chain.finally(() => { pdf?.destroy(); if (url) URL.revokeObjectURL(url); }); done(v); };
    el.back = () => { const z = el.querySelector('.zoomed'); z ? z.remove() : end(null); };
    el.onclick = (e) => {
      const p = e.target.closest('[data-p]'), c = e.target.closest('.thumbs>button');
      if (c && !image) { on.has(c.item) ? on.delete(c.item) : on.add(c.item); return paint(); }
      if (!p || p.disabled) return; const k = p.dataset.p;
      if (k === 'back') return end(null);
      if (k === 'ok') { const v = l.map(({ n, r }) => ({ n, r })); return end(JSON.stringify(v) === start ? null : v); }
      if (k === 'all') { l = all(); on = new Set(image ? l : []); }
      if (k === 'turn') for (const x of on) x.r = (x.r + 90) % 360;
      if (k === 'zoom') return zoom([...on][0]);
      if (k === 'del') { const z = on.size; l = l.filter((x) => !on.has(x)); on.clear(); note(z === 1 ? 'העמוד הוסר' : `${z} עמודים הוסרו`); }
      if (k === 'prev') for (let i = 1; i < l.length; i++) if (on.has(l[i]) && !on.has(l[i - 1])) [l[i - 1], l[i]] = [l[i], l[i - 1]];
      if (k === 'next') for (let i = l.length - 2; i >= 0; i--) if (on.has(l[i]) && !on.has(l[i + 1])) [l[i + 1], l[i]] = [l[i], l[i + 1]];
      paint();
    };
  });
}
