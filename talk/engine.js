// Runs in the background, so that the screen stays smooth. Audio never leaves this file.
import * as ort from './lib/ort.wasm.bundle.min.mjs';
import { RATE, features, search, toWords, Segmenter, Speakers, assign, agree } from './dsp.js';

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm: new URL('./lib/ort-wasm-simd-threaded.wasm', import.meta.url).href };
ort.env.logLevel = 'error';

const HF = 'https://huggingface.co/', ASR = HF + 'ttv20/zipformer2-he-personal-v4/resolve/fc1af70a39ae8f938d73a8b02816ecdac2528c81/wise85-offline/';
let MODELS = {
  enc: [ASR + 'encoder-epoch-1-avg-1.int8.onnx', 75900000, '0c2affcc0a1713ce9b14d7dc51b07bdfd8b26033f5ba51a0f1eef55952b9d0fd'],
  dec: [ASR + 'decoder-epoch-1-avg-1.int8.onnx', 1050000, '6e544688ed7532b48635d4173008edf0e7c0192870a8b40782f860ff1614e69d'],
  joi: [ASR + 'joiner-epoch-1-avg-1.int8.onnx', 772000, '8d47fe232cb3c225887060db523adff824c7baa396dfd70919c8edbf1cc1716f'],
  tok: [ASR + 'tokens.txt', 17100, 'e4ebb5e72a6aeef47437a55fa2308ebbedb7c51c557de7a89bf965c23ea9af4a'],
  seg: [HF + 'csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/9403a6902bb58e3d5ae8c7e77c3422de279db2e0/model.onnx', 5992913, '220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079'],
  emb: [HF + 'csukuangfj/speaker-embedding-models/resolve/a8055d6daef723a6a4ecf4de233708575bf4994f/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx', 28281165, '53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b'],
};
const STORE = 'models-1';
const say = (m, move) => postMessage(m, move || []);
const breathe = () => new Promise((r) => setTimeout(r));

async function missing() {
  const c = await caches.open(STORE), out = [];
  for (const k in MODELS) if (!(await c.match(MODELS[k][0]))) out.push(k);
  return out;
}
async function download() {
  const c = await caches.open(STORE), need = await missing(), total = need.reduce((s, k) => s + MODELS[k][1], 0);
  let done = 0, last = -1;
  for (const k of need) {
    const [url, , sha] = MODELS[k], before = done;
    // Our own copy first. The place it came from is only a backup.
    const from = ['https://davidfunberstein.github.io/tamlil/model/' + url.split('/').pop(), url];
    let all;
    for (const u of from) {
      try {
        done = before;
        const r = await fetch(u);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const parts = [], reader = r.body.getReader();
        for (;;) {
          const { done: end, value } = await reader.read();
          if (end) break;
          parts.push(value); done += value.length;
          const p = Math.min(99, Math.floor(100 * done / total));
          if (p > last) say({ type: 'download', percent: last = p });
        }
        all = await new Blob(parts).arrayBuffer();
        const h = new Uint8Array(await crypto.subtle.digest('SHA-256', all));
        if (sha && [...h].map((x) => x.toString(16).padStart(2, '0')).join('') !== sha) throw new Error('bad file: ' + k);
        break;
      } catch (e) { all = null; if (u === url) throw e; }
    }
    await c.put(url, new Response(all));
  }
}
const bytes = async (k) => new Uint8Array(await (await (await caches.open(STORE)).match(MODELS[k][0])).arrayBuffer());
const session = (b) => ort.InferenceSession.create(b, { executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 });
const F = (d, s) => new ort.Tensor('float32', d, s), I = (d, s) => new ort.Tensor('int64', BigInt64Array.from(d, BigInt), s);

let asr, vad, people;
async function loadAsr() {
  if (asr) return asr;
  const enc = await session(await bytes('enc')), dec = await session(await bytes('dec')), joi = await session(await bytes('joi')), table = [];
  for (const l of new TextDecoder().decode(await bytes('tok')).split('\n')) { const i = l.lastIndexOf(' '); if (i > 0) table[+l.slice(i + 1)] = l.slice(0, i); }
  const unk = table.indexOf('<unk>');
  const net = {
    decode: async (c) => (await dec.run({ y: I(c.flat(), [c.length, 2]) })).decoder_out.data,
    join: async (e, d, n) => (await joi.run({ encoder_out: F(e, [n, d.length / n]), decoder_out: F(d, [n, d.length / n]) })).logit.data,
  };
  // The token list can hold more lines than the network has outputs, so the network decides.
  const d0 = await net.decode([[0, 0]]), vocab = (await net.join(new Float32Array(d0.length), d0, 1)).length;
  return asr = async (audio, offset, brk) => {
    const x = new Float32Array(audio.length + 8000);   // half a second of silence, so that the last word is not cut
    x.set(audio);
    const f = features(x), r = await enc.run({ x: F(f.data, [1, f.frames, 80]), x_lens: I([f.frames], [1]) });
    const o = r.encoder_out, h = await search(o.data, Number(r.encoder_out_lens.data[0]), o.dims[2], vocab, net, unk);
    return toWords(h.ids.map((i) => table[i] ?? ''), h.at.map((t) => t * 0.04), h.logp, offset, brk);
  };
}
async function loadVad() {
  if (!vad) vad = await session(new Uint8Array(await (await fetch(new URL('./lib/silero_vad.onnx', import.meta.url))).arrayBuffer()));
  let state = new Float32Array(256);
  const sr = new ort.Tensor('int64', BigInt64Array.of(16000n), []);
  return async (x) => { const r = await vad.run({ input: F(x, [1, 576]), state: F(state, [2, 1, 128]), sr }); state = r.stateN.data; return r.output.data[0]; };
}
async function loadPeople() {
  if (people) return people;
  const seg = await session(await bytes('seg')), emb = await session(await bytes('emb'));
  return people = {
    segments: async (x) => { const y = (await seg.run({ x: F(x, [1, 1, x.length]) })).y; return { y: y.data, frames: y.dims[1] }; },
    print: async (x) => {
      const { data, frames } = features(x), m = new Float64Array(80);
      for (let i = 0; i < data.length; i++) m[i % 80] += data[i] / frames;
      for (let i = 0; i < data.length; i++) data[i] -= m[i % 80];
      return (await emb.run({ x: F(data, [1, frames, 80]) })).embedding.data;
    },
  };
}
const float = (pcm, a, b) => { const o = new Float32Array(b - a); for (let i = a; i < b; i++) o[i - a] = pcm[i] / 32768; return o; };

let stop = false, busy = false;
/** pcm: 16-bit, 16 kHz. from: ms already done. words: what was done. */
async function run({ id, pcm, from, words, count, onlyPeople, twice }) {
  busy = true; stop = false;
  const ms = Math.round(pcm.length / 16);
  try {
    if (!onlyPeople) {
      const read = await loadAsr(), at0 = Math.floor(from * 16 / 512) * 512;
      const seg = new Segmenter(await loadVad(), async (a, base, long) => {
        const off = Math.round((at0 + base) / 16);
        let w = await read(a, off, long || !words.length);
        if (twice && w.length) {   // the same audio once more, 5% faster: where the two disagree, the word is in doubt
          const y = new Float32Array(Math.floor(a.length * 20 / 21));
          for (let i = 0; i < y.length; i++) { const j = Math.floor(i * 21 / 20), f = i * 21 % 20 / 20; y[i] = a[j] * (1 - f) + a[Math.min(j + 1, a.length - 1)] * f; }
          await breathe();
          w = agree(w, await read(y, 0, false));
        }
        words = words.concat(w);
        say({ type: 'part', id, words: w, done: Math.min(ms, off + Math.round(a.length / 16)) });
        await breathe();
      });
      for (let p = at0, k = 0; p < pcm.length && !stop; p += 512, k++) {
        const x = float(pcm, p, Math.min(pcm.length, p + 512));
        let w = x; if (x.length < 512) { w = new Float32Array(512); w.set(x); }
        await seg.window(w);
        if (k % 150 === 149) await breathe();
      }
      if (stop) return say({ type: 'stopped', id });
      await seg.finish();
    }
    if (count !== 1 && words.length) {
      say({ type: 'people', id, percent: 0 });
      const s = new Speakers(await loadPeople(), words), step = 10 * RATE;
      for (let p = 0; p < pcm.length; p += step) {
        await s.window(float(pcm, p, Math.min(pcm.length, p + step)), p / 16);
        say({ type: 'people', id, percent: Math.min(99, Math.round(100 * p / pcm.length)) });
        await breathe();
        if (stop) return say({ type: 'done', id });   // the text is complete, only without speakers
      }
      words = assign(words, s.finish(count));
      say({ type: 'who', id, who: words.map((w) => w.w) });
    }
    say({ type: 'done', id });
  } finally { busy = false; }
}
onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'models') MODELS = m.models;   // the tests bring their own
    else if (m.type === 'check') say({ type: 'ready', missing: await missing() });
    else if (m.type === 'download') { await download(); say({ type: 'ready', missing: [] }); }
    else if (m.type === 'run') await run(m);
    else if (m.type === 'stop') stop = true;
  } catch (e) { say({ type: 'error', id: m.id, during: m.type, text: String(e && e.message || e) }); }
};
