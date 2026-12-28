// A small, simple language model: how common Hebrew words are, and which word tends to follow which.
// For a word in doubt it looks for a word that sounds alike and fits its neighbours better. It runs on the phone.
let M = null;
const HEB = /[א-ת]/, START = 0, END = 1, NUM = 2, ALIKE = ['טת', 'כק', 'כח', 'אעה', 'סשצ', 'בו', 'זס', 'דת', 'גק', 'פב', 'יא', 'נמ'];
const code = (c) => { const n = c.charCodeAt(0); return n >= 0x5D0 && n <= 0x5EA ? n - 0x5D0 : 31; };
const FINAL = { 10: 11, 13: 14, 15: 16, 19: 20, 21: 22 };   // ך ם ן ף ץ count as כ מ נ פ צ
const letters = (w) => Uint8Array.from(w, (c) => { const n = code(c); return FINAL[n] ?? n; });
const SOFT = new Uint8Array(32), SUB = new Float32Array(1024).fill(1);
for (const c of 'אהוי') SOFT[code(c)] = 1;
for (const g of ALIKE) for (const a of g) for (const b of g) SUB[(FINAL[code(a)] ?? code(a)) | (FINAL[code(b)] ?? code(b)) << 5] = 0.55;
const step = (c) => (SOFT[c] ? 0.55 : 1);

export function parse(buf) {
  const v = new DataView(buf), n = v.getUint32(0), t = v.getUint32(4), total = v.getUint32(8), u = new Uint8Array(buf), words = new TextDecoder().decode(u.subarray(12, 12 + t)).split('\n');
  let p = 12 + t; const one = u.subarray(p, p + n); p += n;
  const from = new Uint32Array(n + 1), next = new Uint32Array(total), prob = new Uint8Array(total); let k = 0;
  const num = () => { let x = 0, s = 0, b; do { b = u[p++]; x |= (b & 127) << s; s += 7; } while (b > 127); return x; };
  for (let a = 0; a < n; a++) { from[a] = k; let c = num(), id = -1; while (c--) { id += num() + 1; next[k] = id; prob[k++] = u[p++]; } }
  from[n] = k;
  const id = new Map(words.map((w, i) => [w, i])), len = {};
  for (let i = 3; i < n; i++) (len[words[i].length] ??= []).push([i, letters(words[i])]);
  return (M = { words, one, from, next, prob, id, len });
}
export const load = async (url) => M || parse(await (await fetch(url)).arrayBuffer());

/** How likely b is after a; -1 stands for a word that the model has never seen. */
function pair(a, b) {
  const p1 = b < 0 ? 2e-8 : Math.exp(-M.one[b] / 12);
  if (a < 0 || b < 0) return p1 * 0.4;
  let lo = M.from[a], hi = M.from[a + 1]; const end = hi;
  while (lo < hi) { const m = (lo + hi) >> 1; if (M.next[m] < b) lo = m + 1; else hi = m; }
  return 0.4 * p1 + (lo < end && M.next[lo] === b ? Math.exp(-M.prob[lo] / 12) : 0);
}
/** How different two words sound, up to a limit. */
const row = new Float32Array(40), was = new Float32Array(40);
function far(a, b, lim) {
  was[0] = 0; for (let j = 0; j < b.length; j++) was[j + 1] = was[j] + step(b[j]);
  for (let i = 0; i < a.length; i++) {
    const x = a[i], s = step(x); let m = row[0] = was[0] + s;
    for (let j = 1; j <= b.length; j++) { const y = b[j - 1], v = Math.min(was[j - 1] + (x === y ? 0 : SUB[x | y << 5]), was[j] + s, row[j - 1] + step(y)); row[j] = v; if (v < m) m = v; }
    if (m > lim) return 9; was.set(row);
  }
  return was[b.length];
}
/** Only a leading ו, ש, ה, ב, ל, כ or מ apart: usually both are right, so this needs far more proof. */
const joined = (a, b) => /^[ושהבלכמ]/.test(a.length > b.length ? a : b) && (a.slice(1) === b || b.slice(1) === a);
export const bare = (w) => w.replace(/^[^א-תA-Za-z0-9]+|[^א-תA-Za-z0-9']+$/g, '').replace(/״/g, '"').replace(/׳/g, "'");
const idOf = (w, edge) => { if (w == null) return edge; const b = bare(w); return /^\d/.test(b) ? NUM : M.id.get(b) ?? -1; };
const stops = (w) => w != null && /[.?!]$/.test(w);
/** The better word and by how much it is better, or null. `heard` is what a second hearing made of the same place. */
export function better(before, word, after, heard) {
  const w = bare(word); if (!M || !HEB.test(w) || w.length < 2 || w.length > 30 || /(\.\.|…)/.test(word)) return null;
  const a = stops(before) ? START : idOf(before, START), b = stops(word) ? END : idOf(after, END), fit = (i) => Math.log(pair(a, i)) + Math.log(pair(i, b));
  const now = fit(M.id.get(w) ?? -1), x = letters(w), lim = w.length < 4 ? 0.6 : w.length < 6 ? 1 : 1.15; let top = null;
  const see = (i, cost) => { const g = fit(i) - 4 * cost - now; if (!top || g > top.gain) top = { word: M.words[i], gain: g }; };
  for (let l = w.length - 1; l <= w.length + 1; l++) for (const [i, y] of M.len[l] || []) { if (M.words[i] === w) continue; const d = far(x, y, lim); if (d <= lim) see(i, joined(w, M.words[i]) ? 1.2 : d); }
  // What was really heard the second time needs less proof.
  const h = heard && M.id.get(bare(heard)); if (h > 2 && bare(heard) !== w && bare(heard).length * 2 >= w.length) see(h, 0.5);
  return top && top.gain > 4 ? top : null;
}
/** The punctuation around the word stays. */
export const dress = (word, by) => { const w = bare(word), i = word.replace(/״/g, '"').replace(/׳/g, "'").indexOf(w); return word.slice(0, i) + by + word.slice(i + w.length); };
