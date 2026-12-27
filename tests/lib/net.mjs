import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';

/**
 * Hosts whose system DNS may be negative-cached on this VM while the Parallax
 * cut-over lands. Used only when normal lookup fails — never as a fallback to
 * the retired legacy hosts.
 */
export const HOST_MAP = {
  'parallax.kyklos.dev': '185.199.108.153',
  'parallax-api.kyklos.dev': '104.21.37.13',
};

export async function hostResolves(host) {
  try {
    await dns.promises.lookup(host);
    return true;
  } catch {
    return false;
  }
}

export async function detectDns(web, api) {
  const webHost = new URL(web).hostname;
  const apiHost = new URL(api).hostname;
  const [webOk, apiOk] = await Promise.all([hostResolves(webHost), hostResolves(apiHost)]);
  return { dnsOk: webOk && apiOk, webOk, apiOk };
}

export function hostResolverArgs(dnsInfo) {
  if (dnsInfo.dnsOk) return [];
  const rules = Object.entries(HOST_MAP)
    .filter(([host]) => {
      const { hostname } = { hostname: host };
      if (hostname === 'parallax.kyklos.dev') return !dnsInfo.webOk;
      if (hostname === 'parallax-api.kyklos.dev') return !dnsInfo.apiOk;
      return true;
    })
    .map(([host, ip]) => `MAP ${host} ${ip}`)
    .join(', ');
  return rules ? [`--host-resolver-rules=${rules}`] : [];
}

export function makeLookup(useMap) {
  return (hostname, options, callback) => {
    if (typeof options === 'function') {
      callback = options;
      options = {};
    }
    if (useMap && HOST_MAP[hostname]) {
      const ip = HOST_MAP[hostname];
      if (options && options.all) callback(null, [{ address: ip, family: 4 }]);
      else callback(null, ip, 4);
      return;
    }
    dns.lookup(hostname, options, callback);
  };
}

/** Minimal https request helper with optional host mapping (Node fetch has no lookup hook). */
export function httpsText(urlString, { method = 'GET', headers = {}, body, useMap = false, timeoutMs = 25000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlString);
    const mod = u.protocol === 'https:' ? https : http;
    const reqHeaders = { ...headers };
    if (body !== undefined) reqHeaders['Content-Length'] = Buffer.byteLength(body);
    const req = mod.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || (u.protocol === 'https:' ? 443 : 80),
        path: `${u.pathname}${u.search}`,
        method,
        headers: reqHeaders,
        lookup: makeLookup(useMap),
        timeout: timeoutMs,
        autoSelectFamily: false,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error(`${method} ${u.hostname}${u.pathname} timed out after ${timeoutMs}ms`)));
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}
