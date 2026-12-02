/**
 * Prepares a product photo in the browser: decode, scale the longest side to 1200 px, re-encode as WebP
 * (JPEG where WebP encoding is unavailable) and keep it under the server's 1 MB limit.
 * Returns a data URL ready for PUT /api/equipment/:id/image.
 */
const MAX_SIDE = 1200;
const LIMIT = 950_000;
const bytesOf = (dataUrl) => Math.floor(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4);

export async function prepareImage(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Choose a JPEG, PNG or WebP photo.');
  if (file.size > 20_000_000) throw new Error('That file is over 20 MB. Choose a smaller photo.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; // transparent PNGs get a clean white backdrop
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  for (const q of [0.85, 0.72, 0.6, 0.45]) {
    let url = canvas.toDataURL('image/webp', q);
    if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', q);
    if (bytesOf(url) <= LIMIT) return url;
  }
  throw new Error('This photo is too detailed to fit in 1 MB. Try a smaller image.');
}
