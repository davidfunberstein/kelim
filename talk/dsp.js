// Plain math shared by the engine and the tests: features, search, chunking, words, speakers.
export const RATE = 16000;

// ---- 80-band log-mel features, the way the speech model was trained (Kaldi) ----
const N = 512, WIN = 400, HOP = 160, BANDS = 80;
const povey = Float64Array.from({ length: WIN }, (_, i) => (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (WIN - 1))) ** 0.85);
const mel = (f) => 1127 * Math.log(1 + f / 700);
const banks = (() => {
  const lo = mel(20), hi = mel(RATE / 2 - 400), step = (hi - lo) / (BANDS + 1), out = [];
  for (let b = 0; b < BANDS; b++) {
    const l = lo + b * step, c = l + step, r = c + step, w = [];
    let first = -1;
    for (let k = 0; k < N / 2; k++) {
      const m = mel(k * RATE / N);
      if (m > l && m < r) { if (first < 0) first = k; w.push(m <= c ? (m - l) / (c - l) : (r - m) / (r - c)); }
    }
    out.push({ first, w: Float64Array.from(w) });
  }
  return out;
})();
const cos = new Float64Array(N / 2), sin = new Float64Array(N / 2), rev = new Uint16Array(N);
for (let i = 0; i < N / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / N); sin[i] = -Math.sin(2 * Math.PI * i / N); }
for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < 9; b++) if (i >> b & 1) r |= 256 >> b; rev[i] = r; }
const re = new Float64Array(N), im = new Float64Array(N), fr = new Float64Array(WIN);

function fft() {
  for (let len = 2; len <= N; len <<= 1) {
    const h = len >> 1, st = N / len;
    for (let i = 0; i < N; i += len) for (let j = 0, k = 0; j < h; j++, k += st) {
      const a = i + j, b = a + h, x = re[b] * cos[k] - im[b] * sin[k], y = re[b] * sin[k] + im[b] * cos[k];
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
}

/** Samples in [-1, 1] to frames x 80. */
export function features(x) {
  const n = x.length, frames = Math.floor((n + HOP / 2) / HOP), out = new Float32Array(frames * BANDS);
  for (let f = 0; f < frames; f++) {
    const start = f * HOP + HOP / 2 - WIN / 2;
    let mean = 0;
    for (let i = 0; i < WIN; i++) {
      let p = start + i;
      while (p < 0 || p >= n) p = p < 0 ? -p - 1 : 2 * n - 1 - p;   // mirrored at the ends
      mean += fr[i] = x[p];
    }
    mean /= WIN;
    for (let i = 0; i < WIN; i++) fr[i] -= mean;
    for (let i = WIN - 1; i > 0; i--) fr[i] -= 0.97 * fr[i - 1];
    fr[0] -= 0.97 * fr[0];
    re.fill(0); im.fill(0);
    for (let i = 0; i < WIN; i++) re[rev[i]] = fr[i] * povey[i];
    fft();
    for (let b = 0; b < BANDS; b++) {
      const { first, w } = banks[b];
      let s = 0;
      for (let k = 0; k < w.length; k++) { const q = first + k; s += w[k] * (re[q] * re[q] + im[q] * im[q]); }
      out[f * BANDS + b] = Math.log(Math.max(s, 1.1920929e-7));
    }
  }
  return { data: out, frames };
}

// ---- Search: keeps the best few readings at every moment ----
const PATHS = 4;
/** net: { decode(contexts) -> Float32Array rows of dim, join(encFrame, decRows, count) -> logits } */
export async function search(enc, T, dim, vocab, net, unk = -1) {
  const cache = new Map();
  let hyps = [{ ys: [0, 0], lp: 0, p: [], t: [], key: '' }];
  const logadd = (a, b) => (a > b ? a + Math.log1p(Math.exp(b - a)) : b + Math.log1p(Math.exp(a - b)));
  for (let t = 0; t < T; t++) {
    const need = [];
    for (const h of hyps) {
      h.c = h.ys[h.ys.length - 2] * vocab + h.ys[h.ys.length - 1];
      if (!cache.has(h.c) && !need.includes(h.c)) need.push(h.c);
    }
    if (need.length) {
      const d = await net.decode(need.map((c) => [Math.floor(c / vocab), c % vocab]));
      need.forEach((c, i) => cache.set(c, d.slice(i * dim, (i + 1) * dim)));
    }
    const rows = new Float32Array(hyps.length * dim), e = new Float32Array(hyps.length * dim), f = enc.subarray(t * dim, (t + 1) * dim);
    hyps.forEach((h, i) => { rows.set(cache.get(h.c), i * dim); e.set(f, i * dim); });
    const L = await net.join(e, rows, hyps.length);
    const top = [];   // the best PATHS of all continuations
    for (let i = 0; i < hyps.length; i++) {
      let m = -Infinity, s = 0;
      const o = i * vocab;
      for (let k = 0; k < vocab; k++) if (L[o + k] > m) m = L[o + k];
      for (let k = 0; k < vocab; k++) s += Math.exp(L[o + k] - m);
      const norm = m + Math.log(s);
      for (let k = 0; k < vocab; k++) {
        const q = L[o + k] - norm, v = hyps[i].lp + q;
        if (top.length === PATHS && v <= top[PATHS - 1].v) continue;
        let at = top.length;
        while (at > 0 && top[at - 1].v < v) at--;
        top.splice(at, 0, { v, q, i, k });
        if (top.length > PATHS) top.pop();
      }
    }
    const next = new Map();
    for (const { v, q, i, k } of top) {
      const h = hyps[i], add = k !== 0 && k !== unk, key = add ? h.key + ',' + k : h.key, old = next.get(key);
      if (old) { old.lp = logadd(old.lp, v); continue; }
      next.set(key, add ? { ys: [...h.ys, k], p: [...h.p, q], t: [...h.t, t], lp: v, key } : { ys: h.ys, p: h.p, t: h.t, lp: v, key });
    }
    hyps = [...next.values()];
  }
  hyps.sort((a, b) => b.lp / b.ys.length - a.lp / a.ys.length);
  const h = hyps[0];
  return { ids: h.ys.slice(2), logp: h.p, at: h.t };
}

// ---- Words: { x: text, ms, s: 0..100 how sure, w: speaker or -1, b: a pause comes before } ----
/** The network reports a word about 0.2 s after it is said; measured on a real recording. */
export const LATE = 200;
/** The words of the first hearing. A word that the second hearing did not repeat loses half of its certainty. */
export function agree(a, b) {
  const bare = (w) => w.x.replace(/[^\p{L}\p{N}]/gu, '') || w.x, x = a.map(bare), y = b.map(bare), n = x.length, m = y.length;
  const d = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) d[i][j] = x[i] === y[j] ? d[i + 1][j + 1] + 1 : Math.max(d[i + 1][j], d[i][j + 1]);
  let j = 0;
  return a.map((w, i) => {
    const from = j;
    while (j < m && x[i] !== y[j] && d[i][j + 1] === d[i][j]) j++;
    if (j < m && x[i] === y[j]) return { ...w, s: Math.floor((w.s + b[j++].s) / 2) };
    // Heard otherwise the second time: that word is kept as a proposal.
    const a2 = from < j ? b[(j = from + 1) - 1].x : '';
    return { ...w, s: Math.floor(w.s / 2), ...(a2 ? { a: a2 } : {}) };
  });
}
export function toWords(tokens, at, logp, offset, brk) {
  const out = [];
  let b = '', start = 0, sum = 0, parts = 0;
  const flush = () => { const x = b.trim(); if (x) out.push({ x, ms: start, s: Math.round(100 * Math.exp(parts ? sum / parts : 0)), w: -1, b: brk && !out.length }); b = ''; };
  tokens.forEach((raw, i) => {
    const t = raw.replace(/\u2581/g, ' ');
    if (t === '<unk>' || t === '<blk>') return;
    if (t[0] === ' ') flush();
    if (!b.trim()) { start = offset + Math.max(0, Math.round(at[i] * 1000) - LATE); sum = parts = 0; }
    b += t;
    if (/[\p{L}\p{N}]/u.test(t)) { sum += Math.min(0, logp[i]); parts++; }
  });
  flush();
  return out;
}

// ---- Chunks that end in pauses ----
export class Segmenter {
  constructor(prob, sink) { Object.assign(this, { prob, sink, buf: new Float32Array(30 * RATE), p: [], len: 0, base: 0, quiet: 0, heard: false, long: false, tail: new Float32Array(64) }); }
  async window(x) {   // exactly 512 samples
    const f = new Float32Array(576);
    f.set(this.tail); f.set(x, 64); this.tail = f.slice(512);
    this.buf.set(x, this.len); this.len += 512;
    const p = await this.prob(f);
    this.p.push(p);
    if (p >= 0.3) { this.quiet = 0; this.heard = true; } else this.quiet++;
    const n = this.p.length;
    if (!this.heard) { if (this.quiet >= 47) this.long = true; if (n > 32) this.drop(n - 16); return; }
    if (this.quiet >= 47) { await this.cut(n - 23); this.long = true; }
    else if (this.len >= 12 * RATE && this.quiet >= 12) await this.cut(n - 6);
    else if (this.len >= 22 * RATE) {
      let best = n, score = Infinity;
      for (let i = Math.floor(n * 2 / 3); i < n - 1; i++) { const s = this.p[i - 1] + 2 * this.p[i] + this.p[i + 1]; if (s < score) { score = s; best = i; } }
      await this.cut(best);
    }
  }
  async cut(w) {
    const n = w * 512, a = this.buf.slice(0, n), base = this.base, long = this.long;
    this.long = false; this.drop(w); this.heard = this.p.some((v) => v >= 0.3);
    await this.sink(a, base, long);
  }
  drop(w) { const n = w * 512; this.buf.copyWithin(0, n, this.len); this.len -= n; this.base += n; this.p.splice(0, w); this.quiet = Math.min(this.quiet, this.p.length); }
  async finish() { if (this.heard) await this.sink(this.buf.slice(0, this.len), this.base, this.long); this.heard = false; }
}

// ---- Who speaks when ----
const SETS = [[], [0], [1], [2], [0, 1], [0, 2], [1, 2]];
/** Network output for one window to a 10 ms grid per local voice. */
export function voicesOf(y, frames, grid) {
  const g = [0, 1, 2].map(() => new Uint8Array(grid)), edge = (i) => Math.round((i * 270 + 495) / 160);
  for (let i = 0; i < frames; i++) {
    let k = 0;
    for (let c = 1; c < 7; c++) if (y[i * 7 + c] > y[i * 7 + k]) k = c;
    for (const s of SETS[k]) g[s].fill(1, Math.min(grid, i ? edge(i) : 0), Math.min(grid, edge(i + 1)));
  }
  for (const v of g) {   // a gap or a sound shorter than 0.1 s is not a turn
    for (const [val, min] of [[0, 10], [1, 10]]) for (let i = 0; i < grid;) {
      let j = i; while (j < grid && v[j] === v[i]) j++;
      if (v[i] === val && j - i < min && i > 0 && j < grid) v.fill(1 - val, i, j);
      i = j;
    }
  }
  return g;
}
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const unit = (v) => { const n = Math.sqrt(dot(v, v)); return n > 0 && Number.isFinite(n) ? Float32Array.from(v, (x) => x / n) : null; };

export class Speakers {
  /** The words say where sentences end and where the speech pauses: that is where people change. */
  constructor(net, words) {
    this.net = net; this.voices = [];
    this.ends = words.flatMap((w, i) => {
      if (!i) return [];
      const p = words[i - 1], next = w.ms - 40, over = p.ms + Math.min(900, 90 * p.x.replace(/[^\p{L}\p{N}]/gu, '').length + 150);
      return next - over >= 300 ? [over, next] : /[.?!\u2026]["')]*$/.test(p.x) ? [next] : [];
    });
  }
  /** Up to 10 s of audio that starts at baseMs. */
  async window(a, baseMs) {
    if (a.length < RATE / 2) return;
    const grid = Math.floor(a.length / 160), full = a.length === 10 * RATE ? a : (() => { const f = new Float32Array(10 * RATE); f.set(a); return f; })();
    const { y, frames } = await this.net.segments(full), g = voicesOf(y, frames, grid);
    for (let s = 0; s < 3; s++) {
      const me = g[s], spans = [];
      for (let i = 0; i < grid;) { let j = i; while (j < grid && me[j] === me[i]) j++; if (me[i]) spans.push({ from: baseMs + i * 10, to: baseMs + j * 10 }); i = j; }
      if (!spans.length) continue;
      const other = (i) => g[(s + 1) % 3][i] || g[(s + 2) % 3][i];
      const v = { ...await this.print(a, me, other), parts: this.cut(spans) };
      if (v.print && v.parts.length > 1) for (const p of v.parts) {
        if (seconds(p) < 0.6) continue;
        const own = new Uint8Array(grid);
        for (const x of p.spans) own.fill(1, Math.round((x.from - baseMs) / 10), Math.round((x.to - baseMs) / 10));
        Object.assign(p, await this.print(a, own, other));
      }
      this.voices.push(v);
    }
  }
  /** The voice print of the marked places, preferably where nobody else speaks. */
  async print(a, me, other) {
    let alone = 0, all = 0;
    for (let i = 0; i < me.length; i++) if (me[i]) { all++; if (!other(i)) alone++; }
    const clean = alone >= 50, take = clean ? alone : all;
    if (take < 40) return { print: null, weight: 0 };
    const x = new Float32Array(take * 160);
    for (let i = 0, k = 0; i < me.length; i++) if (me[i] && (!clean || !other(i))) { x.set(a.subarray(i * 160, i * 160 + 160), k); k += 160; }
    return { print: unit(await this.net.print(x)), weight: take / 100 * (clean ? 1 : 0.3) };
  }
  /** Cuts a voice at silences and at the ends of sentences. */
  cut(spans) {
    const parts = [];
    let last = 0;
    for (const s of spans) {
      if (!parts.length || s.from - last >= 250 || this.ends.some((e) => e >= last - 80 && e <= s.from + 80)) parts.push({ spans: [], print: null, weight: 0 });
      let x = s.from;
      for (const e of this.ends) if (e > s.from + 80 && e < s.to - 80) {
        const c = Math.round(e / 10) * 10;
        parts[parts.length - 1].spans.push({ from: x, to: c });
        parts.push({ spans: [], print: null, weight: 0 });
        x = c;
      }
      parts[parts.length - 1].spans.push({ from: x, to: s.to });
      last = s.to;
    }
    return parts;
  }
  /** count 0 finds out how many. People are numbered by order of appearance. */
  finish(count) {
    // The network sometimes takes two people for one voice, mostly on the phone. So sentences are grouped, not its voices.
    const all = this.voices.flatMap((v) => (v.parts.length < 2 ? (v.print ? [v] : []) : v.parts.filter((p) => p.print && p.weight >= 0.9)));
    let firm = all.filter((v) => v.weight >= 1.2);
    if (!firm.length) firm = all;
    if (!firm.length) firm = this.voices.filter((v) => v.print);
    const people = group(firm, count), out = [];
    const nearest = (p) => { let who = -1, top = -2; people.forEach((q, i) => { const d = dot(p, q); if (d > top) { top = d; who = i; } }); return who; };
    for (const v of this.voices) {
      const who = v.print ? nearest(v.print) : -1, sure = v.parts.filter((p) => p.print).map((p) => ({ at: middle(p), who: nearest(p.print) }));
      for (const p of v.parts) {
        let me = who;
        if (p.print) me = nearest(p.print);
        else {   // too short to tell: goes with the nearest sentence of the same voice
          let near = Infinity;
          for (const q of sure) { const d = Math.abs(q.at - middle(p)); if (d < near) { near = d; me = q.who; } }
        }
        for (const s of p.spans) out.push({ ...s, who: me });
      }
    }
    out.sort((a, b) => a.from - b.from);
    const order = new Map();
    for (const s of out) if (s.who >= 0) { if (!order.has(s.who)) order.set(s.who, order.size); s.who = order.get(s.who); }
    return out;
  }
}
const middle = (p) => (p.spans[0].from + p.spans[p.spans.length - 1].to) / 2;
const seconds = (p) => p.spans.reduce((n, s) => n + s.to - s.from, 0) / 1000;
function group(v, count) {
  const n = v.length, w = v.map((x) => x.weight), total = w.reduce((a, b) => a + b, 0), gone = new Uint8Array(n);
  const sim = v.map(() => new Float64Array(n)), part = v.map((_, i) => i);
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) sim[i][j] = sim[j][i] = dot(v[i].print, v[j].print);
  // A cough or a door is not a person: with a known count only voices with a real share of the talk are counted.
  const big = Math.max(Math.min(4, total * 0.2), total * 0.03);
  let pick = null, left = n;
  const cut = () => ({ part: part.slice(), w: w.slice(), gone: gone.slice() });
  for (;;) {
    const alive = w.filter((x, i) => !gone[i]), large = alive.filter((x) => x >= big).length;
    let a = -1, b = -1, top = -2;
    for (let i = 0; i < n; i++) if (!gone[i]) for (let j = 0; j < i; j++) if (!gone[j] && sim[i][j] > top) { top = sim[i][j]; a = j; b = i; }
    // The latest moment with that many people, but not one where the same person still counts twice.
    if (count && (large >= count || (!pick && left <= count)) && (left <= count || top < 0.45)) pick = cut();
    if (left < 2 || (!count && top < 0.5)) break;
    for (let k = 0; k < n; k++) if (!gone[k] && k !== a && k !== b) sim[a][k] = sim[k][a] = (sim[a][k] * w[a] + sim[b][k] * w[b]) / (w[a] + w[b]);
    w[a] += w[b]; gone[b] = 1; left--;
    for (let k = 0; k < n; k++) if (part[k] === b) part[k] = a;
  }
  const c = pick || cut();
  let ids = [...c.gone.keys()].filter((i) => !c.gone[i]).sort((x, y) => c.w[y] - c.w[x]);
  if (count) ids = ids.slice(0, count);
  else { const kept = ids.filter((i) => c.w[i] >= Math.max(Math.min(4, total * 0.07), total * 0.02)); if (kept.length) ids = kept; }
  const people = [];
  for (const i of ids) {
    const s = new Float32Array(v[0].print.length);
    v.forEach((x, k) => { if (c.part[k] === i) for (let q = 0; q < s.length; q++) s[q] += x.print[q] * x.weight; });
    const u = unit(s);
    // Largest first: a smaller group that sounds nearly the same is the same person.
    if (u && (count || !people.some((p) => dot(p, u) >= 0.65))) people.push(u);
  }
  return people;
}
/** Gives every word the person who was speaking at that moment. */
export function assign(words, spans) {
  const n = words.length, P = spans.reduce((m, s) => Math.max(m, s.who + 1), 0);
  if (!P) return words.map((x) => ({ ...x, w: -1 }));
  // Text that comes with hardly any punctuation says nothing about where sentences end.
  const mid = words.filter((x) => /[.?!,]$/.test(x.x)).length > n * 0.04 ? 1.3 : 0.4, back = [];
  let lo = 0, best = new Float64Array(P);
  for (let i = 0; i < n; i++) {
    const a = words[i].ms, b = Math.max(a + 120, Math.min(a + 600, i + 1 < n ? words[i + 1].ms : a + 400)), fit = new Float64Array(P);
    while (lo < spans.length && spans[lo].from < a - 14000) lo++;   // a span lies within one 10 s window
    let near = -1, gap = 1500;
    for (let k = lo; k < spans.length && spans[k].from <= b + 1500; k++) {
      const s = spans[k];
      if (s.who < 0) continue;
      const o = Math.min(b, s.to) - Math.max(a, s.from);
      if (o > 0) fit[s.who] = Math.min(1, fit[s.who] + o / (b - a)); else if (-o < gap) { gap = -o; near = s.who; }
    }
    if (near >= 0 && !fit.some((x) => x > 0)) fit[near] = 0.3;
    // People change where a sentence ends, hardly ever in the middle of it.
    const end = i ? words[i - 1].x : '', cost = !i || words[i].b ? 0 : /[.?!\u2026]["')]*$/.test(end) ? 0.15 : /[,:;]$/.test(end) ? 0.6 : mid;
    let from = 0;
    for (let k = 1; k < P; k++) if (best[k] > best[from]) from = k;
    const next = new Float64Array(P), b0 = new Int16Array(P);
    for (let k = 0; k < P; k++) { const go = best[from] - cost > best[k]; b0[k] = go ? from : k; next[k] = (go ? best[from] - cost : best[k]) + fit[k]; }
    back.push(b0); best = next;
  }
  let k = 0;
  for (let q = 1; q < P; q++) if (best[q] > best[k]) k = q;
  const who = new Array(n);
  for (let i = n - 1; i >= 0; i--) { who[i] = k; k = back[i][k]; }
  // One word inside someone's sentence, with no pause around it, is theirs.
  for (let i = 1; i + 1 < n; i++) if (who[i] !== who[i - 1] && who[i - 1] === who[i + 1] && !words[i].b && !words[i + 1].b && words[i + 1].ms - words[i - 1].ms < 900 && !/[.?!]$/.test(words[i - 1].x)) who[i] = who[i - 1];
  return words.map((x, i) => ({ ...x, w: who[i] }));
}
