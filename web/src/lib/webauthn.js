import { passkeyLogin, passkeyLoginOptions } from '../api.js';

export function b64urlToBuf(str) {
  // JSON turns the registration user id (a Uint8Array) into {0:..,1:..}; accept that too.
  if (str && typeof str === 'object') {
    const bytes = str instanceof Uint8Array ? str : new Uint8Array(Object.values(str).map(Number));
    return bytes.buffer;
  }
  const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = s + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(pad);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

export function bufToB64url(buf) {
  const bytes = new Uint8Array(buf || new ArrayBuffer(0));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function passkeyCredentialToJson(cred) {
  const r = cred.response;
  return {
    id: cred.id,
    rawId: bufToB64url(cred.rawId),
    type: cred.type,
    response: {
      clientDataJSON: bufToB64url(r.clientDataJSON),
      attestationObject: bufToB64url(r.attestationObject),
      transports: typeof r.getTransports === 'function' ? r.getTransports() : undefined,
    },
    clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
  };
}

export function passkeyAssertionToJson(cred) {
  const r = cred.response;
  return {
    id: cred.id,
    rawId: bufToB64url(cred.rawId),
    type: cred.type,
    response: {
      clientDataJSON: bufToB64url(r.clientDataJSON),
      authenticatorData: bufToB64url(r.authenticatorData),
      signature: bufToB64url(r.signature),
      userHandle: r.userHandle ? bufToB64url(r.userHandle) : null,
    },
    clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
  };
}

// Full passkey sign-in: options -> navigator.credentials.get -> verify.
export async function signInWithPasskey(username) {
  if (typeof window === 'undefined' || !window.PublicKeyCredential) {
    throw new Error('This browser does not support passkeys.');
  }
  const options = await passkeyLoginOptions(username || undefined);
  const publicKey = {
    ...options,
    challenge: b64urlToBuf(options.challenge),
    allowCredentials: (options.allowCredentials || []).map((c) => ({ ...c, id: b64urlToBuf(c.id) })),
  };
  delete publicKey.origin;
  delete publicKey.rpID;
  const cred = await navigator.credentials.get({ publicKey });
  if (!cred) throw new Error('Passkey sign-in was cancelled.');
  return passkeyLogin(options.challenge, passkeyAssertionToJson(cred));
}
