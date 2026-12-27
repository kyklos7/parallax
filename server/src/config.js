import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_DIR = path.resolve(__dirname, '..');
export const ROOT_DIR = process.env.PARALLAX_ROOT || path.resolve(SERVER_DIR, '..');

export const DATA_DIR = process.env.PARALLAX_DATA_DIR || path.join(ROOT_DIR, 'data');
export const UPLOAD_DIR = process.env.PARALLAX_UPLOAD_DIR || path.join(ROOT_DIR, 'uploads');
export const CERT_DIR = process.env.PARALLAX_CERT_DIR || path.join(ROOT_DIR, 'certs');
export const DB_PATH = process.env.PARALLAX_DB || path.join(DATA_DIR, 'parallax.db');

export const PORT = Number(process.env.PORT || 2053);
export const HOST = process.env.HOST || '0.0.0.0';
export const JWT_TTL = process.env.JWT_TTL || '30d';

// Discord snowflake epoch (2015-01-01)
export const EPOCH = 1420070400000n;

for (const dir of [DATA_DIR, UPLOAD_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

function loadJwtSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const file = path.join(DATA_DIR, 'jwt_secret');
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing.length >= 32) return existing;
  } catch {
    /* create below */
  }
  const secret = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(file, secret + '\n', { mode: 0o600 });
  return secret;
}

export const JWT_SECRET = loadJwtSecret();

export function loadTls() {
  const keyPath = process.env.TLS_KEY || path.join(CERT_DIR, 'origin.key');
  const certPath = process.env.TLS_CERT || path.join(CERT_DIR, 'origin.pem');
  if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    return { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
  }
  return null;
}
