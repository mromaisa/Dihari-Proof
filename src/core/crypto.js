// Thin, auditable wrapper over WebCrypto. No crypto is implemented here, only used.
import { BYTES } from './constants.js';
import { encodeUtf8, fromB64u, toB64u } from './encoding.js';
import { DihariError, ErrorCode } from './errors.js';

const KEY_ALGO = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGN_ALGO = { name: 'ECDSA', hash: 'SHA-256' };

// ECDSA signatures come in pairs: (r, s) and (r, n - s) both verify. Left alone, anyone who photographed a code could
// re-issue it with the twin signature, which changes the entry's hash and breaks the chain for the next entry.
// So we always sign with the low s and refuse any signature that has the high s.
const P256_ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const HALF_ORDER = P256_ORDER >> 1n;
const bytesToBig = (b) => b.reduce((n, x) => (n << 8n) | BigInt(x), 0n);
function bigToBytes(n, length) {
  const out = new Uint8Array(length);
  for (let i = length - 1; i >= 0; i--, n >>= 8n) out[i] = Number(n & 0xffn);
  return out;
}
const hasLowS = (sig) => bytesToBig(sig.slice(32)) <= HALF_ORDER;

function subtle() {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new DihariError(ErrorCode.UNSUPPORTED, 'WebCrypto needs HTTPS');
  return s;
}

/** Private key is non-extractable: JavaScript can use it but never read it, even after XSS. */
export async function generateIdentity() {
  const { privateKey, publicKey } = await subtle().generateKey(KEY_ALGO, false, ['sign', 'verify']);
  const raw = new Uint8Array(await subtle().exportKey('raw', publicKey));
  return { privateKey, publicKey, publicKeyB64: toB64u(raw) };
}

export async function importPublicKey(b64) {
  const raw = fromB64u(b64);
  if (raw.length !== BYTES.PUBKEY || raw[0] !== 0x04) throw new DihariError(ErrorCode.MALFORMED, 'publicKey');
  try {
    return await subtle().importKey('raw', raw, KEY_ALGO, false, ['verify']);
  } catch {
    throw new DihariError(ErrorCode.MALFORMED, 'publicKey point'); // not on the curve
  }
}

/** Bytes that get signed: domain tag + canonical JSON of the field array. */
export const signedBytes = (domain, fields) => encodeUtf8(`${domain}\n${JSON.stringify(fields)}`);

export async function sign(privateKey, bytes) {
  const sig = new Uint8Array(await subtle().sign(SIGN_ALGO, privateKey, bytes));
  if (!hasLowS(sig)) sig.set(bigToBytes(P256_ORDER - bytesToBig(sig.slice(32)), 32), 32);
  return toB64u(sig);
}

export async function verifySignature(publicKey, sigB64, bytes) {
  try {
    const sig = fromB64u(sigB64);
    if (sig.length !== BYTES.SIG || !hasLowS(sig)) return false;
    return await subtle().verify(SIGN_ALGO, publicKey, sig, bytes);
  } catch {
    return false;
  }
}

/** First 16 bytes of SHA-256 over the canonical JSON of a full signed array. */
export async function hash16(array) {
  const digest = new Uint8Array(await subtle().digest('SHA-256', encodeUtf8(JSON.stringify(array))));
  return toB64u(digest.slice(0, BYTES.HASH));
}

export function randomId() {
  return toB64u(globalThis.crypto.getRandomValues(new Uint8Array(BYTES.ID)));
}
