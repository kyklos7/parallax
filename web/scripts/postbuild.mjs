import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const docsDir = path.resolve(__dirname, '..', '..', 'docs');

const indexFile = path.join(docsDir, 'index.html');
const fallbackFile = path.join(docsDir, '404.html');

if (!fs.existsSync(indexFile)) {
  console.error('[postbuild] docs/index.html missing — did vite build run?');
  process.exit(1);
}

fs.copyFileSync(indexFile, fallbackFile);
fs.writeFileSync(path.join(docsDir, '.nojekyll'), '');
fs.writeFileSync(path.join(docsDir, 'CNAME'), 'parallax.kyklos.dev\n');

console.log('[postbuild] wrote 404.html, .nojekyll, CNAME in', docsDir);
