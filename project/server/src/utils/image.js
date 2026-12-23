/**
 * Equipment photos arrive as base64 data URLs (the client resizes them to WebP/JPEG first).
 * We accept only raster formats, check the declared type against the file's magic bytes,
 * and cap the decoded size. SVG is refused on purpose: it can carry script.
 */
import { ApiError } from './ApiError.js';

export const MAX_IMAGE_BYTES = 1_000_000; // 1 MB after decoding
const DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

const SIGNATURES = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};

export function decodeImage(value) {
  if (typeof value !== 'string' || !value) throw ApiError.validation({ image: 'Choose a JPEG, PNG or WebP photo.' });
  const m = DATA_URL.exec(value);
  if (!m) throw ApiError.validation({ image: 'Only JPEG, PNG or WebP photos are accepted.' });
  const [, contentType, b64] = m;
  const data = Buffer.from(b64, 'base64');
  if (data.length > MAX_IMAGE_BYTES) {
    throw ApiError.validation({ image: `Photo is ${(data.length / 1e6).toFixed(1)} MB; the limit is 1 MB.` });
  }
  if (data.length < 12 || !SIGNATURES[contentType](data)) {
    throw ApiError.validation({ image: 'The file content does not match its image type.' });
  }
  return { data, contentType };
}

/** Public URL for an item's photo; the version makes it safe to cache forever. */
export const imageUrlFor = (item) => (item?.imageVersion ? `/api/equipment/${item._id}/image?v=${item.imageVersion}` : null);
