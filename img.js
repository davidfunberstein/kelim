// Opening pictures, also those that the browser alone cannot (HEIC on Android).
export async function bitmap(f) {
  try { return await createImageBitmap(f, { imageOrientation: 'from-image' }); } catch { /* another way below */ }
  if (window.Phone && Phone.decode) { const s = Phone.decode(await b64(f)); if (s) return createImageBitmap(await (await fetch('data:image/jpeg;base64,' + s)).blob()); }
  if (/\.tiff?$/i.test(f.name || '')) try { return await createImageBitmap(await (await import('./media.js')).picture({ stops: new Set() }, f, 'png')); } catch (e) { console.error(e); }
  const u = URL.createObjectURL(f);
  try { const i = new Image(); i.src = u; await i.decode(); return await createImageBitmap(i); } catch { throw new Error('bad-image'); } finally { URL.revokeObjectURL(u); }
}
export const b64 = (blob) => new Promise((r, j) => { const x = new FileReader(); x.onload = () => r(x.result.slice(x.result.indexOf(',') + 1)); x.onerror = j; x.readAsDataURL(blob); });
