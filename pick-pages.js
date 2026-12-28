// Choosing pages of a document: small pictures to tap, or numbers to type. Gives back "1-3, 5", '' for all, or null.
import * as P from './pdf-in.js';
import { range } from './convert.js';
const span = (l) => { const o = []; for (const n of l) { const z = o.at(-1); if (z && z[1] === n - 1) z[1] = n; else o.push([n, n]); } return o.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', '); };
export const words = (n) => (n === 1 ? 'עמוד אחד' : `${n} עמודים`);

export async function pickPages(bytes, spec, name, { svg, ICON, esc }) {
  const el = document.getElementById('pages'), pdf = await P.open(bytes), n = pdf.numPages, on = new Set((spec && range(spec, n)?.map((i) => i + 1)) || []);
  el.innerHTML = `<header><button class="icon" data-p="back" aria-label="חזרה">${svg(ICON.back)}</button><div class="t"><h1>בחירת עמודים</h1><div class="meta">${esc(name)}</div></div><button class="link" data-p="none" style="padding:0 12px">ניקוי</button></header>
<div class="prange"><input class="field" id="prange" dir="ltr" inputmode="text" placeholder="1-3, 5" aria-label="מספרי עמודים" autocomplete="off"></div>
<div class="scroll"><div class="thumbs">${Array.from({ length: n }, (_, i) => `<button data-n="${i + 1}" aria-pressed="false" aria-label="עמוד ${i + 1}"><span class="sheetlet"></span><b>${i + 1}</b></button>`).join('')}</div></div>
<div class="foot"><div class="sum"></div><button class="pill main" data-p="ok">${svg('M5 12.5l4.5 4.5L19 7.5', 20, 2)}אישור</button></div>`;
  const field = el.querySelector('#prange'), sum = el.querySelector('.sum'), cells = [...el.querySelectorAll('[data-n]')]; let bad = false;
  const paint = (typed) => {
    for (const c of cells) c.setAttribute('aria-pressed', on.has(+c.dataset.n));
    if (!typed) field.value = span([...on].sort((a, b) => a - b));
    field.setAttribute('aria-invalid', bad); el.querySelector('[data-p=ok]').disabled = bad;
    sum.innerHTML = bad ? `<b>יש ${words(n)} בקובץ</b>כותבים למשל <bdi>1-3, 5</bdi>` : on.size && on.size < n ? `<b>${words(on.size)}</b>מתוך ${n}` : `<b>כל העמודים</b>${words(n)}`;
  };
  // Pictures are made only for the pages that are on the screen, one at a time.
  let live = true, chain = Promise.resolve();
  const see = new IntersectionObserver((l) => { for (const x of l) if (x.isIntersecting) { see.unobserve(x.target); const c = x.target; chain = chain.then(async () => { if (!live) return; const pg = await pdf.getPage(+c.dataset.n); const k = await P.picture(pg, 240); pg.cleanup(); if (live) c.querySelector('.sheetlet').replaceChildren(k); }).catch((e) => console.warn(e)); } }, { root: el.querySelector('.scroll'), rootMargin: '300px' });
  cells.forEach((c) => see.observe(c)); paint(); el.hidden = false;
  return new Promise((done) => {
    const end = (v) => { live = false; see.disconnect(); el.hidden = true; el.onclick = el.oninput = null; el.back = null; el.textContent = ''; chain.finally(() => pdf.destroy()); done(v); };
    el.back = () => end(null);
    el.onclick = (e) => {
      const p = e.target.closest('[data-p]')?.dataset.p, c = e.target.closest('[data-n]');
      if (p === 'back') end(null); if (p === 'none') { on.clear(); bad = false; paint(); }
      if (p === 'ok') end(on.size && on.size < n ? span((range(field.value, n) || [...on].map((i) => i - 1).sort((a, b) => a - b)).map((i) => i + 1)) : '');
      if (c) { const i = +c.dataset.n; on.has(i) ? on.delete(i) : on.add(i); bad = false; paint(); }
    };
    el.oninput = () => { const v = field.value.trim(), l = v ? range(v, n) : []; bad = !l; if (l) { on.clear(); l.forEach((i) => on.add(i + 1)); } paint(true); };
  });
}
