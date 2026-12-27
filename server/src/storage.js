import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { UPLOAD_DIR } from './config.js';
import { snowflake } from './util.js';
import { httpError } from './util.js';

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const BLOCKED_TYPES = new Set(['text/html', 'application/xhtml+xml', 'image/svg+xml', 'application/javascript', 'text/javascript']);

function makeUpload(maxBytes) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1 },
  });
}

export const uploadAny = makeUpload(25 * 1024 * 1024);
export const uploadImage = makeUpload(8 * 1024 * 1024);

const EXT_BY_MIME = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'audio/mpeg': '.mp3',
  'audio/ogg': '.ogg',
  'audio/wav': '.wav',
  'application/zip': '.zip',
};

const SAFE_EXT_RE = /^\.[a-z0-9]{1,8}$/;

export function saveBuffer(buffer, { originalName = '', contentType = 'application/octet-stream' } = {}) {
  let ext = path.extname(originalName || '').toLowerCase();
  if (!SAFE_EXT_RE.test(ext)) ext = EXT_BY_MIME[contentType] || '';
  const storedName = `${snowflake()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, storedName), buffer);
  return storedName;
}

export function saveUploadedFile(file, { imagesOnly = false } = {}) {
  if (!file || !file.buffer) throw httpError(400, 'file is required');
  const type = String(file.mimetype || 'application/octet-stream');
  if (BLOCKED_TYPES.has(type)) throw httpError(400, 'Unsupported file type');
  if (imagesOnly && !IMAGE_TYPES.has(type)) {
    throw httpError(400, 'File must be a png, jpeg, webp or gif image');
  }
  const storedName = saveBuffer(file.buffer, { originalName: file.originalname, contentType: type });
  const filename = String(file.originalname || 'file').slice(0, 200);
  return {
    storedName,
    filename,
    size: file.size ?? file.buffer.length,
    contentType: type,
  };
}
