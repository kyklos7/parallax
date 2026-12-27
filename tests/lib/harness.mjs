/**
 * Tiny dependency-free test harness.
 * Every check is recorded, printed, and summarized. Errors are captured as
 * failures instead of aborting the run.
 */
export class Harness {
  constructor() {
    this.results = [];
    this.currentSuite = 'run';
  }

  setSuite(name) {
    this.currentSuite = name;
    console.log(`\n── ${name} ──────────────────────────────────────────────`);
  }

  record(name, status, detail = '') {
    const entry = {
      suite: this.currentSuite,
      name,
      status,
      detail: detail == null ? '' : String(detail),
    };
    this.results.push(entry);
    const tag = status === 'pass' ? 'PASS' : status === 'skip' ? 'SKIP' : 'FAIL';
    console.log(`${tag}  ${name}${entry.detail ? ` — ${entry.detail}` : ''}`);
    return entry;
  }

  pass(name, detail = '') {
    return this.record(name, 'pass', detail);
  }

  fail(name, detail = '') {
    return this.record(name, 'fail', detail);
  }

  skip(name, detail = '') {
    return this.record(name, 'skip', detail);
  }

  /** Async check: callback returns a detail string, or throws on failure. */
  async check(name, fn) {
    try {
      const out = await fn();
      if (out === false) throw new Error('check returned false');
      if (out && out.skip) {
        const detail = typeof out.detail === 'string' ? out.detail : '';
        return this.skip(name, detail);
      }
      const detail =
        typeof out === 'string' ? out : out && typeof out.detail === 'string' ? out.detail : '';
      return this.pass(name, detail);
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      return this.fail(name, message.replace(/\s+/g, ' ').slice(0, 500));
    }
  }

  summary() {
    const counts = { pass: 0, fail: 0, skip: 0 };
    const suites = new Map();
    for (const r of this.results) {
      counts[r.status] = (counts[r.status] || 0) + 1;
      const s = suites.get(r.suite) || { pass: 0, fail: 0, skip: 0 };
      s[r.status] += 1;
      suites.set(r.suite, s);
    }
    return {
      total: this.results.length,
      counts,
      suites: Object.fromEntries(suites),
      failed: this.results.filter((r) => r.status === 'fail'),
    };
  }
}

export function assert(condition, message) {
  if (!condition) throw new Error(message);
}

export function eq(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

export function includes(haystack, needle, label) {
  const text = String(haystack == null ? '' : haystack);
  if (!text.includes(needle)) {
    throw new Error(`${label}: expected to include ${JSON.stringify(needle)}, got ${JSON.stringify(text.slice(0, 200))}`);
  }
}
