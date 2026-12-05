import { DihariError, ErrorCode } from './errors.js';

const B64URL = /^[A-Za-z0-9_-]*$/;
const encoder = new TextEncoder();

export const encodeUtf8 = (s) => encoder.encode(s);

export function toB64u(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64u(str) {
  if (typeof str !== 'string' || !B64URL.test(str) || str.length % 4 === 1) {
    throw new DihariError(ErrorCode.MALFORMED, 'base64url');
  }
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
