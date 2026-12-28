import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { UPLOAD_DIR } from './config.js';
import { snowflake } from './util.js';
import { httpError } from './util.js';

function makeUpload(maxBytes) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1 },
  });
}

export const uploadAny = makeUpload(100 * 1024 * 1024);
export const uploadImage = makeUpload(8 * 1024 * 1024);

// Only these types are ever stored, and the stored extension is derived server-side.
const TYPE_BY_MIME = {
  'image/png': { ext: '.png', media: 'image' },
  'image/jpeg': { ext: '.jpg', media: 'image' },
  'image/gif': { ext: '.gif', media: 'image' },
  'image/webp': { ext: '.webp', media: 'image' },
  'video/mp4': { ext: '.mp4', media: 'video' },
  'video/webm': { ext: '.webm', media: 'video' },
  'audio/mpeg': { ext: '.mp3', media: 'audio' },
  'audio/ogg': { ext: '.ogg', media: 'audio' },
  'audio/wav': { ext: '.wav', media: 'audio' },
  'application/pdf': { ext: '.pdf', media: null },
  'application/zip': { ext: '.zip', media: null },
  'text/plain': { ext: '.txt', media: null },
};

/** Content-type allowlist by stored extension (used by /uploads serving). */
export const STATIC_TYPES = Object.fromEntries(
  Object.values(TYPE_BY_MIME).map((v) => [v.ext, v.media ? mimeForExt(v.ext) : mimeForExt(v.ext)])
);

function mimeForExt(ext) {
  for (const [mime, info] of Object.entries(TYPE_BY_MIME)) if (info.ext === ext) return mime;
  return null;
}

/** Sniff binary signatures; returns a MIME string from the allowlist or null. */
export function sniffMime(buf) {
  if (!buf || buf.length < 4) return null;
  const b = buf;
  const s = (start, end) => b.slice(start, end).toString('latin1');
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (s(0, 4) === 'GIF8') return 'image/gif';
  if (s(0, 4) === 'RIFF' && b.length >= 12 && s(8, 12) === 'WEBP') return 'image/webp';
  if (s(0, 4) === 'RIFF' && b.length >= 12 && s(8, 12) === 'WAVE') return 'audio/wav';
  if (s(0, 4) === 'OggS') return 'audio/ogg';
  if (s(0, 4) === '%PDF') return 'application/pdf';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
  if (b.length >= 8 && s(4, 8) === 'ftyp') return 'video/mp4';
  if (s(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && b.length > 2)) return 'audio/mpeg';
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return 'application/zip';
  return null;
}

function looksLikeActiveText(buf) {
  const text = buf.slice(0, 8192).toString('utf8').toLowerCase();
  if (buf.includes(0)) return true;
  return /<\s*(html|script|svg|iframe|object|embed|body|head|style|link|meta)\b|<!doctype|<%|\?php|javascript:/.test(text);
}

export function saveBuffer(buffer, { ext, contentType } = {}) {
  const storedName = `${snowflake()}-${crypto.randomBytes(6).toString('hex')}${ext || '.bin'}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, storedName), buffer);
  return storedName;
}

/**
 * Validate + store an uploaded file.
 * Never trusts the client filename or declared MIME for the stored extension:
 * binary types come from content sniffing; plain text is accepted only when
 * declared text/plain and does not look like HTML/SVG/JS.
 */
export function saveUploadedFile(file, { imagesOnly = false, audioOnly = false } = {}) {
  if (!file || !file.buffer) throw httpError(400, 'file is required');
  const buf = file.buffer;
  const declared = String(file.mimetype || '').split(';')[0].trim().toLowerCase();
  let mime = sniffMime(buf);
  if (!mime) {
    if (declared === 'text/plain' && !looksLikeActiveText(buf)) mime = 'text/plain';
  }
  if (!mime || !TYPE_BY_MIME[mime]) throw httpError(400, 'Unsupported file type');
  const info = TYPE_BY_MIME[mime];
  if (imagesOnly && info.media !== 'image') throw httpError(400, 'File must be a png, jpeg, webp or gif image');
  if (audioOnly && info.media !== 'audio') throw httpError(400, 'Sound must be an audio file');
  const storedName = saveBuffer(buf, { ext: info.ext, contentType: mime });
  const filename = path.basename(String(file.originalname || 'file')).replace(/[\r\n"\\]/g, '_').slice(0, 200) || 'file';
  return {
    storedName,
    filename,
    size: file.size ?? buf.length,
    contentType: mime,
    media: info.media,
  };
}
