// Regenerates src/lib/emojiData.js from emoji-datasource with Discord's picker
// tab order: Smileys & Emotion + People & Body are merged into one bucket and
// every bucket is ordered by the dataset's sort_order (faces first).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dataFile = path.join(root, 'src', 'lib', 'emojiData.js');
const ds = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'emoji-datasource', 'emoji.json'), 'utf8'));
const src = fs.readFileSync(dataFile, 'utf8');
const m = /export const EMOJIS = (\[[\s\S]*\]);\s*$/.exec(src);
if (!m) throw new Error('EMOJIS array not found in emojiData.js');
const items = JSON.parse(m[1]);

const charOf = (e) => String.fromCodePoint(...e.unified.split('-').map((x) => parseInt(x, 16)));
const dsByChar = new Map();
for (const e of ds) {
  if (e.category === 'Component') continue;
  const ch = charOf(e);
  if (!dsByChar.has(ch)) dsByChar.set(ch, e);
}

// Discord's non-Nitro tabs, in order.
export const CATEGORIES = [
  'Smileys & People',
  'Animals & Nature',
  'Food & Drink',
  'Activities',
  'Travel & Places',
  'Objects',
  'Symbols',
  'Flags',
];
const DS_CATEGORY_TO_BUCKET = {
  'Smileys & Emotion': 0,
  'People & Body': 0,
  'Animals & Nature': 1,
  'Food & Drink': 2,
  Activities: 3,
  'Travel & Places': 4,
  Objects: 5,
  Symbols: 6,
  Flags: 7,
};

const out = items.map((item) => {
  const e = dsByChar.get(item.e);
  if (!e) throw new Error(`emoji not in dataset: ${item.e} ${item.n}`);
  return { item, order: e.sort_order, bucket: DS_CATEGORY_TO_BUCKET[e.category] };
});
if (out.some((x) => x.bucket == null)) throw new Error('unmapped category');
out.sort((a, b) => a.order - b.order);
const ordered = out.map((x) => ({ ...x.item, c: x.bucket }));

const header = `// Generated from emoji-datasource (MIT) by scripts/build-emoji.mjs. Do not edit by hand.\n`;
fs.writeFileSync(
  dataFile,
  header +
    `export const EMOJI_CATEGORIES = ${JSON.stringify(CATEGORIES)};\n` +
    `export const EMOJIS = ${JSON.stringify(ordered)};\n`
);
console.log('wrote', ordered.length, 'emoji;', CATEGORIES.map((c, i) => `${c}:${ordered.filter((e) => e.c === i).length}`).join(', '));
