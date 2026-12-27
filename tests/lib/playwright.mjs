import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);

function npxCandidates() {
  const out = [];
  const root = '/home/ubuntu/.npm/_npx';
  try {
    for (const dir of fs.readdirSync(root)) {
      const p = path.join(root, dir, 'node_modules', 'playwright');
      if (fs.existsSync(p)) out.push(p);
    }
  } catch {
    /* not on this host */
  }
  return out;
}

/**
 * Resolve the already-installed Playwright without adding dependencies.
 * Order: PLAYWRIGHT_PATH -> known npx cache -> any npx cache -> bare `playwright`.
 */
export function resolvePlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_PATH,
    '/home/ubuntu/.npm/_npx/e41f203b7505f1fb/node_modules/playwright',
    ...npxCandidates(),
    'playwright',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (candidate === 'playwright' || fs.existsSync(candidate)) {
      try {
        return { module: require(candidate), resolvedFrom: candidate };
      } catch {
        /* try the next candidate */
      }
    }
  }
  throw new Error(
    'Playwright is not installed on this host. Set PLAYWRIGHT_PATH to a playwright package directory.'
  );
}

export function loadChromium() {
  const { module, resolvedFrom } = resolvePlaywright();
  if (!module.chromium) throw new Error(`Playwright at ${resolvedFrom} has no chromium export`);
  return module.chromium;
}
