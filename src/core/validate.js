// Every byte from a QR code is hostile until it passes through here.
import { BYTES, LIMITS, VERSION } from './constants.js';
import { DihariError, ErrorCode } from './errors.js';
import { fromB64u, toB64u } from './encoding.js';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
// Urdu keyboards put a zero-width non-joiner (U+200C) inside some names; it is allowed between two letters only.
const WORD = '[\\p{L}\\p{M}\\p{N}](?:[\\p{L}\\p{M}\\p{N}]|\\u200C(?=[\\p{L}\\p{M}\\p{N}]))*';
const NICK_RE = new RegExp(`^${WORD}(?: ${WORD})*$`, 'u');

const bad = (what) => new DihariError(ErrorCode.MALFORMED, what);

export function parseJsonArray(text, length) {
  if (typeof text !== 'string') throw bad('payload type');
  if (text.length > LIMITS.MAX_PAYLOAD_CHARS) throw new DihariError(ErrorCode.TOO_LARGE);
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw bad('json');
  }
  if (!Array.isArray(value) || value.length !== length) throw bad('shape');
  return value;
}

export function requireVersion(v) {
  if (v !== VERSION) throw new DihariError(ErrorCode.BAD_VERSION);
}

export function asInt(v, min, max, name) {
  if (!Number.isSafeInteger(v) || v < min || v > max) throw bad(name);
  return v;
}

/** Strict, canonical base64url of exactly `bytes` bytes (rejects padding, odd alphabets, spare bits). */
export function asB64(v, bytes, name) {
  const expectedChars = Math.ceil((bytes * 8) / 6);
  if (typeof v !== 'string' || v.length !== expectedChars) throw bad(name);
  let raw;
  try {
    raw = fromB64u(v);
  } catch {
    throw bad(name);
  }
  if (raw.length !== bytes || toB64u(raw) !== v) throw bad(name);
  return v;
}

export function asDate(v, name = 'date') {
  if (typeof v !== 'string') throw bad(name);
  const m = DATE_RE.exec(v);
  if (!m) throw bad(name);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  const roundTrips = t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
  if (!roundTrips || y < 2020 || y > 2100) throw bad(name);
  return v;
}

export function asNickname(v) {
  if (typeof v !== 'string' || v.length > LIMITS.NICKNAME_MAX || !NICK_RE.test(v)) throw bad('nickname');
  return v;
}

export const asPublicKey = (v) => asB64(v, BYTES.PUBKEY, 'publicKey');
export const asSignature = (v) => asB64(v, BYTES.SIG, 'signature');
export const asId = (v) => asB64(v, BYTES.ID, 'pairId');
export const asHash = (v) => asB64(v, BYTES.HASH, 'hash');
