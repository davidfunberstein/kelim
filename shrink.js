// Makes a PDF smaller by packing its pictures again. The text stays text.
const LEVEL = { light: [2400, 0.8], mid: [1700, 0.65], strong: [1200, 0.5] };
export async function shrink(bytes, level, say, alive) {
  const { PDFDocument, PDFName, PDFRawStream, PDFNumber, PDFArray, PDFDict, PDFRef, decodePDFRawStream } = PDFLib;
  let d; try { d = await PDFDocument.load(bytes, { updateMetadata: false }); } catch (e) { throw new Error(/encrypt/i.test(e.message) ? 'locked' : 'bad-pdf'); }
  const [max, q] = LEVEL[level] || LEVEL.mid, C = d.context, N = (s) => PDFName.of(s), get = (o, k) => o.lookup(N(k)), num = (o, k) => { const v = get(o, k); return v instanceof PDFNumber ? v.asNumber() : 0; };
  const pics = C.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict.get(N('Subtype')) === N('Image'));
  for (let i = 0; i < pics.length; i++) {
    say(i / pics.length); if (!alive()) return bytes;
    const [ref, s] = pics[i], D = s.dict, W = num(D, 'Width'), H = num(D, 'Height');
    if (W * H < 40000 || get(D, 'ImageMask') || D.has(N('Mask')) || D.has(N('Decode'))) continue;
    let f = get(D, 'Filter'); if (f instanceof PDFArray) f = f.size() === 1 ? f.lookup(0) : null;
    let cs = get(D, 'ColorSpace'), comps = cs === N('DeviceRGB') ? 3 : cs === N('DeviceGray') ? 1 : 0;
    if (cs instanceof PDFArray && cs.lookup(0) === N('ICCBased')) comps = num(cs.lookup(1).dict, 'N');
    if (comps !== 1 && comps !== 3) continue;
    let bmp;
    try {
      if (f === N('DCTDecode')) bmp = await createImageBitmap(new Blob([s.contents], { type: 'image/jpeg' }), { imageOrientation: 'none', colorSpaceConversion: 'none' }).catch(() => createImageBitmap(new Blob([s.contents], { type: 'image/jpeg' })));
      else if (f === N('FlateDecode') && num(D, 'BitsPerComponent') === 8) {
        let raw = decodePDFRawStream(s).decode(); let p = get(D, 'DecodeParms'); if (p instanceof PDFArray) p = p.lookup(0);
        const row = W * comps;
        if (p instanceof PDFDict && num(p, 'Predictor') >= 10) raw = unpredict(raw, row, comps, H); else if (p instanceof PDFDict && num(p, 'Predictor') > 1) continue;
        if (raw.length < row * H) continue;
        const px = new ImageData(W, H), o = px.data; for (let a = 0, b = 0; a < W * H; a++, b += comps) { o[4 * a] = raw[b]; o[4 * a + 1] = raw[comps === 3 ? b + 1 : b]; o[4 * a + 2] = raw[comps === 3 ? b + 2 : b]; o[4 * a + 3] = 255; }
        bmp = await createImageBitmap(px);
      } else continue;
    } catch { continue; }
    if (bmp.width !== W || bmp.height !== H) continue;   // the file says one size and the picture another: leave it
    const k = Math.min(1, max / Math.max(W, H)), c = document.createElement('canvas'); c.width = Math.round(W * k); c.height = Math.round(H * k);
    const x = c.getContext('2d', { alpha: false }); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
    const jpg = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', q))).arrayBuffer());
    if (jpg.length > s.contents.length * 0.9) continue;
    const n = C.stream(jpg, { Type: 'XObject', Subtype: 'Image', Width: c.width, Height: c.height, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' });
    const m = D.get(N('SMask')); if (m) n.dict.set(N('SMask'), m);
    C.assign(ref, n); await new Promise((r) => setTimeout(r));
  }
  say(1); return d.save({ useObjectStreams: true });
}
function unpredict(d, row, bpp, H) {
  const o = new Uint8Array(row * H);
  for (let y = 0, i = 0; y < H; y++) { const t = d[i++], a = y * row; for (let x = 0; x < row; x++, i++) { const l = x >= bpp ? o[a + x - bpp] : 0, u = y ? o[a + x - row] : 0, ul = y && x >= bpp ? o[a + x - row - bpp] : 0; let p = 0; if (t === 1) p = l; else if (t === 2) p = u; else if (t === 3) p = (l + u) >> 1; else if (t === 4) { const e = l + u - ul, A = Math.abs(e - l), B = Math.abs(e - u), Cc = Math.abs(e - ul); p = A <= B && A <= Cc ? l : B <= Cc ? u : ul; } o[a + x] = d[i] + p; } }
  return o;
}
